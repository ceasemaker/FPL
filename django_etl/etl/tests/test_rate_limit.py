"""Per-visitor request limits, the optimiser's one-at-a-time lock and its budget clamp."""
from __future__ import annotations

import json
from unittest import mock

from django.core.cache import cache
from django.http import JsonResponse
from django.test import Client, RequestFactory, TestCase

from .. import rate_limit
from ..models import PlannerSync
from . import test_api_views


VISITOR, OTHER_VISITOR, PROXY = "8.8.8.8", "9.9.9.9", "10.0.0.9"  # two public addresses and a private one


class BrokenCache:
    """A cache whose server is unreachable: every call raises, as Redis does when it is down."""

    def __getattr__(self, name):
        def fail(*args, **kwargs):
            raise ConnectionError("Redis is down")
        return fail


class RateLimitTests(TestCase):
    def setUp(self):
        cache.clear()
        self.factory = RequestFactory()
        self.view = rate_limit.rate_limit("test-scope", 3, 60)(lambda request: JsonResponse({"ok": True}))

    def call(self, **meta):
        meta.setdefault("REMOTE_ADDR", VISITOR)  # a directly connected visitor unless the test says otherwise
        return self.view(self.factory.get("/x/", **meta))

    def test_the_request_after_the_limit_is_refused_with_retry_after(self):
        self.assertEqual([self.call().status_code for _ in range(5)], [200, 200, 200, 429, 429])
        refused = self.call()
        self.assertEqual(refused["Content-Type"], "application/json")
        self.assertIn("error", json.loads(refused.content))
        self.assertTrue(1 <= int(refused["Retry-After"]) <= 60)

    def test_each_visitor_has_their_own_allowance(self):
        for _ in range(4):
            self.call(REMOTE_ADDR=VISITOR)
        self.assertEqual(self.call(REMOTE_ADDR=VISITOR).status_code, 429)
        self.assertEqual(self.call(REMOTE_ADDR=OTHER_VISITOR).status_code, 200)

    def test_a_new_window_starts_a_new_count(self):
        with mock.patch("etl.rate_limit.time.time", return_value=1_000_000.0):
            self.assertEqual([self.call().status_code for _ in range(4)][-1], 429)
        with mock.patch("etl.rate_limit.time.time", return_value=1_000_000.0 + 61):
            self.assertEqual(self.call().status_code, 200)

    def test_the_visitor_address_comes_from_cloudflares_header(self):
        ip = lambda **meta: rate_limit.client_ip(self.factory.get("/x/", **meta))
        self.assertEqual(ip(REMOTE_ADDR=VISITOR), VISITOR)  # no proxy in front: the socket is the visitor
        self.assertEqual(ip(REMOTE_ADDR=PROXY, HTTP_X_FORWARDED_FOR="1.2.3.4", HTTP_CF_CONNECTING_IP="203.0.113.7"), "203.0.113.7")
        # One IPv6 connection owns a whole /64, so it is counted as one visitor.
        self.assertEqual(ip(HTTP_CF_CONNECTING_IP="2001:db8:1:2:aaaa::1"), ip(HTTP_CF_CONNECTING_IP="2001:db8:1:2:bbbb::9"))
        self.assertNotEqual(ip(HTTP_CF_CONNECTING_IP="2001:db8:1:2::1"), ip(HTTP_CF_CONNECTING_IP="2001:db8:1:3::1"))

    def test_no_trustworthy_address_means_no_visitor_at_all(self):
        ip = lambda **meta: rate_limit.client_ip(self.factory.get("/x/", **meta))
        # Behind the proxy with no Cloudflare header: the socket is the proxy, whatever else is typed.
        for remote in (PROXY, "127.0.0.1", "169.254.1.1", "192.168.1.4", "::1", "fe80::1", "::ffff:10.0.0.9", "", "not-an-ip"):
            self.assertIsNone(ip(REMOTE_ADDR=remote), remote)
            self.assertIsNone(ip(REMOTE_ADDR=remote, HTTP_X_FORWARDED_FOR="203.0.113.7"), remote)
            self.assertIsNone(ip(REMOTE_ADDR=remote, HTTP_TRUE_CLIENT_IP="203.0.113.7"), remote)
            self.assertIsNone(ip(REMOTE_ADDR=remote, HTTP_CF_CONNECTING_IP="not-an-ip", HTTP_X_FORWARDED_FOR="x" * 5000), remote)

    def test_unidentified_visitors_are_never_limited_and_the_response_says_so(self):
        rate_limit._warned_unidentified = False
        with self.assertLogs("etl.rate_limit", level="WARNING") as logs:
            responses = [self.call(REMOTE_ADDR=PROXY) for _ in range(10)]  # the limit is 3
        self.assertEqual({r.status_code for r in responses}, {200})
        for response in responses:
            self.assertEqual((response["X-RateLimit-Scope"], response["X-RateLimit-Limit"], response["X-RateLimit-Remaining"]), ("unidentified", "3", "3"))
        self.assertEqual(len(logs.records), 1)  # one warning for the process, not one per request
        self.assertEqual([k for k in cache._cache if "rl:" in k], [])  # and no shared counter was kept

    def test_an_identified_visitor_sees_the_allowance_count_down(self):
        seen = []
        for _ in range(5):
            r = self.call(REMOTE_ADDR=PROXY, HTTP_CF_CONNECTING_IP=VISITOR)
            seen.append((r.status_code, r["X-RateLimit-Scope"], r["X-RateLimit-Limit"], r["X-RateLimit-Remaining"]))
        self.assertEqual(seen, [(200, "visitor", "3", "2"), (200, "visitor", "3", "1"), (200, "visitor", "3", "0"),
                                (429, "visitor", "3", "0"), (429, "visitor", "3", "0")])
        other = self.call(REMOTE_ADDR=PROXY, HTTP_CF_CONNECTING_IP=OTHER_VISITOR)
        self.assertEqual((other.status_code, other["X-RateLimit-Remaining"]), (200, "2"))
        self.assertNotIn(VISITOR, str(other.headers))  # no address in any header

    def test_a_made_up_forwarded_for_does_not_buy_a_new_allowance(self):
        statuses = [self.call(HTTP_CF_CONNECTING_IP=VISITOR, HTTP_X_FORWARDED_FOR=f"198.51.100.{n}").status_code for n in range(5)]
        self.assertEqual(statuses, [200, 200, 200, 429, 429])

    def test_it_lets_everything_through_when_the_cache_is_down(self):
        rate_limit._last_warning = 0.0
        with mock.patch("etl.rate_limit.cache", BrokenCache()), self.assertLogs("etl.rate_limit", level="WARNING") as logs:
            self.assertEqual({self.call().status_code for _ in range(10)}, {200})
        self.assertEqual(len(logs.records), 1)  # one line, not one per request


class EndpointLimitTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client(HTTP_CF_CONNECTING_IP=VISITOR)  # as production sees a visitor

    @mock.patch("etl.fpl_proxy_views.requests.get")
    def test_fpl_proxies_share_one_allowance(self, fpl_get):
        fpl_get.return_value = mock.Mock(status_code=200, content=b"[]", json=lambda: [])
        urls = ["/api/fpl/fixtures/", "/api/fpl/entry/1/", "/api/fpl/entry/1/history/", "/api/fpl/entry/1/event/2/picks/",
                "/api/fpl/bootstrap-static/", "/api/fpl/event/2/live/", "/api/fpl/element-summary/3/"]
        statuses = [self.client.get(urls[i % len(urls)]).status_code for i in range(120)]
        self.assertEqual(set(statuses), {200})
        for url in urls:  # every one of them is now refused
            refused = self.client.get(url)
            self.assertEqual((refused.status_code, "Retry-After" in refused), (429, True), url)
        self.assertEqual(self.client.get(urls[0], HTTP_CF_CONNECTING_IP=OTHER_VISITOR).status_code, 200)

    def test_planner_endpoints_share_one_allowance(self):
        with mock.patch("etl.services.planner.build_payload", return_value={"ok": 1}), \
                mock.patch("etl.services.rate_team.build_payload", return_value={"ok": 1}), \
                mock.patch("etl.services.planner.manager_leagues", return_value=[]), \
                mock.patch("etl.services.planner.league_view", return_value={"ok": 1}):
            urls = ["/api/planner/1/", "/api/rate-my-team/1/", "/api/planner/1/leagues/", "/api/planner/league/7/?manager=1"]
            self.assertEqual({self.client.get(urls[i % 4]).status_code for i in range(30)}, {200})
            for url in urls:
                self.assertEqual(self.client.get(url).status_code, 429, url)

    def test_new_sync_codes_are_capped_per_visitor_per_day(self):
        post = lambda **meta: self.client.post("/api/planner/sync/", json.dumps({"plans": {"a": 1}}), content_type="application/json", **meta)
        made = [post() for _ in range(20)]
        self.assertEqual({r.status_code for r in made}, {201})
        refused = post()
        self.assertEqual(refused.status_code, 429)
        self.assertIn("sync codes", refused.json()["error"])
        self.assertTrue(int(refused["Retry-After"]) > 60)  # the rest of the day, not a minute
        self.assertEqual(PlannerSync.objects.count(), 20)  # the refused call wrote nothing
        # Existing codes still read and save, and another visitor can still make one.
        code = made[0].json()["code"]
        read = self.client.get(f"/api/planner/sync/{code}/")
        self.assertEqual((read.status_code, read["X-RateLimit-Scope"], read["X-RateLimit-Limit"]), (200, "visitor", "120"))
        self.assertEqual(refused["X-RateLimit-Limit"], "20")  # the refusal reports the daily cap, not the per-minute one
        self.assertEqual(self.client.put(f"/api/planner/sync/{code}/", json.dumps({"plans": {"a": 2}}), content_type="application/json").status_code, 200)
        self.assertEqual(post(HTTP_CF_CONNECTING_IP=OTHER_VISITOR).status_code, 201)


class OptimiserGuardTests(TestCase):
    URL = "/api/optimize-team/?horizon=1"

    def setUp(self):
        test_api_views.ApiViewTests.setUp(self)  # fifteen players, fixtures and projections to solve over
        self.other_visitor = RequestFactory().get("/api/optimize-team/")
        self.client = Client(HTTP_CF_CONNECTING_IP=VISITOR)

    def tearDown(self):
        rate_limit.release_optimiser(self.other_visitor)

    def test_a_second_solve_is_turned_away_while_one_runs(self):
        cached = self.client.get(self.URL + "&budget=1000")
        self.assertEqual(cached.status_code, 200)
        self.assertTrue(rate_limit.acquire_optimiser(self.other_visitor))  # someone else's solve is running
        busy = self.client.get(self.URL + "&budget=1010")
        self.assertEqual((busy.status_code, busy.json()["error"], busy["Retry-After"]), (429, rate_limit.OPTIMISER_BUSY, "15"))
        # An answer already worked out is still served while the optimiser is busy.
        self.assertEqual(self.client.get(self.URL + "&budget=1000").json(), cached.json())
        rate_limit.release_optimiser(self.other_visitor)
        self.assertEqual(self.client.get(self.URL + "&budget=1010").status_code, 200)

    def test_a_solve_in_another_process_also_holds_it(self):
        cache.add(rate_limit._OPTIMISER_LOCK_KEY, 1, 60)
        self.assertEqual(self.client.get(self.URL).status_code, 429)
        cache.delete(rate_limit._OPTIMISER_LOCK_KEY)
        self.assertEqual(self.client.get(self.URL).status_code, 200)

    def test_the_slot_is_given_back_after_a_solve_an_early_return_and_a_crash(self):
        self.assertEqual(self.client.get(self.URL + "&budget=1000").status_code, 200)
        with mock.patch("etl.fpl_solver.FPLSolver.solve", return_value=False):  # "no feasible solution" returns early
            self.assertEqual(self.client.get(self.URL + "&budget=1010").status_code, 400)
        self.client.raise_request_exception = False
        with mock.patch("etl.api_views._forecast_rows", side_effect=RuntimeError("boom")):
            self.assertEqual(self.client.get(self.URL + "&budget=1020").status_code, 500)
        self.assertEqual(self.client.get(self.URL + "&budget=1030").status_code, 200)
        self.assertIsNone(cache.get(rate_limit._OPTIMISER_LOCK_KEY))

    def test_a_late_finisher_does_not_release_the_next_solves_lock(self):
        slow, fresh = RequestFactory().get("/a/"), RequestFactory().get("/b/")
        self.assertTrue(rate_limit.acquire_optimiser(slow))
        # The slow solve outlived the lock's timeout and another process took it over.
        cache.set(rate_limit._OPTIMISER_LOCK_KEY, "another-process", 60)
        rate_limit.release_optimiser(slow)
        self.assertEqual(cache.get(rate_limit._OPTIMISER_LOCK_KEY), "another-process")
        self.assertFalse(rate_limit.acquire_optimiser(fresh))
        cache.delete(rate_limit._OPTIMISER_LOCK_KEY)

    def test_one_at_a_time_still_holds_when_the_cache_is_down(self):
        rate_limit._last_warning = 0.0
        with mock.patch("etl.rate_limit.cache", BrokenCache()), self.assertLogs("etl.rate_limit", level="WARNING"):
            first, second = RequestFactory().get("/a/"), RequestFactory().get("/b/")
            self.assertTrue(rate_limit.acquire_optimiser(first))
            self.assertFalse(rate_limit.acquire_optimiser(second))
            rate_limit.release_optimiser(first)
            self.assertTrue(rate_limit.acquire_optimiser(second))
            rate_limit.release_optimiser(second)

    def test_budget_is_kept_to_a_real_squads_range(self):
        budget = lambda value: self.client.get(f"{self.URL}&budget={value}").json()["meta"]["budget"]
        self.assertEqual(budget("99999999999999999999"), 1500)
        self.assertEqual(budget("1e30"), 1500)
        self.assertEqual(budget("1000.4"), 1000)
        for junk in ("abc", "nan", "inf", ""):
            self.assertEqual(budget(junk), 1000, junk)
        # A budget below any real squad is raised to the floor before the solver sees it.
        from ..fpl_solver import FPLSolver
        seen, real_init = [], FPLSolver.__init__

        def spy(solver, *args, **kwargs):
            seen.append(kwargs["budget"])
            real_init(solver, *args, **kwargs)

        with mock.patch.object(FPLSolver, "__init__", spy):
            self.client.get(self.URL + "&budget=-5")
        self.assertEqual(seen, [500])

    def test_manager_id_must_be_a_short_plain_number(self):
        self.assertEqual(self.client.get(self.URL + "&manager_id=" + "9" * 40).status_code, 400)
        self.assertEqual(self.client.get(self.URL + "&manager_id=١٢٣").status_code, 400)  # digits, but not ASCII

    def test_fpl_trouble_is_not_reported_as_a_missing_manager_and_frees_the_slot(self):
        import requests

        url = self.URL + "&manager_id=7"
        with mock.patch("etl.api_views.requests.get", return_value=mock.Mock(status_code=404)):
            missing = self.client.get(url)
        self.assertEqual((missing.status_code, missing.json()["error"]), (404, "Manager not found."))
        for failure in ({"return_value": mock.Mock(status_code=503)}, {"side_effect": requests.Timeout("timed out")}):
            with mock.patch("etl.api_views.requests.get", **failure):
                busy = self.client.get(url)
            self.assertEqual((busy.status_code, busy.json()["error"]), (503, "FPL is busy right now, try again shortly."))
        self.assertEqual(self.client.get(self.URL).status_code, 200)  # none of those kept the optimiser locked

    def test_the_tenth_request_in_a_minute_is_the_last(self):
        with mock.patch("etl.rate_limit.time.time", return_value=1_000_000.0):  # all inside one window
            statuses = [self.client.get(self.URL + "&risk_profile=nope").status_code for _ in range(11)]
        self.assertEqual(statuses, [400] * 10 + [429])

    def test_one_solve_at_a_time_still_applies_to_unidentified_visitors(self):
        behind_proxy = Client(REMOTE_ADDR=PROXY)  # no Cloudflare header: the per-visitor limit is off
        self.assertTrue(rate_limit.acquire_optimiser(self.other_visitor))
        busy = behind_proxy.get(self.URL + "&budget=1040")
        self.assertEqual((busy.status_code, busy["X-RateLimit-Scope"]), (429, "unidentified"))
        rate_limit.release_optimiser(self.other_visitor)
        statuses = {behind_proxy.get(self.URL + "&risk_profile=nope").status_code for _ in range(15)}  # past the 10 a minute
        self.assertEqual(statuses, {400})

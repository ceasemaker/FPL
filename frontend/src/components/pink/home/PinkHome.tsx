// The Pink's Home (Design.md; .impeccable/mocks/the-pink/home.html;
// .impeccable/shape/2026-12-05-structure.md section 3). Shown in place of the
// classic Home only when the preview is on.
//
// Deadline first: the banner, then the three answers you need before it
// (flagged players, likely price changes, captain picks), then quieter bands.
// Every figure comes from an existing endpoint. Anything missing is written
// as words, never as zero, and nothing is shown as more certain than the
// classic site shows it.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useLandingData } from "../../../hooks/useLandingData";
import { useBestValuePlayers, useTop100Template } from "../../../hooks/useTop100Data";
import { usePriceChanges, type PriceChange } from "../../../hooks/usePriceChanges";
import { compById } from "../../match/competitions";
import { EstimateBox, Missing, ProvTag, RankedBar, SectionHead } from "../Pink";
import type { CaptainRecord, LandingData, ValuePlayer } from "../../../types";
import "./PinkHome.css";

// ---------------------------------------------------------------- data

// A small GET-JSON hook: `null` url waits. `failed` once the request errors.
function useJson<T>(url: string | null): { data: T | null; failed: boolean } {
  const [state, setState] = useState<{ url: string | null; data: T | null; failed: boolean }>({ url: null, data: null, failed: false });
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: T) => setState({ url, data, failed: false }))
      .catch((e) => { if (e.name !== "AbortError") setState({ url, data: null, failed: true }); });
    return () => controller.abort();
  }, [url]);
  return state.url === url ? { data: state.data, failed: state.failed } : { data: null, failed: false };
}

function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(timer);
  }, [everyMs]);
  return now;
}

// The FPL ID the planner, Rate my team and the optimiser already save.
function savedManagerId(): string | null {
  try {
    const id = localStorage.getItem("fpl_manager_id");
    return id && /^\d+$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

interface FplFixture {
  id: number; event: number; kickoff_time: string | null;
  team_h_short: string; team_a_short: string;
  team_h_score: number | null; team_a_score: number | null;
  finished: boolean; started: boolean;
}
interface ListedPlayer {
  id: number; web_name: string; team: string | null; element_type: number; now_cost: number;
  news: string; status: string; chance: number | null; selected_by_percent: number | null;
}
interface TickerFixture { event: number; opponent: string | null; location: "H" | "A"; difficulty: number | null }
interface TickerTeam { team_id: number; team_name: string; team_short_name: string; fixtures: TickerFixture[] }
interface Ticker { start_gameweek: number; teams: TickerTeam[] }
interface CalendarMatch { matchId: string; kickoff: string; competitionId: number; competition: string; home: { short: string }; away: { short: string }; status: string }
interface EliteSquadPlayer { id: number; name: string; teamShort: string; position: "GKP" | "DEF" | "MID" | "FWD"; owned: number }
interface HomeSquads { top100: { players: EliteSquadPlayer[]; xi: number[]; captain: number; gameweek: number; managers: number; freeHit: number } | null }

const POS: Record<number, string> = { 1: "GKP", 2: "DEF", 3: "MID", 4: "FWD" };
const STATUS_WORD: Record<string, string> = { d: "doubtful", i: "injured", s: "suspended" };

// ---------------------------------------------------------------- words

const time = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const day = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
const shortDay = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const pct = (v: number) => `${Math.round(v)}%`;
const money = (tenths: number) => `£${(tenths / 10).toFixed(1)}m`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const listWords = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const numberWord = (n: number) => ["None", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"][n] ?? String(n);

// "13:30" today, otherwise "13:30, Saturday 12 December".
function when(iso: string, now: number): string {
  const d = new Date(iso);
  return sameDay(d, new Date(now)) ? `${time(d)} today` : `${time(d)}, ${day(d)}`;
}

// The banner's count: minutes under two hours, hours under two days, then days.
function countdown(ms: number): { n: number; unit: string } {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 120) return { n: minutes, unit: minutes === 1 ? "minute" : "minutes" };
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return { n: hours, unit: "hours" };
  return { n: Math.floor(hours / 24), unit: "days" };
}

const pad = (n: number) => String(n).padStart(2, "0");
function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86_400), h = Math.floor((s % 86_400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${pad(m)}m`;
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

// ---------------------------------------------------------------- page

export function PinkHome() {
  const { data: landing, error: landingError } = useLandingData();
  const prices = usePriceChanges();
  const { data: template } = useTop100Template();
  const { data: values, error: valuesError } = useBestValuePlayers();
  const players = useJson<{ players: ListedPlayer[] }>("/api/players/?page_size=1000");
  const squads = useJson<HomeSquads>("/api/home/squads/");
  const now = useNow(15_000);

  const deadline = landing?.deadline ?? null;
  const deadlineAt = deadline ? Date.parse(deadline.time) : NaN;
  const passed = Number.isFinite(deadlineAt) && deadlineAt <= now;
  // The gameweek being played (or last played): its deadline is the latest
  // one that has passed. /api/landing/ always names the next deadline.
  const playingGw = deadline ? (passed ? deadline.gameweek : deadline.gameweek - 1) : null;
  const nextGw = deadline ? (passed ? deadline.gameweek + 1 : deadline.gameweek) : null;
  const playing = useJson<{ fixtures: FplFixture[] }>(playingGw && playingGw >= 1 ? `/api/fixtures/?gameweek=${playingGw}` : null);
  const upcoming = useJson<{ fixtures: FplFixture[] }>(nextGw && nextGw <= 38 ? `/api/fixtures/?gameweek=${nextGw}` : null);

  // Live: the played gameweek has an unfinished match today (or one under way).
  const todays = useMemo(() => (playing.data?.fixtures ?? [])
    .filter((f) => f.kickoff_time && sameDay(new Date(f.kickoff_time), new Date(now)))
    .sort((a, b) => Date.parse(a.kickoff_time ?? "") - Date.parse(b.kickoff_time ?? "")), [playing.data, now]);
  const live = playingGw !== null && (todays.some((f) => !f.finished) || (playing.data?.fixtures ?? []).some((f) => f.started && !f.finished));

  // Your squad as of the latest deadline that has passed (public after it).
  const managerId = useMemo(savedManagerId, []);
  const picks = useJson<{ picks: { element: number }[] }>(managerId && playingGw && playingGw >= 1 ? `/api/fpl/entry/${managerId}/event/${playingGw}/picks/` : null);
  const mine = useMemo(() => new Set((picks.data?.picks ?? []).map((p) => p.element)), [picks.data]);

  const flagged = useMemo(() => (players.data?.players ?? [])
    .filter((p) => p.status in STATUS_WORD)
    .sort((a, b) => (b.selected_by_percent ?? -1) - (a.selected_by_percent ?? -1)), [players.data]);

  const movers = useMemo(() => priceMovers(prices?.players ?? [], prices?.meta.deadlines[0] ?? null), [prices]);

  if (landingError) {
    return (
      <main className="pink-sheet ph">
        <section className="ph-lead" data-pink-lead>
          <h1 className="ph-lead__h">The deadline couldn't be loaded</h1>
          <p className="pink-note">Try again in a minute. Nothing on this page is shown from old or made-up figures.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="pink-sheet ph">
      {live && playingGw !== null
        ? <LiveBanner gameweek={playingGw} matches={todays} next={deadline && passed ? null : deadline} now={now} landing={landing} prices={prices?.meta.lastUpdated ?? null} />
        : <DeadlineBanner deadline={deadline} loading={!landing} landing={landing} prices={prices?.meta.lastUpdated ?? null}
            standfirst={standfirst({ deadline, now, flagged, mine, hasSquad: picks.data !== null, fallers: movers.fallers })} />}

      {/* While a gameweek is live the deadline answers step down: same order,
          still fully readable, but with small heads under today's matches. */}
      {live && nextGw !== null && <p className="ph-stepped__label">For the Gameweek {nextGw} deadline</p>}
      <div className={`ph-cols ph-cols--three${live ? " ph-cols--stepped" : ""}`}>
        <section className="ph-stop" aria-labelledby="ph-stop-h">
          {/* The six most owned, plus any of yours further down the list. */}
          <StopPress players={flagged.filter((p, i) => i < 6 || mine.has(p.id))} loading={!players.data && !players.failed} failed={players.failed} mine={mine} quiet={live} />
        </section>
        <section className="ph-prices" aria-labelledby="ph-price-h">
          <Prices data={prices} risers={movers.risers} fallers={movers.fallers} now={now} />
        </section>
        <section className="ph-captain" aria-labelledby="ph-cap-h">
          <Captains landing={landing} template={template} quiet={live} />
        </section>
      </div>

      <hr className="pink-band" />
      <div className="ph-cols ph-cols--two">
        <section aria-labelledby="ph-t100-h">
          <Top100Team squads={squads.data} failed={squads.failed} currentGw={landing?.current_gameweek ?? null} />
        </section>
        <section aria-labelledby="ph-up-h">
          <ComingUp now={now} fallback={[...(playing.data?.fixtures ?? []), ...(upcoming.data?.fixtures ?? [])]} />
        </section>
      </div>

      <hr className="pink-band" />
      <div className="ph-cols ph-cols--two">
        <section aria-labelledby="ph-runs-h">
          <FixtureRuns from={nextGw} />
        </section>
        <section aria-labelledby="ph-val-h">
          <InForm values={values} failed={Boolean(valuesError)} />
        </section>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------- lead

function Freshness({ landing, prices }: { landing: LandingData | null; prices: string | null }) {
  const fpl = landing?.pulse.last_updated ?? null;
  return (
    <p className="ph-fresh">
      {landing ? <>Results through GW{landing.current_gameweek}. </> : null}
      Official FPL data {fpl ? <>updated {shortDay(new Date(fpl))}, {time(new Date(fpl))}</> : <Missing>not yet loaded</Missing>}.
      {prices && <> Price tracker updated {time(new Date(prices))}.</>}
    </p>
  );
}

function TeamButton() {
  const saved = savedManagerId() !== null;
  return <Link className="pink-btn" to="/planner">{saved ? "Check my team" : "Add my team"}</Link>;
}

function DeadlineBanner({ deadline, loading, landing, prices, standfirst }: {
  deadline: { gameweek: number; time: string } | null; loading: boolean; landing: LandingData | null; prices: string | null; standfirst: ReactNode;
}) {
  const now = useNow(1000);
  if (!deadline) {
    return (
      <section className="ph-lead" data-pink-lead aria-labelledby="ph-lead-h">
        <h1 className="ph-lead__h" id="ph-lead-h">{loading ? "Loading the next deadline" : "No deadline on the calendar"}</h1>
        <div className="ph-lead__foot">
          <div>{!loading && <p className="ph-standfirst">FPL hasn't published another gameweek deadline yet.</p>}<Freshness landing={landing} prices={prices} /></div>
          <div className="ph-clockline"><TeamButton /></div>
        </div>
      </section>
    );
  }
  const at = new Date(deadline.time);
  const left = at.getTime() - now;
  const { n, unit } = countdown(left);
  return (
    <section className="ph-lead" data-pink-lead aria-labelledby="ph-lead-h">
      <h1 className="ph-lead__h" id="ph-lead-h">
        <span className="ph-lead__count">{n}</span> {unit} to the Gameweek {deadline.gameweek} deadline
      </h1>
      <div className="ph-lead__foot">
        <div>
          <p className="ph-standfirst">{standfirst}</p>
          <Freshness landing={landing} prices={prices} />
        </div>
        <div className="ph-clockline">
          <p className="ph-clock" role="timer" aria-live="off" aria-label={`Time left to the Gameweek ${deadline.gameweek} deadline`}>
            {clock(left)}<small>{time(at)}, {day(at)} (your time)</small>
          </p>
          <TeamButton />
        </div>
      </div>
    </section>
  );
}

function LiveBanner({ gameweek, matches, next, now, landing, prices }: {
  gameweek: number; matches: FplFixture[]; next: { gameweek: number; time: string } | null; now: number; landing: LandingData | null; prices: string | null;
}) {
  return (
    <section className="ph-lead" data-pink-lead aria-labelledby="ph-lead-h">
      <h1 className="ph-lead__h" id="ph-lead-h">Gameweek {gameweek} is live</h1>
      <div className="ph-lead__foot">
        <div>
          <h2 className="ph-today__h">Today's matches</h2>
          {matches.length === 0
            ? <p className="ph-standfirst">No more matches today.</p>
            : <ul className="ph-today">
                {matches.map((f) => (
                  <li key={f.id}>
                    <span className="ph-today__time">{f.finished ? "Full time" : f.started ? "Playing" : time(new Date(f.kickoff_time ?? ""))}</span>
                    <span className="ph-today__match">
                      {f.team_h_short}{" "}
                      {f.started && f.team_h_score !== null && f.team_a_score !== null ? <b>{f.team_h_score}–{f.team_a_score}</b> : "v"}{" "}
                      {f.team_a_short}
                    </span>
                  </li>
                ))}
              </ul>}
          <Freshness landing={landing} prices={prices} />
        </div>
        <div className="ph-clockline">
          {next && <p className="ph-clock ph-clock--quiet">GW{next.gameweek} deadline<small>{when(next.time, now)}</small></p>}
          <TeamButton />
        </div>
      </div>
    </section>
  );
}

// One sentence on what needs doing before the deadline, from real figures only.
function standfirst({ deadline, now, flagged, mine, hasSquad, fallers }: {
  deadline: { gameweek: number; time: string } | null; now: number; flagged: ListedPlayer[]; mine: Set<number>; hasSquad: boolean; fallers: PriceChange[];
}): ReactNode {
  if (!deadline) return null;
  const parts: ReactNode[] = [<span key="d">Deadline <strong>{when(deadline.time, now)}</strong>. </span>];
  if (hasSquad) {
    const yours = flagged.filter((p) => mine.has(p.id)).map((p) => p.web_name);
    parts.push(<span key="f">{yours.length === 0 ? "None of your players is flagged" : `${numberWord(yours.length)} of your players ${yours.length === 1 ? "is" : "are"} flagged (${listWords(yours)})`}</span>);
  } else if (flagged[0]) {
    const p = flagged[0];
    parts.push(<span key="f">{p.web_name}, the most-owned flagged player, is {STATUS_WORD[p.status]}</span>);
  }
  if (fallers[0]) parts.push(<span key="p">{parts.length > 1 ? ", and " : ""}{fallers[0].name} is likely to fall in price at the next change, by FPL's estimate</span>);
  if (parts.length > 1) parts.push(<span key="end">.</span>);
  return parts;
}

// ---------------------------------------------------------------- stop press

function StopPress({ players, loading, failed, mine, quiet }: { players: ListedPlayer[]; loading: boolean; failed: boolean; mine: Set<number>; quiet: boolean }) {
  return (
    <>
      <SectionHead id="ph-stop-h" small={quiet} tag={<ProvTag kind="official" />}>Stop press: flagged players in popular squads</SectionHead>
      {failed && <p className="ph-empty">The flagged players couldn't be loaded.</p>}
      {loading && <p className="ph-empty">Loading the flagged players…</p>}
      {!loading && !failed && players.length === 0 && <p className="ph-empty">No player is flagged injured, doubtful or suspended.</p>}
      <ul className="ph-stop__list">
        {players.map((p) => (
          <li key={p.id}>
            <div className={`ph-chance${p.chance === 0 ? " is-out" : ""}`}>
              {p.chance === null ? <span className="ph-chance__none">no figure</span> : `${p.chance}%`}
              <small>{STATUS_WORD[p.status]}</small>
            </div>
            <p className="ph-who">
              <Link to={`/players/${p.id}`}>{p.web_name}</Link>
              <span>{p.team ?? "club unknown"} · {POS[p.element_type] ?? "position unknown"} · {money(p.now_cost)}</span>
              {mine.has(p.id) && <em className="ph-mine">In your team</em>}
            </p>
            <p className="ph-owned">
              {p.selected_by_percent === null ? <Missing>ownership unknown</Missing> : <>{p.selected_by_percent.toFixed(1)}%<small>owned</small></>}
            </p>
            <p className="ph-news">{p.news || <Missing>No news line from FPL.</Missing>}</p>
          </li>
        ))}
      </ul>
      <p className="pink-note">
        Ordered by how many managers own them{mine.size > 0 ? ", with any of yours added" : ""}. Chance of playing is FPL's own figure for the next gameweek.{" "}
        <Link to="/players?status=flagged">Every flagged player</Link>
      </p>
    </>
  );
}

// ---------------------------------------------------------------- prices

// FPL's own tracker, as the classic Price Monitor reads it: likelihood 4 or 5
// is "likely to rise", -4 or -5 "likely to drop" (hooks/usePriceChanges.ts).
// Players locked past the next run can't change at it, so they're left out.
function priceMovers(players: PriceChange[], nextRun: string | null) {
  const run = nextRun ? Date.parse(nextRun) : NaN;
  const free = (p: PriceChange) => !p.lockedUntil || !Number.isFinite(run) || Date.parse(p.lockedUntil) <= run;
  const risers = players.filter((p) => (p.likelihood ?? 0) >= 4 && p.progress !== null && free(p))
    .sort((a, b) => (b.progress ?? 0) - (a.progress ?? 0)).slice(0, 5);
  const fallers = players.filter((p) => (p.likelihood ?? 0) <= -4 && p.progress !== null && free(p))
    .sort((a, b) => (a.progress ?? 0) - (b.progress ?? 0)).slice(0, 3);
  return { risers, fallers };
}

function Prices({ data, risers, fallers, now }: { data: ReturnType<typeof usePriceChanges>; risers: PriceChange[]; fallers: PriceChange[]; now: number }) {
  // FPL's next price-change run still to come (its list can lag behind).
  const next = (data?.meta.deadlines ?? []).find((d) => Date.parse(d) > now) ?? null;
  const at = next ? new Date(next) : null;
  // "Tonight" only when the next run is within the next day and falls overnight.
  const tonight = at !== null && at.getTime() - now < 86_400_000 && (at.getHours() >= 18 || at.getHours() < 6);
  return (
    <>
      <EstimateBox id="ph-price-h" title={tonight ? "Likely price risers tonight" : "Likely price risers"} tag="FPL estimate">
        {!data && <p className="ph-empty">Loading FPL's price tracker…</p>}
        {data && risers.length === 0 && <p className="ph-empty">FPL doesn't rate anyone likely to rise at the next change.</p>}
        <ul className="ph-rank">
          {risers.map((p) => (
            <li key={p.id}>
              <p className="ph-rank__name">
                <Link to={`/players/${p.id}`}>{p.name}</Link>
                <span>{p.team ?? "club unknown"} · £{p.price.toFixed(1)}m{p.calibrating ? " · calibrating" : ""}</span>
              </p>
              <RankedBar kind="estimate" value={p.progress ?? 0} max={100} display={pct(p.progress ?? 0)} label={`${pct(p.progress ?? 0)} of the way to a rise`} />
            </li>
          ))}
        </ul>
        {data && (
          <p className="ph-fallers">
            {fallers.length === 0
              ? "FPL doesn't rate anyone likely to fall at the next change."
              : <>Likely to fall: {fallers.map((p, i) => (
                  <span key={p.id}>{i > 0 ? ", " : ""}<strong>{p.name}</strong> ({pct(Math.abs(p.progress ?? 0))} of the way)</span>
                ))}.</>}
          </p>
        )}
      </EstimateBox>
      <p className="pink-note">
        FPL's own price-change tracker: how far each player is towards the next change (100% means it is due).
        {at ? <> Next change {when(at.toISOString(), now)}.</> : data ? <> The time of the next change isn't known yet.</> : null}{" "}
        <Link to="/price-monitor">Price Monitor</Link>
      </p>
    </>
  );
}

// ---------------------------------------------------------------- captain

function Captains({ landing, template, quiet }: { landing: LandingData | null; template: ReturnType<typeof useTop100Template>["data"]; quiet: boolean }) {
  // Same rule as the classic Home: Top 100 captaincy only counts when it is
  // from the latest completed gameweek; otherwise say so and show none.
  const current = landing?.current_gameweek ?? null;
  const fresh = template !== null && current !== null && template.game_week === current;
  const picks = fresh ? template.most_captained.slice(0, 5) : [];
  const max = Math.max(1, ...picks.map((c) => c.count));
  return (
    <>
      <SectionHead id="ph-cap-h" small={quiet}>Captain picks</SectionHead>
      <h3 className="ph-sub">What the Top 100 are captaining <ProvTag kind="official" /></h3>
      {!template && <p className="ph-empty">Loading the Top 100 captains…</p>}
      {template && !fresh && (
        <p className="ph-empty">
          The Top 100 captains we hold are from GW{template.game_week}
          {current !== null ? `, but the latest completed gameweek is GW${current}` : ""}. They're hidden until that catches up.
        </p>
      )}
      <ul className="ph-rank">
        {picks.map((c) => (
          <li key={c.athlete_id}>
            <p className="ph-rank__name"><Link to={`/players/${c.athlete_id}`}>{c.web_name}</Link>{c.team_short_name && <span>{c.team_short_name}</span>}</p>
            <RankedBar kind="official" value={c.count} max={max} display={`${c.count} of ${template?.manager_count ?? 100}`} label={`Captained by ${c.count} of the Top ${template?.manager_count ?? 100}`} />
          </li>
        ))}
      </ul>
      <ModelPick landing={landing} />
    </>
  );
}

// The model's pick stays on Home on purpose, labelled Experimental, and its
// record line is always shown with it (Design.md, Captain model card).
function ModelPick({ landing }: { landing: LandingData | null }) {
  const cap = landing?.captain_recommendation ?? null;
  const status = landing?.captain_status ?? null;
  return (
    <div className="ph-model">
      <div className="ph-model__head"><h3>Our model's pick</h3><ProvTag kind="estimate">Experimental</ProvTag></div>
      {cap ? (
        <>
          <div>
            <p className="ph-model__pick"><Link to={`/players/${cap.athlete_id}`}>{cap.web_name}</Link></p>
            <p className="ph-model__proj">
              <strong>{cap.predicted_points.toFixed(1)}</strong> projected points for GW{cap.game_week}, {(cap.predicted_points * 2).toFixed(1)} as captain
            </p>
          </div>
          {cap.image_url && <figure className="pink-photo ph-model__photo"><img src={cap.image_url} alt={cap.web_name} /></figure>}
        </>
      ) : (
        <p className="ph-model__none">
          {!landing ? "Loading the model's pick…"
            : status === "unvalidated" ? "No pick this week: the points model hasn't passed its check against past gameweeks yet."
            : "No pick this week: the model has no projections for the next gameweek yet."}
        </p>
      )}
      <p className="ph-model__record">{landing ? recordLine(landing.captain_record ?? null) : "Loading its record…"} <Link to="/model-lab">Full record in Model Lab</Link></p>
    </div>
  );
}

function recordLine(record: CaptainRecord | null): string {
  const live = record?.live ?? null;
  const model = live?.rules.find((r) => r.rule === "model");
  const owned = live?.rules.find((r) => r.rule === "most_owned");
  const parts: string[] = [];
  if (model && owned) {
    parts.push(`So far this season its pick has scored ${model.points.toFixed(1)} points a week; captaining the most-owned player scored ${owned.points.toFixed(1)} (${plural(model.weeks, "week")}).`);
  }
  const bt = record?.backtest ?? null;
  const rule = bt?.versus.find((v) => v.required) ?? bt?.versus[0];
  if (bt && rule && rule.difference !== null) {
    const seasons = numberWord(bt.seasons.length).toLowerCase();
    parts.push(`Tested on ${seasons} past ${bt.seasons.length === 1 ? "season" : "seasons"}, it ${rule.difference >= 0 ? "beat" : "lost to"} ${rule.label.toLowerCase()} by ${Math.abs(rule.difference).toFixed(1)} points a week.`);
  }
  return parts.length ? parts.join(" ") : "It has no track record yet: no live weeks scored and no backtest stored.";
}

// ---------------------------------------------------------------- quieter bands

function Top100Team({ squads, failed, currentGw }: { squads: HomeSquads | null; failed: boolean; currentGw: number | null }) {
  const top = squads?.top100 ?? null;
  const byId = new Map((top?.players ?? []).map((p) => [p.id, p]));
  const rows = (["FWD", "MID", "DEF", "GKP"] as const).map((pos) => (top?.xi ?? []).map((id) => byId.get(id)).filter((p): p is EliteSquadPlayer => p?.position === pos));
  return (
    <>
      <SectionHead id="ph-t100-h" small tag={<ProvTag kind="official" />}>Top 100 team</SectionHead>
      {failed && <p className="ph-empty">The Top 100 team couldn't be loaded.</p>}
      {!failed && !squads && <p className="ph-empty">Loading the Top 100 team…</p>}
      {squads && !top && <p className="ph-empty">No Top 100 squads synced yet.</p>}
      {top && (
        <div className="ph-pitch" role="list" aria-label={`Top 100 team, GW${top.gameweek}`}>
          {rows.map((line, i) => (
            <div className="ph-pitch__line" key={i}>
              {line.map((p) => (
                <Link className="ph-man" role="listitem" key={p.id} to={`/players/${p.id}`}
                  aria-label={`${p.name}, ${p.teamShort}, owned by ${p.owned}% of the Top 100${top.captain === p.id ? ", their most popular captain" : ""}`}>
                  <span className="pink-dot ph-man__dot">{top.captain === p.id && <b>C</b>}</span>
                  <span className="ph-man__n">{p.name}</span>
                  <span className="ph-man__o">{p.teamShort} · {p.owned}%</span>
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}
      <p className="pink-note">
        {top ? <>The most-owned player in each slot among the Top 100 managers' GW{top.gameweek} squads, with the share who own each. C marks their most popular captain.</>
          : "The most-owned player in each slot among the Top 100 managers' squads."}
        {top && top.managers < 100 && <> Counts {top.managers} of the 100: Free Hit managers with no earlier team stored are left out.</>}
        {top && currentGw !== null && top.gameweek < currentGw && <> These squads are from GW{top.gameweek}; the latest completed gameweek is GW{currentGw}.</>}
      </p>
    </>
  );
}

// The next games in every competition, from the Matches calendar. If the
// calendar has nothing, FPL's own Premier League fixtures stand in, marked so.
function ComingUp({ now, fallback }: { now: number; fallback: FplFixture[] }) {
  const today = useMemo(() => new Date().toLocaleDateString("en-CA"), []);
  const calendar = useJson<{ matches: CalendarMatch[] }>(`/api/matches/calendar/?start=${today}&days=10`);
  const rows = (calendar.data?.matches ?? []).filter((m) => m.status === "upcoming" && Date.parse(m.kickoff) > now).slice(0, 6);
  const plOnly = calendar.data !== null && rows.length === 0
    ? fallback.filter((f) => f.kickoff_time && !f.started && Date.parse(f.kickoff_time) > now)
        .sort((a, b) => Date.parse(a.kickoff_time ?? "") - Date.parse(b.kickoff_time ?? "")).slice(0, 6)
    : [];
  return (
    <>
      <SectionHead id="ph-up-h" small tag={plOnly.length > 0 ? <ProvTag kind="scope">PL only</ProvTag> : undefined}>Coming up</SectionHead>
      {!calendar.data && !calendar.failed && <p className="ph-empty">Loading the next games…</p>}
      {calendar.failed && plOnly.length === 0 && <p className="ph-empty">The match calendar couldn't be loaded.</p>}
      {calendar.data && rows.length === 0 && plOnly.length === 0 && <p className="ph-empty">No games in the next ten days.</p>}
      <ul className="ph-fixtures">
        {rows.map((m) => {
          const at = new Date(m.kickoff);
          return (
            <li key={m.matchId}>
              <span className="ph-fixtures__day">{shortDay(at)}</span>
              <span className="ph-fixtures__time">{time(at)}</span>
              <Link className="ph-fixtures__match" to={`/matches/${m.matchId}`}>{m.home.short} v {m.away.short}</Link>
              <span className="ph-fixtures__comp">{compById(m.competitionId, m.competition).tag}</span>
            </li>
          );
        })}
        {plOnly.map((f) => {
          const at = new Date(f.kickoff_time ?? "");
          return (
            <li key={`fpl-${f.id}`}>
              <span className="ph-fixtures__day">{shortDay(at)}</span>
              <span className="ph-fixtures__time">{time(at)}</span>
              <span className="ph-fixtures__match">{f.team_h_short} v {f.team_a_short}</span>
              <span className="ph-fixtures__comp">GW{f.event}</span>
            </li>
          );
        })}
      </ul>
      <p className="pink-note">
        {plOnly.length > 0
          ? "Premier League fixtures only: the full match calendar has nothing for these days yet. "
          : "Every competition our clubs play in. Midweek European games can mean rotation at the weekend. "}
        <Link to="/matches">Full calendar</Link>
      </p>
    </>
  );
}

const TONE: Record<number, string> = { 2: "pink-tone-20", 3: "pink-tone-40", 4: "pink-tone-80", 5: "pink-tone-solid" };

function FixtureRuns({ from }: { from: number | null }) {
  const ticker = useJson<Ticker>(from ? "/api/fixtures/ticker/?horizon=8" : null);
  const gws = from ? [0, 1, 2, 3, 4].map((i) => from + i).filter((g) => g <= 38) : [];
  const teams = useMemo(() => {
    if (!ticker.data) return [];
    return ticker.data.teams.map((t) => {
      const games = t.fixtures.filter((f) => gws.includes(f.event));
      const rated = games.filter((f) => f.difficulty !== null);
      const avg = rated.length ? rated.reduce((s, f) => s + (f.difficulty ?? 0), 0) / rated.length : null;
      return { ...t, games, avg };
    }).filter((t) => t.avg !== null)
      // Easiest on average first; more games breaks a tie (a double helps).
      .sort((a, b) => (a.avg ?? 9) - (b.avg ?? 9) || b.games.length - a.games.length)
      .slice(0, 6);
  }, [ticker.data, from]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <SectionHead id="ph-runs-h" small tag={<ProvTag kind="official" />}>Best fixture runs, next five gameweeks</SectionHead>
      {ticker.failed && <p className="ph-empty">The fixtures couldn't be loaded.</p>}
      {!ticker.data && !ticker.failed && <p className="ph-empty">Loading the fixtures…</p>}
      {teams.length > 0 && (
        <div className="pink-scroll-x">
          <table className="pink-table ph-runs">
            <thead><tr><th scope="col">Team</th>{gws.map((g) => <th scope="col" key={g}>GW{g}</th>)}</tr></thead>
            <tbody>
              {teams.map((t) => (
                <tr key={t.team_id}>
                  <th scope="row">{t.team_short_name}</th>
                  {gws.map((g) => {
                    const games = t.games.filter((f) => f.event === g);
                    return (
                      <td key={g}>
                        {games.length === 0 ? <Missing>no game</Missing> : games.map((f, i) => (
                          <span className="ph-runs__game" key={i}>
                            <span className="ph-runs__opp">{f.location === "H" ? (f.opponent ?? "?").toUpperCase() : (f.opponent ?? "?").toLowerCase()}</span>
                            <span className={`ph-runs__fdr ${f.difficulty ? TONE[f.difficulty] ?? "" : ""}`} aria-hidden="true" />
                            <span className="ph-runs__d">{f.difficulty ?? <Missing>unrated</Missing>}</span>
                          </span>
                        ))}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="ph-key" aria-hidden="true">
        <span>FPL difficulty</span>
        <span><i />1</span>
        <span><i className="pink-tone-20" />2 easy</span>
        <span><i className="pink-tone-40" />3</span>
        <span><i className="pink-tone-80" />4</span>
        <span><i className="pink-tone-solid" />5 hard</span>
      </div>
      <p className="pink-note">Ranked by average FPL difficulty over the five gameweeks. Capitals are home games, lower case away. <Link to="/fixtures">All fixtures</Link></p>
    </>
  );
}

function InForm({ values, failed }: { values: ReturnType<typeof useBestValuePlayers>["data"]; failed: boolean }) {
  const best = useMemo<(ValuePlayer & { pos: string })[]>(() => {
    if (!values) return [];
    return [
      ...values.goalkeepers.map((p) => ({ ...p, pos: "GKP" })),
      ...values.defenders.map((p) => ({ ...p, pos: "DEF" })),
      ...values.midfielders.map((p) => ({ ...p, pos: "MID" })),
      ...values.forwards.map((p) => ({ ...p, pos: "FWD" })),
    ].sort((a, b) => b.value_score - a.value_score).slice(0, 6);
  }, [values]);
  return (
    <>
      <SectionHead id="ph-val-h" small>In form for the price</SectionHead>
      {failed && <p className="ph-empty">These players couldn't be loaded.</p>}
      {!values && !failed && <p className="ph-empty">Loading…</p>}
      {values && best.length === 0 && <p className="ph-empty">Nobody has played enough minutes over the last three gameweeks yet.</p>}
      <ul className="ph-values">
        {best.map((p) => (
          <li key={p.athlete_id}>
            <p className="ph-values__name"><Link to={`/players/${p.athlete_id}`}>{p.web_name}</Link><span>{p.team_short_name ?? "club unknown"} · {p.pos}</span></p>
            <p className="ph-values__figs">£{p.now_cost_display}m · {p.points_last_3} pts in 3 GWs · form {p.form.toFixed(1)}</p>
          </li>
        ))}
      </ul>
      <p className="pink-note">
        Points per 90 minutes over the last three gameweeks{values ? ` (to GW${values.current_gameweek})` : ""}, for each £1m of price; at least 90 minutes played.{" "}
        <Link to="/stats">See every player in Stats Explorer</Link>
      </p>
    </>
  );
}

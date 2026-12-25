// A pretend browser for running the REAL Amplitude SDK from node_modules under
// `npm test`. The network is a recorder: everything the SDK tries to send is
// collected in `sent` and nothing goes anywhere. Each test file is its own
// process, so each gets a fresh SDK.
import { createRequire } from "node:module";
import { gunzipSync } from "node:zlib";

export const LANDING = "https://aerofpl.net/decision-lab?mode=decisions&manager_id=123456&q=salah";
export const REFERRER = "https://aerofpl.net/analyse?manager=987654";

// Everything the SDK tries to send is collected here instead of going anywhere.
export const sent: Array<Record<string, any>> = [];

export function goTo(address: string) {
  const url = new URL(address);
  (globalThis as any).location = { href: url.href, search: url.search, hostname: url.hostname, host: url.host, pathname: url.pathname, origin: url.origin, protocol: url.protocol, hash: "" };
}

export function pretendBrowser(referrer: string) {
  const g = globalThis as any;
  const listeners = () => undefined;
  sent.length = 0;
  goTo(LANDING);
  let cookies = "";
  g.document = {
    referrer, title: "Decision lab", readyState: "complete", visibilityState: "visible",
    get cookie() { return cookies; }, set cookie(v: string) { cookies = v.split(";")[0]; },
    addEventListener: listeners, removeEventListener: listeners, querySelectorAll: () => [], querySelector: () => null,
    getElementsByTagName: () => [], documentElement: {}, body: {},
  };
  // The page has no elements here, so the SDK's watchers have nothing to watch.
  const Watcher = class { observe() {} disconnect() {} takeRecords() { return []; } };
  g.MutationObserver = Watcher;
  g.PerformanceObserver ??= Watcher;
  g.ResizeObserver = Watcher;
  // Without this the SDK treats the browser as offline and holds everything back.
  Object.defineProperty(g.navigator, "onLine", { value: true, configurable: true });
  g.history = { pushState() {}, replaceState() {} };
  g.addEventListener = listeners;
  g.removeEventListener = listeners;
  g.self = g;
  g.window = g;
  g.fetch = async (_input: unknown, init?: { body?: unknown }) => {
    // Our own API is "down" here, so the SDK records each call as a failed request.
    if (String((_input as { url?: string })?.url ?? _input).includes("/api/")) return new Response("{}", { status: 503 });
    try {
      // Larger uploads are gzipped by the SDK, as they are in a real browser.
      const raw = init?.body;
      const text = typeof raw === "string" || raw == null ? String(raw ?? "{}") : gunzipSync(Buffer.from(raw as ArrayBuffer)).toString("utf8");
      const body = JSON.parse(text);
      if (Array.isArray(body.events)) sent.push(...body.events);
    } catch { /* not an event upload (remote config and the like) */ }
    return new Response(JSON.stringify({ code: 200 }), { status: 200, headers: { "content-type": "application/json" } });
  };
}

const require = createRequire(import.meta.url);

/** A fresh instance of the real SDK. */
export function realSdk() {
  return require("@amplitude/analytics-browser").createInstance();
}

export function assertNothingPrivateLeft(): string | null {
  const everything = JSON.stringify(sent);
  return ["123456", "987654", "salah", "haaland"].find((secret) => everything.includes(secret)) ?? null;
}

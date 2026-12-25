// The parts of analytics that need no browser and no SDK, so `npm test` can
// run them under Node. The SDK itself is loaded by analytics.ts.

export type EventProps = Record<string, unknown>;
export type CleanProps = Record<string, string | number | boolean>;

// Crawlers that run JavaScript (AhrefsBot, Googlebot, headless browsers) would
// otherwise show up in Amplitude as hundreds of one-page "users".
const BOT_UA = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|prerender|scanner|python|curl|wget/i;

export function isBot(userAgent: string | undefined, webdriver?: boolean): boolean {
  return Boolean(webdriver) || BOT_UA.test(userAgent ?? "");
}

// Privacy guard. Events carry counts, booleans and feature options only: never
// an FPL manager id, a team or league name, or what somebody typed. This is a
// safety net, not a substitute for care at the call site: a property is dropped
// when its name says it is about a manager, team or league, identifies someone
// or holds free text, or when its value is not a short plain value.
const BLOCKED_WORDS = new Set([
  "id", "ids", "email", "mail", "name", "names", "phone", "query", "search", "text", "code", "token", "url", "link",
  "manager", "entry", "team", "league",
]);
// Names that contain a blocked word but describe a count or a size are fine
// (`query_length`, `league_count`): a number of things identifies nobody.
const SAFE_ENDINGS = new Set(["length", "count", "size"]);
// Exact names that contain a blocked word but are known to be safe: the kind of
// JavaScript error ("TypeError"), which crashSafety.ts already restricts to letters.
const SAFE_KEYS = new Set(["error_name"]);
const MAX_TEXT = 80;

function words(key: string): string[] {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

// `value` matters for the count/size exemption: it only holds for a number, so
// `{ team_name_size: "Salah Bros" }` is still dropped.
export function isBlockedKey(key: string, value?: unknown): boolean {
  const parts = words(key);
  if (!parts.length) return true;
  if (SAFE_KEYS.has(key)) return false;
  if (SAFE_ENDINGS.has(parts[parts.length - 1]) && typeof value === "number") return false;
  return parts.some((part) => BLOCKED_WORDS.has(part));
}

export function scrubProps(props?: EventProps): CleanProps | undefined {
  if (!props) return undefined;
  const clean: CleanProps = {};
  for (const [key, value] of Object.entries(props)) {
    if (isBlockedKey(key, value)) continue;
    if (typeof value === "boolean") clean[key] = value;
    else if (typeof value === "number") { if (Number.isFinite(value)) clean[key] = value; }
    else if (typeof value === "string") { if (value.length <= MAX_TEXT && !value.includes("@")) clean[key] = value; }
  }
  return Object.keys(clean).length ? clean : undefined;
}

// Autocapture records the address of each page, and some addresses hold a
// manager id (`?manager_id=`, `?manager=`) or what was typed (`?q=`, `?search=`).
// Those values are blanked before the event leaves the browser; the page path
// and the other options in the address are kept.
//
// The SDK also records requests that fail (server errors), with the request
// address split in two: the path, and the query on its own with no leading
// "?". Our API puts the manager id, league id or sync code in the path
// (`/api/fpl/entry/123/`), so those path parts are blanked as well.
const PRIVATE_PARAMS = /((?:^|[?&])(?:manager_id|manager|entry|league|search|query|q|code)=)[^&#\s]*/gi;
const PRIVATE_PATH_IDS = /(\/(?:entry|planner|league|rate-my-team)\/)\d+/gi;
const PRIVATE_PATH_CODES = /(\/sync\/)[^/?#\s]+/gi;

export function scrubUrlText(text: string): string {
  return text.replace(PRIVATE_PARAMS, "$1removed").replace(PRIVATE_PATH_IDS, "$1removed").replace(PRIVATE_PATH_CODES, "$1removed");
}

/**
 * Blanks private address values in every text value of an event's properties,
 * however deeply nested. Changes `props` in place. Nesting matters: the SDK
 * stores the referring page as a USER property inside `$set` / `$setOnce`
 * (`referrer`, `initial_referrer`), and after a reload the referring page is
 * our own address.
 */
export function scrubUrlProps(props: unknown, depth = 0): void {
  if (!props || typeof props !== "object" || depth > 4) return;
  const bag = props as Record<string, unknown>;
  for (const [key, value] of Object.entries(bag)) {
    if (typeof value === "string") { if (value.includes("=") || value.includes("/")) bag[key] = scrubUrlText(value); }
    else scrubUrlProps(value, depth + 1);
  }
}

interface SdkEvent { event_properties?: unknown; user_properties?: unknown }

/**
 * The SDK plugin that applies `scrubUrlProps` to every event before it is sent.
 *
 * It is a "destination" plugin, not an "enrichment" one, and that matters. The
 * SDK's own enrichment plugins add addresses to events late (the referring
 * page, the previous page), and enrichment plugins run in the order they were
 * added, so an enrichment scrubber added early runs too soon and one added
 * late misses the first events. Destinations run after every enrichment. The
 * SDK hands each destination the same property objects, in the order the
 * destinations were added, so scrubbing in place here, added before the SDK's
 * own sender, cleans the event that sender then stores and uploads.
 */
export function privateUrlPlugin() {
  return {
    name: "aerofpl-private-url-values",
    type: "destination" as const,
    // Not async: the scrub must finish before the SDK's sender is called.
    execute<E extends SdkEvent>(event: E): Promise<{ event: E; code: number; message: string }> {
      scrubUrlProps(event.event_properties);
      scrubUrlProps(event.user_properties);
      return Promise.resolve({ event, code: 200, message: "Private address values removed" });
    },
  };
}

export const SDK_OPTIONS = { serverZone: "US", autocapture: true } as const;

/**
 * Starts the Amplitude SDK. The plugin is added first so it is registered
 * ahead of the SDK's own sender, whatever the timing of the SDK's start-up, and
 * so covers the first events too (the first page view, the session start, the
 * referrer). analyticsSdk.test.ts and analyticsSdkProfile.test.ts run the real
 * SDK and read what it uploads; if an SDK upgrade changes this, they fail.
 */
export function startSdk<R>(sdk: { add: (plugin: ReturnType<typeof privateUrlPlugin>) => unknown; init: (apiKey: string, options: typeof SDK_OPTIONS) => R }, apiKey: string): R {
  sdk.add(privateUrlPlugin());
  return sdk.init(apiKey, SDK_OPTIONS);
}

export type Send = (name: string, props: CleanProps | undefined, time: number) => void;

// Events fired before the SDK has loaded wait here, then go out in order with
// the time they happened. If analytics is switched off they are thrown away.
export function createEventQueue(limit = 100, now: () => number = Date.now) {
  let send: Send | null = null;
  let off = false;
  let waiting: Array<[string, CleanProps | undefined, number]> = [];
  // Analytics must never break the page: a throw from the SDK stops here.
  const safely = (sender: Send, name: string, props: CleanProps | undefined, time: number) => {
    try { sender(name, props, time); } catch { /* the event is lost, the page carries on */ }
  };
  return {
    track(name: string, props?: EventProps) {
      if (off) return;
      const clean = scrubProps(props);
      if (send) safely(send, name, clean, now());
      else if (waiting.length < limit) waiting.push([name, clean, now()]);
    },
    attach(sender: Send) {
      if (off) return;
      send = sender;
      for (const [name, props, time] of waiting) safely(sender, name, props, time);
      waiting = [];
    },
    disable() {
      off = true;
      send = null;
      waiting = [];
    },
    pending: () => waiting.length,
  };
}

// One event per burst: typing "salah" is one search, not five. The last call's
// properties win. Passing `null` cancels the waiting event (the box was
// emptied). `key` keeps two sources of the same event (two search boxes on one
// page) from cancelling each other.
export function createDebouncer(fire: (name: string, props?: EventProps) => void, waitMs = 800) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  return (name: string, props: EventProps | null, key: string = name) => {
    const existing = timers.get(key);
    if (existing) clearTimeout(existing);
    timers.delete(key);
    if (props === null) return;
    timers.set(key, setTimeout(() => { timers.delete(key); fire(name, props); }, waitMs));
  };
}

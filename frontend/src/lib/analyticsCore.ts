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
const MAX_TEXT = 40;

function words(key: string): string[] {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

// `value` matters for the count/size exemption: it only holds for a number, so
// `{ team_name_size: "Salah Bros" }` is still dropped.
export function isBlockedKey(key: string, value?: unknown): boolean {
  const parts = words(key);
  if (!parts.length) return true;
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
// manager id (`?manager_id=`, `?manager=`) or what was typed (`?search=`).
// Those values are blanked before the event leaves the browser; the page path
// and the other options in the address are kept.
const PRIVATE_PARAMS = /([?&](?:manager_id|manager|entry|league|search|code)=)[^&#\s]*/gi;

export function scrubUrlText(text: string): string {
  return text.replace(PRIVATE_PARAMS, "$1removed");
}

/** Blanks private address values in every text property of an autocaptured event. Changes `props` in place. */
export function scrubUrlProps(props: Record<string, unknown> | undefined): void {
  if (!props) return;
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === "string" && value.includes("=")) props[key] = scrubUrlText(value);
  }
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

// The rules behind the page error boundary, kept free of React and the
// browser so they can be tested: what counts as a failed page download, when
// one automatic reload is allowed, and what a crash report may contain.

// After a deploy the old page's code files no longer exist, so opening a page
// that loads on demand fails. Browsers word that failure differently.
const CHUNK_PATTERNS = [
  /failed to fetch dynamically imported module/i,  // Chrome, Edge
  /error loading dynamically imported module/i,    // Firefox
  /importing a module script failed/i,              // Safari
  /unable to preload css/i,                         // Vite's stylesheet preload
  /loading (css )?chunk [\w-]+ failed/i,
];

export function isChunkLoadError(error: unknown): boolean {
  const e = error as { name?: unknown; message?: unknown } | null;
  if (!e || typeof e !== "object") return false;
  if (e.name === "ChunkLoadError") return true;
  return typeof e.message === "string" && CHUNK_PATTERNS.some((p) => p.test(e.message as string));
}

export const RELOAD_KEY = "aerofpl_chunk_reload_at";
// A second failure inside this window means reloading did not help, so the
// page asks instead of reloading again. That is what stops a reload loop.
export const RELOAD_WINDOW_MS = 10 * 60 * 1000;

type ReloadStore = Pick<Storage, "getItem" | "setItem">;

/**
 * True at most once per window: the caller may reload the page now. False when
 * a reload was already tried, or when the attempt can't be recorded (storage
 * blocked), because an unrecorded reload could loop forever.
 */
export function claimAutoReload(store: ReloadStore | null, now: number): boolean {
  if (!store) return false;
  try {
    const last = Number(store.getItem(RELOAD_KEY));
    if (last > 0 && now - last < RELOAD_WINDOW_MS) return false;
    store.setItem(RELOAD_KEY, String(now));
    return store.getItem(RELOAD_KEY) === String(now);
  } catch {
    return false;
  }
}

/**
 * What a crash report carries: which kind of page, and the error's type.
 * Never the message, the stack, the query string or any id from the address
 * (a manager id in a message or URL would identify a person).
 */
export function crashProperties(error: unknown, pathname: string): { path: string; error_name: string; chunk_load: boolean } {
  const path = pathname.split(/[?#]/)[0].split("/").map((part) => (/\d/.test(part) ? ":id" : part)).join("/").slice(0, 80) || "/";
  const raw = (error as { name?: unknown } | null)?.name;
  const error_name = typeof raw === "string" && /^[A-Za-z]{1,40}$/.test(raw) ? raw : "UnknownError";
  return { path, error_name, chunk_load: isChunkLoadError(error) };
}

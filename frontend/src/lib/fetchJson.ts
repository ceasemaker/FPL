// One way to load JSON from the API so a failure reads as a failure: a 502
// HTML page, a dropped connection and a 404 each get a plain sentence instead
// of "Unexpected token '<'", and the caller can tell them apart.

export type FetchFailure = "offline" | "network" | "not-found" | "rejected" | "server" | "bad-response";

export class FetchError extends Error {
  kind: FetchFailure;
  status: number | null;
  constructor(kind: FetchFailure, message: string, status: number | null = null) {
    super(message);
    this.name = "FetchError";
    this.kind = kind;
    this.status = status;
  }
}

export interface FetchJsonOptions {
  /** What is being loaded, to start the sentence: "Fixtures", "This club". */
  what?: string;
  /** Shown for a 404 instead of the general message. */
  notFound?: string;
  /** Replaceable in tests. */
  fetchImpl?: typeof fetch;
  isOnline?: () => boolean;
}

const browserOnline = () => typeof navigator === "undefined" || navigator.onLine !== false;

export const isAbort = (e: unknown): boolean => (e as { name?: string } | null)?.name === "AbortError";

/** True when asking again could help: not for a 404 or a request the server rejected. */
export const canRetry = (e: unknown): boolean => !(e instanceof FetchError) || (e.kind !== "not-found" && e.kind !== "rejected");

/** The sentence to show for anything a load can throw. */
export function errorMessage(e: unknown, what = "This"): string {
  return e instanceof FetchError ? e.message : `${what} couldn't be loaded just now. Try again in a minute.`;
}

export async function fetchJson<T>(url: string, init?: RequestInit, options: FetchJsonOptions = {}): Promise<T> {
  const what = options.what ?? "This";
  const online = options.isOnline ?? browserOnline;
  let response: Response;
  try {
    response = await (options.fetchImpl ?? fetch)(url, init);
  } catch (e) {
    if (isAbort(e)) throw e;
    if (!online()) throw new FetchError("offline", "You appear to be offline. Check your connection and try again.");
    throw new FetchError("network", "We couldn't reach AeroFPL. Check your connection and try again.");
  }

  // Read as text first: a proxy's HTML error page must not reach JSON.parse unguarded.
  let body: unknown;
  let parsed = false;
  try {
    const text = await response.text();
    body = JSON.parse(text);
    parsed = true;
  } catch (e) {
    if (isAbort(e)) throw e;
  }

  if (response.ok) {
    if (!parsed) throw new FetchError("bad-response", `${what} came back in a form we couldn't read. Try again in a minute.`, response.status);
    return body as T;
  }
  if (response.status === 404) {
    // The API's 404 text can name files and scripts, so only the caller's wording is shown.
    throw new FetchError("not-found", options.notFound ?? `${what} couldn't be found.`, 404);
  }
  // A timeout (408) or rate limit (429) is temporary: treated like a server failure, so it can be retried.
  if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) {
    // The API's own 4xx messages are written for people ("manager_id must be numeric.").
    throw new FetchError("rejected", serverSentence(body) ?? `${what} couldn't be loaded.`, response.status);
  }
  // These bodies can carry raw exception text, so they are never shown.
  throw new FetchError("server", `${what} couldn't be loaded just now. Try again in a minute.`, response.status);
}

function serverSentence(body: unknown): string | null {
  const text = (body as { error?: unknown } | null)?.error;
  return typeof text === "string" && text.trim() ? text : null;
}

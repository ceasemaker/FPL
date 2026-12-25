/**
 * The message to show for a failed API call. The API explains itself in an
 * `error` field ("FPL is busy right now, try again shortly."), so that wins;
 * the fallback covers a body that isn't JSON (a proxy's HTML error page).
 */
export async function apiErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body: unknown = await response.json();
    const message = (body as { error?: unknown } | null)?.error;
    return typeof message === "string" && message.trim() ? message : fallback;
  } catch {
    return fallback;
  }
}

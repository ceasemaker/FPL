// Pure search and address-bar logic for the Players page, so it can be tested
// with `node --test` and reused by the Compare picker.

export interface SearchablePlayer {
  first_name: string;
  second_name: string;
  web_name: string;
  team: string | null;
}

// Letters that Unicode does not split into "plain letter + accent".
const SPECIAL: Record<string, string> = { ø: "o", æ: "ae", œ: "oe", ß: "ss", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i" };

/** Lower case, accents removed: "Ødegaard" and "odegaard" compare equal. */
export function foldText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[øæœßłđðþı]/g, (c) => SPECIAL[c] ?? c);
}

/**
 * True when every word of the query appears in the player's first name, last
 * name, shirt name or club. An empty query matches everyone. This finds
 * everything the old server search found (one phrase inside one name field)
 * plus full names, clubs and names typed without accents.
 */
export function matchesPlayerSearch(player: SearchablePlayer, query: string): boolean {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = foldText(`${player.first_name} ${player.second_name} ${player.web_name} ${player.team ?? ""}`);
  return words.every((word) => haystack.includes(word));
}

/** The search text in the address: `?q=`, or the older `?search=` links. */
export function readSearchParam(params: URLSearchParams): string {
  return params.get("q") ?? params.get("search") ?? "";
}

/** A copy of the address parameters with the search text set, every other filter kept. */
export function withSearchParam(params: URLSearchParams, text: string): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete("search");
  if (text.trim()) next.set("q", text); else next.delete("q");
  return next;
}

/** How many cards or rows to draw at first, and how many more each time. */
export const PAGE_SIZE = 60;

export function nextVisibleCount(current: number, total: number): number {
  return Math.min(total, current + PAGE_SIZE);
}

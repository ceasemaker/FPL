// Small pieces shared by the Pink /teams table and club page.
import type { SortDir } from "./leagueTable";

// FPL difficulty as a halftone step (Design.md: Tone 20 for 2, 40 for 3,
// 80 for 4, solid for 5). The number is always printed beside it.
export const TONE: Record<number, string> = { 2: "pink-tone-20", 3: "pink-tone-40", 4: "pink-tone-80", 5: "pink-tone-solid" };

export function DifficultyKey() {
  return (
    <p className="tm-key" aria-hidden="true">
      <span>FPL difficulty</span>
      <span><i className="pink-tone-20" />2 easy</span>
      <span><i className="pink-tone-40" />3</span>
      <span><i className="pink-tone-80" />4</span>
      <span><i className="pink-tone-solid" />5 hard</span>
      <span>Capitals: home. Lower case: away.</span>
    </p>
  );
}

// The sort mark on a column head: a small drawn triangle, or a faint pair
// when the column isn't the sort. The th carries aria-sort, so this is hidden.
export function SortArrow({ dir }: { dir: SortDir | null }) {
  return (
    <svg className="tm-arrow" width="9" height="12" viewBox="0 0 9 12" aria-hidden="true" focusable="false">
      {dir !== "descending" && <path d="M4.5 0 9 5H0z" opacity={dir ? 1 : 0.35} />}
      {dir !== "ascending" && <path d="M4.5 12 0 7h9z" opacity={dir ? 1 : 0.35} />}
    </svg>
  );
}

export const RESULT = { W: "Won", D: "Drew", L: "Lost" } as const;

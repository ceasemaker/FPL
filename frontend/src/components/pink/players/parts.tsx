// Small pieces the Pink Players views share: the phone breakpoint, the next
// three fixtures for every club, the halftone fixture cell, sortable column
// heads, and the price-change bar. Styles in PinkPlayers.css.
import { useEffect, useState, type ReactNode } from "react";
import { Missing, RankedBar } from "../Pink";
import { direction, type PriceChange } from "../../../hooks/usePriceChanges";
import { likelyProgress, pct } from "../../priceChange/priceModel";

// Phones get compact rows instead of wide tables (Design.md, Layout: Phone).
export const PHONE = "(max-width: 760px)";

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

// ---------------------------------------------------------------- fixtures

export interface TickerFixture { event: number; opponent: string | null; location: "H" | "A"; difficulty: number | null }
interface TickerTeam { team_id: number; fixtures: TickerFixture[] }
interface Ticker { start_gameweek: number; end_gameweek: number; teams: TickerTeam[] }
export interface NextFixtures { gameweeks: number[]; byTeam: Map<number, TickerFixture[]> }

// Every club's fixtures over the next three gameweeks (the same window as the
// players' average difficulty), from FPL's own difficulty ratings.
export function useNextFixtures(): { data: NextFixtures | null; failed: boolean } {
  const [state, setState] = useState<{ data: NextFixtures | null; failed: boolean }>({ data: null, failed: false });
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/fixtures/ticker/?horizon=3", { signal: controller.signal, headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((t: Ticker) => {
        const gameweeks: number[] = [];
        for (let gw = t.start_gameweek; gw <= t.end_gameweek; gw += 1) gameweeks.push(gw);
        setState({ data: { gameweeks, byTeam: new Map(t.teams.map((team) => [team.team_id, team.fixtures])) }, failed: false });
      })
      .catch((e) => { if (e.name !== "AbortError") setState({ data: null, failed: true }); });
    return () => controller.abort();
  }, []);
  return state;
}

// One gameweek's cell: the opponent (capitals at home, lower case away), a
// halftone strip for the difficulty and the number itself. A blank gameweek
// says so; a double prints both.
export function FixtureCell({ fixtures, gw }: { fixtures: TickerFixture[]; gw: number }) {
  if (!fixtures.length) return <span className="ppl-fx ppl-fx--blank"><Missing>blank</Missing><span className="sr-only">: no game in gameweek {gw}</span></span>;
  return (
    <span className="ppl-fx">
      {fixtures.map((f, i) => (
        <span key={i} className="ppl-fx__one">
          <span className="ppl-fx__opp" aria-hidden="true">{f.location === "H" ? f.opponent ?? "?" : (f.opponent ?? "?").toLowerCase()}</span>
          <span className="ppl-fdr" data-d={f.difficulty ?? ""} aria-hidden="true" />
          <span className="ppl-fx__d" aria-hidden="true">{f.difficulty ?? "–"}</span>
          <span className="sr-only">Gameweek {gw}: {f.opponent ?? "opponent not known"} {f.location === "H" ? "at home" : "away"}, difficulty {f.difficulty ?? "not known"}</span>
        </span>
      ))}
    </span>
  );
}

export function FixtureRun({ teamId, next, failed }: { teamId: number | null; next: NextFixtures | null; failed: boolean }) {
  if (failed) return <Missing>fixtures not loaded</Missing>;
  if (!next) return <span className="ppl-fx-run ppl-fx-run--loading" aria-hidden="true" />;
  const all = teamId == null ? [] : next.byTeam.get(teamId) ?? [];
  return (
    <span className="ppl-fx-run">
      {next.gameweeks.map((gw) => <FixtureCell key={gw} gw={gw} fixtures={all.filter((f) => f.event === gw)} />)}
    </span>
  );
}

export function DifficultyKey({ children }: { children?: ReactNode }) {
  return (
    <p className="ppl-key" aria-hidden="true">
      <span>FPL difficulty</span>
      <span><i className="pink-tone-20" />2 easy</span>
      <span><i className="pink-tone-40" />3</span>
      <span><i className="pink-tone-80" />4</span>
      <span><i className="pink-tone-solid" />5 hard</span>
      {children}
    </p>
  );
}

// ---------------------------------------------------------------- sorting

// A column head you can sort by: a real button inside the <th>, with aria-sort
// on the head saying which way it is sorted now.
export function SortHead({ label, active, dir, onSort, className, children }: {
  label: string;
  active: boolean;
  dir: "asc" | "desc";
  onSort: () => void;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <th scope="col" className={className} aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className="ppl-sort" onClick={onSort}>
        <span>{label}</span>
        <SortMark state={active ? dir : null} />
      </button>
      {children}
    </th>
  );
}

// Drawn, not a glyph: two small triangles, the active one filled.
function SortMark({ state }: { state: "asc" | "desc" | null }) {
  return (
    <svg className="ppl-sort__mark" width="8" height="12" viewBox="0 0 8 12" aria-hidden="true" focusable="false">
      <path d="M4 0 8 5H0z" fill={state === "asc" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1" />
      <path d="M4 12 8 7H0z" fill={state === "desc" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

// ---------------------------------------------------------------- prices

// FPL's own estimate of how close a player is to a price change. Shown only
// where FPL rates a rise or a fall likely, the same rule as the classic
// tables' badge; otherwise it says so in words.
export function PriceMove({ change, loaded }: { change: PriceChange | null | undefined; loaded: boolean }) {
  if (!loaded) return <span className="ppl-move ppl-move--loading" aria-hidden="true" />;
  if (!change || change.progress === null) return <Missing>no estimate</Missing>;
  const progress = likelyProgress(change);
  if (progress === 0) return <span className="ppl-move ppl-move--none">not likely</span>;
  const dir = direction(change);
  const share = Math.abs(progress);
  return (
    <span className="ppl-move">
      <RankedBar
        kind="estimate"
        value={share}
        max={100}
        display={pct(progress)}
        label={`${Math.round(share)}% of the way to a ${dir === "rise" ? "rise" : "fall"}, by FPL's estimate`}
      />
    </span>
  );
}

// ---------------------------------------------------------------- segmented

// A row of square buttons, one pressed (position, filters inside views).
export function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <div className="ppl-seg" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  );
}

export const money = (tenths: number) => `£${(tenths / 10).toFixed(1)}m`;

import { useMemo, useState } from "react";
import { usePlayers } from "../../hooks/usePlayers";
import { matchesPlayerSearch } from "../players/playerSearch";
import { MAX_COMPARE_PLAYERS } from "./compareModel";

const POSITION: Record<number, string> = { 1: "GK", 2: "DEF", 3: "MID", 4: "FWD" };
const RESULTS_SHOWN = 8;

/**
 * The start of a comparison: search the player list, pick two to four, go.
 * Shown on /compare when the address names fewer than two players.
 */
export function ComparePicker({ initialIds, onCompare }: { initialIds: number[]; onCompare: (ids: number[]) => void }) {
  const { data, isLoading, error } = usePlayers();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<number[]>(() => initialIds.slice(0, MAX_COMPARE_PLAYERS));

  const players = data?.players ?? [];
  const matches = useMemo(() => players.filter((p) => matchesPlayerSearch(p, query)), [players, query]);
  const full = picked.length >= MAX_COMPARE_PLAYERS;
  const toggle = (id: number) =>
    setPicked((now) => (now.includes(id) ? now.filter((x) => x !== id) : now.length >= MAX_COMPARE_PLAYERS ? now : [...now, id]));

  return (
    <section className="aero-card compare-block compare-picker" aria-label="Pick players to compare">
      <div className="compare-picker-chosen" aria-live="polite">
        {picked.length === 0 ? (
          <span className="aero-empty">No players picked yet.</span>
        ) : (
          picked.map((id) => {
            const name = players.find((p) => p.id === id)?.web_name ?? `Player ${id}`;
            return (
              <button key={id} type="button" className="compare-picker-chip" onClick={() => toggle(id)} aria-label={`Remove ${name}`}>
                {name} <b aria-hidden="true">×</b>
              </button>
            );
          })
        )}
        <button type="button" className="aero-button primary" disabled={picked.length < 2} onClick={() => onCompare(picked)}>
          {picked.length < 2 ? `Pick ${2 - picked.length} more` : `Compare ${picked.length} players`}
        </button>
      </div>

      {error && !data ? (
        <>
          <p className="aero-error" role="alert">We couldn't load the player list just now. Check your connection and try again.</p>
          <button type="button" className="aero-button" onClick={() => window.location.reload()}>Try again</button>
        </>
      ) : !data ? (
        <p className="aero-loading" role="status">{isLoading ? "Loading players…" : ""}</p>
      ) : (
        <>
          <input
            type="search"
            className="compare-picker-search"
            placeholder="Search by name or club code, for example Saka or ARS"
            aria-label="Search players to compare"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <p className="aero-empty">
            {matches.length === 0
              ? `No players match "${query.trim()}".`
              : query.trim()
                ? `${matches.length} match${matches.length === 1 ? "" : "es"}${matches.length > RESULTS_SHOWN ? `, showing the first ${RESULTS_SHOWN}` : ""}.`
                : "Highest scorers so far. Search to find anyone else."}
            {full && ` That's the most we can show side by side (${MAX_COMPARE_PLAYERS}).`}
          </p>
          <ul className="compare-picker-results">
            {matches.slice(0, RESULTS_SHOWN).map((p) => {
              const on = picked.includes(p.id);
              return (
                <li key={p.id}>
                  <button type="button" aria-pressed={on} disabled={!on && full} onClick={() => toggle(p.id)}>
                    <b>{p.web_name}</b>
                    <span>{[p.team, POSITION[p.element_type], `£${(p.now_cost / 10).toFixed(1)}m`, `${p.total_points} pts`].filter(Boolean).join(" · ")}</span>
                    <i aria-hidden="true">{on ? "Added" : "Add"}</i>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

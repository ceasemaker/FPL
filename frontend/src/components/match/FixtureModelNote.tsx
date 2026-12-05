import { pct, type ModelRecord } from "./fixtureRuns";

// Where clean sheets and projected goals come from, with the model's record.
// Shared by the classic Fixture planner and The Pink's Fixture runs.
export function ModelNote({ record, className = "fx-model" }: { record: ModelRecord; className?: string }) {
  const c = record.cleanSheets;
  return (
    <details className={className}>
      <summary>Where clean sheets and projected goals come from</summary>
      <p>
        The AeroFPL fixture model rates every club's attack and defence from recent league matches (expected goals, with a little of actual goals), weighted towards recent games, then projects each fixture. Tested match by match on {record.matches.toLocaleString()} matches in {record.seasons.join(", ")}, using only games played before each kick-off, it beat the league average and a season-to-date table for both clean sheets
        (Brier score {c.vsLeagueAverage.model.toFixed(3)} against {c.vsLeagueAverage.rule.toFixed(3)} and {c.vsSeasonTable.rule.toFixed(3)}; lower is better) and goals.
      </p>
      <table>
        <thead><tr><th scope="col">Clean-sheet chance it gave</th><th scope="col">On average</th><th scope="col">How often it happened</th><th scope="col">Sides</th></tr></thead>
        <tbody>{record.calibration.map((b) => <tr key={b.band}><td>{b.band}</td><td>{pct(b.predicted)}</td><td>{pct(b.actual)}</td><td>{b.n}</td></tr>)}</tbody>
      </table>
      <p>Its highest chances run a little optimistic, so treat anything above about 45% as a strong rather than exact call. Goals for the projected-goals view use the same model.</p>
    </details>
  );
}

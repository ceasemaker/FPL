import { Link, useSearchParams } from "react-router-dom";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { usePriceChanges } from "../hooks/usePriceChanges";
import {
  BASES, HORIZONS, band, bandLabels, bestWorstRuns, cellText, cheapestFor, effectiveBasis, gameweeksOf, measureName, rotationBasis, rotationPairs,
  runFormat, runUnit, sortRows, teamTotal, totalLabel, useFixtureMatrix, type Basis, type FixtureMatrix, type Position, type TeamRow,
} from "../components/match/fixtureRuns";
import { ModelNote } from "../components/match/FixtureModelNote";
import { isPink } from "../edition";
import "./FixturesPage.css";
import "./MatchesPage.css";

// Fixture planner (/fixtures): every club's run of league fixtures, three ways.
// Ticker: difficulty, clean-sheet chance and projected goals per fixture, over
// 3–10 gameweeks anywhere in the season. Runs: each club's best and worst
// stretch. Rotation: pairs of clubs whose fixtures cover each other. Clean
// sheets and goals come from the AeroFPL fixture model, shown with its record.
// The scoring lives in components/match/fixtureRuns.ts, shared with The Pink.

type View = "ticker" | "runs" | "rotation";

// The Pink preview (src/edition.ts) shows fixture runs as a view inside its
// Matches area; the classic planner below is untouched. Loaded on demand so
// classic visitors never download it.
const PinkMatches = lazy(() => import("../components/pink/matches/PinkMatches").then((m) => ({ default: m.PinkMatches })));

export function FixturesPage() {
  return isPink ? <Suspense fallback={null}><PinkMatches forceView="runs" /></Suspense> : <ClassicFixtures />;
}

function ClassicFixtures() {
  const [params, setParams] = useSearchParams();
  const view = (params.get("view") ?? "ticker") as View;
  const basis = (params.get("basis") ?? "cs") as Basis;
  const horizon = Number(params.get("weeks") ?? 6);
  const startParam = params.get("from");
  const [sort, setSort] = useState<"best" | "worst" | "az" | number>("best");
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [partner, setPartner] = useState<number | null>(null);
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v == null) next.delete(k); else next.set(k, v); }
    setParams(next, { replace: true });
  };

  useEffect(() => { document.title = "Fixture planner · AeroFPL"; }, []);
  // The rest of the season loads for runs and rotation.
  const { data, season, error } = useFixtureMatrix(horizon, startParam, view !== "ticker");

  const modelOn = !!data?.model.available;
  const basisNow: Basis = effectiveBasis(basis, modelOn);
  const gameweeks = gameweeksOf(data);

  const rows = useMemo(() => (data ? sortRows(data, basisNow, sort, hidden, partner) : []), [data, sort, basisNow, hidden, partner, gameweeks.join()]);

  const total = (t: TeamRow) => { const v = teamTotal(t, basisNow); return v == null ? "–" : v.toFixed(1); };
  const start = data?.start_gameweek ?? 0;
  const first = data ? data.current_gameweek + 1 : 0;

  return (
    <main className="aero-page fx-page ms-page">
      <header className="ms-head">
        <div>
          <h1>Fixture planner</h1>
          <p>Every club's league fixtures: clean-sheet chances, projected goals and difficulty, the best and worst runs, and rotation pairs.</p>
        </div>
        <nav className="ms-switch" aria-label="Matches views"><Link to="/matches">Calendar</Link><span aria-current="page">Fixture planner</span></nav>
      </header>

      <div className="ms-tools">
        <div className="ms-seg" role="group" aria-label="View">
          {([["ticker", "Ticker"], ["runs", "Best & worst runs"], ["rotation", "Rotation pairs"]] as [View, string][]).map(([k, l]) =>
            <button key={k} type="button" aria-pressed={view === k} onClick={() => set({ view: k === "ticker" ? null : k })}>{l}</button>)}
        </div>
        <div className="ms-seg" role="group" aria-label="Measure">
          {BASES.filter(([k]) => modelOn || (k !== "cs" && k !== "goals")).map(([k, l]) =>
            <button key={k} type="button" aria-pressed={basisNow === k} onClick={() => set({ basis: k })}>{l}</button>)}
        </div>
      </div>

      {error && <div className="ms-error" role="alert">{error}</div>}
      {!data && !error && <div className="ms-skeleton" aria-busy="true" />}

      {data && view === "ticker" && (
        <>
          <div className="ms-tools fx-window">
            <div className="ms-range" role="group" aria-label="Gameweeks">
              <button type="button" disabled={start <= first} onClick={() => set({ from: String(Math.max(first, start - 1)) })} aria-label="One gameweek earlier"><Chevron dir="left" /></button>
              <button type="button" className="today" onClick={() => set({ from: null })}>Next gameweek</button>
              <button type="button" disabled={data.end_gameweek >= 38} onClick={() => set({ from: String(start + 1) })} aria-label="One gameweek later"><Chevron dir="right" /></button>
              <span>GW{data.start_gameweek}–GW{data.end_gameweek}</span>
            </div>
            <label className="fx-label">Show
              <select className="aero-select" value={horizon} onChange={(e) => set({ weeks: e.target.value })}>{HORIZONS.map((h) => <option key={h} value={h}>{h} gameweeks</option>)}</select>
            </label>
            <label className="fx-label">Order
              <select className="aero-select" value={partner != null ? `p${partner}` : String(sort)} onChange={(e) => {
                const v = e.target.value;
                if (v.startsWith("p")) { setPartner(Number(v.slice(1))); return; }
                setPartner(null); setSort(v === "best" || v === "worst" || v === "az" ? v : Number(v));
              }}>
                <option value="best">Best run first</option><option value="worst">Toughest run first</option><option value="az">Club A–Z</option>
                <optgroup label="Best rotation partner for…">{data.teams.slice().sort((a, b) => a.team_name.localeCompare(b.team_name)).map((t) => <option key={t.team_id} value={`p${t.team_id}`}>{t.team_name}</option>)}</optgroup>
              </select>
            </label>
            {hidden.size > 0 && <button type="button" className="fx-reset" onClick={() => setHidden(new Set())}>Show {hidden.size} hidden club{hidden.size === 1 ? "" : "s"}</button>}
          </div>
          {partner != null && <p className="fx-note">Rotation partners for {data.teams.find((t) => t.team_id === partner)?.team_name}: ranked by the better of the two clubs each gameweek, added up.</p>}

          <section className="fx-grid-wrap" aria-label="Fixture ticker">
            <table className="fx-grid">
              <thead>
                <tr>
                  <th scope="col" className="club">Club</th>
                  {gameweeks.map((g) => <th key={g} scope="col"><button type="button" className={sort === g ? "on" : ""} onClick={() => { setPartner(null); setSort(sort === g ? "best" : g); }} title={`Order by GW${g}`}>GW{g}</button></th>)}
                  <th scope="col" className="tot">{totalLabel(basisNow)}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={t.team_id} className={partner === t.team_id ? "anchor" : ""}>
                    <th scope="row" className="club">
                      <b>{t.team_short_name}</b><span>{t.team_name}</span>
                      <button type="button" className="fx-hide" aria-label={`Hide ${t.team_name}`} onClick={() => setHidden(new Set([...hidden, t.team_id]))}>×</button>
                    </th>
                    {gameweeks.map((g) => {
                      const fx = t.fixtures.filter((f) => f.event === g);
                      return (
                        <td key={g}>
                          {fx.length === 0 && <span className="fx-cell blank">Blank</span>}
                          {fx.map((f, i) => (
                            <Link key={i} to={f.fixture_id ? `/matches/fixture/${f.fixture_id}` : "#"} className={`fx-cell b-${band(f, basisNow)}${fx.length > 1 ? " dbl" : ""}`}
                              title={`${t.team_short_name} ${f.location === "H" ? "v" : "at"} ${f.opponent}: FDR ${f.difficulty ?? "–"}${f.clean_sheet != null ? `, clean sheet ${Math.round(f.clean_sheet * 100)}%, projected ${f.goals_for?.toFixed(2)}–${f.goals_against?.toFixed(2)}` : ""}${f.win_probability != null ? `, ${Math.round(f.win_probability * 100)}% win` : ""}`}>
                              <strong>{f.location === "H" ? f.opponent : f.opponent?.toLowerCase()}</strong>
                              <small>{cellText(f, basisNow)}</small>
                            </Link>
                          ))}
                        </td>
                      );
                    })}
                    <td className="tot">{total(t)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <Legend basis={basisNow} />
          {modelOn && data.model.record && <ModelNote record={data.model.record} />}
          {basisNow === "odds" && <p className="fx-note">{data.market.priced_fixture_count}/{data.market.total_fixture_count} fixtures priced ({data.market.type}). Odds are collected for the next few days only; unpriced fixtures show FPL's difficulty.</p>}
        </>
      )}

      {view === "runs" && (season ? <Runs data={season} basis={basisNow} /> : <div className="ms-skeleton" aria-busy="true" />)}
      {view === "rotation" && (season ? <Rotation data={season} basis={basisNow} /> : <div className="ms-skeleton" aria-busy="true" />)}
    </main>
  );
}

function Legend({ basis }: { basis: Basis }) {
  return (
    <div className="fx-legend">
      <span>{measureName(basis)}:</span>
      {bandLabels(basis).map((l, i) => <span key={l}><i className={`fx-swatch b-${i + 1}`} />{l}</span>)}
      <span>Capitals: home · lower case: away</span>
    </div>
  );
}

// Each club's best and worst stretch of N gameweeks in the rest of the season.
function Runs({ data, basis }: { data: FixtureMatrix; basis: Basis }) {
  const [length, setLength] = useState(4);
  const rows = bestWorstRuns(data, basis, length);
  const unit = runUnit(basis);
  const fmt = (v: number) => runFormat(basis, v);
  return (
    <>
      <div className="ms-tools fx-window">
        <label className="fx-label">Run length
          <select className="aero-select" value={length} onChange={(e) => setLength(Number(e.target.value))}>{[3, 4, 5, 6, 8].map((n) => <option key={n} value={n}>{n} gameweeks</option>)}</select>
        </label>
        <p className="fx-note">GW{data.start_gameweek}–GW{data.end_gameweek}. The best run is when to own a club; the worst is when to be out. Measured in expected {unit} over the run.</p>
      </div>
      <div className="mp-sheet fx-runs">
        <table>
          <thead><tr><th scope="col">Club</th><th scope="col">Next {length}</th><th scope="col">Best run</th><th scope="col">Worst run</th></tr></thead>
          <tbody>
            {rows.map(({ t, best, worst, next }) => (
              <tr key={t.team_id}>
                <th scope="row"><b>{t.team_short_name}</b> <span>{t.team_name}</span></th>
                <td>{fmt(next.score)}</td>
                <td className="good">GW{best.from}–{best.to}<small> {fmt(best.score)}{best.from === next.from ? " · starts now" : ""}</small></td>
                <td className="bad">GW{worst.from}–{worst.to}<small> {fmt(worst.score)}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// Pairs of clubs whose fixtures cover each other, with the cheapest players
// who give you each half of the pair.
function Rotation({ data, basis }: { data: FixtureMatrix; basis: Basis }) {
  const [position, setPosition] = useState<Position>("GKP");
  const [weeks, setWeeks] = useState(6);
  const [without, setWithout] = useState<number | null>(null);
  const prices = usePriceChanges();
  const useBasis = rotationBasis(basis, position);
  const { pairs, gws } = rotationPairs(data, useBasis, weeks, without);
  const cheapest = (team: string) => cheapestFor(prices?.players ?? [], team, position);
  return (
    <>
      <div className="ms-tools fx-window">
        <div className="ms-seg" role="group" aria-label="Position">
          {(["GKP", "DEF", "MID", "FWD"] as const).map((p) => <button key={p} type="button" aria-pressed={position === p} onClick={() => setPosition(p)}>{p === "GKP" ? "Goalkeepers" : p === "DEF" ? "Defenders" : p === "MID" ? "Midfielders" : "Forwards"}</button>)}
        </div>
        <label className="fx-label">Over
          <select className="aero-select" value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>{[4, 6, 8, 10].map((n) => <option key={n} value={n}>{n} gameweeks</option>)}</select>
        </label>
        <label className="fx-label">Leave out
          <select className="aero-select" value={without ?? ""} onChange={(e) => setWithout(e.target.value ? Number(e.target.value) : null)}>
            <option value="">No club</option>
            {data.teams.slice().sort((a, b) => a.team_name.localeCompare(b.team_name)).map((t) => <option key={t.team_id} value={t.team_id}>{t.team_name}</option>)}
          </select>
        </label>
        <p className="fx-note">Each pair scores the better of the two clubs every gameweek (by {useBasis === "cs" ? "clean-sheet chance" : useBasis === "goals" ? "projected goals" : useBasis === "odds" ? "win chance" : "FPL difficulty"}), added up over GW{gws[0]}–GW{gws[gws.length - 1]}. "Play" says which club to start each week.</p>
      </div>
      <div className="mp-sheet fx-runs">
        <table>
          <thead><tr><th scope="col">#</th><th scope="col">Pair</th><th scope="col">Score</th><th scope="col">Play</th><th scope="col">Cheapest options</th></tr></thead>
          <tbody>
            {pairs.slice(0, 12).map((p, i) => (
              <tr key={`${p.a.team_id}-${p.b.team_id}`}>
                <td>{i + 1}</td>
                <th scope="row"><b>{p.a.team_short_name}</b> + <b>{p.b.team_short_name}</b></th>
                <td>{p.score.toFixed(1)}</td>
                <td className="play">{p.picks}</td>
                <td className="cheap"><span>{cheapest(p.a.team_short_name) || "–"}</span><span>{cheapest(p.b.team_short_name) || "–"}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d={dir === "left" ? "M12.5 4.5 7 10l5.5 5.5" : "M7.5 4.5 13 10l-5.5 5.5"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

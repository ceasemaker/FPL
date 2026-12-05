// "Fixture runs", the view inside The Pink's Matches area that replaces the
// classic Fixture planner. Same three ways in (the ticker, each club's best
// and worst run, rotation pairs) and the same scoring
// (components/match/fixtureRuns.ts), printed as a halftone difficulty table:
// the number is always printed and a key line says what the tones mean.
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { usePriceChanges } from "../../../hooks/usePriceChanges";
import {
  BASES, HORIZONS, band, bandLabels, bestWorstRuns, cheapestFor, effectiveBasis, gameweeksOf, measureName, rotationBasis, rotationPairs,
  runFormat, runUnit, sortRows, teamTotal, totalLabel, useFixtureMatrix, type Basis, type Fixture, type FixtureMatrix, type Position, type RunSort,
} from "../../match/fixtureRuns";
import { ModelNote } from "../../match/FixtureModelNote";
import { Missing, ProvTag, SectionHead } from "../Pink";
import { Chevron, setParam } from "./pinkMatchBits";

type Show = "ticker" | "best" | "pairs";
const SHOWS: [Show, string][] = [["ticker", "Gameweek by gameweek"], ["best", "Best and worst runs"], ["pairs", "Rotation pairs"]];

// The printed figure for one fixture. Missing figures are words, never 0.
function figure(f: Fixture, basis: Basis): string {
  if (basis === "cs") return f.clean_sheet == null ? "not rated" : `${Math.round(f.clean_sheet * 100)}%`;
  if (basis === "goals") return f.goals_for == null ? "not rated" : f.goals_for.toFixed(1);
  if (basis === "odds") return f.win_probability == null ? (f.difficulty == null ? "not rated" : `FDR ${f.difficulty}`) : `${Math.round(f.win_probability * 100)}% win`;
  return f.difficulty == null ? "not rated" : String(f.difficulty);
}

// Who stands behind each measure, said in words on its heading.
function Provenance({ basis }: { basis: Basis }) {
  if (basis === "fdr") return <ProvTag kind="official" />;
  if (basis === "odds") return <ProvTag kind="scope">Bookmakers' odds</ProvTag>;
  return <ProvTag kind="estimate">Estimate</ProvTag>;
}

export function PinkFixtureRuns() {
  const [params, setParams] = useSearchParams();
  const set = setParam(params, setParams);
  const showRaw = params.get("show");
  const show: Show = showRaw === "best" || showRaw === "pairs" ? showRaw : "ticker";
  const basis = (params.get("basis") ?? "cs") as Basis;
  const horizon = Number(params.get("weeks") ?? 6);
  const { data, season, error } = useFixtureMatrix(horizon, params.get("gw"), show !== "ticker");
  const modelOn = !!data?.model.available;
  const basisNow = effectiveBasis(basis, modelOn);

  return (
    <>
      <p className="pmx-standfirst">Every club's league fixtures, gameweek by gameweek: who has the kind run, who has the hard one, and which two clubs cover each other.</p>
      <div className="pmx-tools">
        <div className="pmx-seg" role="group" aria-label="Show">
          {SHOWS.map(([k, l]) => <button key={k} type="button" aria-pressed={show === k} onClick={() => set({ show: k === "ticker" ? null : k })}>{l}</button>)}
        </div>
        <div className="pmx-seg" role="group" aria-label="Measure">
          {BASES.filter(([k]) => modelOn || (k !== "cs" && k !== "goals")).map(([k, l]) =>
            <button key={k} type="button" aria-pressed={basisNow === k} onClick={() => set({ basis: k })}>{l}</button>)}
        </div>
      </div>
      {data && !modelOn && <p className="pink-note pmx-flush">Clean-sheet chances and projected goals come from our fixture model, which isn't available right now, so runs are measured by FPL difficulty.</p>}

      {error && <p className="pmx-error" role="alert">{error} Try again in a minute.</p>}
      {!data && !error && <p className="pmx-wait" aria-busy="true">Setting the fixture table…</p>}

      {data && show === "ticker" && <Ticker data={data} basis={basisNow} horizon={horizon} set={set} />}
      {data && show === "best" && (season ? <Runs data={season} basis={basisNow} /> : <p className="pmx-wait" aria-busy="true">Loading the rest of the season…</p>)}
      {data && show === "pairs" && (season ? <Pairs data={season} basis={basisNow} /> : <p className="pmx-wait" aria-busy="true">Loading the rest of the season…</p>)}
    </>
  );
}

function Ticker({ data, basis, horizon, set }: { data: FixtureMatrix; basis: Basis; horizon: number; set: (p: Record<string, string | null>) => void }) {
  const [sort, setSort] = useState<RunSort>("best");
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [partner, setPartner] = useState<number | null>(null);
  const gameweeks = gameweeksOf(data);
  const rows = useMemo(() => sortRows(data, basis, sort, hidden, partner), [data, sort, basis, hidden, partner]);
  const start = data.start_gameweek, first = data.current_gameweek + 1;
  const anchor = partner != null ? data.teams.find((t) => t.team_id === partner) : null;

  return (
    <section className="pmx-band" aria-labelledby="pmx-runs-h">
      <SectionHead id="pmx-runs-h" tag={<Provenance basis={basis} />}>{measureName(basis)}, gameweeks {data.start_gameweek} to {data.end_gameweek}</SectionHead>
      <div className="pmx-tools pmx-tools--sub">
        <div className="pmx-range" role="group" aria-label="Gameweeks">
          <button type="button" className="pmx-btn" disabled={start <= first} onClick={() => set({ gw: String(Math.max(first, start - 1)) })} aria-label="One gameweek earlier"><Chevron dir="left" /></button>
          <button type="button" className="pmx-btn" onClick={() => set({ gw: null })}>Next gameweek</button>
          <button type="button" className="pmx-btn" disabled={data.end_gameweek >= 38} onClick={() => set({ gw: String(start + 1) })} aria-label="One gameweek later"><Chevron dir="right" /></button>
        </div>
        <label className="pmx-select">Show
          <select value={horizon} onChange={(e) => set({ weeks: e.target.value })}>{HORIZONS.map((h) => <option key={h} value={h}>{h} gameweeks</option>)}</select>
        </label>
        <label className="pmx-select">Order
          <select value={partner != null ? `p${partner}` : String(sort)} onChange={(e) => {
            const v = e.target.value;
            if (v.startsWith("p")) { setPartner(Number(v.slice(1))); return; }
            setPartner(null); setSort(v === "best" || v === "worst" || v === "az" ? v : Number(v));
          }}>
            <option value="best">Best run first</option><option value="worst">Toughest run first</option><option value="az">Club A–Z</option>
            <optgroup label="Best rotation partner for…">{data.teams.slice().sort((a, b) => a.team_name.localeCompare(b.team_name)).map((t) => <option key={t.team_id} value={`p${t.team_id}`}>{t.team_name}</option>)}</optgroup>
          </select>
        </label>
        {hidden.size > 0 && <button type="button" className="pmx-btn" onClick={() => setHidden(new Set())}>Show {hidden.size} hidden club{hidden.size === 1 ? "" : "s"}</button>}
      </div>
      {anchor && <p className="pink-note pmx-flush">Rotation partners for {anchor.team_name}: ranked by the better of the two clubs each gameweek, added up.</p>}

      <div className="pmx-scroll" role="region" aria-label="Fixture runs table" tabIndex={0}>
        <table className="pink-table pmx-runs">
          <thead>
            <tr>
              <th scope="col">Club</th>
              {gameweeks.map((g) => (
                <th key={g} scope="col" aria-sort={sort === g ? "descending" : "none"}>
                  <button type="button" className={sort === g ? "is-on" : ""} onClick={() => { setPartner(null); setSort(sort === g ? "best" : g); }}>GW{g}</button>
                </th>
              ))}
              <th scope="col">{totalLabel(basis)}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const total = teamTotal(t, basis);
              return (
                <tr key={t.team_id} className={partner === t.team_id ? "is-anchor" : undefined}>
                  <th scope="row">
                    <span className="pmx-runs__club"><b>{t.team_short_name}</b><span>{t.team_name}</span></span>
                    <button type="button" className="pmx-hide" aria-label={`Hide ${t.team_name}`} onClick={() => setHidden(new Set([...hidden, t.team_id]))}>Hide</button>
                  </th>
                  {gameweeks.map((g) => {
                    const fx = t.fixtures.filter((f) => f.event === g);
                    return (
                      <td key={g}>
                        {fx.length === 0 && <Missing>Blank</Missing>}
                        {fx.map((f, i) => (
                          <Link key={i} to={f.fixture_id ? `/matches/fixture/${f.fixture_id}` : "#"} className="pmx-fx"
                            aria-label={`${t.team_name} ${f.location === "H" ? "at home to" : "away at"} ${f.opponent ?? "opponent not set"}: ${figure(f, basis)}${basis !== "fdr" && f.difficulty != null ? `, FPL difficulty ${f.difficulty}` : ""}`}>
                            <span className="pmx-fx__opp">{f.location === "H" ? f.opponent : f.opponent?.toLowerCase()}</span>
                            <span className={`pmx-fx__strip pmx-t${band(f, basis)}`} aria-hidden="true" />
                            <span className="pmx-fx__n">{figure(f, basis)}</span>
                          </Link>
                        ))}
                      </td>
                    );
                  })}
                  <td className="pmx-runs__total">{total == null ? <Missing>not rated</Missing> : total.toFixed(1)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="pmx-key pmx-key--line">
        <span>{measureName(basis)}:</span>
        {bandLabels(basis).map((l, i) => <span key={l}><i className={`pmx-swatch pmx-t${i + 1}`} aria-hidden="true" />{l}</span>)}
        <span>Capitals: home · lower case: away · Blank: no game that gameweek</span>
      </p>
      {basis === "odds" && <p className="pink-note">{data.market.priced_fixture_count} of {data.market.total_fixture_count} fixtures priced ({data.market.type}). Odds are collected for the next few days only; unpriced fixtures show FPL's difficulty.</p>}
      {(basis === "cs" || basis === "goals") && data.model.record && <ModelNote record={data.model.record} className="pmx-model" />}
      <p className="pink-note">{basis === "fdr" ? "FPL difficulty is FPL's own rating of each fixture, 1 easiest to 5 hardest. The total is the average over the window." : basis === "odds" ? "Win chances come from bookmakers' prices with their margin taken off." : "Our fixture model's estimate for each fixture; its record is in the note above."} Choose a gameweek to order by it; hide clubs you're not interested in.</p>
    </section>
  );
}

// Each club's best and worst stretch in the rest of the season.
function Runs({ data, basis }: { data: FixtureMatrix; basis: Basis }) {
  const [length, setLength] = useState(4);
  const rows = bestWorstRuns(data, basis, length);
  const fmt = (v: number) => runFormat(basis, v);
  return (
    <section className="pmx-band" aria-labelledby="pmx-best-h">
      <SectionHead id="pmx-best-h" tag={<Provenance basis={basis} />}>Best and worst runs, gameweeks {data.start_gameweek} to {data.end_gameweek}</SectionHead>
      <div className="pmx-tools pmx-tools--sub">
        <label className="pmx-select">Run length
          <select value={length} onChange={(e) => setLength(Number(e.target.value))}>{[3, 4, 5, 6, 8].map((n) => <option key={n} value={n}>{n} gameweeks</option>)}</select>
        </label>
      </div>
      <div className="pmx-scroll" role="region" aria-label="Best and worst runs" tabIndex={0}>
        <table className="pink-table pmx-plain">
          <thead><tr><th scope="col">Club</th><th scope="col">Next {length}</th><th scope="col">Best run</th><th scope="col">Worst run</th></tr></thead>
          <tbody>
            {rows.map(({ t, best, worst, next }) => (
              <tr key={t.team_id}>
                <th scope="row"><span className="pmx-runs__club"><b>{t.team_short_name}</b><span>{t.team_name}</span></span></th>
                <td>{fmt(next.score)}</td>
                <td><b>GW{best.from}–{best.to}</b> {fmt(best.score)}{best.from === next.from ? <span className="pmx-now"> starts now</span> : ""}</td>
                <td>GW{worst.from}–{worst.to} {fmt(worst.score)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="pink-note">The best run is when to own a club; the worst is when to be out. Measured in expected {runUnit(basis)} over the run, the higher the kinder.</p>
    </section>
  );
}

// Pairs of clubs whose fixtures cover each other, with the cheapest players
// who give you each half of the pair.
function Pairs({ data, basis }: { data: FixtureMatrix; basis: Basis }) {
  const [position, setPosition] = useState<Position>("GKP");
  const [weeks, setWeeks] = useState(6);
  const [without, setWithout] = useState<number | null>(null);
  const prices = usePriceChanges();
  const useBasis = rotationBasis(basis, position);
  const { pairs, gws } = rotationPairs(data, useBasis, weeks, without);
  const cheapest = (team: string) => cheapestFor(prices?.players ?? [], team, position);
  const by = useBasis === "cs" ? "clean-sheet chance" : useBasis === "goals" ? "projected goals" : useBasis === "odds" ? "win chance" : "FPL difficulty";
  return (
    <section className="pmx-band" aria-labelledby="pmx-pairs-h">
      <SectionHead id="pmx-pairs-h" tag={<Provenance basis={useBasis} />}>Rotation pairs, gameweeks {gws[0]} to {gws[gws.length - 1]}</SectionHead>
      <div className="pmx-tools pmx-tools--sub">
        <div className="pmx-seg" role="group" aria-label="Position">
          {(["GKP", "DEF", "MID", "FWD"] as const).map((p) => <button key={p} type="button" aria-pressed={position === p} onClick={() => setPosition(p)}>{p === "GKP" ? "Goalkeepers" : p === "DEF" ? "Defenders" : p === "MID" ? "Midfielders" : "Forwards"}</button>)}
        </div>
        <label className="pmx-select">Over
          <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>{[4, 6, 8, 10].map((n) => <option key={n} value={n}>{n} gameweeks</option>)}</select>
        </label>
        <label className="pmx-select">Leave out
          <select value={without ?? ""} onChange={(e) => setWithout(e.target.value ? Number(e.target.value) : null)}>
            <option value="">No club</option>
            {data.teams.slice().sort((a, b) => a.team_name.localeCompare(b.team_name)).map((t) => <option key={t.team_id} value={t.team_id}>{t.team_name}</option>)}
          </select>
        </label>
      </div>
      <div className="pmx-scroll" role="region" aria-label="Rotation pairs" tabIndex={0}>
        <table className="pink-table pmx-plain pmx-pairs">
          <thead><tr><th scope="col">Pair</th><th scope="col">Score</th><th scope="col">Start each week</th><th scope="col">Cheapest options</th></tr></thead>
          <tbody>
            {pairs.slice(0, 12).map((p) => (
              <tr key={`${p.a.team_id}-${p.b.team_id}`}>
                <th scope="row">{p.a.team_short_name} and {p.b.team_short_name}</th>
                <td>{p.score.toFixed(1)}</td>
                <td className="pmx-pairs__play">{p.picks}</td>
                <td className="pmx-pairs__cheap">
                  <span>{cheapest(p.a.team_short_name) || <Missing>none available</Missing>}</span>
                  <span>{cheapest(p.b.team_short_name) || <Missing>none available</Missing>}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="pink-note">Each pair scores the better of its two clubs every gameweek (by {by}), added up. "Start each week" says which club to play. Prices are FPL's current prices.</p>
    </section>
  );
}

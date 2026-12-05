import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { seasonLabel, useClubList } from "../../../pages/teamPageModel";
import { Missing } from "../Pink";
import { buildRows, FIRST_DIR, nextSort, sortRows, type Calendar, type FormGame, type GameweekSlot, type SortDir, type SortKey, type Ticker } from "./leagueTable";
import { DifficultyKey, SortArrow, TONE } from "./PinkTeamParts";
import "./PinkTeams.css";

// /teams in The Pink: the league table as a ruled table, read top to bottom.
// Position and club stay pinned while the rest scrolls sideways on phones.

const FORM_WINDOW_DAYS = 70;
const RESULT_WORD = { W: "won", D: "drew", L: "lost" } as const;

// A feed that fails or isn't there comes back as null, never as an empty
// (zero) answer.
function useFeed<T>(url: string | null): T | null | undefined {
  const [data, setData] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).then((d) => { if (alive) setData(d); }).catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [url]);
  return data;
}

export function PinkTeamsPage() {
  const clubs = useClubList();
  const ticker = useFeed<Ticker>("/api/fixtures/ticker/?horizon=5");
  const calendarUrl = useMemo(() => {
    const start = new Date(Date.now() - FORM_WINDOW_DAYS * 864e5).toISOString().slice(0, 10);
    return `/api/matches/calendar/?start=${start}&days=${FORM_WINDOW_DAYS + 1}`;
  }, []);
  const calendar = useFeed<Calendar>(calendarUrl);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "pos", dir: FIRST_DIR.pos });

  const ready = clubs && ticker !== undefined && calendar !== undefined;
  const rows = useMemo(() => (ready ? buildRows(clubs.clubs, ticker ?? null, calendar ?? null) : []), [ready, clubs, ticker, calendar]);
  const sorted = useMemo(() => sortRows(rows, sort.key, sort.dir), [rows, sort]);
  const gameweeks = ticker ? Array.from({ length: ticker.end_gameweek - ticker.start_gameweek + 1 }, (_, i) => ticker.start_gameweek + i) : [];
  const hasForm = !!calendar && rows.some((r) => r.form && r.form.length);
  const hasNext = gameweeks.length > 0 && rows.some((r) => r.next);
  const played = Math.max(0, ...rows.map((r) => r.p ?? 0));

  const head = (key: SortKey, label: string, title?: string, className = "") => (
    <th scope="col" className={className} aria-sort={sort.key === key ? sort.dir : undefined}>
      <button type="button" className="tm-sort" title={title} onClick={() => setSort((s) => nextSort(s, key))}>
        {label}<SortArrow dir={sort.key === key ? sort.dir : null} />
      </button>
    </th>
  );

  return (
    <main className="pink-sheet tm-page">
      <header className="tm-index-lead" data-pink-lead>
        <h1>Premier League table</h1>
        <p className="tm-standfirst">
          {clubs && clubs.season
            ? <>The {seasonLabel(clubs.season)} table{played ? ` after ${played} games` : ""}, with each club's last five league results and their next five gameweeks. Choose a club for its season in every competition.</>
            : "Every Premier League club, with their last five league results and their next five gameweeks. Choose a club for its season in every competition."}
        </p>
      </header>

      {!ready ? <p className="tm-status" aria-busy="true">Loading the table…</p> : rows.length === 0 ? (
        <p className="tm-status" role="alert">The table couldn't be loaded. Try again in a minute.</p>
      ) : (
        <section aria-labelledby="tm-table-h" className="tm-block">
          <h2 id="tm-table-h" className="sr-only">League table</h2>
          <div className="pink-scroll-x tm-scroll" tabIndex={0} role="region" aria-label="League table, scrolls sideways">
            <table className="pink-table tm-league">
              <thead>
                <tr>
                  {head("pos", "Pos", "League position", "tm-pin tm-pin--pos")}
                  {head("name", "Club", undefined, "tm-pin tm-pin--club")}
                  {head("p", "P", "Played")}
                  {head("w", "W", "Won")}
                  {head("d", "D", "Drawn")}
                  {head("l", "L", "Lost")}
                  {head("gd", "GD", "Goal difference")}
                  {head("pts", "Pts", "Points")}
                  {hasForm && head("form", "Form", "Points from the last five league games", "tm-form-h")}
                  {hasNext && gameweeks.map((gw, i) => <th key={gw} scope="col" className={`tm-gw${i === 0 ? " tm-gw--first" : ""}`}>GW{gw}</th>)}
                  {hasNext && head("next", "Run", "FPL difficulty averaged over the next five gameweeks; lower is easier")}
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => (
                  <tr key={r.id}>
                    <td className="tm-pin tm-pin--pos">{r.pos ?? <Missing>none</Missing>}</td>
                    <th scope="row" className="tm-pin tm-pin--club"><Link to={`/teams/${r.id}`} className="tm-club-link">{r.name}</Link></th>
                    {r.p == null ? <td colSpan={6}><Missing>No league games yet</Missing></td> : <>
                      <td>{r.p}</td><td>{r.w}</td><td>{r.d}</td><td>{r.l}</td>
                      <td>{(r.gd ?? 0) > 0 ? `+${r.gd}` : r.gd}</td>
                      <td className="tm-pts">{r.pts}</td>
                    </>}
                    {hasForm && <td className="tm-form-cell">{r.form && r.form.length ? <Form games={r.form} /> : <Missing>no recent games</Missing>}</td>}
                    {hasNext && (r.next
                      ? r.next.map((slot, i) => <td key={slot.gw} className={`tm-fx-cell${i === 0 ? " tm-fx-cell--first" : ""}`}><Slot slot={slot} /></td>)
                      : <td colSpan={gameweeks.length} className="tm-fx-cell tm-fx-cell--first"><Missing>no fixtures stored</Missing></td>)}
                    {hasNext && <td className="tm-run">{r.nextAvg != null ? r.nextAvg.toFixed(1) : <Missing>none</Missing>}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {hasNext && <DifficultyKey />}
          <p className="pink-note">
            Positions, points and form come from the stored league results; form is the last five league games, most recent on the right.
            {hasNext ? " Difficulty is FPL's own 1 to 5 rating for each fixture, and Run is its average over the five gameweeks (lower is easier)." : ""}
          </p>
          {!hasForm && <p className="pink-note"><Missing>Recent results couldn't be loaded, so the form column is left out.</Missing></p>}
          {!hasNext && <p className="pink-note"><Missing>Fixture difficulty couldn't be loaded, so the next five gameweeks are left out.</Missing></p>}
        </section>
      )}
    </main>
  );
}

function Form({ games }: { games: FormGame[] }) {
  const said = games.map((g) => `${RESULT_WORD[g.res]} ${g.gf}–${g.ga} ${g.home ? "at home to" : "away at"} ${g.opp}`).join("; ");
  return (
    <span className="tm-form" role="img" aria-label={`Last ${games.length}, oldest first: ${said}`}>
      {games.map((g) => (
        <b key={g.matchId} className={`tm-res tm-res--${g.res}`} title={`${g.home ? "v" : "at"} ${g.opp} ${g.gf}–${g.ga}`}>{g.res}</b>
      ))}
    </span>
  );
}

// One gameweek of a club's run: none (blank), one, or two fixtures.
function Slot({ slot }: { slot: GameweekSlot }) {
  if (!slot.games.length) return <span className="tm-fx tm-fx--blank">no game</span>;
  return (
    <>
      {slot.games.map((f) => {
        const opp = f.opponent ?? "?";
        return (
          <span key={f.fixture_id} className="tm-fx">
            <span className="tm-fx__opp">{f.location === "H" ? opp.toUpperCase() : opp.toLowerCase()}</span>
            <span className="sr-only">{f.location === "H" ? " at home" : " away"}, difficulty </span>
            {f.difficulty != null ? <>
              <span className={`tm-fdr ${TONE[f.difficulty] ?? ""}`} aria-hidden="true" />
              <span className="tm-fx__d">{f.difficulty}</span>
            </> : <span className="tm-fx__d"><Missing>not rated</Missing></span>}
          </span>
        );
      })}
    </>
  );
}

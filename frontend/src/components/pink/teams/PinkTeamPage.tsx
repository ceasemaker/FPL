import { useState } from "react";
import { Link } from "react-router-dom";
import {
  FOR_AGAINST, ordinal, seasonLabel, squadRows, SQUAD_COLS, summary, teamFigures, totals, useTeamPage,
  type SetPieces, type SquadRow, type TableRow, type TeamData, type TeamMatch,
} from "../../../pages/teamPageModel";
import { availability, SET_PIECE_LABEL } from "../../availability";
import { COMPETITIONS, compById } from "../../match/competitions";
import { Missing, ProvTag, SectionHead } from "../Pink";
import { PinkShotZones } from "./PinkShotZones";
import { RESULT, SortArrow } from "./PinkTeamParts";
import { PinkXgChart, XgKey } from "./PinkXgChart";
import "./PinkTeams.css";

// One club in The Pink (/teams/:id): the name as the lead, the season in
// every competition, the filters, game-by-game xG, per-game figures, shot
// zones, every game, the squad and the league table. Same payload and logic
// as the classic page (pages/teamPageModel.ts).

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const day = (k: string | null) => (k ? new Date(k).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "Date to be confirmed");

export function PinkTeamPage() {
  const t = useTeamPage();
  const { data, error, group, venue, lastN, set, groups, played, withStats } = t;

  if (error) {
    return (
      <main className="pink-sheet tm-page">
        <nav className="tm-crumbs" aria-label="Breadcrumb"><Link to="/teams">Teams</Link></nav>
        <p className="tm-status" role="alert">{error} <Link to="/teams">Back to Teams</Link></p>
      </main>
    );
  }
  if (!data) return <main className="pink-sheet tm-page" aria-busy="true"><p className="tm-status">Loading the club…</p></main>;

  const f = teamFigures(t, data);
  const { me, finished, upcoming, record } = f;
  const short = data.team.short;

  return (
    <main className="pink-sheet tm-page">
      <nav className="tm-crumbs" aria-label="Breadcrumb">
        <Link to="/teams">Teams</Link><span aria-hidden="true"> / </span><span>{data.team.name}</span>
      </nav>

      <header className="tm-lead" data-pink-lead>
        <h1>{data.team.name}</h1>
        <p className="tm-deck">
          {me ? <>
            <span>{ordinal(me.pos)} in the Premier League</span>
            <span>{me.pts} points from {me.p} games</span>
            <span>Won {me.w}, drawn {me.d}, lost {me.l}</span>
            <span>Goal difference {signed(me.gd)}</span>
          </> : <span>Premier League</span>}
        </p>
        <p className="tm-standfirst tm-lead__sf">{summary(data, me)}</p>
        <div className="tm-lead__foot">
          <LastFive games={finished.slice(-5)} />
          <label className="tm-season">
            <span>Season</span>
            <select value={data.season} onChange={(e) => set({ season: e.target.value, last: null })}>
              {data.seasons.map((s) => <option key={s} value={s}>{seasonLabel(s)}</option>)}
            </select>
          </label>
        </div>
        <section className="tm-lead__comps" aria-labelledby="tm-comps-h">
          <SectionHead id="tm-comps-h" small>{seasonLabel(data.season)} in every competition</SectionHead>
          <Competitions matches={finished} upcoming={data.matches.filter((m) => m.status === "upcoming").length} />
        </section>
      </header>

      <section className="tm-filters" aria-label="Which games count">
        <p className="tm-filters__lead">Count these games</p>
        <Segment label="Competition" options={groups} value={group} onPick={(k) => set({ comp: k === "all" ? null : k })} />
        <Segment label="Venue" options={[["all", "Home and away"], ["home", "Home"], ["away", "Away"]]} value={venue} onPick={(k) => set({ venue: k === "all" ? null : k })} />
        <Segment label="Games" options={[["0", "Whole season"], ["10", "Last 10"], ["5", "Last 5"]]} value={String(lastN)} onPick={(k) => set({ last: k === "0" ? null : k })} />
        <p className="tm-count" aria-live="polite">
          {played.length
            ? <>{played.length} {f.scope}game{played.length === 1 ? "" : "s"}: {record.W} won, {record.D} drawn, {record.L} lost, goals {f.goalsFor}–{f.goalsAgainst}{withStats.length < played.length ? `. Team stats for ${withStats.length} of them.` : "."}</>
            : "No games played yet for this choice."}
        </p>
      </section>

      {withStats.length > 0 && <>
        {f.withXg.length > 0 && (
          <section className="tm-block" aria-labelledby="tm-xg-h">
            <SectionHead id="tm-xg-h" tag={f.withXg.length < withStats.length ? <ProvTag kind="scope">Premier League only</ProvTag> : undefined}>Game by game</SectionHead>
            <PinkXgChart matches={f.withXg} team={data.team} />
            <XgKey team={short} />
            <p className="pink-note">
              Expected goals (xG) is the quality of the chances each side made. Choose a game to open it.
              {f.withXg.length < withStats.length ? " xG is only measured in Premier League matches, so cup and European games are left out." : ""}
            </p>
          </section>
        )}

        <hr className="pink-band" />
        <section className="tm-block" aria-labelledby="tm-per-h">
          <SectionHead id="tm-per-h">Per game, for and against</SectionHead>
          <ForAgainst per={f.per} avg={data.leagueAverages} team={short} />
          <p className="pink-note">Averages over these {withStats.length} game{withStats.length === 1 ? "" : "s"}. The bar splits each figure between {short} (solid) and their opponents (dotted). The league average is for one team in one Premier League game.</p>
        </section>

        <hr className="pink-band" />
        <section className="tm-block" aria-labelledby="tm-zones-h">
          <SectionHead id="tm-zones-h">Shot zones</SectionHead>
          <div className="tm-cols tm-cols--even">
            <section aria-labelledby="tm-zones-for">
              <SectionHead as="h3" id="tm-zones-for" small>{short} shots</SectionHead>
              <PinkShotZones label={`${data.team.name} shots`} side={{ name: short, stats: totals(withStats, "for"), goals: f.goalsScored, games: withStats.length }} />
            </section>
            <section aria-labelledby="tm-zones-ag">
              <SectionHead as="h3" id="tm-zones-ag" small>Shots faced</SectionHead>
              <PinkShotZones label={`Shots ${data.team.name} faced`} side={{ name: "Opponents", stats: totals(withStats, "against"), goals: f.goalsConceded, games: withStats.length }} />
            </section>
          </div>
        </section>
      </>}

      <hr className="pink-band" />
      <section className="tm-block" aria-labelledby="tm-games-h">
        <SectionHead id="tm-games-h">Fixtures and results</SectionHead>
        <MatchLog matches={[...played].reverse()} upcoming={upcoming} />
        <p className="pink-note">{seasonLabel(data.season)}, newest first, for the games chosen above{upcoming.length ? "; the next games are at the end" : ""}. Team stats are loaded for most matches; some older European ties have only the score.</p>
      </section>

      <hr className="pink-band" />
      <div className="tm-cols">
        <section aria-labelledby="tm-squad-h">
          <SectionHead id="tm-squad-h">Squad</SectionHead>
          <Squad rows={data.squad} />
        </section>
        <section aria-labelledby="tm-table-h">
          {data.setPieces && <SetPieceTakers sp={data.setPieces} />}
          <SectionHead id="tm-table-h" small>Premier League table</SectionHead>
          <MiniTable rows={data.table} team={data.team.id} season={data.season} />
          <p className="pink-note">Built from the stored league results. <Link to="/teams" className="tm-inline-link">The full table, with form and fixtures</Link></p>
        </section>
      </div>
    </main>
  );
}

// ---- Pieces

function LastFive({ games }: { games: TeamMatch[] }) {
  if (!games.length) return <p className="tm-last5"><span className="tm-last5__label">Last five</span><Missing>No games yet</Missing></p>;
  return (
    <div className="tm-last5">
      <span className="tm-last5__label" id="tm-last5-l">Last five, oldest first</span>
      <ol aria-labelledby="tm-last5-l">
        {games.map((m) => {
          const comp = compById(m.competitionId, m.competition);
          return (
            <li key={m.matchId}>
              <Link to={`/matches/${m.matchId}`} className={`tm-chip tm-chip--${m.res ?? "x"}`}
                aria-label={`${m.res ? RESULT[m.res] : "Played"} ${m.gf}–${m.ga} ${m.home ? "at home to" : "away at"} ${m.opp.name}, ${comp.name}`}>
                <b>{m.res ?? "–"}</b>
                <small>{m.home ? m.opp.short.toUpperCase() : m.opp.short.toLowerCase()}</small>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// The season, competition by competition, told apart by name.
function Competitions({ matches, upcoming }: { matches: TeamMatch[]; upcoming: number }) {
  const order = Object.keys(COMPETITIONS).map(Number);
  const groups = new Map<string, { id: number; name: string; ms: TeamMatch[] }>();
  for (const m of matches) {
    const comp = compById(m.competitionId, m.competition);
    const g = groups.get(comp.name) ?? { id: m.competitionId, name: comp.name, ms: [] };
    g.ms.push(m);
    groups.set(comp.name, g);
  }
  const rows = [...groups.values()].sort((a, b) => (order.indexOf(a.id) + 1 || 99) - (order.indexOf(b.id) + 1 || 99));
  if (!rows.length) return <p className="pink-note"><Missing>No games played yet this season.</Missing></p>;
  return (
    <>
      <table className="pink-table tm-comps">
        <thead><tr><th scope="col">Competition</th><th scope="col">P</th><th scope="col">W</th><th scope="col">D</th><th scope="col">L</th><th scope="col">Goals</th><th scope="col">xG</th></tr></thead>
        <tbody>
          {rows.map((g) => {
            const xg = g.ms.filter((m) => m.for?.expectedGoals != null && m.against?.expectedGoals != null);
            const xf = xg.reduce((s, m) => s + (m.for?.expectedGoals ?? 0), 0), xa = xg.reduce((s, m) => s + (m.against?.expectedGoals ?? 0), 0);
            return (
              <tr key={g.name}>
                <th scope="row">{g.name}</th>
                <td>{g.ms.length}</td>
                <td>{g.ms.filter((m) => m.res === "W").length}</td>
                <td>{g.ms.filter((m) => m.res === "D").length}</td>
                <td>{g.ms.filter((m) => m.res === "L").length}</td>
                <td>{g.ms.reduce((s, m) => s + (m.gf ?? 0), 0)}–{g.ms.reduce((s, m) => s + (m.ga ?? 0), 0)}</td>
                <td>{xg.length ? <>{xf.toFixed(1)}–{xa.toFixed(1)}{xg.length < g.ms.length && <small> in {xg.length}</small>}</> : <Missing>no xG</Missing>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="pink-note">Games played, for and against. xG is measured in the Premier League only.{upcoming ? ` ${upcoming} more game${upcoming === 1 ? "" : "s"} scheduled.` : ""}</p>
    </>
  );
}

function Segment({ label, options, value, onPick }: { label: string; options: [string, string][]; value: string; onPick: (k: string) => void }) {
  return (
    <div className="tm-seg" role="group" aria-label={label}>
      {options.map(([k, l]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onPick(k)}>{l}</button>)}
    </div>
  );
}

function ForAgainst({ per, avg, team }: { per: (s: "for" | "against", k: string) => number | null; avg: TeamData["leagueAverages"]; team: string }) {
  const rows = FOR_AGAINST.filter(([, k]) => per("for", k) != null && per("against", k) != null);
  return (
    <div className="pink-scroll-x">
      <table className="pink-table tm-fa">
        <thead><tr><th scope="col">Per game</th><th scope="col">{team}</th><th scope="col" className="tm-fa__split"><span className="sr-only">Share</span></th><th scope="col">Opponents</th><th scope="col">League average</th></tr></thead>
        <tbody>
          {rows.map(([label, k, dp = 0, suf = ""]) => {
            const h = per("for", k) as number, a = per("against", k) as number;
            const fmt = (x: number) => x.toFixed(dp) + suf;
            const share = h + a ? (h / (h + a)) * 100 : 50;
            return (
              <tr key={k}>
                <th scope="row">{label}</th>
                <td className="tm-fa__v">{fmt(h)}</td>
                <td className="tm-fa__split"><span className="tm-split" aria-hidden="true"><i className="pink-tone-solid" style={{ width: `${share}%` }} /><i className="pink-tone-40" /></span></td>
                <td className="tm-fa__v">{fmt(a)}</td>
                <td>{avg[k] != null ? fmt(avg[k] as number) : <Missing>none</Missing>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function MatchLog({ matches, upcoming }: { matches: TeamMatch[]; upcoming: TeamMatch[] }) {
  const row = (m: TeamMatch) => {
    const comp = compById(m.competitionId, m.competition);
    const done = m.status === "finished";
    return (
      <tr key={m.matchId}>
        <td>{day(m.kickoff)}</td>
        <td className="tm-log__comp">{comp.name}</td>
        <th scope="row"><Link to={`/matches/${m.matchId}`} className="tm-row-link">{m.home ? "v" : "at"} {m.opp.name}</Link></th>
        {done ? <>
          <td className="tm-log__res">{m.res ? RESULT[m.res] : "Played"} {m.gf}–{m.ga}{m.penalties ? <small> ({m.penalties[0]}–{m.penalties[1]} on penalties)</small> : null}</td>
          <td>{m.for?.expectedGoals != null ? `${m.for.expectedGoals.toFixed(1)}–${(m.against?.expectedGoals ?? 0).toFixed(1)}` : <Missing>no xG</Missing>}</td>
          <td>{m.for ? `${m.for.totalScoringAtt ?? 0}–${m.against?.totalScoringAtt ?? 0}` : <Missing>no stats</Missing>}</td>
          <td>{m.for?.possessionPercentage != null ? `${Math.round(m.for.possessionPercentage)}%` : <Missing>no stats</Missing>}</td>
          <td>{m.formation || <Missing>not known</Missing>}</td>
        </> : <>
          <td className="tm-log__res">{m.kickoff ? new Date(m.kickoff).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "Time to be confirmed"}</td>
          <td colSpan={4} className="tm-log__todo">To play</td>
        </>}
      </tr>
    );
  };
  return (
    <div className="pink-scroll-x">
      <table className="pink-table tm-log">
        <thead><tr><th scope="col">Date</th><th scope="col">Competition</th><th scope="col">Opponent</th><th scope="col">Result</th><th scope="col">xG</th><th scope="col">Shots</th><th scope="col">Possession</th><th scope="col">Shape</th></tr></thead>
        <tbody>
          {matches.length === 0 && <tr><td colSpan={8}><Missing>No games played yet for this choice.</Missing></td></tr>}
          {matches.map(row)}
          {upcoming.length > 0 && <tr className="tm-log__sep"><th scope="rowgroup" colSpan={8}>Coming up</th></tr>}
          {upcoming.map(row)}
        </tbody>
      </table>
    </div>
  );
}

function Squad({ rows }: { rows: SquadRow[] }) {
  const [sort, setSort] = useState<keyof SquadRow>("minutes");
  const shown = squadRows(rows, sort);
  return (
    <>
      <div className="pink-scroll-x">
        <table className="pink-table tm-squad">
          <thead>
            <tr>
              <th scope="col">Player</th>
              {SQUAD_COLS.map(([k, l]) => (
                <th key={k} scope="col" aria-sort={sort === k ? "descending" : undefined}>
                  <button type="button" className="tm-sort" onClick={() => setSort(k)}>{l}<SortArrow dir={sort === k ? "descending" : null} /></button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => {
              const flag = availability(p.status, p.chance);
              return (
                <tr key={p.optaId}>
                  <th scope="row">
                    {p.fplId ? <Link to={`/players/${p.fplId}`} className="tm-row-link">{p.short}</Link> : <span className="tm-row-name">{p.short}</span>}
                    <small className="tm-squad__pos">{p.position}</small>
                    {flag && <span className="pink-tag tm-squad__flag" title={p.news || undefined}>{flag.text}</span>}
                  </th>
                  <td>{p.apps}{p.apps ? <small> ({p.starts})</small> : null}</td>
                  <td>{p.minutes}</td>
                  <td>{p.goals}</td>
                  <td>{p.assists}</td>
                  <td>{p.fplPoints ?? <Missing>not in FPL</Missing>}</td>
                  <td>{p.price != null ? `£${p.price.toFixed(1)}m` : <Missing>no price</Missing>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="pink-note">Every competition. Apps (starts in brackets); minutes come from the lineups, and extra time counts. FPL points and price are this season's, from Official FPL. Flags are FPL's availability: a percentage is the chance of playing.</p>
    </>
  );
}

function MiniTable({ rows, team, season }: { rows: TableRow[]; team: string; season: number }) {
  return (
    <table className="pink-table tm-mini">
      <thead><tr><th scope="col">Pos</th><th scope="col">Club</th><th scope="col">P</th><th scope="col">GD</th><th scope="col">Pts</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.team} className={r.team === team ? "tm-mini__me" : undefined} aria-current={r.team === team ? "true" : undefined}>
            <td>{r.pos}</td>
            <th scope="row"><Link to={`/teams/${r.team}?season=${season}`} className="tm-row-link">{r.name}</Link></th>
            <td>{r.p}</td><td>{signed(r.gd)}</td><td className="tm-pts">{r.pts}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SetPieceTakers({ sp }: { sp: SetPieces }) {
  return (
    <div className="tm-sp">
      <SectionHead small>Set pieces</SectionHead>
      <dl>
        {(["penalties", "corners", "freeKicks"] as const).map((k) => (
          <div key={k}>
            <dt>{SET_PIECE_LABEL[k]}</dt>
            <dd>
              {sp[k].length === 0 ? <Missing>None yet</Missing> : sp[k].map((p, i) => (
                <span key={p.id}>{i > 0 && ", "}<Link to={`/players/${p.id}`} className={i === 0 ? "tm-sp__main" : undefined}>{p.name}</Link> {p.count}</span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <p className="pink-note">Who has taken them in this season's league games: penalties taken, corners taken, free kicks shot or crossed. Counts, not official orders.</p>
    </div>
  );
}

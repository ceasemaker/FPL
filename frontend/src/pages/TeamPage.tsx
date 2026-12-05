import { useState } from "react";
import { Link } from "react-router-dom";
import { compById } from "../components/match/competitions";
import { Crest } from "../components/match/icons";
import { ZonesPanel } from "../components/match/MatchSections";
import { availability, SET_PIECE_LABEL } from "../components/availability";
import { WatchStar } from "../components/WatchStar";
import { PinkTeamPage } from "../components/pink/teams/PinkTeamPage";
import { PinkTeamsPage } from "../components/pink/teams/PinkTeamsPage";
import { isPink } from "../edition";
import {
  FOR_AGAINST, ordinal, seasonLabel, squadRows, SQUAD_COLS, summary, teamFigures, totals, useClubList, useTeamPage,
  type SetPieces, type SquadRow, type Stats, type TableRow, type TeamMatch,
} from "./teamPageModel";
import "./MatchPage.css";
import "./TeamPage.css";

// The Team page (/teams/:teamId, Opta team id): one club's season in every
// competition. The filters choose which games count (competition, venue, the
// last few); every total, the shot zones and the game-by-game xG follow them.
// Data and logic live in teamPageModel.ts; The Pink preview prints the same
// data from components/pink/teams.

export function TeamPage() {
  return isPink ? <PinkTeamPage /> : <ClassicTeamPage />;
}

function ClassicTeamPage() {
  const t = useTeamPage();
  const { data, error, group, venue, lastN, set, groups, played, withStats } = t;

  if (error) return <main className="aero-page mp-page tp-page"><p className="mp-crumbs"><Link to="/teams">Teams</Link></p><p className="mp-error" role="alert">{error} <Link to="/teams">Back to Teams</Link></p></main>;
  if (!data) return <main className="aero-page mp-page tp-page" aria-busy="true"><div className="mp-skeleton" /><div className="mp-skeleton tall" /></main>;

  const { me, finished, upcoming, sum, per, withXg, goalsFor, goalsAgainst, record, scope } = teamFigures(t, data);

  return (
    <main className="aero-page mp-page tp-page">
      <nav className="mp-crumbs" aria-label="Breadcrumb">
        <Link to="/teams">Teams</Link><span aria-hidden="true">/</span><span>{data.team.name}</span>
      </nav>

      <header className="tp-head">
        <Crest className="tp-crest" team={data.team.id} />
        <div className="tp-title">
          <h1>{data.team.name}</h1>
          <p>{me ? <>{ordinal(me.pos)} in the Premier League · {me.pts} points from {me.p} games · {me.w}W {me.d}D {me.l}L · goal difference {me.gd > 0 ? `+${me.gd}` : me.gd}</> : "Premier League"}</p>
          <div className="tp-form" aria-label="Last five games">
            {finished.slice(-5).map((m) => (
              <Link key={m.matchId} to={`/matches/${m.matchId}`} className={`chip ${m.res}`} title={`${m.competition}: ${m.home ? "v" : "at"} ${m.opp.name} ${m.gf}–${m.ga}`}>
                {m.res}<small>{m.opp.short}</small>
              </Link>
            ))}
          </div>
        </div>
        <label className="tp-season">Season
          <select className="aero-select" value={data.season} onChange={(e) => set({ season: e.target.value, last: null })}>
            {data.seasons.map((s) => <option key={s} value={s}>{seasonLabel(s)}</option>)}
          </select>
        </label>
      </header>

      <p className="tp-summary">{summary(data, me)}</p>

      <div className="tp-filters">
        <div className="tp-seg" role="group" aria-label="Competition">
          {groups.map(([k, l]) => <button key={k} type="button" aria-pressed={group === k} onClick={() => set({ comp: k === "all" ? null : k })}>{l}</button>)}
        </div>
        <div className="tp-seg" role="group" aria-label="Venue">
          {[["all", "Home and away"], ["home", "Home"], ["away", "Away"]].map(([k, l]) => <button key={k} type="button" aria-pressed={venue === k} onClick={() => set({ venue: k === "all" ? null : k })}>{l}</button>)}
        </div>
        <div className="tp-seg" role="group" aria-label="Games">
          {[[0, "Whole season"], [10, "Last 10"], [5, "Last 5"]].map(([k, l]) => <button key={k} type="button" aria-pressed={lastN === k} onClick={() => set({ last: k ? String(k) : null })}>{l}</button>)}
        </div>
        <p className="tp-count">{played.length ? <>{played.length} {scope}game{played.length === 1 ? "" : "s"}: {record.W} won, {record.D} drawn, {record.L} lost, goals {goalsFor}–{goalsAgainst}{withStats.length < played.length ? ` · team stats for ${withStats.length}` : ""}</> : "No games played yet for this choice."}</p>
      </div>

      {withStats.length > 0 && (
        <>
          {withXg.length > 0 && <>
            <div className="mp-sec-title"><div><h2>Game by game</h2><p>Expected goals (xG) for {data.team.short} above the line, for the opponent below. Choose a game to open it.{withXg.length < withStats.length ? " xG is available for Premier League matches only, so cup and European games are left out." : ""}</p></div></div>
            <XgStrip matches={withXg} team={data.team.short} />
          </>}

          <div className="mp-sec-title"><div><h2>Per game, for and against</h2><p>Averages over these {withStats.length} games. The small figure is the Premier League average for one team in one game.</p></div></div>
          <div className="mp-full">
            <ForAgainst per={per} avg={data.leagueAverages} team={data.team.short} />
            <ZonesPanel label="Shot zones, for and against" sides={[
              { name: `${data.team.short} shots`, stats: totals(withStats, "for"), goals: withStats.reduce((s, m) => s + (m.for?.goals ?? m.gf ?? 0), 0),
                note: `${sum("for", "totalScoringAtt")} shots in ${withStats.length} games, ${sum("for", "ontargetScoringAtt")} on target` },
              { name: "Shots faced", stats: totals(withStats, "against"), goals: withStats.reduce((s, m) => s + (m.against?.goals ?? m.ga ?? 0), 0),
                note: `${sum("against", "totalScoringAtt")} shots faced, ${sum("against", "ontargetScoringAtt")} on target` },
            ]} />
          </div>
        </>
      )}

      <div className="mp-sec-title"><div><h2>Every game</h2><p>{seasonLabel(data.season)}, every competition{upcoming.length ? "; what's next is at the end" : ""}.</p></div></div>
      <MatchLog matches={[...played].reverse()} upcoming={upcoming} />

      {data.setPieces && <>
        <div className="mp-sec-title"><div><h2>Set pieces</h2><p>Who has taken them in this season's league games: penalties taken, corners taken, free kicks shot or crossed. Counts, not official orders.</p></div></div>
        <SetPieceTakers sp={data.setPieces} />
      </>}

      <div className="tp-two">
        <section>
          <div className="mp-sec-title"><div><h2>Squad</h2><p>Appearances, goals and assists in every competition{data.squad.some((p) => p.fplPoints != null) ? "; FPL points and price this season" : ""}.</p></div></div>
          <Squad rows={data.squad} />
        </section>
        <section>
          <div className="mp-sec-title"><div><h2>Premier League table</h2><p>Built from the stored results.</p></div></div>
          <MiniTable rows={data.table} team={data.team.id} season={data.season} />
        </section>
      </div>
      <p className="mp-foot">Team stats are loaded for most matches; some older European ties have only the score.</p>
    </main>
  );
}

function XgStrip({ matches, team }: { matches: TeamMatch[]; team: string }) {
  const max = Math.max(1.5, ...matches.map((m) => Math.max(m.for?.expectedGoals ?? 0, m.against?.expectedGoals ?? 0)));
  return (
    <section className="mp-sheet tp-xg" aria-label={`Expected goals for ${team} and against, game by game`}>
      <div className="tp-xg-bars">
        {matches.map((m) => {
          const f = m.for?.expectedGoals ?? 0, a = m.against?.expectedGoals ?? 0;
          const comp = compById(m.competitionId, m.competition);
          return (
            <Link key={m.matchId} to={`/matches/${m.matchId}`} className={`tp-xg-col r-${m.res}`}
              title={`${m.home ? "v" : "at"} ${m.opp.name} (${comp.name}) ${m.gf}–${m.ga} · xG ${f.toFixed(2)}–${a.toFixed(2)}`}>
              <span className="up"><em>{f.toFixed(1)}</em><i style={{ height: `${(f / max) * 100}%` }} /></span>
              <span className="dn"><i style={{ height: `${(a / max) * 100}%` }} /><em>{a.toFixed(1)}</em></span>
              <small>{m.opp.short}</small>
              <b>{m.res}</b>
            </Link>
          );
        })}
      </div>
      <div className="tp-xg-key"><span><i className="for" />{team} xG</span><span><i className="ag" />Opponent xG</span><span>Letter: result</span></div>
    </section>
  );
}

function ForAgainst({ per, avg, team }: { per: (s: "for" | "against", k: string) => number | null; avg: Stats; team: string }) {
  const rows = FOR_AGAINST;
  return (
    <section className="mp-sheet mp-compare" aria-label="Per game, for and against">
      <div className="mp-compare-head"><span>{team}</span><span>Opponents</span></div>
      {rows.map(([label, k, dp = 0, suf = ""]) => {
        const h = per("for", k), a = per("against", k);
        if (h == null || a == null) return null;
        const fmt = (x: number) => x.toFixed(dp) + suf;
        const total = h + a || 1;
        return (
          <div className="mp-crow" key={k}>
            <span className={`v${h < a ? " lo" : ""}`}>{fmt(h)}</span>
            <span className="l">{label}<span className="mp-split" aria-hidden="true"><i style={{ width: `${(h / total) * 100}%` }} /><i style={{ width: `${(a / total) * 100}%` }} /></span>{avg[k] != null && <small className="tp-avg">League average {fmt(avg[k] ?? 0)}</small>}</span>
            <span className={`v r${a < h ? " lo" : ""}`}>{fmt(a)}</span>
          </div>
        );
      })}
    </section>
  );
}

function MatchLog({ matches, upcoming }: { matches: TeamMatch[]; upcoming: TeamMatch[] }) {
  const date = (k: string | null) => (k ? new Date(k).toLocaleDateString([], { day: "numeric", month: "short" }) : "TBC");
  const row = (m: TeamMatch) => {
    const comp = compById(m.competitionId, m.competition);
    return (
      <tr key={m.matchId}>
        <td className="d">{date(m.kickoff)}</td>
        <td><span className={`tp-tag c-${comp.group}`}>{comp.tag}</span></td>
        <th scope="row"><Link to={`/matches/${m.matchId}`}><Crest team={m.opp.id} /><span>{m.home ? "v" : "at"} {m.opp.name}</span></Link></th>
        <td className={`res r-${m.res ?? "x"}`}>{m.status === "finished" ? <>{m.res} {m.gf}–{m.ga}{m.penalties ? <small> ({m.penalties[0]}–{m.penalties[1]} pens)</small> : null}</> : new Date(m.kickoff ?? "").toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>
        <td className="n">{m.for?.expectedGoals != null ? `${m.for.expectedGoals.toFixed(1)}–${(m.against?.expectedGoals ?? 0).toFixed(1)}` : ""}</td>
        <td className="n">{m.for ? `${m.for.totalScoringAtt ?? 0}–${m.against?.totalScoringAtt ?? 0}` : ""}</td>
        <td className="n">{m.for?.possessionPercentage != null ? `${Math.round(m.for.possessionPercentage)}%` : ""}</td>
        <td className="f">{m.formation}</td>
      </tr>
    );
  };
  return (
    <div className="mp-sheet tp-log">
      <table>
        <thead><tr><th scope="col">Date</th><th scope="col">Comp</th><th scope="col">Opponent</th><th scope="col">Result</th><th scope="col" className="n">xG</th><th scope="col" className="n">Shots</th><th scope="col" className="n">Poss.</th><th scope="col" className="f">Shape</th></tr></thead>
        <tbody>
          {matches.map(row)}
          {upcoming.length > 0 && <tr className="sep"><td colSpan={8}>Coming up</td></tr>}
          {upcoming.map(row)}
        </tbody>
      </table>
    </div>
  );
}

function Squad({ rows }: { rows: SquadRow[] }) {
  const [sort, setSort] = useState<keyof SquadRow>("minutes");
  const cols = SQUAD_COLS;
  const shown = squadRows(rows, sort);
  return (
    <div className="mp-sheet tp-squad">
      <table>
        <thead><tr><th scope="col">Player</th>{cols.map(([k, l]) => <th key={k} scope="col" className="n"><button type="button" aria-pressed={sort === k} onClick={() => setSort(k)}>{l}</button></th>)}</tr></thead>
        <tbody>
          {shown.map((p) => (
            <tr key={p.optaId} className={p.status && p.status !== "a" ? "out" : ""}>
              <th scope="row">{p.fplId && <WatchStar id={p.fplId} name={p.short} size={14} />}{p.fplId ? <Link to={`/players/${p.fplId}`}>{p.short}</Link> : <span>{p.short}</span>}<small>{p.position}</small>{(() => { const f = availability(p.status, p.chance); return f ? <span className={`av-chip ${f.tone}`} title={p.news || undefined}>{f.text}</span> : null; })()}</th>
              <td className="n">{p.apps}{p.apps ? <small> ({p.starts})</small> : ""}</td>
              <td className="n">{p.minutes}</td>
              <td className="n">{p.goals || ""}</td>
              <td className="n">{p.assists || ""}</td>
              <td className="n">{p.fplPoints ?? ""}</td>
              <td className="n">{p.price != null ? `£${p.price.toFixed(1)}m` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mp-note">Apps (starts). Minutes come from the lineups; extra time counts.</p>
    </div>
  );
}

function MiniTable({ rows, team, season }: { rows: TableRow[]; team: string; season: number }) {
  return (
    <div className="mp-sheet tp-table">
      <table>
        <thead><tr><th scope="col">#</th><th scope="col">Club</th><th scope="col" className="n">P</th><th scope="col" className="n">GD</th><th scope="col" className="n">Pts</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.team} className={r.team === team ? "me" : ""}>
              <td>{r.pos}</td>
              <th scope="row"><Link to={`/teams/${r.team}?season=${season}`}><Crest team={r.team} /><span>{r.name}</span></Link></th>
              <td className="n">{r.p}</td><td className="n">{r.gd > 0 ? `+${r.gd}` : r.gd}</td><td className="n b">{r.pts}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// /teams: the clubs, in league order.
export function TeamsPage() {
  return isPink ? <PinkTeamsPage /> : <ClassicTeamsPage />;
}

function ClassicTeamsPage() {
  const data = useClubList();
  return (
    <main className="aero-page mp-page tp-page">
      <header className="tp-index-head"><h1>Teams</h1><p>Every Premier League club: their season in every competition, the squad and the shot zones.</p></header>
      {!data ? <div className="mp-skeleton" aria-busy="true" /> : (
        <div className="tp-index">
          {data.clubs.map((c) => (
            <Link key={c.id} to={`/teams/${c.id}`} className="tp-club">
              <span className="pos">{c.pos ?? ""}</span>
              <Crest team={c.id} />
              <span className="nm">{c.name}</span>
              {c.p != null && <span className="rec">{c.pts} pts · {c.w}W {c.d}D {c.l}L</span>}
            </Link>
          ))}
        </div>
      )}
    </main>
  );
}

function SetPieceTakers({ sp }: { sp: SetPieces }) {
  return (
    <div className="mp-sheet tp-sp">
      {(["penalties", "corners", "freeKicks"] as const).map((k) => (
        <div key={k}>
          <span className="tp-sp-k">{SET_PIECE_LABEL[k]}</span>
          {sp[k].length === 0 ? <span className="tp-sp-none">None yet</span> : <>
            <Link className="tp-sp-main" to={`/players/${sp[k][0].id}`}>{sp[k][0].name}<b>{sp[k][0].count}</b></Link>
            {sp[k].slice(1).map((t) => <Link key={t.id} className="tp-sp-alt" to={`/players/${t.id}`}>{t.name} {t.count}</Link>)}
          </>}
        </div>
      ))}
    </div>
  );
}

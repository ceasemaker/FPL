import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { compById } from "../components/match/competitions";
import { addDays, DAYS, dayKey, GROUPS, mondayBefore, parseDay, useCalendar, useCalendarView, type CalMatch, type Cell, type Club, type Group } from "../components/match/calendarModel";
import { isPink } from "../edition";
import { Crest } from "../components/match/icons";
import { liveLabel } from "../components/match/matchModel";
import "./MatchesPage.css";

// Matches (/matches): every game the Premier League clubs play, in every
// competition, on one calendar. Rows are clubs, columns are days, so a
// Thursday in Europe before a Sunday kick-off reads at a glance; the list view
// is the same window grouped by day. The data and rules live in
// components/match/calendarModel.ts, shared with The Pink.

// The Pink preview (src/edition.ts) prints its own Matches area; the classic
// page below is untouched. Loaded on demand so classic visitors never
// download it.
const PinkMatches = lazy(() => import("../components/pink/matches/PinkMatches").then((m) => ({ default: m.PinkMatches })));

export function MatchesPage() {
  return isPink ? <Suspense fallback={null}><PinkMatches /></Suspense> : <ClassicMatches />;
}

function ClassicMatches() {
  const [params, setParams] = useSearchParams();
  const today = dayKey(new Date());
  const start = params.get("from") ?? mondayBefore(today);
  const view = (params.get("view") ?? (typeof window !== "undefined" && window.innerWidth < 720 ? "list" : "grid")) as "grid" | "list";
  const group = (params.get("comp") ?? "all") as Group;
  const club = params.get("club") ?? "";
  const [showPast, setShowPast] = useState(false);
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v == null || v === "") next.delete(k); else next.set(k, v); }
    setParams(next, { replace: true });
  };
  const { data, error } = useCalendar(start);

  useEffect(() => { document.title = "Matches · AeroFPL"; }, []);

  const { days, cells, clubs, list, takeaway, shown } = useCalendarView(data, { start, today, group, club, sort: params.get("sort"), showPast });
  const inView = (m: CalMatch) => { const k = dayKey(new Date(m.kickoff)); return k >= start && k < addDays(start, DAYS); };

  const rangeLabel = `${parseDay(start).toLocaleDateString([], { day: "numeric", month: "short" })} – ${parseDay(addDays(start, DAYS - 1)).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}`;

  return (
    <main className="aero-page ms-page">
      <header className="ms-head">
        <div>
          <h1>Matches</h1>
          <p>Every game the Premier League clubs play: the league, the domestic cups and Europe, on one calendar.</p>
        </div>
        <nav className="ms-switch" aria-label="Matches views">
          <span aria-current="page">Calendar</span>
          <Link to="/fixtures">Fixture planner</Link>
        </nav>
      </header>

      {takeaway && <p className="ms-takeaway">{takeaway}</p>}

      <div className="ms-tools">
        <div className="ms-range" role="group" aria-label="Dates">
          <button type="button" onClick={() => set({ from: addDays(start, -DAYS) })} aria-label="Three weeks earlier"><Chevron dir="left" /></button>
          <button type="button" className="today" onClick={() => set({ from: null })}>Today</button>
          <button type="button" onClick={() => set({ from: addDays(start, DAYS) })} aria-label="Three weeks later"><Chevron dir="right" /></button>
          <span>{rangeLabel}</span>
        </div>
        <div className="ms-seg" role="group" aria-label="Competitions">
          {GROUPS.map(([k, l]) => <button key={k} type="button" aria-pressed={group === k} onClick={() => set({ comp: k === "all" ? null : k })}>{l}</button>)}
        </div>
        <div className="ms-seg" role="group" aria-label="View">
          <button type="button" aria-pressed={view === "grid"} onClick={() => set({ view: "grid" })}>Grid</button>
          <button type="button" aria-pressed={view === "list"} onClick={() => set({ view: "list" })}>List</button>
        </div>
      </div>

      {error && <p className="ms-error" role="alert">{error}</p>}
      {!data && !error && <div className="ms-skeleton" aria-busy="true" />}

      {data && view === "grid" && !data.matches.some((m) => inView(m) && shown(m)) && (
        <p className="ms-empty-box">No games between {parseDay(start).toLocaleDateString([], { day: "numeric", month: "long" })} and {parseDay(addDays(start, DAYS - 1)).toLocaleDateString([], { day: "numeric", month: "long" })}{group !== "all" ? " in this competition" : ""}. Use the arrows to move through the season.</p>
      )}
      {data && view === "grid" && data.matches.some((m) => inView(m) && shown(m)) && (
        <>
          <div className="ms-legend">
            <span><i className="ms-dot rest" />Two or three days since the club's previous game</span>
            <span><b>H</b>/<b>A</b> home or away</span>
            <span>Percent: the bookmakers' chance of a win, where collected</span>
            <label>Order <select className="aero-select" value={params.get("sort") ?? "name"} onChange={(e) => set({ sort: e.target.value === "name" ? null : e.target.value })}>
              <option value="name">Club A–Z</option><option value="busy">Busiest first</option>
            </select></label>
          </div>
          <div className="ms-grid-wrap">
            <table className="ms-grid">
              <thead>
                <tr>
                  <th scope="col" className="club">Club</th>
                  {days.map((d) => {
                    const date = parseDay(d);
                    const first = d === start || date.getDate() === 1;
                    return (
                      <th scope="col" key={d} className={`${d === today ? "today" : ""}${date.getDay() % 6 === 0 ? " weekend" : ""}${date.getDay() === 1 ? " monday" : ""}`}>
                        <span className="m">{first ? date.toLocaleDateString([], { month: "short" }) : ""}</span>
                        <span className="w">{date.toLocaleDateString([], { weekday: "narrow" })}</span>
                        <span className="n">{date.getDate()}</span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {clubs.map((c) => (
                  <tr key={c.id}>
                    <th scope="row" className="club"><Link to={`/teams/${c.id}`}><Crest team={c.id} /><span>{c.short}</span></Link></th>
                    {days.map((d) => {
                      const cell = cells[c.id]?.[d];
                      const date = parseDay(d);
                      const cls = `${d === today ? "today" : ""}${date.getDay() % 6 === 0 ? " weekend" : ""}${date.getDay() === 1 ? " monday" : ""}`;
                      if (!cell || !shown(cell.match)) return <td key={d} className={cls} />;
                      return <td key={d} className={cls}><GridCell cell={cell} club={c} /></td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {data && view === "list" && (
        <>
          <div className="ms-legend">
            <label>Club <select className="aero-select" value={club} onChange={(e) => set({ club: e.target.value || null })}>
              <option value="">Every club</option>
              {data.clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
          </div>
          {!showPast && start <= today && (
            <button type="button" className="ms-past" onClick={() => setShowPast(true)}>Show results from {parseDay(start).toLocaleDateString([], { day: "numeric", month: "short" })}</button>
          )}
          {list.length === 0 && <p className="ms-empty">No matches in these dates for this filter.</p>}
          {list.map(([d, ms]) => (
            <section key={d} className="ms-day">
              <h2 className={d === today ? "today" : ""}>{d === today ? "Today · " : ""}{parseDay(d).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</h2>
              <ul>{ms.map((m) => <ListRow key={m.matchId} m={m} />)}</ul>
            </section>
          ))}
        </>
      )}
    </main>
  );
}

function GridCell({ cell, club }: { cell: Cell; club: Club }) {
  const { match: m, opp, home, rest, res } = cell;
  const live = m.status === "live" && m.live;
  const comp = compById(m.competitionId, m.competition);
  const chance = m.chances ? (home ? m.chances[0] : m.chances[2]) : null;
  const when = new Date(m.kickoff).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const title = `${club.name} ${home ? "v" : "at"} ${opp.name} · ${comp.name}${m.round ? ` ${m.round}` : ""}${m.gameweek ? ` · GW${m.gameweek}` : ""} · ${when}`
    + (m.score ? ` · ${live ? `live ${liveLabel(m.live!)} ` : ""}${m.score[0]}–${m.score[1]}${m.penalties ? ` (${m.penalties[0]}–${m.penalties[1]} pens)` : ""}` : "")
    + (rest != null ? ` · ${rest} days after the previous game` : "");
  return (
    <Link to={`/matches/${m.matchId}`} className={`ms-cell c-${comp.group} t-${comp.tag}${res ? ` r-${res}` : ""}${live ? " is-live" : ""}`} title={title}>
      <b>{opp.short}</b>
      <small>{live ? `${cell.gf}-${cell.ga} ${liveLabel(m.live!).replace("ET ", "")}` : res ? `${res} ${cell.gf}-${cell.ga}` : chance != null ? `${home ? "H" : "A"} ${Math.round(chance)}%` : `${home ? "H" : "A"}${comp.tag !== "PL" ? ` ${comp.tag}` : ""}`}</small>
      {res && comp.tag !== "PL" && <em>{comp.tag}</em>}
      {!res && !live && chance != null && comp.tag !== "PL" && <em>{comp.tag}</em>}
      {rest != null && rest <= 3 && <i className="ms-dot rest" aria-label={`${rest} days after the previous game`} />}
    </Link>
  );
}

function ListRow({ m }: { m: CalMatch }) {
  const comp = compById(m.competitionId, m.competition);
  const time = new Date(m.kickoff).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const live = m.status === "live" && m.live;
  return (
    <li>
      <Link to={`/matches/${m.matchId}`} className={`ms-row${live ? " is-live" : ""}`}>
        <span className={`tag c-${comp.group}`}>{comp.tag}</span>
        <span className="side home"><span className="nm">{m.home.name}</span><span className="sh">{m.home.short}</span><Crest team={m.home.id} /></span>
        <span className="mid">{m.score ? <><b>{m.score[0]}–{m.score[1]}</b>{live ? <small className="live">{liveLabel(m.live!)}</small> : m.penalties && <small>{m.penalties[0]}–{m.penalties[1]} pens</small>}</> : <b className="ko">{time}</b>}</span>
        <span className="side away"><Crest team={m.away.id} /><span className="nm">{m.away.name}</span><span className="sh">{m.away.short}</span></span>
        <span className="meta">{m.gameweek ? `GW${m.gameweek}` : m.round || comp.name}{m.chances && !m.score ? ` · ${m.chances[0]}–${m.chances[1]}–${m.chances[2]}%` : ""}</span>
      </Link>
    </li>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d={dir === "left" ? "M12.5 4.5 7 10l5.5 5.5" : "M7.5 4.5 13 10l-5.5 5.5"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

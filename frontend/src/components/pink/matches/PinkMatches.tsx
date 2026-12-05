// The Pink's Matches area (Design.md; .impeccable/shape/2026-12-05-structure.md,
// the Matches row): the calendar of every game the Premier League clubs play,
// and "Fixture runs" (today's /fixtures) as a view beside it, deep-linked as
// /matches?view=runs. Shown in place of the classic pages only with the
// preview on. The data and rules are the classic pages' own
// (components/match/calendarModel.ts, fixtureRuns.ts); only the printing
// differs.
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { compById } from "../../match/competitions";
import { liveLabel } from "../../match/matchModel";
import {
  addDays, DAYS, dayKey, GROUPS, mondayBefore, parseDay, useCalendar, useCalendarView, type CalMatch, type Cell, type Club, type Group,
} from "../../match/calendarModel";
import { SectionHead } from "../Pink";
import { PinkFixtureRuns } from "./PinkFixtureRuns";
import { Chevron, setParam } from "./pinkMatchBits";
import "./PinkMatches.css";

type AreaView = "calendar" | "runs";

export function PinkMatches({ forceView }: { forceView?: "runs" }) {
  const [params] = useSearchParams();
  const view: AreaView = forceView ?? (params.get("view") === "runs" ? "runs" : "calendar");
  useEffect(() => { document.title = view === "runs" ? "Fixture runs · Matches · AeroFPL" : "Matches · AeroFPL"; }, [view]);

  return (
    <main className="pink-sheet pmx">
      <header className="pmx-lead" data-pink-lead>
        <h1 className="pmx-banner">Matches</h1>
        <nav className="pmx-views" aria-label="Matches views">
          <Link to="/matches" aria-current={view === "calendar" ? "page" : undefined}>Calendar</Link>
          <Link to="/matches?view=runs" aria-current={view === "runs" ? "page" : undefined}>Fixture runs</Link>
        </nav>
      </header>
      {view === "runs" ? <PinkFixtureRuns /> : <PinkCalendar />}
    </main>
  );
}

// ---------------------------------------------------------------- calendar

const INTRO = "Every game the Premier League clubs play, in the league, the domestic cups and Europe, on one calendar.";

function PinkCalendar() {
  const [params, setParams] = useSearchParams();
  const today = dayKey(new Date());
  const start = params.get("from") ?? mondayBefore(today);
  const layout = (params.get("view") ?? (typeof window !== "undefined" && window.innerWidth < 720 ? "list" : "grid")) === "list" ? "list" : "grid";
  const group = (params.get("comp") ?? "all") as Group;
  const club = params.get("club") ?? "";
  const [showPast, setShowPast] = useState(false);
  const set = setParam(params, setParams);
  const { data, error } = useCalendar(start);
  const { days, cells, clubs, list, takeaway, shown, anyInView } = useCalendarView(data, {
    start, today, group, club, sort: params.get("sort"), showPast, mark: "marked with the days since, such as 3d",
  });
  const end = addDays(start, DAYS - 1);
  const dateShort = (k: string, year = false) => parseDay(k).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });

  return (
    <>
      <p className="pmx-standfirst">{takeaway ?? INTRO}</p>

      <div className="pmx-tools">
        <div className="pmx-range" role="group" aria-label="Dates">
          <button type="button" className="pmx-btn" onClick={() => set({ from: addDays(start, -DAYS) })} aria-label="Three weeks earlier"><Chevron dir="left" /></button>
          <button type="button" className="pmx-btn" onClick={() => set({ from: null })}>Today</button>
          <button type="button" className="pmx-btn" onClick={() => set({ from: addDays(start, DAYS) })} aria-label="Three weeks later"><Chevron dir="right" /></button>
          <span className="pmx-range__label">{dateShort(start)} to {dateShort(end, true)}</span>
        </div>
        <div className="pmx-seg" role="group" aria-label="Competitions">
          {GROUPS.map(([k, l]) => <button key={k} type="button" aria-pressed={group === k} onClick={() => set({ comp: k === "all" ? null : k })}>{l}</button>)}
        </div>
        <div className="pmx-seg" role="group" aria-label="Layout">
          <button type="button" aria-pressed={layout === "grid"} onClick={() => set({ view: "grid" })}>Grid</button>
          <button type="button" aria-pressed={layout === "list"} onClick={() => set({ view: "list" })}>List</button>
        </div>
        {layout === "grid" ? (
          <label className="pmx-select">Order
            <select value={params.get("sort") ?? "name"} onChange={(e) => set({ sort: e.target.value === "name" ? null : e.target.value })}>
              <option value="name">Club A–Z</option><option value="busy">Busiest first</option>
            </select>
          </label>
        ) : data && (
          <label className="pmx-select">Club
            <select value={club} onChange={(e) => set({ club: e.target.value || null })}>
              <option value="">Every club</option>
              {data.clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
      </div>

      {error && <p className="pmx-error" role="alert">{error} Try again in a minute.</p>}
      {!data && !error && <p className="pmx-wait" aria-busy="true">Setting the calendar…</p>}

      {data && layout === "grid" && !anyInView && (
        <p className="pmx-empty">No games between {dateShort(start)} and {dateShort(end)}{group !== "all" ? " in this competition" : ""}. Use the arrows to move through the season.</p>
      )}
      {data && layout === "grid" && anyInView && (
        <>
          <div className="pmx-scroll" role="region" aria-label="Calendar: clubs down the side, days across" tabIndex={0}>
            <table className="pmx-grid">
              <thead>
                <tr>
                  <th scope="col" className="pmx-grid__club">Club</th>
                  {days.map((d) => {
                    const date = parseDay(d);
                    const first = d === start || date.getDate() === 1;
                    return (
                      <th scope="col" key={d} className={dayClass(d, today)} aria-label={date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}>
                        <span className="pmx-grid__m">{first ? date.toLocaleDateString("en-GB", { month: "short" }) : ""}</span>
                        <span className="pmx-grid__w">{date.toLocaleDateString("en-GB", { weekday: "short" })}</span>
                        <span className="pmx-grid__n">{date.getDate()}</span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {clubs.map((c) => (
                  <tr key={c.id}>
                    <th scope="row" className="pmx-grid__club"><Link to={`/teams/${c.id}`} title={c.name}>{c.short}</Link></th>
                    {days.map((d) => {
                      const cell = cells[c.id]?.[d];
                      return <td key={d} className={dayClass(d, today)}>{cell && shown(cell.match) && <CalendarCell cell={cell} club={c} />}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <CalendarKey />
        </>
      )}

      {data && layout === "list" && (
        <>
          {!showPast && start <= today && (
            <button type="button" className="pmx-btn pmx-past" onClick={() => setShowPast(true)}>Show results from {dateShort(start)}</button>
          )}
          {list.length === 0 && <p className="pmx-empty">No matches in these dates for this filter.</p>}
          {list.map(([d, ms]) => (
            <section key={d} className="pmx-day">
              <SectionHead small>{d === today ? "Today, " : ""}{parseDay(d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</SectionHead>
              <ul>{ms.map((m) => <ListRow key={m.matchId} m={m} />)}</ul>
            </section>
          ))}
          <p className="pink-note">Kick-off times are in your time zone. Percentages are the bookmakers' chances of a home win, a draw and an away win, where we collected them.</p>
        </>
      )}
    </>
  );
}

const dayClass = (d: string, today: string) => {
  const date = parseDay(d);
  return `${d === today ? "is-today" : ""}${date.getDay() === 1 ? " is-monday" : ""}`.trim() || undefined;
};

// One club's game on one day: the opponent (capitals at home, lower case
// away), one line of figures, and, outside the league, the competition's tag
// on a halftone strip. A short turnaround prints its days in a black box.
function CalendarCell({ cell, club }: { cell: Cell; club: Club }) {
  const { match: m, opp, home, rest, res } = cell;
  const live = m.status === "live" && m.live ? m.live : null;
  const comp = compById(m.competitionId, m.competition);
  const chance = m.chances ? (home ? m.chances[0] : m.chances[2]) : null;
  const when = new Date(m.kickoff);
  const time = when.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const figure = live ? `${cell.gf}–${cell.ga} ${liveLabel(live).replace("ET ", "")}`
    : res ? `${res} ${cell.gf}–${cell.ga}`
    : chance != null ? `${Math.round(chance)}%` : time;
  const said = [
    `${club.name} ${home ? "at home to" : "away at"} ${opp.name}`,
    `${comp.name}${m.round ? ` ${m.round}` : ""}${m.gameweek ? `, gameweek ${m.gameweek}` : ""}`,
    when.toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }),
    live && m.score ? `live, ${liveLabel(live)}, ${m.score[0]}–${m.score[1]}` : null,
    res && m.score ? `${res === "W" ? "won" : res === "L" ? "lost" : "drew"} ${cell.gf}–${cell.ga}${m.penalties ? ` (${m.penalties[0]}–${m.penalties[1]} on penalties)` : ""}` : null,
    !res && !live && chance != null ? `bookmakers' win chance ${Math.round(chance)}%` : null,
    rest != null ? `${rest} days after the previous game` : null,
  ].filter(Boolean).join(", ");
  return (
    <Link to={`/matches/${m.matchId}`} className={`pmx-cell${live ? " is-live" : ""}`} aria-label={said} title={said}>
      <span className="pmx-cell__opp">{home ? opp.short : opp.short.toLowerCase()}</span>
      {rest != null && rest <= 3 && <span className="pmx-cell__rest" aria-hidden="true">{rest}d</span>}
      <span className="pmx-cell__fig">{figure}</span>
      {comp.group !== "league" && <span className={`pmx-comp pmx-comp--${comp.group}`}><b>{comp.tag}</b></span>}
    </Link>
  );
}

function CalendarKey() {
  return (
    <div className="pmx-key">
      <p>
        <span><b>ARS</b> capitals: at home</span>
        <span><b>ars</b> lower case: away</span>
        <span><span className="pmx-cell__rest">3d</span> three days or fewer since the club's previous game, in any competition</span>
        <span><b>W 2–1</b> result · <b>54%</b> bookmakers' win chance · <b>20:00</b> kick-off</span>
      </p>
      <p>
        <span>Premier League: no strip</span>
        <span><span className="pmx-comp pmx-comp--europe"><b>UCL</b></span> Europe: tag reversed out of solid ink</span>
        <span><span className="pmx-comp pmx-comp--cup"><b>EFL</b></span> domestic cups: tag on a halftone screen</span>
      </p>
      <p className="pink-note">{INTRO} Days run Monday to Sunday in your time zone; Mondays carry the heavier rule.</p>
    </div>
  );
}

function ListRow({ m }: { m: CalMatch }) {
  const comp = compById(m.competitionId, m.competition);
  const time = new Date(m.kickoff).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const live = m.status === "live" && m.live ? m.live : null;
  return (
    <li>
      <Link to={`/matches/${m.matchId}`} className={`pmx-row${live ? " is-live" : ""}`}>
        <span className={`pmx-comp pmx-comp--${comp.group}`}><b>{comp.tag}</b></span>
        <span className="pmx-row__home">{m.home.name}</span>
        <span className="pmx-row__mid">
          {m.score ? <b>{m.score[0]}–{m.score[1]}</b> : <b className="pmx-row__ko">{time}</b>}
          {live ? <small>Live, {liveLabel(live)}</small> : m.penalties ? <small>{m.penalties[0]}–{m.penalties[1]} on pens</small> : null}
        </span>
        <span className="pmx-row__away">{m.away.name}</span>
        <span className="pmx-row__meta">
          {m.gameweek ? `Gameweek ${m.gameweek}` : m.round || comp.name}
          {m.chances && !m.score ? ` · ${m.chances[0]}–${m.chances[1]}–${m.chances[2]}%` : ""}
        </span>
      </Link>
    </li>
  );
}

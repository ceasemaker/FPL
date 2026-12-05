// The Pink's match page (/matches/:matchId). Same data, timeline and parts
// as the classic page (components/match), printed in ink on the pink:
//   - the score as the one banner, results-table style on phones;
//   - the draggable timeline, taller on phones, team labels outside the plot,
//     with a slider's keys (arrows, Page Up/Down, Home, End);
//   - the moving pitch on Pale Newsprint, names on pale patches sized to
//     their own slot so they never run into each other;
//   - the shot map with its meaning written on the diagram;
//   - one emphasis only: the current minute, reversed out of black.
import { useRef } from "react";
import { Link, useParams } from "react-router-dom";
import { EventIcon } from "../../match/icons";
import {
  findPlayer, goalsOf, liveLabel, pitchName, pitchPlacer, redsOf, scorerName, stateAt, summary,
  type MatchData, type MinuteState, type Slot, type Timeline,
} from "../../match/matchModel";
import { benchOf, formationOf, NowPanel, PitchLines, playerTitle, usePortrait } from "../../match/MatchPitch";
import { compareRows, MatchContext, MatchPlayers, UpcomingTimelineNote, zoneData, zoneSides, type ZoneSide } from "../../match/MatchSections";
import { KIND_LABEL, scoreAt, scrubLayout, scrubMarks, SLIDER_KEYS, useScrubber } from "../../match/scrubber";
import { useMatch } from "../../match/useMatch";
import { Missing, ProvTag, SectionHead } from "../Pink";
import "./PinkMatches.css";

export function PinkMatchPage() {
  const { matchId } = useParams();
  const { data, error, timeline, slotMap, cursor, setCursor } = useMatch(matchId);

  if (error) {
    return (
      <main className="pink-sheet pm">
        <nav className="pm-crumbs" aria-label="Breadcrumb"><Link to="/matches">Matches</Link></nav>
        <p className="pmx-error" role="alert">{error} <Link to="/matches">Back to Matches</Link></p>
      </main>
    );
  }
  if (!data || !timeline) {
    return <main className="pink-sheet pm" aria-busy="true"><p className="pmx-wait">Setting the match report…</p></main>;
  }

  const finished = data.status === "finished";
  const live = data.status === "live" && data.live ? data.live : null;
  const played = finished || live != null;
  const state = stateAt(data, timeline, slotMap, cursor);
  const kickoff = data.kickoff ? new Date(data.kickoff) : null;
  const text = summary(data, timeline);
  const hasStats = Object.keys(data.teamStats).length > 0;
  const fullMatch = (title: string, note: string) => (
    <section className="pmx-band" aria-labelledby="pm-full-h">
      <SectionHead id="pm-full-h" tag={<ProvTag kind="scope">Full-match totals</ProvTag>}>{title}</SectionHead>
      <p className="pink-note pm-intro">{note}</p>
      <div className="pm-cols">
        <PinkCompare data={data} />
        <PinkZones sides={zoneSides(data)} />
      </div>
    </section>
  );

  return (
    <main className="pink-sheet pm">
      <nav className="pm-crumbs" aria-label="Breadcrumb">
        <Link to="/matches">Matches</Link>
        {data.gameweek && <span>Gameweek {data.gameweek}</span>}
        <span>{data.competition}{data.round ? `, ${data.round}` : ""}</span>
        {kickoff && <span>{kickoff.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span>}
      </nav>

      <Lead data={data} timeline={timeline} kickoff={kickoff} live={live} finished={finished} played={played} text={text} />

      {finished && data.detailsAvailable ? (
        <>
          <section className="pmx-band" aria-labelledby="pm-scrub-h">
            <SectionHead id="pm-scrub-h" tag={data.momentum.length > 0 ? <ProvTag kind="scope">Momentum: PL only</ProvTag> : undefined}>Drag through the match</SectionHead>
            <PinkScrubber data={data} timeline={timeline} cursor={cursor} onCursor={setCursor} hasMomentum={data.momentum.length > 0} />
            <div className="pm-cols pm-cols--at">
              <PinkPitch data={data} state={state} slotMap={slotMap} timeline={timeline} />
              <div className="pm-now"><NowPanel data={data} state={state} timeline={timeline} /></div>
            </div>
          </section>
          {fullMatch("The full match", "Totals over 90 minutes; the timeline above can't split these by minute.")}
          <section className="pmx-band pm-players" aria-labelledby="pm-players-h">
            <SectionHead id="pm-players-h">Every player</SectionHead>
            <p className="pink-note pm-intro">{data.competitionId === 8 ? "Match sheets and FPL points, sorted by FPL points. Choose a column to sort by it." : "Who played and for how long, with goals and assists."}</p>
            <MatchPlayers data={data} />
          </section>
        </>
      ) : finished && hasStats ? (
        <>
          <p className="pm-missing"><Missing>No timeline, lineups or player stats yet.</Missing> They appear once the match has been loaded overnight; the team stats below stand in until then.</p>
          {fullMatch("The full match", "Team stats over 90 minutes.")}
        </>
      ) : finished ? (
        <p className="pm-missing"><Missing>{data.competitionId === 8 ? "No timeline or stats loaded for this match yet." : "Only the score for this match."}</Missing> {data.competitionId === 8 ? "They appear once the match has been loaded overnight." : "We don't hold a timeline, lineups or stats for cup and European matches."}</p>
      ) : live ? (
        <>
          <p className="pm-missing">Live: this page updates every minute. <Missing>No timeline, lineups or player stats until the match is over</Missing> and loaded overnight.</p>
          {hasStats && fullMatch("So far", `Team stats from kick-off to ${liveLabel(live)}, updated every minute.`)}
        </>
      ) : (
        <div className="pm-upcoming"><UpcomingTimelineNote data={data} timeline={timeline} /></div>
      )}

      <section className="pmx-band pm-context" aria-labelledby="pm-ctx-h">
        <SectionHead id="pm-ctx-h">{played ? "Going into the match" : "Before kick-off"}</SectionHead>
        <p className="pink-note pm-intro">{live ? (data.odds?.chances ? "Form in every competition, the last meetings, and what the bookmakers expected." : "Form in every competition and the last meetings.") : finished ? (data.competitionId === 8 ? "Form in every competition, the last meetings, and who scored FPL points here." : "Form in every competition and the last meetings.") : "Form in every competition, the last meetings, and what the bookmakers expect."}</p>
        <MatchContext data={data} />
      </section>
      {finished && data.detailsAvailable && <p className="pink-note">Momentum is each side's chance of scoring in that minute, available for Premier League matches only; team and player stats are full-match totals.</p>}
    </main>
  );
}

// ---------------------------------------------------------------- lead

function Lead({ data, timeline, kickoff, live, finished, played, text }: {
  data: MatchData; timeline: Timeline; kickoff: Date | null; live: MatchData["live"]; finished: boolean; played: boolean; text: string | null;
}) {
  const scored = data.score && played;
  const status = live ? `Live, ${liveLabel(live)}` : finished && data.score ? (data.penalties ? `Full time, ${data.penalties[0]}–${data.penalties[1]} on penalties` : "Full time")
    : kickoff ? `Kick-off ${kickoff.toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}` : "Kick-off to be confirmed";
  const said = scored ? `${data.home.name} ${data.score![0]}, ${data.away.name} ${data.score![1]}` : `${data.home.name} v ${data.away.name}`;
  const lines = (team: string) => [
    ...goalsOf(timeline, team).map((g) => ({ k: `g${g.idx}${g.player}`, kind: "goal" as const, text: `${/^\d+$/.test(g.player.trim()) ? "Goal" : scorerName(g.player)} ${g.minute}′${g.detail === "Penalty" ? " (pen)" : g.detail === "Own" ? " (og)" : ""}` })),
    ...redsOf(timeline, team).map((r) => ({ k: `r${r.idx}${r.player}`, kind: r.kind, text: `${scorerName(findPlayer(data.lineups, r.team, r.player)?.name ?? r.player)} ${r.minute}′, sent off` })),
  ];
  const scorers = (team: string, side: "home" | "away") => {
    const ls = lines(team);
    return ls.length ? (
      <ul className={`pm-scorers pm-scorers--${side}`} aria-label={`${side === "home" ? data.home.name : data.away.name} scorers and sendings-off`}>
        {ls.map((l) => <li key={l.k}><EventIcon kind={l.kind} size={14} />{l.text}</li>)}
      </ul>
    ) : null;
  };
  return (
    <header className={`pm-lead${scored ? "" : " is-fixture"}`} data-pink-lead>
      <h1 className="pm-score" aria-label={`${said}. ${status}`}>
        <span className="pm-score__home" aria-hidden="true">{data.home.name}</span>
        {scored ? (
          <>
            <span className="pm-score__hg" aria-hidden="true">{data.score![0]}</span>
            <span className="pm-score__dash" aria-hidden="true">–</span>
            <span className="pm-score__ag" aria-hidden="true">{data.score![1]}</span>
          </>
        ) : <span className="pm-score__v" aria-hidden="true">v</span>}
        <span className="pm-score__away" aria-hidden="true">{data.away.name}</span>
      </h1>
      {played && <>{scorers(data.home.id, "home")}{scorers(data.away.id, "away")}</>}
      <p className="pm-status">{status}</p>
      {text && <p className="pmx-standfirst pm-standfirst">{text}</p>}
    </header>
  );
}

// ---------------------------------------------------------------- timeline

// Phones get a narrower drawing of the same band, so it stands taller.
const BAND = {
  wide: { W: 1000, gap: 14, H: 180, Hslim: 96, pin: 18 },
  phone: { W: 400, gap: 6, H: 250, Hslim: 120, pin: 22 },
};

function PinkScrubber({ data, timeline, cursor, onCursor, hasMomentum }: {
  data: MatchData; timeline: Timeline; cursor: number; onCursor: (i: number) => void; hasMomentum: boolean;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const portrait = usePortrait();
  const b = portrait ? BAND.phone : BAND.wide;
  const { moments, end, events, label } = timeline;
  const { xAt, barW } = scrubLayout(timeline, b.W, 0, 0, b.gap);
  const { move, play, isPlaying, handlers } = useScrubber({ timeline, cursor, onCursor, svgRef, width: b.W, xAt, barW, keys: SLIDER_KEYS });
  const { jumps, ticks } = scrubMarks(timeline);
  const maxM = Math.max(...moments.map((m) => Math.max(m.h, m.a)), 0.0001);
  const H = hasMomentum ? b.H : b.Hslim, mid = H / 2, P = b.pin, amp = mid - P - 6;
  const cx = xAt(cursor) + barW / 2, tag = label(cursor);
  const score = scoreAt(events, cursor);
  const here = events.filter((e) => e.idx === cursor).map((e) => `${KIND_LABEL[e.kind] ?? e.kind}, ${e.player}`);
  const pct = (x: number) => `${(x / b.W) * 100}%`;
  const shownTicks = portrait ? ticks.filter(([, t]) => ["0′", "HT", "FT", "AET"].includes(t)) : ticks;

  return (
    <div className="pm-scrub">
      <div className="pm-jumps">
        <button type="button" className="pmx-btn" onClick={play} aria-pressed={isPlaying}>
          <EventIcon kind={isPlaying ? "pause" : "play"} size={12} />{isPlaying ? "Pause" : "Replay the match"}
        </button>
        {jumps.map(([t, i]) => <button type="button" className="pmx-btn" key={t} onClick={() => move(i)}>{t}</button>)}
      </div>
      {!hasMomentum && <p className="pm-missing"><Missing>No momentum for this match.</Missing> It's available for Premier League games only; goals, cards and substitutions are pinned on the line.</p>}
      <div className={`pm-band${hasMomentum ? "" : " is-slim"}`}>
        <div className="pm-band__sides" aria-hidden="true">
          <span>{data.home.short}</span>
          <span>{data.away.short}</span>
        </div>
        <div className="pm-band__plot">
          <div className="pm-band__now" aria-hidden="true"><span className={cx > b.W * 0.9 ? "is-end" : cx < b.W * 0.1 ? "is-start" : undefined} style={{ left: pct(cx) }}>{tag}</span></div>
          <svg
            ref={svgRef}
            className="pm-band__svg"
            viewBox={`0 0 ${b.W} ${H}`}
            role="slider"
            tabIndex={0}
            aria-label="Match minute"
            aria-orientation="horizontal"
            aria-valuemin={0}
            aria-valuemax={end - 1}
            aria-valuenow={cursor}
            aria-valuetext={`${tag}. ${data.home.name} ${score[0]}, ${data.away.name} ${score[1]}${here.length ? `. ${here.join("; ")}` : ""}`}
            {...handlers}
          >
            <line className="pm-band__axis" x1={0} x2={b.W} y1={mid} y2={mid} />
            {hasMomentum && moments.map((m, i) => {
              const x = xAt(i), hh = (m.h / maxM) * amp, ha = (m.a / maxM) * amp, later = i > cursor ? " is-later" : "";
              return (
                <g key={i}>
                  <rect className={`pm-bar-h${later}`} x={x} y={mid - hh} width={barW} height={Math.max(hh, 0.6)} />
                  <rect className={`pm-bar-a${later}`} x={x} y={mid} width={barW} height={Math.max(ha, 0.6)} />
                </g>
              );
            })}
            {events.map((e, k) => (
              <g key={k} className="pm-pin" data-pin={e.idx} transform={`translate(${xAt(e.idx) + barW / 2 - P / 2},${e.team === data.home.id ? 2 : H - P - 2})`}>
                <title>{`${e.minute}′ ${KIND_LABEL[e.kind] ?? e.kind}: ${e.player}`}</title>
                <rect className="pm-pin__bg" width={P} height={P} />
                <EventIcon kind={e.kind} size={P} />
              </g>
            ))}
            <line className="pm-band__cursor" x1={cx} x2={cx} y1={0} y2={H} />
          </svg>
          <div className="pm-band__ticks" aria-hidden="true">{shownTicks.map(([i, t]) => <span key={t} style={{ left: pct(xAt(i)) }}>{t}</span>)}</div>
        </div>
      </div>
      <p className="pmx-key pmx-key--line">
        {hasMomentum
          ? <><span><i className="pm-swatch pm-swatch--h" aria-hidden="true" />{data.home.short} momentum above the line</span><span><i className="pm-swatch pm-swatch--a" aria-hidden="true" />{data.away.short} below</span></>
          : <span>{data.home.short} events above the line, {data.away.short} below</span>}
        <span><EventIcon kind="goal" size={14} />Goal</span>
        <span><EventIcon kind="yellow" size={14} />Yellow</span>
        <span><EventIcon kind="second_yellow" size={14} />Second yellow</span>
        <span><EventIcon kind="red" size={14} />Red</span>
        <span><EventIcon kind="sub" size={14} />Substitution</span>
      </p>
      <p className="pink-note">Drag the band, tap a pin, or focus it and use the arrow keys (Page Up and Page Down jump five minutes, Home and End go to kick-off and full time). The pitch and the panel beside it follow.</p>
    </div>
  );
}

// ---------------------------------------------------------------- pitch

function PinkPitch({ data, state, slotMap, timeline }: { data: MatchData; state: MinuteState; slotMap: Record<string, Slot>; timeline: Timeline }) {
  const portrait = usePortrait();
  const placeAt = pitchPlacer(data);
  const side = (team: string) => (team === data.home.id ? "home" : "away");
  return (
    <section className="pm-pitch-block" aria-label={`Who was on the pitch at ${timeline.label(state.index)}`}>
      <div className="pm-pitch-head">
        <span><b>{data.home.short}</b> {formationOf(data, data.home.id) || <Missing>no formation</Missing>}</span>
        <span><b>{timeline.label(state.index)}</b>, {state.men[data.home.id]} v {state.men[data.away.id]}</span>
        <span>{formationOf(data, data.away.id) || <Missing>no formation</Missing>} <b>{data.away.short}</b></span>
      </div>
      {portrait && <p className="pm-edge">{data.away.short} defending this end</p>}
      <div className={`pm-pitch${portrait ? " is-portrait" : ""}`}>
        <PitchLines className="pm-pitch__lines" portrait={portrait} />
        {state.players.map((p) => {
          const s = slotMap[p.player_id];
          if (!s) return null;
          const { left, top, rowGap, colGap } = placeAt(p.team_id, s, portrait);
          // Room for the name: the gap to the next row (landscape) or the next player across (portrait).
          const room = Math.min(portrait ? colGap : rowGap, 30) - 0.8;
          return (
            <div key={p.player_id} className={`pm-tok pm-tok--${side(p.team_id)}${p.sentOff ? " is-off" : ""}`}
              style={{ left: `${left}%`, top: `${top}%`, width: `${room}%` }} title={playerTitle(p)}>
              <span className="pm-tok__dot pink-dot">
                {p.shirt}
                {p.captain && <b className="pm-tok__cap" aria-label="Captain">C</b>}
              </span>
              {(p.cards.length > 0 || p.goals > 0 || p.assists > 0 || p.fresh) && (
                <span className="pm-tok__marks">
                  {p.fresh && <EventIcon kind="sub" size={12} />}
                  {p.cards.map((c, k) => <EventIcon key={`c${k}`} kind={c} size={12} />)}
                  {Array.from({ length: p.goals }, (_, k) => <EventIcon key={`g${k}`} kind="goal" size={12} />)}
                  {Array.from({ length: p.assists }, (_, k) => <EventIcon key={`a${k}`} kind="assist" size={12} />)}
                </span>
              )}
              <span className="pm-tok__name">{pitchName(p.name)}</span>
            </div>
          );
        })}
      </div>
      {portrait && <p className="pm-edge">{data.home.short} defending this end</p>}
      <p className="pm-credit" aria-hidden="true">AeroFPL · aerofpl.net</p>
      <div className="pm-bench">
        {[data.home.id, data.away.id].map((team) => (
          <p key={team}>
            <b>{team === data.home.id ? data.home.short : data.away.short} bench</b>{" "}
            {benchOf(data, team).length === 0 ? <Missing>not listed</Missing> : benchOf(data, team).map((p, k, all) => {
              const used = p.minute_on != null && timeline.indexOf(p.minute_on) <= state.index;
              return <span key={p.player_id} className={used ? "is-used" : undefined}>{scorerName(p.name)}{used ? ` (on ${p.minute_on}′)` : ""}{k < all.length - 1 ? ", " : ""}</span>;
            })}
          </p>
        ))}
      </div>
      <p className="pmx-key pmx-key--line">
        <span><i className="pm-key-dot pm-key-dot--home pink-dot" aria-hidden="true" />{data.home.short}</span>
        <span><i className="pm-key-dot pm-key-dot--away pink-dot" aria-hidden="true" />{data.away.short}</span>
        <span><b>C</b> captain</span>
        <span><i className="pm-key-dot pm-key-dot--off pink-dot" aria-hidden="true" />sent off</span>
        <span><EventIcon kind="sub" size={12} />just came on</span>
      </p>
    </section>
  );
}

// ---------------------------------------------------------------- full match

// For and against, a row per stat with its words in the middle and the
// split drawn under them. A stat the feed lacks is written as words.
function PinkCompare({ data }: { data: MatchData }) {
  const rows = compareRows(data);
  return (
    <section className="pm-compare" aria-label="Team stats">
      <div className="pm-compare__head" aria-hidden="true"><span>{data.home.short}</span><span>{data.away.short}</span></div>
      {rows.length === 0 && <p><Missing>No team stats for this match.</Missing></p>}
      {rows.map(({ label, h, a, dp, suf }) => {
        const fmt = (x: number | null) => (x == null ? <Missing>none</Missing> : `${dp ? x.toFixed(dp) : Math.round(x)}${suf}`);
        const total = (h ?? 0) + (a ?? 0);
        const both = h != null && a != null && total > 0;
        return (
          <div className="pm-crow" key={label}>
            <span className={`pm-crow__v${h != null && a != null && h > a ? " is-more" : ""}`}>{fmt(h)}</span>
            <span className="pm-crow__l">
              {label}
              {both && <span className="pm-split" aria-hidden="true"><i style={{ width: `${(h! / total) * 100}%` }} /><i style={{ width: `${(a! / total) * 100}%` }} /></span>}
            </span>
            <span className={`pm-crow__v pm-crow__v--r${h != null && a != null && a > h ? " is-more" : ""}`}>{fmt(a)}</span>
          </div>
        );
      })}
      <p className="pink-note">{data.home.short} on the left, {data.away.short} on the right; the bigger figure is set in bold, and the bar splits the two.</p>
    </section>
  );
}

const toneFor = (n: number, max: number) => (n <= 0 ? 0 : n / max <= 0.25 ? 20 : n / max <= 0.5 ? 40 : n / max <= 0.75 ? 60 : 80);
const PART_WORDS: Record<string, string> = {
  HighLeft: "top left", HighCentre: "top middle", HighRight: "top right", LowLeft: "bottom left", LowCentre: "bottom middle", LowRight: "bottom right",
};

// The shot map, one per side: the goal, with each
// part's shots on target written in it, then the penalty area with each
// zone's shots written in it and screened darker the more came from there.
function PinkZones({ sides }: { sides: ZoneSide[] }) {
  return (
    <section className="pm-zones" aria-label="Where the shots came from">
      {sides.map(({ name, stats, goals }) => {
        const z = zoneData(stats);
        if (!z.mapped && !z.goalMapped) {
          return <div key={name} className="pm-zone"><h3>{name}</h3><p><Missing>No shot map for this match.</Missing></p></div>;
        }
        const max = Math.max(z.L, z.C, z.R, z.out, 1);
        const zone = (n: number, where: string, cls: string) => (
          <div className={`pm-pens__zone ${cls} pmx-tone-${toneFor(n, max)}`}>
            <span className="pm-patch"><b>{n}</b> {n === 1 ? "shot" : "shots"}<small>{where}</small></span>
          </div>
        );
        return (
          <div key={name} className="pm-zone">
            <h3>{name}</h3>
            <p className="pm-zone__sum">{z.onTarget} on target: {goals} scored, {Math.max(0, z.onTarget - goals)} saved</p>
            {z.goalMapped ? (
              <>
                <p className="pm-zone__cap">Shots on target, by the part of the goal they were heading for</p>
                <div className="pm-goal" role="list" aria-label={`${name}: shots on target by part of the goal`}>
                  {z.parts.map(({ key, scored, saved }) => {
                    const n = scored + saved;
                    return (
                      <div key={key} role="listitem" className="pm-goal__part" aria-label={`${PART_WORDS[key]}: ${n === 0 ? "none" : `${n} on target, ${scored} scored`}`}>
                        {n > 0 && <span className="pm-patch"><b>{n}</b> on target<small>{scored === 0 ? "none scored" : `${scored} scored`}</small></span>}
                      </div>
                    );
                  })}
                </div>
              </>
            ) : <p><Missing>No goal map for this match.</Missing></p>}
            {z.mapped ? (
              <>
                <p className="pm-zone__cap">All shots, by where they were taken from</p>
                <div className="pm-pens" role="img" aria-label={`${name}: ${z.L} shots from the left of the box, ${z.C} from the centre, ${z.R} from the right, ${z.out} from outside the box`}>
                  <div className="pm-pens__box">
                    {zone(z.L, "left of the box", "is-left")}
                    {zone(z.C, "centre of the box", "is-centre")}
                    {zone(z.R, "right of the box", "is-right")}
                  </div>
                  {zone(z.out, "outside the box", "is-out")}
                </div>
                <p className="pm-zone__cap">{z.inBox} inside the box{z.unplaced > 0 ? `, ${z.unplaced} of them not placed left, centre or right` : ""}.</p>
              </>
            ) : <p><Missing>No shot locations for this match.</Missing></p>}
          </div>
        );
      })}
      <p className="pink-note pm-zones__note">In the penalty area, the darker the screen, the more shots came from there; the number is always printed. Blocked and off-target shots count in the area but not in the goal.</p>
    </section>
  );
}

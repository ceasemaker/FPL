import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Crest, EventIcon } from "../components/match/icons";
import { buildTimeline, findPlayer, liveLabel, slots, stateAt, summary, type MatchData } from "../components/match/matchModel";
import { MomentumScrubber } from "../components/match/MomentumScrubber";
import { MatchPitch, NowPanel } from "../components/match/MatchPitch";
import { FeedLineups } from "../components/match/FeedLineups";
import { MatchPreview } from "../components/match/MatchPreview";
import { MatchContext, MatchPlayers, ShotZones, TeamCompare, UpcomingTimelineNote } from "../components/match/MatchSections";
import "./MatchPage.css";

// The Match page (/matches/:matchId): the match as a timeline you can drag.
// One minute cursor drives the momentum band, the pitch and the events panel;
// full-match totals, every player's sheet and the context follow.

const PREMATCH_MS = 90 * 60_000;

export function MatchPage() {
  const { matchId } = useParams();
  const [data, setData] = useState<MatchData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const [tick, setTick] = useState(0);

  useEffect(() => { setData(null); setTick(0); }, [matchId]);
  useEffect(() => {
    let alive = true;
    setError(null);
    fetch(`/api/matches/${matchId}/`)
      .then((r) => { if (!r.ok) throw new Error(r.status === 404 ? "We don't have this match." : "Something went wrong loading this match. Try again in a minute."); return r.json() as Promise<MatchData>; })
      .then((d) => { if (alive) setData(d); })
      .catch((e: Error) => { if (alive && tick === 0) setError(e.message); });  // a failed refresh keeps what's shown
    return () => { alive = false; };
  }, [matchId, tick]);

  // While the game is on, or it has kicked off and the feed hasn't caught up, refresh every minute.
  useEffect(() => {
    if (!data) return;
    const id = window.setInterval(() => {
      const ko = data.kickoff ? Date.parse(data.kickoff) : NaN;
      // From 90 minutes before kick-off too: that is when the clubs' team sheets arrive.
      if (data.status === "live" || (data.status === "upcoming" && ko - PREMATCH_MS <= Date.now() && Date.now() - ko < 3 * 3_600_000)) setTick((t) => t + 1);
    }, 60_000);
    return () => window.clearInterval(id);
  }, [data]);

  const timeline = useMemo(() => (data ? buildTimeline(data) : null), [data]);
  const slotMap = useMemo(() => (data ? slots(data) : {}), [data]);

  // Open on the moment that decided it (a red card), else full time.
  useEffect(() => {
    if (!timeline) return;
    const red = timeline.events.find((e) => e.kind === "second_yellow" || e.kind === "red");
    setCursor(red ? red.idx : timeline.end - 1);
  }, [timeline]);

  useEffect(() => {
    if (data) document.title = `${data.home.name} ${data.score ? `${data.score[0]}–${data.score[1]}` : "v"} ${data.away.name} · AeroFPL`;
  }, [data]);

  if (error) {
    return (
      <main className="aero-page mp-page">
        <p className="mp-crumbs"><Link to="/matches">Matches</Link></p>
        <p className="mp-error" role="alert">{error} <Link to="/matches">Back to Matches</Link></p>
      </main>
    );
  }
  if (!data || !timeline) {
    return <main className="aero-page mp-page" aria-busy="true"><div className="mp-skeleton" /><div className="mp-skeleton tall" /></main>;
  }

  const finished = data.status === "finished";
  const live = data.status === "live" && data.live ? data.live : null;
  const played = finished || live != null;
  // Only a stored match has a timeline to drag; one read from the feed is shown as it stands now.
  const state = stateAt(data, timeline, slotMap, finished && data.detailsAvailable ? cursor : timeline.end - 1);
  const hasLineups = data.lineups.length > 0;
  const goalsOf = (team: string) => timeline.events.filter((e) => e.kind === "goal" && e.team === team);
  const redsOf = (team: string) => timeline.events.filter((e) => (e.kind === "red" || e.kind === "second_yellow") && e.team === team);
  const lastName = (n: string) => { const p = n.replace(/\s*\(own goal\)$/, "").split(" "); return p.length > 1 ? p.slice(1).join(" ") : p[0]; };
  const scorerList = (team: string) => (
    <ul>
      {goalsOf(team).map((g, k) => <li key={`g${k}`}><EventIcon kind="goal" size={13} />{lastName(g.player)} {g.minute}′{g.detail === "Penalty" ? " (pen)" : g.detail === "Own" ? " (og)" : ""}</li>)}
      {redsOf(team).map((r, k) => <li key={`r${k}`} className="red"><EventIcon kind={r.kind} size={13} />{(findPlayer(data.lineups, r.team, r.player)?.name ?? r.player).split(" ").slice(-1)[0]} {r.minute}′</li>)}
    </ul>
  );
  const kickoff = data.kickoff ? new Date(data.kickoff) : null;
  const text = summary(data, timeline);
  const hasMomentum = data.momentum.length > 0;

  return (
    <main className="aero-page mp-page">
      <nav className="mp-crumbs" aria-label="Breadcrumb">
        <Link to="/matches">Matches</Link><span aria-hidden="true">/</span>
        {data.gameweek && <><span>GW{data.gameweek}</span><span aria-hidden="true">/</span></>}
        <span className="long">{data.competition}{data.round ? ` · ${data.round}` : ""}{kickoff ? ` · ${kickoff.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: "numeric" })}` : ""}</span>
      </nav>

      <header className="mp-head">
        <div className="mp-side home">
          <Crest className="mp-crest" team={data.home.id} />
          <div><h1>{data.home.name}</h1>{played && scorerList(data.home.id)}</div>
        </div>
        <div className="mp-score">
          {live && data.score
            ? <><strong aria-label={`${data.home.name} ${data.score[0]}, ${data.away.name} ${data.score[1]}, live`}>{data.score[0]}–{data.score[1]}</strong><span className="live">{liveLabel(live)}</span></>
            : finished && data.score
            ? <><strong aria-label={`${data.home.name} ${data.score[0]}, ${data.away.name} ${data.score[1]}`}>{data.score[0]}–{data.score[1]}</strong><span>{data.penalties ? `${data.penalties[0]}–${data.penalties[1]} on penalties` : "Full time"}</span></>
            : <><strong className="ko">{kickoff ? kickoff.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "TBC"}</strong><span>{kickoff ? kickoff.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }) : "Kick-off"}</span></>}
        </div>
        <div className="mp-side away">
          <Crest className="mp-crest" team={data.away.id} />
          <div><h1>{data.away.name}</h1>{played && scorerList(data.away.id)}</div>
        </div>
      </header>
      {played && (
        <div className="mp-scorers-phone">
          <div>{goalsOf(data.home.id).map((g, k) => <span key={k}>{lastName(g.player)} {g.minute}′</span>)}{redsOf(data.home.id).map((r, k) => <span key={`r${k}`} className="red">{lastName(r.player)} {r.minute}′ (sent off)</span>)}</div>
          <div>{goalsOf(data.away.id).map((g, k) => <span key={k}>{lastName(g.player)} {g.minute}′</span>)}{redsOf(data.away.id).map((r, k) => <span key={`r${k}`} className="red">{lastName(r.player)} {r.minute}′ (sent off)</span>)}</div>
        </div>
      )}
      {text && <p className="mp-summary">{text}</p>}

      {finished && data.detailsAvailable ? (
        <>
          <MomentumScrubber data={data} timeline={timeline} cursor={cursor} onCursor={setCursor} hasMomentum={hasMomentum} />
          <div className="mp-at">
            <MatchPitch data={data} state={state} slotMap={slotMap} timeline={timeline} />
            <NowPanel data={data} state={state} timeline={timeline} />
          </div>

          <div className="mp-sec-title"><div><h2>The full match</h2><p>Totals over 90 minutes; the timeline above can't split these by minute. <span className="mp-badge">Full-match totals</span></p></div></div>
          <div className="mp-full">
            <TeamCompare data={data} />
            <ShotZones data={data} />
          </div>

          <div className="mp-sec-title"><div><h2>Every player</h2><p>{data.competitionId === 8 ? "Match sheets and FPL points. Sorted by FPL points; choose a column to sort." : "Who played and for how long, with goals and assists."}</p></div></div>
          <MatchPlayers data={data} />
        </>
      ) : finished && (Object.keys(data.teamStats).length > 0 || hasLineups) ? (
        // Just finished: the live team stats stand in until the overnight load.
        <>
          <p className="mp-note">{hasLineups ? "The timeline you can drag, momentum and player stats appear once the match has been loaded overnight." : "The timeline, lineups and player stats appear once the match has been loaded overnight."}</p>
          {hasLineups && <FeedLineups data={data} state={state} slotMap={slotMap} timeline={timeline} title="Line-ups, substitutions and cards" note="Who played, with the substitutions and cards." clock="Full time" />}
          {Object.keys(data.teamStats).length > 0 && (
            <>
              <div className="mp-sec-title"><div><h2>The full match</h2><p>Team stats over 90 minutes. <span className="mp-badge">Full-match totals</span></p></div></div>
              <div className="mp-full">
                <TeamCompare data={data} />
                <ShotZones data={data} />
              </div>
            </>
          )}
        </>
      ) : finished ? (
        <p className="mp-note">{data.competitionId === 8
          ? "The detailed timeline and stats for this match haven't been loaded yet."
          : "Only the score is available for this match: no timeline, lineups or stats."}</p>
      ) : live ? (
        <>
          <p className="mp-note">{hasLineups ? "Live: this page updates every minute. Momentum and player stats appear once the match has been played and loaded overnight." : "Live: this page updates every minute. The timeline, lineups and player stats appear once the match has been played and loaded overnight."}</p>
          {hasLineups && <FeedLineups data={data} state={state} slotMap={slotMap} timeline={timeline} title="On the pitch" note="Line-ups, substitutions and cards so far, from the live feed, updated every minute." clock={liveLabel(live)} />}
          {Object.keys(data.teamStats).length > 0 && (
            <>
              <div className="mp-sec-title"><div><h2>So far</h2><p>Team stats from kick-off to {liveLabel(live)}, updated every minute.</p></div></div>
              <div className="mp-full">
                <TeamCompare data={data} />
                <ShotZones data={data} />
              </div>
            </>
          )}
        </>
      ) : (
        // Before kick-off: the clubs' named teams once the feed has them, then team news and (until then) the estimate.
        <>
          <UpcomingTimelineNote data={data} timeline={timeline} />
          {data.lineupsConfirmed && hasLineups && (
            <FeedLineups data={data} state={state} slotMap={slotMap} timeline={timeline} title="Confirmed line-ups" note="The teams the clubs have named, from the Premier League feed." />
          )}
          <MatchPreview data={data} />
        </>
      )}

      <div className="mp-sec-title"><div><h2>{played ? "Going into the match" : "Before kick-off"}</h2><p>{live ? (data.odds?.chances ? "Form in every competition, the last meetings, and what the bookmakers expected." : "Form in every competition and the last meetings.") : finished ? (data.competitionId === 8 ? "Form in every competition, the last meetings, and who scored FPL points here." : "Form in every competition and the last meetings.") : "Form in every competition, the last meetings, and what the bookmakers expect."}</p></div></div>
      <MatchContext data={data} />
      {finished && data.detailsAvailable && <p className="mp-foot">Momentum is each side's chance of scoring in that minute, available for Premier League matches only; team and player stats are full-match totals.</p>}
    </main>
  );
}

// /matches/fixture/:fixtureId: resolve an FPL fixture to its match and go there.
export function MatchFromFixture() {
  const { fixtureId } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch(`/api/matches/fixture/${fixtureId}/`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("We don't have this match yet."))))
      .then((d: { matchId: string }) => navigate(`/matches/${d.matchId}`, { replace: true }))
      .catch((e: Error) => setError(e.message));
  }, [fixtureId, navigate]);
  return (
    <main className="aero-page mp-page">
      {error ? <p className="mp-error" role="alert">{error} <Link to="/matches">Back to Matches</Link></p> : <div className="mp-skeleton" aria-busy="true" />}
    </main>
  );
}

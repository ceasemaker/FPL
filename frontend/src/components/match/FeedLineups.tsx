import { Crest } from "./icons";
import { MatchPitch, NowPanel } from "./MatchPitch";
import { canDrawPitch, squadSheets, type LineupPlayer, type MatchData, type MinuteState, type Slot, type Timeline } from "./matchModel";

// Line-ups read from the feed: the clubs' team sheets before kick-off, and the
// eleven, substitutions and cards while a game is on (``clock`` set). Drawn on the
// pitch when the feed gives every starter a formation slot, listed when it doesn't.

function Row({ p }: { p: LineupPlayer }) {
  return (
    <li>
      <span>{p.shirt}</span>
      <span>{p.name}{p.captain ? " (captain)" : ""}{p.minute_on != null ? `, on ${p.minute_on}′` : ""}{p.minute_off != null ? `, off ${p.minute_off}′` : ""}</span>
      <small>{p.position === "Substitute" ? "" : p.position}</small>
    </li>
  );
}

function SquadLists({ data }: { data: MatchData }) {
  return (
    <div className="mp-full mp-squads">
      {squadSheets(data).map(({ team, starters, bench, squad }) => (
        <section key={team.id} className="mp-sheet" aria-label={`${team.name} line-up`}>
          <h3><Crest team={team.id} />{team.name}{data.formations?.[team.id] && <small>{data.formations[team.id]}</small>}</h3>
          {squad.length === 0 ? <p className="mp-note">The feed has no line-up for {team.name} yet.</p>
            : starters.length === 0 ? (
              <>
                <p className="mp-note">The feed lists the matchday squad but does not say who starts.</p>
                <ul>{squad.map((p) => <Row key={p.player_id} p={p} />)}</ul>
              </>
            ) : (
              <>
                <h4>Starting eleven</h4>
                <ul>{starters.map((p) => <Row key={p.player_id} p={p} />)}</ul>
                <h4>Bench</h4>
                {bench.length === 0 ? <p className="mp-note">No substitutes listed.</p> : <ul>{bench.map((p) => <Row key={p.player_id} p={p} />)}</ul>}
              </>
            )}
        </section>
      ))}
    </div>
  );
}

export function FeedLineups({ data, state, slotMap, timeline, title, note, clock }: {
  data: MatchData; state: MinuteState; slotMap: Record<string, Slot>; timeline: Timeline; title: string; note: string; clock?: string;
}) {
  const pitch = canDrawPitch(data);
  const oneSide = squadSheets(data).some((s) => s.squad.length === 0);
  return (
    <>
      <div className="mp-sec-title"><div><h2>{title}</h2><p>{note}{pitch ? "" : oneSide ? " Only one club's team is in so far, so the teams are listed rather than drawn." : " The feed gives no formation positions, so the teams are listed rather than drawn."}</p></div></div>
      {pitch ? (
        clock
          ? <div className="mp-at"><MatchPitch data={data} state={state} slotMap={slotMap} timeline={timeline} clock={clock} label="Who is on the pitch" /><NowPanel data={data} state={state} timeline={timeline} clock={clock} score={data.score} /></div>
          : <MatchPitch data={data} state={state} slotMap={slotMap} timeline={timeline} clock="Before kick-off" label="Confirmed line-ups" />
      ) : (
        <>
          <SquadLists data={data} />
          {/* Without formation slots nobody can be counted onto the pitch, so the head count is left out. */}
          {clock && <div className="mp-at"><NowPanel data={data} state={state} timeline={timeline} clock={clock} men={false} score={data.score} /></div>}
        </>
      )}
    </>
  );
}

import { useRef } from "react";
import { EventIcon } from "./icons";
import type { MatchData, Timeline } from "./matchModel";
import { KIND_LABEL, scoreAt, scrubLayout, scrubMarks, useScrubber } from "./scrubber";

// The match as a timeline you can drag: Opta momentum per minute (home above
// the line, away below), events pinned on it, and a lime cursor. Pointer drag,
// arrow keys, pins and the jump buttons all move the same cursor (scrubber.ts).

const W = 1000, PAD_L = 44, PAD_R = 8, GAP = 14, MID = 95, AMP = 62;

export function MomentumScrubber({ data, timeline, cursor, onCursor, hasMomentum }: {
  data: MatchData; timeline: Timeline; cursor: number; onCursor: (i: number) => void; hasMomentum: boolean;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const { moments, end, events, label } = timeline;
  const { xAt, barW } = scrubLayout(timeline, W, PAD_L, PAD_R, GAP);
  const maxM = Math.max(...moments.map((m) => Math.max(m.h, m.a)), 0.0001);
  const { move, play, isPlaying, handlers } = useScrubber({ timeline, cursor, onCursor, svgRef, width: W, xAt, barW });
  const { jumps, ticks } = scrubMarks(timeline);

  const cx = xAt(cursor) + barW / 2, tag = label(cursor);
  // Without momentum (cup and European matches) the band is a slim events strip.
  const H = hasMomentum ? 170 : 96, mid = hasMomentum ? MID : 48, awayPin = H - 24;
  const pct = (x: number, total: number) => `${(x / total) * 100}%`;
  const score = scoreAt(events, cursor);

  return (
    <section className="mp-sheet mp-scrub" aria-labelledby="mp-scrub-title">
      <div className="mp-scrub-top">
        <h2 id="mp-scrub-title">Drag through the match {hasMomentum && <span className="mp-badge" title="Each side's chance of scoring in that minute">Momentum</span>}</h2>
        <div className="mp-jumps">
          <button type="button" className="mp-play" onClick={play} aria-pressed={isPlaying}>
            <EventIcon kind={isPlaying ? "pause" : "play"} size={12} />{isPlaying ? "Pause" : "Replay the match"}
          </button>
          {jumps.map(([text, i]) => <button type="button" key={text} onClick={() => move(i)}>{text}</button>)}
        </div>
      </div>
      {!hasMomentum && <p className="mp-nomom"><span className="mp-badge">No momentum</span> Momentum is available for Premier League games only; goals, cards and substitutions are below.</p>}
      <div className="mp-band-wrap">
      {/* Labels are HTML over the SVG so they stay readable when the band scales down on phones. */}
      <span className="mp-side-label" style={{ top: pct(mid - 26, H) }}>{data.home.short}</span>
      <span className="mp-side-label" style={{ top: pct(mid + 8, H) }}>{data.away.short}</span>
      <span className="mp-cursor-tag" style={{ left: pct(cx, W), top: pct(mid, H) }}>{tag}</span>
      <svg
        ref={svgRef}
        className="mp-band"
        viewBox={`0 0 ${W} ${H}`}
        role="slider"
        tabIndex={0}
        aria-label="Match minute"
        aria-valuemin={0}
        aria-valuemax={end - 1}
        aria-valuenow={cursor}
        aria-valuetext={`${tag}, ${data.home.short} ${score[0]}, ${data.away.short} ${score[1]}`}
        {...handlers}
      >
        <line className="mp-axis" x1={PAD_L} x2={W - PAD_R} y1={mid} y2={mid} />
        {hasMomentum && moments.map((m, i) => {
          const x = xAt(i), hh = (m.h / maxM) * AMP, ha = (m.a / maxM) * AMP, future = i > cursor ? " future" : "";
          return (
            <g key={i}>
              <rect className={`mp-bar-h${future}`} x={x} y={MID - hh} width={barW} height={Math.max(hh, 0.6)} rx="1" />
              <rect className={`mp-bar-a${future}`} x={x} y={MID} width={barW} height={Math.max(ha, 0.6)} rx="1" />
            </g>
          );
        })}
        {events.map((e, k) => (
          <g key={k} className="mp-pin" data-pin={e.idx} transform={`translate(${xAt(e.idx) + barW / 2 - 9},${e.team === data.home.id ? 6 : awayPin})`}>
            <title>{`${e.minute}′ ${KIND_LABEL[e.kind] ?? e.kind}: ${e.player}`}</title>
            <rect className="mp-pin-bg" width="18" height="18" rx="4" />
            <EventIcon kind={e.kind} size={18} />
          </g>
        ))}
        <line className="mp-cursor" x1={cx} x2={cx} y1="24" y2={awayPin} />
      </svg>
      <div className="mp-ticks" aria-hidden="true">{ticks.map(([i, t]) => <span key={t} style={{ left: pct(xAt(i), W) }}>{t}</span>)}</div>
      </div>
      <div className="mp-legend">
        {hasMomentum && <><span><i className="mp-swatch home" />{data.home.short} momentum (above the line)</span>
        <span><i className="mp-swatch away" />{data.away.short} momentum (below)</span></>}
        {!hasMomentum && <span>{data.home.short} events above the line, {data.away.short} below</span>}
        <span><EventIcon kind="goal" size={13} />Goal</span>
        <span><EventIcon kind="yellow" size={13} />Yellow</span>
        <span><EventIcon kind="second_yellow" size={13} />Second yellow</span>
        <span><EventIcon kind="sub" size={13} />Substitution</span>
      </div>
    </section>
  );
}

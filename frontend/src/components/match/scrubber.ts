// The momentum band's geometry and controls, shared by the classic
// MomentumScrubber and The Pink's. Pointer drag, the slider keys, pins and
// the jump buttons all move the same cursor.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import type { Timeline, TimelineEvent } from "./matchModel";

export const KIND_LABEL: Record<string, string> = { goal: "Goal", yellow: "Yellow card", second_yellow: "Second yellow", red: "Red card", sub: "Substitution", var: "VAR" };

// x of moment i in a band `width` wide, with a small gap at half-time.
export function scrubLayout(t: Timeline, width: number, padL: number, padR: number, gap: number) {
  const usable = width - padL - padR - gap;
  const xAt = (i: number) => padL + (i / t.end) * usable + (i >= t.halfIndex ? gap : 0);
  const barW = Math.max(1, usable / t.end - 1.2);
  return { usable, xAt, barW };
}

// The classic band's keys; The Pink also takes Up and Down, as a slider should.
export const CLASSIC_KEYS: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, PageUp: 5, PageDown: -5 };
export const SLIDER_KEYS: Record<string, number> = { ...CLASSIC_KEYS, ArrowUp: 1, ArrowDown: -1 };

export function useScrubber({ timeline, cursor, onCursor, svgRef, width, xAt, barW, keys = CLASSIC_KEYS }: {
  timeline: Timeline; cursor: number; onCursor: (i: number) => void; svgRef: RefObject<SVGSVGElement>;
  width: number; xAt: (i: number) => number; barW: number; keys?: Record<string, number>;
}) {
  const { end } = timeline;
  const dragging = useRef(false);
  const playing = useRef<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const stop = () => {
    if (playing.current !== null) cancelAnimationFrame(playing.current);
    playing.current = null;
    setIsPlaying(false);
  };
  useEffect(() => stop, []);

  const fromPointer = (clientX: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * width;
    let best = 0, d = Infinity;
    for (let i = 0; i < end; i++) { const dd = Math.abs(xAt(i) + barW / 2 - x); if (dd < d) { d = dd; best = i; } }
    return best;
  };
  const move = (i: number) => { stop(); onCursor(Math.max(0, Math.min(end - 1, i))); };

  const play = () => {
    if (playing.current !== null) { stop(); return; }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { onCursor(end - 1); return; }
    const from = cursor >= end - 1 ? 0 : cursor;
    const duration = 9000 * (1 - from / end);
    let start: number | null = null;
    const tick = (t: number) => {
      start ??= t;
      const k = Math.min(1, (t - start) / duration);
      onCursor(Math.round(from + (end - 1 - from) * k));
      if (k < 1) playing.current = requestAnimationFrame(tick); else stop();
    };
    setIsPlaying(true);
    playing.current = requestAnimationFrame(tick);
  };

  const handlers = {
    onPointerDown: (ev: PointerEvent<SVGSVGElement>) => {
      const pin = (ev.target as Element).closest("[data-pin]");
      if (pin) { move(Number(pin.getAttribute("data-pin"))); return; }
      dragging.current = true;
      ev.currentTarget.setPointerCapture(ev.pointerId);
      move(fromPointer(ev.clientX));
    },
    onPointerMove: (ev: PointerEvent<SVGSVGElement>) => { if (dragging.current) move(fromPointer(ev.clientX)); },
    onPointerUp: () => { dragging.current = false; },
    onKeyDown: (ev: KeyboardEvent<SVGSVGElement>) => {
      const step = keys[ev.key];
      if (step) { move(cursor + step); ev.preventDefault(); }
      if (ev.key === "Home") { move(0); ev.preventDefault(); }
      if (ev.key === "End") { move(end - 1); ev.preventDefault(); }
    },
  };
  return { move, play, isPlaying, handlers };
}

// The jump buttons (kick-off, half-time, the red card, full time) and the axis ticks.
export function scrubMarks(t: Timeline) {
  const { moments, end, halfIndex, events, indexOf } = t;
  const red = events.find((e) => e.kind === "second_yellow" || e.kind === "red");
  const jumps: [string, number][] = [["Kick-off", 0], ["Half-time", halfIndex - 1], ...(red ? [[`Red card ${red.minute}′`, red.idx] as [string, number]] : []), ["Full time", end - 1]];
  const extraTime = moments.some((m) => m.period === 3);
  const ticks: [number, string][] = [[0, "0′"], [indexOf(15, 1), "15′"], [indexOf(30, 1), "30′"], [halfIndex, "HT"], [indexOf(60, 2), "60′"], [indexOf(75, 2), "75′"],
    ...(extraTime ? [[indexOf(91, 3), "90′"] as [number, string]] : []), [end - 1, extraTime ? "AET" : "FT"]];
  return { jumps, ticks };
}

// The score once every goal up to moment `cursor` has gone in.
export const scoreAt = (events: TimelineEvent[], cursor: number) =>
  events.filter((e) => e.kind === "goal" && e.idx <= cursor).reduce<[number, number]>((s, g) => [g.home ?? s[0], g.away ?? s[1]], [0, 0]);

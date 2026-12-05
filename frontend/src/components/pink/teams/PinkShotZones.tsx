import { useId } from "react";
import { colour } from "../../../styles/tokens";

// Shot zones for The Pink club page: where a side's shots were taken from and
// where its shots on target went, with the meaning written on the drawing.
//
// The classic page (and the match page) use ZonesPanel from
// components/match/MatchSections. That component is shared with the match
// page, which another change is restyling, so this is a separate drawing of
// the same stat keys. Reconcile the two once both have landed.

export interface ZoneSide { name: string; stats: Record<string, number | null>; goals: number; games: number }

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const GOAL_CELLS = [["HighLeft", "HighCentre", "HighRight"], ["LowLeft", "LowCentre", "LowRight"]];
// Halftone dot radius for tone steps 20 / 40 / 60 / 80 on a 4px grid.
const DOT_R = [0, 1, 1.3, 1.55, 1.8];

export function PinkShotZones({ side, label }: { side: ZoneSide; label: string }) {
  const id = useId().replace(/:/g, "");
  const st = side.stats;
  const L = n(st.attBxLeft), C = n(st.attBxCentre), R = n(st.attBxRight);
  const inBox = n(st.attemptsIbox), out = n(st.attemptsObox), shots = n(st.totalScoringAtt);
  const onTarget = n(st.ontargetScoringAtt);
  const unplaced = Math.max(0, inBox - L - C - R);
  const max = Math.max(L, C, R, out, 1);
  const tone = (v: number) => (v <= 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
  const fill = (v: number) => (tone(v) ? `url(#${id}-t${tone(v)})` : colour.ink);

  // Each zone's count sits on a pale patch, so it reads over the dots.
  const zone = (x: number, y: number, w: number, h: number, v: number, word: string, patch = 66) => (
    <g key={word}>
      <rect x={x} y={y} width={w} height={h} fill={fill(v)} stroke={colour.text} strokeWidth="1" />
      <rect x={x + w / 2 - patch / 2} y={y + h / 2 - 24} width={patch} height="44" fill={colour.surface} stroke={colour.text} strokeWidth="1" />
      <text x={x + w / 2} y={y + h / 2 + 2} textAnchor="middle" className="tm-z-num" fill={colour.text}>{v}</text>
      <text x={x + w / 2} y={y + h / 2 + 16} textAnchor="middle" className="tm-z-word" fill={colour.text}>{word}</text>
    </g>
  );

  const goalCell = (k: string, col: number, row: number) => {
    const g = n(st[`attGoal${k}`]), s = n(st[`attSv${k}`]), total = g + s;
    const x = 130 + col * 60, y = 34 + row * 40;
    const scored = g > 0;
    return (
      <g key={k}>
        <rect x={x} y={y} width="60" height="40" fill={scored ? colour.text : colour.surface} stroke={scored ? colour.ink : colour.text} strokeWidth="1" />
        <text x={x + 30} y={y + (scored ? 19 : 26)} textAnchor="middle" className="tm-z-cell" fill={scored ? colour.ink : colour.text}>{total}</text>
        {scored && <text x={x + 30} y={y + 33} textAnchor="middle" className="tm-z-small" fill={colour.ink}>{g} scored</text>}
      </g>
    );
  };

  const description = `${label}: ${shots} shots in ${side.games} game${side.games === 1 ? "" : "s"}. From inside the box ${inBox} (left ${L}, centre ${C}, right ${R}${unplaced ? `, ${unplaced} not placed` : ""}), from outside the box ${out}. ${onTarget} on target, ${side.goals} scored.`;

  return (
    <figure className="tm-zones">
      <svg viewBox="0 0 440 300" role="img" aria-label={description}>
        <defs>
          {DOT_R.slice(1).map((r, i) => (
            <pattern key={r} id={`${id}-t${i + 1}`} width="4" height="4" patternUnits="userSpaceOnUse">
              <rect width="4" height="4" fill={colour.ink} />
              <circle cx="2" cy="2" r={r} fill={colour.text} />
            </pattern>
          ))}
        </defs>

        {/* The goal, seen from the pitch: shots on target by where they went. */}
        <text x="20" y="20" className="tm-z-label" fill={colour.text}>On target: where they went</text>
        <text x="420" y="20" textAnchor="end" className="tm-z-label" fill={colour.text}>{onTarget} on target, {side.goals} scored</text>
        {GOAL_CELLS.flatMap((row, r) => row.map((k, c) => goalCell(k, c, r)))}
        <rect x="130" y="34" width="180" height="80" fill="none" stroke={colour.text} strokeWidth="3" />
        <text x="120" y="58" textAnchor="end" className="tm-z-small" fill={colour.text}>Black box:</text>
        <text x="120" y="72" textAnchor="end" className="tm-z-small" fill={colour.text}>at least one</text>
        <text x="120" y="86" textAnchor="end" className="tm-z-small" fill={colour.text}>went in</text>

        {/* The pitch below the goal line: where the shots were taken from. */}
        <line x1="20" x2="420" y1="114" y2="114" stroke={colour.text} strokeWidth="2" />
        <text x="20" y="134" className="tm-z-label" fill={colour.text}>Taken from</text>
        <text x="20" y="150" className="tm-z-small" fill={colour.text}>inside the box</text>
        {zone(110, 114, 220 / 3, 96, L, "left")}
        {zone(110 + 220 / 3, 114, 220 / 3, 96, C, "centre")}
        {zone(110 + 440 / 3, 114, 220 / 3, 96, R, "right")}
        {zone(20, 210, 400, 74, out, "outside the box", 120)}
        <text x="420" y="134" textAnchor="end" className="tm-z-small" fill={colour.text}>Darker dots:</text>
        <text x="420" y="148" textAnchor="end" className="tm-z-small" fill={colour.text}>more shots</text>
      </svg>
      <figcaption className="pink-note">
        {shots} shots in {side.games} game{side.games === 1 ? "" : "s"}: {inBox} inside the box, {out} outside.
        {unplaced > 0 ? ` ${unplaced} of the shots inside the box aren't placed left, centre or right.` : ""}
      </figcaption>
    </figure>
  );
}

// Chart Lab's ranking, printed for The Pink: each player's name on its own
// line, a halftone bar under it on a Pressed Pink track with a black end cap,
// and the number printed beside the bar. Drawn as SVG (not HTML) so the
// lab's PNG export still serialises exactly what is on screen. Colours come
// from styles/tokens.ts, which returns the ink and papers in the preview.
import { useId } from "react";
import { colour } from "../../../styles/tokens";
import type { BarItem } from "../../chartLab/LabCharts";

const ink = colour.text;
const track = colour.raised;
const faded = colour.textDim;

export const PINK_FONT = {
  text: "'Sofia Sans', system-ui, sans-serif",
  table: "'Sofia Sans Semi Condensed', 'Sofia Sans', system-ui, sans-serif",
  banner: "'Sofia Sans Extra Condensed', 'Arial Narrow', sans-serif",
};

// Halftone screens as SVG patterns: ink dots on a 4px grid, as in
// pink-tokens.css (--tone-40/60/80 fill 34%, 46% and 58% of the cell).
const TONES = { 40: 0.96, 60: 1.3, 80: 1.64 } as const;
export function HalftoneDefs({ id }: { id: string }) {
  return (
    <defs>
      {Object.entries(TONES).map(([tone, r]) => (
        <pattern key={tone} id={`${id}-tone-${tone}`} width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r={r} fill={ink} />
        </pattern>
      ))}
    </defs>
  );
}

// Lines in a one-ink trend chart differ by dash as well as weight.
const DASHES = [undefined, "7 4", "2 3", "10 3 2 3", "4 4", "1 2"];
export const pinkDash = (index: number) => DASHES[index % DASHES.length];

const clip = (text: string, n: number) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

export function PinkBarChart({ items, format, compact, stacked, label }: {
  items: BarItem[];
  format: (value: number) => string;
  compact: boolean;
  stacked: boolean;
  label: string;
}) {
  const id = useId().replace(/:/g, "");
  const w = compact ? 360 : 720;
  const valueW = compact ? 58 : 76;
  const nameSize = compact ? 15 : 15.5;
  const rowH = compact ? 46 : 44;
  const barH = 12;
  const trackW = w - valueW;
  const min = Math.min(0, ...items.map((i) => i.value));
  const max = Math.max(0, ...items.map((i) => i.value));
  const span = max - min || 1;
  const X = (v: number) => ((v - min) / span) * trackW;
  const zero = X(0);
  const maxName = compact ? 26 : 34;
  const h = items.length * rowH + 4;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="lab-svg pink-lab-bars" role="img" aria-label={label} fontFamily={PINK_FONT.text}>
      <HalftoneDefs id={id} />
      {items.map((item, i) => {
        const top = i * rowH;
        const nameY = top + 17;
        const barY = top + 25;
        const end = X(item.value);
        const x0 = Math.min(zero, end);
        const bw = Math.max(1, Math.abs(end - zero));
        const name = clip(item.label, maxName);
        return (
          <g key={item.id}>
            <text x={0} y={nameY} fontSize={nameSize} fontWeight={item.highlighted ? 900 : 800} fill={ink}>
              {name}
              {item.detail && (
                <tspan fontFamily={PINK_FONT.table} fontSize={compact ? 12.5 : 13} fontWeight={600} fill={faded}>{`  ${clip(item.detail, compact ? 24 : 44)}`}</tspan>
              )}
              {item.highlighted && <tspan fontFamily={PINK_FONT.table} fontSize="11" fontWeight={700} fill={ink}>{"  · picked"}</tspan>}
            </text>
            <rect x={0} y={barY} width={trackW} height={barH} fill={track} />
            <rect x={x0} y={barY} width={bw} height={barH} fill={`url(#${id}-tone-${item.highlighted ? 80 : 60})`}>
              <title>{`${item.label} (${item.detail}): ${format(item.value)}`}</title>
            </rect>
            <line x1={end} x2={end} y1={barY} y2={barY + barH} stroke={ink} strokeWidth={2} />
            <text x={w} y={barY + barH - 0.5} textAnchor="end" fontFamily={PINK_FONT.banner} fontSize={compact ? 20 : 21} fontWeight={800} fill={ink}>
              {format(item.value)}
            </text>
            <line x1={0} x2={w} y1={top + rowH - 0.5} y2={top + rowH - 0.5} stroke={ink} strokeOpacity={0.28} />
          </g>
        );
      })}
      {min < 0 && <line x1={zero} x2={zero} y1={0} y2={h - 4} stroke={ink} strokeWidth={1} />}
    </svg>
  );
}

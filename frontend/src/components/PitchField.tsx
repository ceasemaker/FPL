import { useLayoutEffect, useRef, useState } from "react";
import { LogoMark } from "./Navigation";
import "./PitchField.css";

// The pitch in perspective, as a camera behind the near touchline sees it:
// the far end is narrower, circles are flattened, and two white AeroFPL boards
// stand either side of a netted goal on the far goal line. It fills its
// parent (which must be position: relative) and sits behind the players, so
// any screenshot of a squad carries where it came from.
//
// Flat pitch coordinates are metres: x across (-34..34), d down the pitch from
// the far goal line (0) to the bottom edge of the scene (LMAX).

const R = 0.7;      // far width as a share of near width
const LMAX = 72;    // metres of grass shown
const BAND = 5.25;  // mown stripe depth
const ROFF = 4;     // run-off beyond the touchlines

const Globe = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#111214" strokeWidth="2" aria-hidden="true" focusable="false">
    <circle cx="12" cy="12" r="10" />
    <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20" />
  </svg>
);

let uid = 0;

export function PitchField() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [id] = useState(() => `pf${++uid}`);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (!size || size.w === 0) return <div className="pf" ref={ref} aria-hidden="true" />;

  const { w: W, h: H } = size;
  const desk = W >= 600;
  const y0 = desk ? 62 : 46;           // screen y of the far goal line
  const nearW = W * 0.98;
  const widthAt = (d: number) => 1 / (1 / R - (d / LMAX) * (1 / R - 1));
  const yAt = (d: number) => y0 + ((widthAt(d) - R) / (1 - R)) * (H - y0);
  const xAt = (x: number, d: number) => W / 2 + (x / 34) * (nearW / 2) * widthAt(d);
  const pt = (x: number, d: number) => `${xAt(x, d).toFixed(1)},${yAt(d).toFixed(1)}`;
  const poly = (pts: [number, number][]) => pts.map(([x, d]) => pt(x, d)).join(" ");

  const bands: JSX.Element[] = [];
  for (let d = -6, i = 0; d < LMAX; d += BAND, i++) {
    const e = Math.min(d + BAND, LMAX);
    bands.push(<polygon key={i} points={poly([[-34 - ROFF, d], [34 + ROFF, d], [34 + ROFF, e], [-34 - ROFF, e]])} fill={i % 2 ? "#2a8247" : "#25763f"} />);
  }
  const edge = poly([[-34 - ROFF, -6], [34 + ROFF, -6], [34 + ROFF, LMAX], [-34 - ROFF, LMAX]]);

  // Markings. The scene is taller than a real half pitch (the player cards
  // need the room), so boxes are drawn shallower and circles as flattened
  // ellipses in screen space, which is how a pitch lying flat looks.
  const BOX = 12, SIX = 4.2, SPOT = 8.6;
  const ell = (d: number, rM: number, a0: number, a1: number, flat = 0.42, n = 56) => {
    const cx = xAt(0, d), cy = yAt(d), rx = rM * (nearW / 68) * widthAt(d), ry = rx * flat;
    const out: string[] = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * (i / n);
      out.push(`${(cx + rx * Math.cos(a)).toFixed(1)},${(cy + ry * Math.sin(a)).toFixed(1)}`);
    }
    return out.join(" ");
  };
  const arc = (cx: number, cd: number, r: number, a0: number, a1: number, n = 8) => {
    const out: [number, number][] = [];
    for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * (i / n); out.push([cx + r * Math.cos(a), cd + r * Math.sin(a)]); }
    return poly(out);
  };
  const D = Math.acos((BOX - SPOT) / 9.15);
  const lines = [
    poly([[-34, LMAX], [-34, 0], [34, 0], [34, LMAX]]),
    poly([[-34, 52.5], [34, 52.5]]),
    poly([[-20.16, 0], [-20.16, BOX], [20.16, BOX], [20.16, 0]]),
    poly([[-9.16, 0], [-9.16, SIX], [9.16, SIX], [9.16, 0]]),
    ell(SPOT, 9.15, Math.PI / 2 - D, Math.PI / 2 + D, 0.42, 24),
    ell(52.5, 9.15, 0, Math.PI * 2),
    arc(-34, 0, 1, 0, Math.PI / 2),
    arc(34, 0, 1, Math.PI / 2, Math.PI),
  ];
  const spot = (d: number) => <ellipse cx={xAt(0, d)} cy={yAt(d)} rx={2.2 * widthAt(d)} ry={1.6 * widthAt(d)} fill="rgba(255,255,255,.8)" />;

  // The goal, a little larger than life so it reads at phone size.
  const gw = 7.32 * 1.7, gh = desk ? 30 : 22, gx0 = xAt(-gw / 2, 0), gx1 = xAt(gw / 2, 0), gy = yAt(0), back = 6;

  // Boards stand just behind the goal line, either side of the goal.
  const bh = desk ? 40 : 28, gap = desk ? 12 : 6;
  const bw = Math.max(0, Math.min(desk ? 210 : 132, gx0 - gap - xAt(-34, 0) + 20));
  const boardTop = gy - bh - (desk ? 3 : 2);

  return (
    <div className={`pf${desk ? " pf-desk" : ""}`} ref={ref} aria-hidden="true">
      <svg className="pf-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H}>
        <defs>
          <clipPath id={`${id}-clip`}><polygon points={edge} /></clipPath>
          <linearGradient id={`${id}-haze`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#000" stopOpacity=".28" />
            <stop offset=".45" stopColor="#000" stopOpacity=".05" />
            <stop offset="1" stopColor="#fff" stopOpacity=".05" />
          </linearGradient>
          <pattern id={`${id}-net`} width="6" height="6" patternUnits="userSpaceOnUse">
            <path d="M0 0L6 6M6 0L0 6" stroke="rgba(255,255,255,.4)" strokeWidth=".8" />
          </pattern>
        </defs>
        <g>{bands}</g>
        <rect width={W} height={H} fill={`url(#${id}-haze)`} clipPath={`url(#${id}-clip)`} />
        <g fill="none" stroke="rgba(255,255,255,.72)" strokeWidth={desk ? 2.2 : 1.6} strokeLinejoin="round">
          {lines.map((p, i) => <polyline key={i} points={p} />)}
        </g>
        {spot(SPOT)}
        {spot(52.5)}
        <polygon points={`${gx0 + back},${gy - gh - back} ${gx1 - back},${gy - gh - back} ${gx1},${gy - gh} ${gx0},${gy - gh}`} fill={`url(#${id}-net)`} />
        <rect x={gx0 + back} y={gy - gh - back} width={gx1 - gx0 - 2 * back} height={gh} fill={`url(#${id}-net)`} />
        <path d={`M${gx0},${gy} V${gy - gh} H${gx1} V${gy}`} fill="none" stroke="#fff" strokeWidth={desk ? 3.5 : 2.5} strokeLinejoin="round" />
      </svg>
      {bw > 60 && (
        <>
          <div className="pf-board" style={{ left: gx0 - gap - bw, width: bw, height: bh, top: boardTop }}>
            <LogoMark size={desk ? 22 : 16} />AeroFPL
          </div>
          <div className="pf-board" style={{ left: gx1 + gap, width: bw, height: bh, top: boardTop }}>
            <Globe size={desk ? 19 : 14} />aerofpl.net
          </div>
        </>
      )}
    </div>
  );
}

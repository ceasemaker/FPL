import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { useNavigate } from "react-router-dom";
import type { TeamMatch } from "../../../pages/teamPageModel";
import { colour } from "../../../styles/tokens";
import { compById } from "../../match/competitions";
import { RESULT } from "./PinkTeamParts";

// Game-by-game xG in ink and halftone: the club's xG rises from the line in
// solid ink, the opponent's hangs below it in a dot screen. Every figure is
// printed, and each game is a link to its match page. Drawn with tokens.ts.

const MIN_COL = 44;        // also the touch target width
const BAR = 82;            // the tallest bar, each way, in px
const TOP = 22, NUM = 20, LABEL = 40;
const HEIGHT = TOP + BAR * 2 + NUM + LABEL;

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export function PinkXgChart({ matches, team }: { matches: TeamMatch[]; team: { name: string; short: string } }) {
  const navigate = useNavigate();
  const [ref, width] = useWidth();
  const dots = `tm-xg-dots-${useId().replace(/:/g, "")}`;
  const col = Math.max(MIN_COL, width ? width / matches.length : MIN_COL);
  const total = Math.ceil(col * matches.length);
  const max = Math.max(1.5, ...matches.map((m) => Math.max(m.for?.expectedGoals ?? 0, m.against?.expectedGoals ?? 0)));
  const base = TOP + BAR;
  const barW = Math.min(26, col * 0.56);
  const open = (e: MouseEvent, id: string) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); navigate(`/matches/${id}`); };

  return (
    <div ref={ref} className="pink-scroll-x tm-xg">
      <svg width={total} height={HEIGHT} role="group" aria-label={`Expected goals for ${team.name} and their opponents, game by game, oldest first`}>
        <defs>
          <pattern id={dots} width="4" height="4" patternUnits="userSpaceOnUse">
            <rect width="4" height="4" fill={colour.ink} />
            <circle cx="2" cy="2" r="1.25" fill={colour.text} />
          </pattern>
        </defs>
        {matches.map((m, i) => {
          const f = m.for?.expectedGoals ?? 0, a = m.against?.expectedGoals ?? 0;
          const hf = (f / max) * BAR, ha = (a / max) * BAR;
          const x = i * col, cx = x + col / 2;
          const comp = compById(m.competitionId, m.competition);
          const opp = m.home ? m.opp.short.toUpperCase() : m.opp.short.toLowerCase();
          const label = `${m.home ? "Home to" : "Away at"} ${m.opp.name}, ${comp.name}: ${m.res ? RESULT[m.res].toLowerCase() : "played"} ${m.gf}–${m.ga}. xG ${f.toFixed(2)} to ${a.toFixed(2)}.`;
          return (
            <a key={m.matchId} href={`/matches/${m.matchId}`} onClick={(e) => open(e, m.matchId)} aria-label={label} className="tm-xg-col">
              <title>{label}</title>
              <rect className="tm-xg-hit" x={x} y={0} width={col} height={HEIGHT} />
              <text x={cx} y={base - hf - 6} textAnchor="middle" className="tm-xg-num" fill={colour.text}>{f.toFixed(1)}</text>
              <rect x={cx - barW / 2} y={base - hf} width={barW} height={Math.max(hf, 1)} fill={colour.text} />
              <rect x={cx - barW / 2} y={base} width={barW} height={Math.max(ha, 1)} fill={`url(#${dots})`} stroke={colour.text} strokeWidth="1" />
              <text x={cx} y={base + ha + 15} textAnchor="middle" className="tm-xg-num" fill={colour.text}>{a.toFixed(1)}</text>
              <text x={cx} y={HEIGHT - LABEL + 16} textAnchor="middle" className="tm-xg-opp" fill={colour.text}>{opp}</text>
              <text x={cx} y={HEIGHT - 6} textAnchor="middle" className="tm-xg-res" fill={colour.text}>{m.res ?? ""}</text>
            </a>
          );
        })}
        <line x1="0" x2={total} y1={base} y2={base} stroke={colour.text} strokeWidth="1.5" />
      </svg>
    </div>
  );
}

export function XgKey({ team }: { team: string }) {
  return (
    <p className="tm-key" aria-hidden="true">
      <span><i className="pink-tone-solid" />{team} xG, above the line</span>
      <span><i className="pink-tone-40" />Opponent xG, below</span>
      <span>Under each game: the opponent (capitals home, lower case away) and the result</span>
    </p>
  );
}

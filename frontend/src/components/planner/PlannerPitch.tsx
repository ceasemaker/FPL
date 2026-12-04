import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { projected, swapPlayers, type ChipKey, type Clash, type Lineup, type PlannerData, type PlannerPlayer } from "./planModel";
import "./PlannerPitch.css";
import { PitchBrand } from "../PitchBrand";

// The planner's squad on a pitch, laid out like FPL's Pick Team: the XI in
// formation rows, the bench underneath in substitution order. Tap a player for
// their options; "Substitute" then highlights who they can legally swap with.

const SHIRT = "https://fantasy.premierleague.com/dist/img/shirts/standard/shirt_";
const ROWS = ["GKP", "DEF", "MID", "FWD"] as const;
// One colour per game, so two games' lines can be told apart.
const CLASH_COLOURS = ["var(--aero-lime)", "var(--aero-info)", "var(--aero-warn)", "var(--aero-cup)"];

interface Seg { x1: number; y1: number; x2: number; y2: number; colour: string; title: string }

interface Props {
  data: PlannerData;
  gw: number;
  sheet: Lineup;
  byId: Map<number, PlannerPlayer>;
  chip?: ChipKey;
  newIds: Set<number>;
  selling: number | null;
  onChange: (sheet: Lineup) => void;
  onSell: (id: number) => void;
  // Games where squad players face each other; each pair is joined by a line.
  clashes?: Clash[];
}

export function PlannerPitch({ data, gw, sheet, byId, chip, newIds, selling, onChange, onSell, clashes = [] }: Props) {
  const [menu, setMenu] = useState<number | null>(null);
  const [subbing, setSubbing] = useState<number | null>(null);
  const [segs, setSegs] = useState<Seg[]>([]);
  const root = useRef<HTMLDivElement>(null);

  // Lines between opponents: measured from where the shirts actually sit, and
  // measured again whenever the pitch changes size.
  const clashKey = JSON.stringify(clashes);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const at = (id: number) => {
        const shirt = el.querySelector(`[data-pid="${id}"] .pp-shirt`);
        if (!shirt) return null;
        const r = shirt.getBoundingClientRect();
        return { x: r.left - box.left + r.width / 2, y: r.top - box.top + r.height / 2 };
      };
      const next: Seg[] = [];
      clashes.forEach((g, i) => {
        const colour = CLASH_COLOURS[i % CLASH_COLOURS.length];
        for (const h of g.homePlayers) for (const a of g.awayPlayers) {
          const p = at(h), q = at(a);
          if (p && q) next.push({ x1: p.x, y1: p.y, x2: q.x, y2: q.y, colour, title: `${g.home} v ${g.away}: ${byId.get(h)?.name} against ${byId.get(a)?.name}` });
        }
      });
      setSegs(next);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clashKey, sheet, gw, subbing, byId]);

  // Escape or a tap outside the pitch closes the menu and cancels a substitution.
  useEffect(() => {
    const close = () => { setMenu(null); setSubbing(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    const onDown = (e: PointerEvent) => { if (root.current && !root.current.contains(e.target as Node)) close(); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); };
  }, []);
  useEffect(() => { setMenu(null); setSubbing(null); }, [gw]);

  const tap = (id: number) => {
    if (subbing != null) {
      const next = swapPlayers(sheet, subbing, id, byId);
      if (next) onChange(next);
      setSubbing(null);
      setMenu(null);
      return;
    }
    setMenu(menu === id ? null : id);
  };

  const card = (id: number, benchSlot?: string) => {
    const p = byId.get(id);
    if (!p) return null;
    const target = subbing != null && subbing !== id && swapPlayers(sheet, subbing, id, byId) != null;
    const dimmed = subbing != null && subbing !== id && !target;
    const flagged = p.status !== "a";
    const pts = projected(data, id, gw);
    const fixtures = data.fixtures[p.team]?.[String(gw)]?.fixtures ?? [];
    const opp = fixtures.length ? fixtures.map((f) => `${f.opp} (${f.home ? "H" : "A"})`).join(", ") : "No game";
    const cls = ["pp-card", newIds.has(id) && "is-new", subbing === id && "subbing", target && "target", dimmed && "dimmed", selling === id && "selling"].filter(Boolean).join(" ");
    return (
      <div className={`pp-slot${menu === id ? " open" : ""}`} key={id} data-pid={id}>
        {benchSlot && <span className="pp-bench-label">{benchSlot}</span>}
        <button type="button" className={cls} onClick={() => tap(id)} aria-haspopup="menu" aria-expanded={menu === id}
          aria-label={`${p.name}, ${p.teamShort}, ${opp}${pts != null ? `, ${pts.toFixed(1)} projected` : ""}${sheet.captain === id ? ", captain" : sheet.vice === id ? ", vice-captain" : ""}`}>
          {sheet.captain === id && <span className="pp-arm c" title={chip === "3xc" ? "Triple captain" : "Captain"}>{chip === "3xc" ? "3×" : "C"}</span>}
          {sheet.vice === id && <span className="pp-arm v" title="Vice-captain">V</span>}
          {flagged && <span className={`pp-flag s-${p.status}`} title={p.news || "Flagged by FPL"}>{p.chance != null ? `${p.chance}%` : "Out"}</span>}
          <img className="pp-shirt" src={`${SHIRT}${p.team}${p.position === "GKP" ? "_1" : ""}-110.webp`} alt="" width={56} height={56} loading="lazy" />
          <span className="pp-name">{p.name}{newIds.has(id) && <i className="pp-new">New</i>}</span>
          <span className="pp-info"><span className="pp-opp">{opp}</span><b>{pts != null ? pts.toFixed(1) : "–"}</b></span>
        </button>
        {menu === id && (
          <div className="pp-menu" role="menu">
            <button type="button" role="menuitem" onClick={() => { setSubbing(id); setMenu(null); }}>Substitute</button>
            <button type="button" role="menuitem" onClick={() => { onSell(id); setMenu(null); }}>{selling === id ? "Cancel sale" : "Sell"}</button>
            {sheet.xi.includes(id) && sheet.captain !== id && (
              <button type="button" role="menuitem" onClick={() => { onChange({ ...sheet, captain: id, vice: sheet.vice === id ? sheet.captain : sheet.vice }); setMenu(null); }}>Make captain</button>
            )}
            {sheet.xi.includes(id) && sheet.vice !== id && (
              <button type="button" role="menuitem" onClick={() => { onChange({ ...sheet, vice: id, captain: sheet.captain === id ? sheet.vice : sheet.captain }); setMenu(null); }}>Make vice-captain</button>
            )}
            <Link role="menuitem" to={`/players/${id}`}>Player page</Link>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="pp" ref={root}>
      {subbing != null && (
        <p className="pp-hint" role="status">Choose who {byId.get(subbing)?.name} swaps with. <button type="button" onClick={() => setSubbing(null)}>Cancel</button></p>
      )}
      {segs.length > 0 && (
        <svg className="pp-clash-lines" aria-hidden="true">
          {segs.map((s, i) => (
            <g key={i} style={{ color: s.colour }}>
              <title>{s.title}</title>
              <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} />
              <circle cx={s.x1} cy={s.y1} r={4} />
              <circle cx={s.x2} cy={s.y2} r={4} />
            </g>
          ))}
        </svg>
      )}
      <div className="pp-pitch">
        <svg className="pp-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <rect x="1" y="1" width="98" height="98" />
          <rect x="22" y="1" width="56" height="17" />
          <rect x="37" y="1" width="26" height="6" />
          <path d="M40 18a10 6 0 0 0 20 0" />
          <path d="M1 99h98" />
          <path d="M38 99a12 9 0 0 1 24 0" />
        </svg>
        <PitchBrand />
        {ROWS.map((pos) => (
          <div className="pp-row" key={pos}>{sheet.xi.filter((id) => byId.get(id)?.position === pos).map((id) => card(id))}</div>
        ))}
      </div>
      <div className={`pp-bench${chip === "bboost" ? " boosted" : ""}`} aria-label="Bench">
        <span className="pp-bench-title">{chip === "bboost" ? "Bench (Bench Boost: these score too)" : "Bench"}</span>
        <div className="pp-row">{sheet.bench.map((id, i) => card(id, i === 0 ? "GK" : String(i)))}</div>
      </div>
    </div>
  );
}

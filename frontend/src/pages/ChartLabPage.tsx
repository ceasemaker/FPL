import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart,
  formatValue,
  LineChart,
  ScatterChart,
  SERIES_COLORS,
  seriesDash,
  type BarItem,
  type LineSeries,
  type ScatterPoint,
} from "../components/chartLab/LabCharts";
import { DEFAULT_USAGE, useUsageView, type UsageConfig } from "../components/chartLab/UsageView";
import { DEFAULT_CHANGES, useChangesView, type ChangesConfig } from "../components/chartLab/ChangesView";
import { DEFAULT_HOLDUP, useHoldupView, type HoldupConfig } from "../components/chartLab/HoldupView";
import { DEFAULT_CLUTCH, useClutchView, type ClutchConfig } from "../components/chartLab/ClutchView";
import { useNarrow } from "../components/chartLab/hooks";
import { describeFormula, formulaTitle, POSITION_WORDS, sameFormula } from "../components/chartLab/plainLabels";
import { compileFormula, FORMULA_FUNCTIONS, type StatValues } from "../utils/formula";
import "./ChartLabPage.css";
import { colour } from "../styles/tokens";
import { isPink } from "../edition";
import { LabsHeader } from "../components/pink/labs/LabsHeader";

// Chart Lab, adapted from the A.R.G.U.S. Chart Lab in the power_rankings
// repo: trend / scatter / bar charts, saved charts and PNG export. The FPL
// version replaces the fixed metric list with free-form formulas over the
// season's base stats.

type Mode = "scatter" | "bars" | "trend" | "usage" | "changes" | "holdup" | "clutch";
type Position = "ALL" | "GKP" | "DEF" | "MID" | "FWD";

interface Metric { key: string; label: string; seasonOnly?: boolean }
interface LabPlayer { id: number; name: string; full_name: string; team: string | null; position: string; values: StatValues }
interface PlayersPayload { latest_gameweek: number; metrics: Metric[]; players: LabPlayer[] }
interface SeriesPayload { series: { id: number; name: string; team: string | null; points: { gameweek: number; values: StatValues }[] }[] }

interface LabConfig {
  /** Storage format version; see initialConfig. */
  v?: number;
  mode: Mode;
  x: string;
  y: string;
  formula: string;
  position: Position;
  minMinutes: number;
  selected: number[];
  barCount: number;
  barSource: "top" | "selected";
  cumulative: boolean;
  usage: UsageConfig;
  changes: ChangesConfig;
  holdup: HoldupConfig;
  clutch: ClutchConfig;
}

interface SavedChart { name: string; config: LabConfig }

const MODE_LABELS: Record<Mode, string> = {
  scatter: "Scatter", bars: "Ranking", trend: "Trend", usage: "Usage", changes: "Changes", holdup: "Hold-up", clutch: "Clutch",
};

const MAX_SELECTED = 6;
const SAVED_KEY = "aerofpl_chart_lab_saved";
const CURRENT_KEY = "aerofpl_chart_lab_current";

const CONFIG_VERSION = 2;

// The lab opens on a ranking that answers one question at a glance. The
// scatter axes stay set up for whoever switches to Scatter.
const DEFAULT_CONFIG: LabConfig = {
  v: CONFIG_VERSION,
  mode: "bars",
  x: "per90(xg)",
  y: "per90(xa)",
  formula: "per90(xg + xa)",
  position: "ALL",
  // Five full matches: enough to keep one-off cameos out of a per-90 ranking.
  minMinutes: 450,
  selected: [],
  barCount: 15,
  barSource: "top",
  cumulative: true,
  usage: DEFAULT_USAGE,
  changes: DEFAULT_CHANGES,
  holdup: DEFAULT_HOLDUP,
  clutch: DEFAULT_CLUTCH,
};

const PRESETS: { label: string; formula: string }[] = [
  { label: "xG × xA", formula: "xg * xa" },
  { label: "xG/90 ÷ xA", formula: "per90(xg) / xa" },
  { label: "xGI per 90", formula: "per90(xg + xa)" },
  { label: "Points per £m", formula: "pts / price" },
  { label: "Finishing (G − xG)", formula: "g - xg" },
  { label: "CS luck (CS − xCS)", formula: "cs - xcs" },
  { label: "Bonus per 90", formula: "per90(bonus)" },
  { label: "Points per 90", formula: "per90(pts)" },
];

// Starting points: questions the lab can answer. Builder questions fill in the
// formulas (and stay editable); analyses open a ready-made view with its own
// controls. Either way there is one Chart Lab, not a tab per chart.
// `title` is the question as the chart heading asks it.
interface Question { id: string; label: string; title?: string; config?: Partial<LabConfig>; view?: Mode }
const QUESTIONS: { group: string; items: Question[] }[] = [
  { group: "Build from a question", items: [
    { id: "threat", label: "Who creates the most goal threat per 90?", title: "Who creates the most goal threat per 90?", config: { mode: "bars", formula: "per90(xg + xa)", barSource: "top" } },
    { id: "chances", label: "Who gets the best chances? (xG and xA per 90)", title: "Who gets the best chances?", config: { mode: "scatter", x: "per90(xg)", y: "per90(xa)" } },
    { id: "usage-create", label: "Who has the ball most, and what do they make of it?", title: "Who has the ball most, and what do they make of it?", config: { mode: "scatter", x: "usage", y: "per90(created)" } },
    { id: "box", label: "Who lives in the box? (box touches and shots per 90)", title: "Who lives in the box?", config: { mode: "scatter", x: "per90(btouch)", y: "per90(shots)" } },
    { id: "clutch-rank", label: "Whose goals won the most league points?", title: "Whose goals won the most league points?", config: { mode: "bars", formula: "clutch", barSource: "top" } },
    { id: "layoff-rank", label: "Best at holding it up: lay-offs per 90", title: "Who is best at holding the ball up?", config: { mode: "bars", formula: "per90(layoff)", barSource: "top" } },
    { id: "value", label: "Most points per £m", title: "Who gives the most points per £m?", config: { mode: "bars", formula: "pts / price", barSource: "top" } },
    { id: "finishing", label: "Who is scoring above their xG?", title: "Who is scoring more than their chances suggest?", config: { mode: "bars", formula: "g - xg", barSource: "top" } },
    { id: "form", label: "How has each player's season built up? (points, gameweek by gameweek)", title: "How has each player's season built up?", config: { mode: "trend", formula: "pts", cumulative: true } },
  ] },
  { group: "Ready-made analyses", items: [
    { id: "usage", label: "Usage: how much of the ball each player uses", view: "usage" },
    { id: "changes", label: "Changes: which clubs lost their defenders, who made the leap", view: "changes" },
    { id: "holdup", label: "Hold-up play: lay-offs, aerials and fouls won", view: "holdup" },
    { id: "clutch", label: "Clutch goals: what each goal was worth in points", view: "clutch" },
  ] },
];
const FORMS: [Mode, string][] = [["scatter", "Scatter"], ["bars", "Ranking"], ["trend", "Trend"]];

const INTRO = "Charts that answer one question at a time. Pick a question, or build your own from this season's stats as a ranking, a scatter or a gameweek trend.";

// A series key: its colour in classic; in The Pink (one ink) a short line in its dash.
function SeriesKey({ index }: { index: number }) {
  if (!isPink) return <i style={{ background: SERIES_COLORS[index % SERIES_COLORS.length] }} />;
  return (
    <svg className="lab-key" viewBox="0 0 24 8" aria-hidden="true">
      <line x1="0" x2="24" y1="4" y2="4" stroke="currentColor" strokeWidth="2.2" strokeDasharray={seriesDash(index)} />
    </svg>
  );
}

// Stats that add up across gameweeks; price and ownership do not.
const NON_SUMMABLE = new Set(["price", "own"]);

// Fill in defaults for any view a stored or saved chart predates.
function withDefaults(stored: Partial<LabConfig>): LabConfig {
  return {
    ...DEFAULT_CONFIG,
    ...stored,
    v: CONFIG_VERSION,
    usage: { ...DEFAULT_USAGE, ...(stored.usage ?? {}) },
    changes: { ...DEFAULT_CHANGES, ...(stored.changes ?? {}) },
    holdup: { ...DEFAULT_HOLDUP, ...(stored.holdup ?? {}) },
    clutch: { ...DEFAULT_CLUTCH, ...(stored.clutch ?? {}) },
  };
}

// The question a builder chart answers, if it is one of ours.
function matchQuestion(config: LabConfig): Question | undefined {
  return QUESTIONS[0].items.find((q) => {
    const c = q.config;
    if (!c || c.mode !== config.mode) return false;
    if (config.mode === "scatter") return sameFormula(c.x ?? "", config.x) && sameFormula(c.y ?? "", config.y);
    if (config.mode === "bars" && config.barSource !== "top") return false;
    if (c.cumulative !== undefined && c.cumulative !== config.cumulative) return false;
    return sameFormula(c.formula ?? "", config.formula);
  });
}

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private windows and blocked storage: the lab still works, it just forgets.
  }
}

// Before version 2 the page saved its default (an unlabelled xG/xA scatter)
// on the first visit as if the visitor had chosen it. An untouched copy of
// that default is not a choice, so it opens the new default instead. Anything
// else (a changed chart, a Stats Explorer hand-off) opens as stored.
function initialConfig(): LabConfig {
  const stored = readStorage<Partial<LabConfig>>(CURRENT_KEY, {});
  const untouchedOldDefault = !stored.v && stored.mode === "scatter" && stored.x === "per90(xg)" && stored.y === "per90(xa)"
    && stored.formula === "xg * xa" && (stored.position ?? "ALL") === "ALL" && (stored.minMinutes ?? 270) === 270
    && !(stored.selected?.length);
  return untouchedOldDefault ? DEFAULT_CONFIG : withDefaults(stored);
}

export function ChartLabPage() {
  const [data, setData] = useState<PlayersPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<LabConfig>(initialConfig);
  // Phones: the chart comes first and the controls open from one button.
  const narrow = useNarrow("(max-width: 734px)");
  const [controlsOpen, setControlsOpen] = useState(false);
  const [usageHighlight, setUsageHighlight] = useState<Set<number>>(new Set());
  const [saved, setSaved] = useState<SavedChart[]>(() => readStorage<SavedChart[]>(SAVED_KEY, []));
  const [series, setSeries] = useState<SeriesPayload | null>(null);
  const [search, setSearch] = useState("");
  const [activeField, setActiveField] = useState<"x" | "y" | "formula">("formula");
  const chartRef = useRef<HTMLDivElement>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const update = (patch: Partial<LabConfig>) => setConfig((current) => ({ ...current, ...patch }));
  const updateUsage = (patch: Partial<UsageConfig>) => setConfig((current) => ({ ...current, usage: { ...current.usage, ...patch } }));
  const updateChanges = (patch: Partial<ChangesConfig>) => setConfig((current) => ({ ...current, changes: { ...current.changes, ...patch } }));
  const updateHoldup = (patch: Partial<HoldupConfig>) => setConfig((current) => ({ ...current, holdup: { ...current.holdup, ...patch } }));
  const updateClutch = (patch: Partial<ClutchConfig>) => setConfig((current) => ({ ...current, clutch: { ...current.clutch, ...patch } }));
  const toggleUsage = (id: number) => setUsageHighlight((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const isUsage = config.mode === "usage";
  const usageView = useUsageView(isUsage, config.usage, updateUsage, usageHighlight, toggleUsage);
  const isChanges = config.mode === "changes";
  const changesView = useChangesView(isChanges, config.changes, updateChanges);
  const holdupView = useHoldupView(config.mode === "holdup", config.holdup, updateHoldup);
  const clutchView = useClutchView(config.mode === "clutch", config.clutch, updateClutch);
  // Modes with their own data and controls instead of the formula builder.
  const custom = isUsage ? usageView : isChanges ? changesView : config.mode === "holdup" ? holdupView
    : config.mode === "clutch" ? clutchView : null;
  // The ready-made views lead with a one-paragraph answer built from the data.
  const takeaway = custom && "takeaway" in custom ? custom.takeaway : null;

  useEffect(() => { writeStorage(CURRENT_KEY, config); }, [config]);

  useEffect(() => {
    let alive = true;
    fetch("/api/chart-lab/players/")
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<PlayersPayload>;
      })
      .then((payload) => { if (alive) setData(payload); })
      .catch((err) => { if (alive) setError(err instanceof Error ? err.message : String(err)); });
    return () => { alive = false; };
  }, []);

  const selectedKey = config.selected.join(",");
  useEffect(() => {
    if (config.mode !== "trend" || !config.selected.length) { setSeries(null); return; }
    let alive = true;
    fetch(`/api/chart-lab/series/?ids=${selectedKey}`)
      .then((response) => (response.ok ? (response.json() as Promise<SeriesPayload>) : null))
      .then((payload) => { if (alive) setSeries(payload); })
      .catch(() => { if (alive) setSeries(null); });
    return () => { alive = false; };
  }, [config.mode, selectedKey]);

  const variables = useMemo(() => data?.metrics.map((m) => m.key) ?? [], [data]);
  const metricLabels = useMemo(() => Object.fromEntries((data?.metrics ?? []).map((m) => [m.key, m.label])), [data]);
  const words = (formula: string) => formulaTitle(formula, metricLabels);
  const playersById = useMemo(() => new Map((data?.players ?? []).map((p) => [p.id, p])), [data]);

  const compiledX = useMemo(() => compileFormula(config.x, variables), [config.x, variables]);
  const compiledY = useMemo(() => compileFormula(config.y, variables), [config.y, variables]);
  const compiledFormula = useMemo(() => compileFormula(config.formula, variables), [config.formula, variables]);

  const pool = useMemo(() => (data?.players ?? []).filter((p) =>
    (config.position === "ALL" || p.position === config.position) && (p.values.mins ?? 0) >= config.minMinutes,
  ), [data, config.position, config.minMinutes]);

  const highlighted = useMemo(() => new Set(config.selected), [config.selected]);

  const toggleSelected = (id: number) => {
    if (highlighted.has(id)) update({ selected: config.selected.filter((s) => s !== id) });
    else if (config.selected.length < MAX_SELECTED) update({ selected: [...config.selected, id] });
  };

  const scatterPoints = useMemo<ScatterPoint[]>(() => {
    if (!compiledX.ok || !compiledY.ok) return [];
    return pool.flatMap((p) => {
      const x = compiledX.evaluate(p.values), y = compiledY.evaluate(p.values);
      return x === null || y === null ? [] : [{ id: p.id, name: p.name, detail: `${p.team ?? "—"} ${p.position}`, x, y }];
    });
  }, [pool, compiledX, compiledY]);

  // Name a handful of players instead of leaving every dot anonymous: the
  // top three on each axis.
  const scatterLabelled = useMemo(() => {
    const top = (key: "x" | "y") => [...scatterPoints].sort((a, b) => b[key] - a[key]).slice(0, 3).map((p) => p.id);
    return new Set([...top("y"), ...top("x")]);
  }, [scatterPoints]);

  // Players whose formula is undefined (e.g. dividing by a zero stat) are
  // dropped from the chart; say how many so the gap is never silent.
  const barUndefinedCount = useMemo(() => {
    if (!compiledFormula.ok || config.barSource === "selected") return 0;
    return pool.filter((p) => compiledFormula.evaluate(p.values) === null).length;
  }, [compiledFormula, config.barSource, pool]);

  const barItems = useMemo<BarItem[]>(() => {
    if (!compiledFormula.ok) return [];
    const source = config.barSource === "selected"
      ? config.selected.map((id) => playersById.get(id)).filter((p): p is LabPlayer => Boolean(p))
      : pool;
    const scored = source.flatMap((p) => {
      const value = compiledFormula.evaluate(p.values);
      return value === null ? [] : [{ id: p.id, label: p.name, detail: `${p.team ?? "—"} ${p.position}`, value, highlighted: highlighted.has(p.id) }];
    });
    scored.sort((a, b) => b.value - a.value);
    return config.barSource === "selected" ? scored : scored.slice(0, config.barCount);
  }, [compiledFormula, config.barSource, config.selected, config.barCount, pool, playersById, highlighted]);

  const lineSeries = useMemo<LineSeries[]>(() => {
    if (!compiledFormula.ok || !series) return [];
    return series.series.map((s, index) => {
      const running: Record<string, number> = {};
      const values = s.points.map((point) => {
        let row: StatValues = point.values;
        if (config.cumulative) {
          for (const [key, value] of Object.entries(point.values)) {
            if (NON_SUMMABLE.has(key) || value === null || value === undefined) continue;
            running[key] = (running[key] ?? 0) + value;
          }
          row = { ...point.values, ...running };
        }
        return { label: `GW${point.gameweek}`, value: compiledFormula.evaluate(row) };
      });
      return { name: s.name, color: SERIES_COLORS[index % SERIES_COLORS.length], values };
    });
  }, [compiledFormula, series, config.cumulative]);

  const searchResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q.length < 2 || !data) return [];
    return data.players
      .filter((p) => p.name.toLowerCase().includes(q) || p.full_name.toLowerCase().includes(q))
      .slice(0, 8);
  }, [search, data]);

  const insertVariable = (key: string) => {
    const field = config.mode === "scatter" ? (activeField === "formula" ? "y" : activeField) : "formula";
    const input = inputRefs.current[field];
    const current = config[field];
    const start = input?.selectionStart ?? current.length;
    const end = input?.selectionEnd ?? current.length;
    const next = `${current.slice(0, start)}${key}${current.slice(end)}`;
    update({ [field]: next } as Partial<LabConfig>);
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(start + key.length, start + key.length);
    });
  };

  const applyPreset = (formula: string) => {
    if (config.mode === "scatter") update({ [activeField === "formula" ? "y" : activeField]: formula } as Partial<LabConfig>);
    else update({ formula });
  };

  // Titles and subtitles are plain words; the formulas only show in the editor.
  const question = custom ? undefined : matchQuestion(config);
  const measure = config.mode === "scatter" ? `${words(config.y)} against ${describeFormula(config.x, metricLabels)}` : words(config.formula);
  const formulaOk = config.mode === "scatter" ? compiledX.ok && compiledY.ok : compiledFormula.ok;
  const chartTitle = custom ? custom.title : question?.title ?? (
    data && !formulaOk ? "Your chart"
      : config.mode === "scatter" ? measure
      : config.mode === "bars" ? (config.barSource === "top" ? `Top ${config.barCount}: ${measure}` : `Your selection: ${measure}`)
      : `${measure}, gameweek by gameweek`);
  // While loading, the skeleton says so; the subtitle names the measure if the title is a question.
  const chartSubtitle = custom ? custom.subtitle : !data ? (question ? measure : "") : config.mode === "trend"
    ? [...(question ? [measure] : []),
        config.cumulative ? "Season to date" : "Each gameweek",
        `${config.selected.length} player${config.selected.length === 1 ? "" : "s"}`].join(" · ")
    : [
        ...(question ? [measure] : []),
        config.mode === "scatter" ? `${scatterPoints.length} players` : `${pool.length} players`,
        POSITION_WORDS[config.position],
        `${config.minMinutes}+ minutes played`,
        `up to GW${data.latest_gameweek}`,
        ...(() => {
          const skipped = config.mode === "scatter" ? pool.length - scatterPoints.length : barUndefinedCount;
          return skipped > 0 ? [`${skipped} left out (no value, e.g. dividing by zero)`] : [];
        })(),
      ].join(" · ");

  // One line in words above the builder charts, like the ready-made views have.
  const builderTakeaway = (() => {
    if (custom || !data) return null;
    const fmt = (v: number) => formatValue(v);
    if (config.mode === "bars" && config.barSource === "top" && barItems.length >= 3) {
      const [first, second, third] = barItems;
      return <>Highest for {describeFormula(config.formula, metricLabels)}: <strong>{first.label}</strong> ({fmt(first.value)}). {second.label} ({fmt(second.value)}) and {third.label} ({fmt(third.value)}) are next.</>;
    }
    if (config.mode === "scatter" && scatterPoints.length >= 2) {
      const best = (key: "x" | "y") => scatterPoints.reduce((a, b) => (b[key] > a[key] ? b : a));
      const topY = best("y"), topX = best("x");
      return <>Highest for {describeFormula(config.y, metricLabels)}: <strong>{topY.name}</strong> ({fmt(topY.y)}). Highest for {describeFormula(config.x, metricLabels)}: <strong>{topX.name}</strong> ({fmt(topX.x)}).</>;
    }
    return null;
  })();

  const saveChart = () => {
    const name = `${chartTitle} (${MODE_LABELS[config.mode]})`;
    const next = [{ name, config }, ...saved.filter((s) => s.name !== name)].slice(0, 12);
    setSaved(next);
    writeStorage(SAVED_KEY, next);
  };

  const deleteSaved = (index: number) => {
    const next = saved.filter((_, i) => i !== index);
    setSaved(next);
    writeStorage(SAVED_KEY, next);
  };

  const exportPng = () => {
    const svg = chartRef.current?.querySelector("svg");
    if (!svg) return;
    const [, , sw, sh] = (svg.getAttribute("viewBox") ?? "0 0 720 420").split(" ").map(Number);
    const scale = 2, pad = 28, headH = 64, footH = 36;
    const canvas = document.createElement("canvas");
    canvas.width = (sw + pad * 2) * scale;
    canvas.height = (sh + headH + footH + pad) * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(scale, scale);
    ctx.fillStyle = colour.ink;
    ctx.fillRect(0, 0, sw + pad * 2, sh + headH + footH + pad);
    ctx.fillStyle = colour.text;
    const face = isPink ? "'Sofia Sans', sans-serif" : "Inter, sans-serif";
    ctx.font = `700 19px ${face}`;
    ctx.fillText(chartTitle, pad, 34);
    ctx.fillStyle = colour.textMuted;
    ctx.font = `12px ${face}`;
    ctx.fillText(chartSubtitle, pad, 54);
    const image = new Image();
    image.onload = () => {
      ctx.drawImage(image, pad, headH, sw, sh);
      ctx.fillStyle = colour.lime;
      ctx.font = `800 13px ${face}`;
      ctx.fillText("AEROFPL CHART LAB", pad, headH + sh + 24);
      const date = new Date().toISOString().slice(0, 10);
      ctx.fillStyle = colour.textMuted;
      ctx.font = `11px ${face}`;
      ctx.fillText(date, pad + 160, headH + sh + 24);
      ctx.fillStyle = colour.lime;
      ctx.font = `600 12px ${face}`;
      ctx.textAlign = "right";
      ctx.fillText("aerofpl.net", sw + pad, headH + sh + 24);
      ctx.textAlign = "left";
      canvas.toBlob((blob) => {
        if (!blob) return;
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `aerofpl_chart_${date}.png`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 5000);
      });
    };
    image.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(new XMLSerializer().serializeToString(svg))))}`;
  };

  const formulaField = (field: "x" | "y" | "formula", label: string) => {
    const compiled = field === "x" ? compiledX : field === "y" ? compiledY : compiledFormula;
    return (
      <label className="aero-field lab-formula-field">
        {label}
        <input
          ref={(el) => { inputRefs.current[field] = el; }}
          className={`aero-input lab-formula-input ${compiled.ok ? "" : "invalid"}`}
          value={config[field]}
          spellCheck={false}
          onFocus={() => setActiveField(field)}
          onChange={(event) => update({ [field]: event.target.value } as Partial<LabConfig>)}
          aria-invalid={!compiled.ok}
        />
        {!compiled.ok && data && <span className="lab-formula-error" role="alert">{compiled.error}</span>}
        {compiled.ok && data && <span className="lab-formula-reads">Reads as: {describeFormula(config[field], metricLabels)}</span>}
      </label>
    );
  };

  if (error) {
    return (
      <main className="aero-page chart-lab-page">
        {isPink
          ? <LabsHeader current="chart" standfirst={INTRO} />
          : <div className="aero-header"><div><h1>Chart Lab</h1></div></div>}
        <p className="aero-note">Could not load Chart Lab data ({error}).</p>
      </main>
    );
  }

  return (
    <main className="aero-page chart-lab-page">
      {isPink ? <LabsHeader current="chart" standfirst={INTRO} /> : (
        <div className="aero-header">
          <div>
            <h1>Chart Lab</h1>
            <p>{INTRO}</p>
          </div>
        </div>
      )}

      <div className={`lab-layout${controlsOpen ? " controls-open" : ""}`}>
        <button type="button" className="aero-button lab-controls-toggle" aria-expanded={controlsOpen} aria-controls="lab-controls"
          onClick={() => setControlsOpen((open) => !open)}>
          {controlsOpen ? "Hide chart options" : "Change chart"}
        </button>
        <aside id="lab-controls" className="aero-card lab-controls">
          <label className="lab-question">
            <span>Start from a question</span>
            <select className="aero-select" value="" onChange={(e) => {
              const q = QUESTIONS.flatMap((g) => g.items).find((item) => item.id === e.target.value);
              if (q?.view) update({ mode: q.view });
              else if (q?.config) update(q.config);
              if (q && narrow) setControlsOpen(false);
            }}>
              <option value="">{custom ? `Showing: ${MODE_LABELS[config.mode]}` : "Pick a question"}</option>
              {QUESTIONS.map((g) => (
                <optgroup key={g.group} label={g.group}>
                  {g.items.map((q) => <option key={q.id} value={q.id}>{q.label}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <div className="lab-mode" role="group" aria-label="Chart form">
            {FORMS.map(([mode, label]) => (
              <button key={mode} type="button" aria-pressed={config.mode === mode}
                className={`lab-pill ${config.mode === mode ? "active" : ""}`}
                onClick={() => update({ mode })}>
                {label}
              </button>
            ))}
          </div>
          {custom && <p className="lab-view-note">This is a ready-made analysis with its own controls. Pick Scatter, Ranking or Trend to go back to your own formulas; its numbers (usage, lay-offs, clutch) are also stats you can use there.</p>}

          {custom ? custom.controls : (<>
          {config.mode === "scatter" ? (
            <>
              {formulaField("x", "X axis formula")}
              {formulaField("y", "Y axis formula")}
            </>
          ) : formulaField("formula", "Formula")}

          <div className="lab-presets">
            {PRESETS.map((preset) => (
              <button key={preset.label} className="lab-chip" onClick={() => applyPreset(preset.formula)} title={preset.formula}>
                {preset.label}
              </button>
            ))}
          </div>

          {config.mode !== "trend" && (
            <div className="lab-filter-row">
              <label className="aero-field">
                Position
                <select className="aero-select" value={config.position}
                  onChange={(event) => update({ position: event.target.value as Position })}>
                  {["ALL", "GKP", "DEF", "MID", "FWD"].map((p) => <option key={p} value={p}>{p === "ALL" ? "All" : p}</option>)}
                </select>
              </label>
              <label className="aero-field">
                Min minutes
                <input className="aero-input" type="number" min={0} step={90} value={config.minMinutes}
                  onChange={(event) => update({ minMinutes: Math.max(0, Number(event.target.value) || 0) })} />
              </label>
            </div>
          )}

          {config.mode === "bars" && (
            <div className="lab-filter-row">
              <label className="aero-field">
                Show
                <select className="aero-select" value={config.barSource}
                  onChange={(event) => update({ barSource: event.target.value as "top" | "selected" })}>
                  <option value="top">Top players</option>
                  <option value="selected">My selection</option>
                </select>
              </label>
              {config.barSource === "top" && (
                <label className="aero-field">
                  How many
                  <select className="aero-select" value={config.barCount}
                    onChange={(event) => update({ barCount: Number(event.target.value) })}>
                    {[10, 15, 20, 30].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              )}
            </div>
          )}

          {config.mode === "trend" && (
            <label className="lab-check">
              <input type="checkbox" checked={config.cumulative} onChange={(event) => update({ cumulative: event.target.checked })} />
              Season to date (otherwise each gameweek on its own)
            </label>
          )}

          <div className="lab-selection">
            <div className="aero-field">
              {config.mode === "scatter" ? "Highlight players" : config.mode === "trend" ? "Players to plot" : "Selection"} ({config.selected.length}/{MAX_SELECTED})
            </div>
            {config.selected.map((id, index) => {
              const player = playersById.get(id);
              return (
                <div key={id} className="lab-selected">
                  <SeriesKey index={index} />
                  <span>{player?.name ?? `#${id}`}</span>
                  <small>{player ? `${player.team ?? "—"} ${player.position}` : ""}</small>
                  <button aria-label={`Remove ${player?.name ?? id}`} onClick={() => toggleSelected(id)}>{isPink ? "Remove" : "✕"}</button>
                </div>
              );
            })}
            {config.selected.length < MAX_SELECTED && (
              <div className="lab-search">
                <input className="aero-input" placeholder="Add a player…" value={search}
                  onChange={(event) => setSearch(event.target.value)} />
                {searchResults.length > 0 && (
                  <div className="lab-search-results">
                    {searchResults.map((p) => (
                      <button key={p.id} onClick={() => { toggleSelected(p.id); setSearch(""); }} disabled={highlighted.has(p.id)}>
                        <span>{p.name}</span><small>{p.team ?? "—"} {p.position}</small>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          </>)}

          <div className="lab-actions">
            <button className="aero-button" onClick={saveChart}>{isPink ? "Save chart" : "★ Save chart"}</button>
            <button className="aero-button" onClick={exportPng}>{isPink ? "Export PNG" : "⤓ Export PNG"}</button>
          </div>

          {saved.length > 0 && (
            <div className="lab-saved">
              <div className="aero-field">Saved charts</div>
              {saved.map((chart, index) => (
                <div key={chart.name} className="lab-saved-row">
                  <button onClick={() => setConfig(withDefaults(chart.config))} title={chart.name}>{chart.name}</button>
                  <button aria-label={`Delete ${chart.name}`} onClick={() => deleteSaved(index)}>{isPink ? "Delete" : "✕"}</button>
                </div>
              ))}
            </div>
          )}
        </aside>

        <section className="lab-main">
          <article className="aero-card lab-chart-card">
            <div className="aero-card-title">
              <div>
                <h2 className="lab-chart-title">{chartTitle}</h2>
                {chartSubtitle && <p>{chartSubtitle}</p>}
              </div>
            </div>
            {(takeaway ?? builderTakeaway) && <p className="lab-takeaway">{takeaway ?? builderTakeaway}</p>}
            <div ref={chartRef} className="lab-chart">
              {custom ? custom.chart : !data ? (
                <div className="lab-loading" role="status">
                  <div className="lab-skeleton" />
                  <p>Loading players…</p>
                </div>
              ) :
                config.mode === "scatter" ? (
                  compiledX.ok && compiledY.ok
                    ? <ScatterChart points={scatterPoints} xLabel={words(config.x)} yLabel={words(config.y)} highlighted={highlighted}
                        labelled={scatterLabelled} onToggle={toggleSelected} compact={narrow} />
                    : <p className="aero-empty lab-chart-empty">Fix the formula in the chart options to draw the chart.</p>
                ) : config.mode === "bars" ? (
                  compiledFormula.ok
                    ? <BarChart items={barItems} compact={narrow} label={chartTitle} />
                    : <p className="aero-empty lab-chart-empty">Fix the formula in the chart options to draw the chart.</p>
                ) : !config.selected.length ? (
                  <p className="aero-empty lab-chart-empty">Add up to six players in the chart options to plot them gameweek by gameweek.</p>
                ) : compiledFormula.ok ? (
                  <>
                    <LineChart series={lineSeries} yLabel={words(config.formula)} compact={narrow} />
                    <div className="lab-legend">
                      {lineSeries.map((s, index) => <span key={s.name}><SeriesKey index={index} />{s.name}</span>)}
                    </div>
                  </>
                ) : <p className="aero-empty lab-chart-empty">Fix the formula in the chart options to draw the chart.</p>}
            </div>
            {config.mode === "scatter" && data && <p className="aero-empty lab-hint">Named dots are the top three on each measure. Dashed lines mark the middle player on each. Click or tap any dot to highlight that player.</p>}
            {isUsage && <p className="aero-empty lab-hint">{usageView.hint} Click any dot to highlight that player.</p>}
            {isChanges && changesView.details}
            {custom && !isUsage && <p className="aero-empty lab-hint">{custom.hint}</p>}
          </article>

          {!custom && <article className="aero-card lab-reference">
            <div className="aero-card-title">
              <div>
                <h3>Stats you can use</h3>
                <p>Click one to insert it. Combine with + − × ÷ ^ and brackets. Functions: {FORMULA_FUNCTIONS.map((f) => `${f}()`).join(", ")}. per90(x) divides by minutes × 90.</p>
              </div>
            </div>
            <div className="lab-stat-grid">
              {data?.metrics.map((metric) => (
                <button key={metric.key} className={`lab-stat${metric.seasonOnly ? " season" : ""}`} onClick={() => insertVariable(metric.key)}
                  disabled={metric.seasonOnly && config.mode === "trend"} title={metric.seasonOnly ? "A season total: works in scatter and ranking charts, not trends." : undefined}>
                  <code>{metric.key}</code><span>{metric.label}</span>
                </button>
              ))}
            </div>
            <p className="aero-empty lab-hint">xCS is an estimate (FPL does not publish it): the clean-sheet chance in each 60+ minute appearance, from expected goals conceded. Ownership is season-level only, so it is blank in trends. Stats marked "(season)" are season totals with no gameweek breakdown, so they work in scatter and ranking charts only.</p>
          </article>}
        </section>
      </div>
    </main>
  );
}

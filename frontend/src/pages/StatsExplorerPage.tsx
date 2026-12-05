import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CHART_LAB_FORMULA,
  POSITION_NAMES,
  formatStat,
  isNormalised,
  minutesFor,
  ordinal,
  percentile,
  qualifies,
  shade,
  statValue,
  type Shade,
  type ExplorerPayload,
  type ExplorerPlayer,
  type ExplorerTeam,
  type Position,
  type Stat,
  type TeamStatDef,
} from "../components/statsExplorer/explorerModel";
import {
  BookmarkIcon,
  ChartIcon,
  ChevronIcon,
  CloseIcon,
  ColumnsIcon,
  CompareIcon,
  LinkIcon,
  SearchIcon,
  SlidersIcon,
  SortIcon,
  StarIcon,
} from "../components/statsExplorer/icons";
import { DEFAULT_STATE, useExplorerState, type ExplorerState } from "../components/statsExplorer/useExplorerState";
import { loadExplorer } from "../components/statsExplorer/StatSheet";
import "./StatsExplorerPage.css";
import { PriceChangeBadge } from "../components/priceChange/PriceChange";
// The Pink preview (Design.md): every rule in this stylesheet is scoped to
// [data-edition="pink"], and every markup change below is behind isPink, so
// the classic page is untouched.
import "../components/pink/stats/StatsExplorerPink.css";
import { Missing, ProvTag, SectionHead } from "../components/pink/Pink";
import { isPink } from "../edition";

const SEASON = 2026;
const MAX_COMPARE = 4;
const WATCH_KEY = "aerofpl_stats_watchlist";
const VIEWS_KEY = "aerofpl_stats_views";
const CHART_LAB_KEY = "aerofpl_chart_lab_current";
const POSITIONS: (Position | "ALL")[] = ["ALL", "GKP", "DEF", "MID", "FWD"];
const POSITION_TITLES: Record<Position | "ALL", string> = {
  ALL: "All positions; colours still rank each player within their position",
  GKP: "Goalkeepers",
  DEF: "Defenders",
  MID: "Midfielders",
  FWD: "Forwards",
};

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
    // Storage blocked (private window): the feature still works for this visit.
  }
}

interface SavedView { name: string; search: string }

// ---------------------------------------------------------------- page

export function StatsExplorerPage() {
  const navigate = useNavigate();
  const { state, update, reset, search, player: legacyPlayer, minSet } = useExplorerState();
  const [data, setData] = useState<ExplorerPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [watchlist, setWatchlist] = useState<number[]>(() => readStorage(WATCH_KEY, []));
  const [views, setViews] = useState<SavedView[]>(() => readStorage(VIEWS_KEY, []));
  const [sheetOpen, setSheetOpen] = useState(false);
  const [menu, setMenu] = useState<"columns" | "views" | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Players open on their own page now (the old side drawer lives there as
  // the full stat sheet); old ?player= links go straight to it.
  useEffect(() => { if (legacyPlayer) navigate(`/players/${legacyPlayer}`, { replace: true }); }, [legacyPlayer, navigate]);

  useEffect(() => {
    let alive = true;
    loadExplorer(SEASON)  // shared with the Player page's stat sheet
      .then((payload) => {
        if (!alive) return;
        if (!payload) { setError("The Stats Explorer couldn't be loaded. Try again in a minute."); return; }
        setData(payload);
        // "Compare in Stats Explorer" on a Player page arrives with ?compare=<id>.
        const pick = Number(new URLSearchParams(window.location.search).get("compare"));
        if (pick && payload.players.some((pl) => pl.id === pick)) setSelected([pick]);
      });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Unless the URL sets one, the minimum is the season's bar from the payload
  // (40% of league minutes so far, at least 270), shared with the Player page.
  const minMinutes = minSet ? state.minMinutes : data?.minMinutes ?? state.minMinutes;
  const smallSample = data?.smallSample ?? 450;
  const view = useMemo(() => ({ ...state, minMinutes }), [state, minMinutes]);

  const statsByKey = useMemo(() => new Map((data?.catalogue ?? []).map((s) => [s.key, s])), [data]);
  const uclTeams = useMemo(() => new Set(data?.uclTeamIds ?? []), [data]);
  const lens = data?.lenses[state.lens] ?? data?.lenses.attacking;

  const columns: Stat[] = useMemo(() => {
    if (!lens) return [];
    const keys = state.position === "GKP" && lens.keeperColumns ? lens.keeperColumns : lens.columns;
    const all = [...keys, ...state.extra.filter((k) => !keys.includes(k))];
    return all.map((k) => statsByKey.get(k)).filter((s): s is Stat => Boolean(s));
  }, [lens, state.position, state.extra, statsByKey]);

  // Cohorts: same position, enough minutes behind *this* stat (PL-only stats
  // need PL minutes). Club, price and search filters do not move the baseline.
  const cohorts = useMemo(() => {
    const map = new Map<string, Map<Position, number[]>>();
    if (!data) return map;
    for (const stat of data.catalogue) {
      const byPos = new Map<Position, number[]>();
      for (const player of data.players) {
        if (!qualifies(stat, player, state.scope, minMinutes)) continue;
        const value = statValue(stat, player, state.scope, state.norm);
        if (value === null) continue;
        const list = byPos.get(player.position) ?? [];
        list.push(value);
        byPos.set(player.position, list);
      }
      for (const list of byPos.values()) list.sort((a, b) => a - b);
      map.set(stat.key, byPos);
    }
    return map;
  }, [data, state.scope, state.norm, minMinutes]);

  const cellOf = (stat: Stat, player: ExplorerPlayer): CellInfo => {
    if (!qualifies(stat, player, state.scope, minMinutes)) {
      const plMin = Math.round(minutesFor(player, "pl"));
      return {
        value: null, text: "–", missing: "low mins", pct: null, shade: null,
        tip: `Only ${plMin} Premier League minutes (minimum ${minMinutes})`,
        label: `${stat.label}: not enough Premier League minutes (${plMin})`,
      };
    }
    const value = statValue(stat, player, state.scope, state.norm);
    const text = formatStat(stat, value, state.norm);
    if (value === null) {
      const reason = stat.kind === "rate" ? "No attempts yet" : "Not recorded for this player";
      return {
        value, text: "–", missing: stat.kind === "rate" ? "no attempts" : "no data", pct: null, shade: null,
        tip: reason, label: `${stat.label}: ${reason.toLowerCase()}`,
      };
    }
    const cohort = cohorts.get(stat.key)?.get(player.position) ?? [];
    const pct = percentile(value, cohort, stat.lowerIsBetter);
    const sh = shade(stat, player.position, value, cohort, pct, state.norm);
    let tip = pct === null ? undefined : `${ordinal(pct)} percentile among ${cohort.length} ${POSITION_NAMES[player.position]}`;
    if (sh?.defcon) {
      tip = `${value.toFixed(1)} per 90 vs FPL's ${sh.defcon} for defensive points${tip ? ` · ${tip}` : ""}`;
    }
    return { value, text, pct, shade: sh, tip, label: `${stat.label} ${text}${tip ? `, ${tip}` : ""}` };
  };

  const sortKey = state.sort && (statsByKey.has(state.sort) || state.sort === "name" || state.sort === "minutes")
    ? state.sort
    : columns[0]?.key ?? "name";

  const rows = useMemo(() => {
    if (!data) return [];
    const q = state.query.trim().toLowerCase();
    const filtered = data.players.filter((p) => {
      if (minutesFor(p, state.scope) < minMinutes) return false;
      if (state.position !== "ALL" && p.position !== state.position) return false;
      const inUcl = p.teamId !== null && uclTeams.has(p.teamId);
      if (state.club === "only" && !inUcl) return false;
      if (state.club === "exclude" && inUcl) return false;
      if (state.maxPrice !== null && (p.fpl.fpl_price ?? 0) > state.maxPrice) return false;
      if (state.watchOnly && !watchlist.includes(p.id)) return false;
      if (q && !p.name.toLowerCase().includes(q) && !(p.team ?? "").toLowerCase().includes(q)) return false;
      return true;
    });
    const stat = statsByKey.get(sortKey);
    const valueOf = (p: ExplorerPlayer): number | string | null => {
      if (sortKey === "name") return p.name;
      if (sortKey === "minutes") return minutesFor(p, state.scope);
      return stat ? cellOf(stat, p).value : null;
    };
    const dir = state.sort ? state.dir : (sortKey === "name" ? "asc" : "desc");
    return filtered.sort((a, b) => {
      const va = valueOf(a);
      const vb = valueOf(b);
      if (va === null) return 1;
      if (vb === null) return -1;
      const cmp = typeof va === "string" ? va.localeCompare(vb as string) : (va as number) - (vb as number);
      return dir === "asc" ? cmp : -cmp;
    });
  }, [data, state, uclTeams, watchlist, statsByKey, sortKey, cohorts]);

  const activeFilters = [
    state.scope !== DEFAULT_STATE.scope,
    state.club !== DEFAULT_STATE.club,
    state.norm !== DEFAULT_STATE.norm,
    minSet,
    state.maxPrice !== null,
    state.watchOnly,
  ].filter(Boolean).length;

  const toggleWatch = (id: number) => {
    const next = watchlist.includes(id) ? watchlist.filter((w) => w !== id) : [...watchlist, id];
    setWatchlist(next);
    writeStorage(WATCH_KEY, next);
  };
  const toggleSelect = (id: number) => {
    setSelected((cur) => (cur.includes(id) ? cur.filter((s) => s !== id) : cur.length >= MAX_COMPARE ? cur : [...cur, id]));
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setToast("Link copied: anyone with it sees this exact view.");
    } catch {
      setToast("Couldn't copy automatically. Copy the address bar instead.");
    }
  };

  const saveView = (name: string) => {
    const next = [{ name, search }, ...views.filter((v) => v.name !== name)].slice(0, 12);
    setViews(next);
    writeStorage(VIEWS_KEY, next);
    setToast(`Saved "${name}" in this browser.`);
  };

  const chartable = columns.filter((c) => CHART_LAB_FORMULA[c.key]);
  const sendToChartLab = () => {
    const [x, y] = chartable;
    if (!x || !y) return;
    const norm = state.norm === "p90" ? "p90" : "total";
    writeStorage(CHART_LAB_KEY, {
      mode: "scatter",
      x: CHART_LAB_FORMULA[x.key][norm],
      y: CHART_LAB_FORMULA[y.key][norm],
      formula: CHART_LAB_FORMULA[x.key][norm],
      position: state.position,
      minMinutes: minMinutes,
      selected,
    });
    navigate("/chart-lab");
  };

  const lensEntries = Object.entries(data?.lenses ?? {});

  return (
    <main className="aero-page sx-page">
      <header className="sx-head">
        <div className="sx-title">
          <h1>Stats Explorer</h1>
          <p>
            {data
              ? `${data.seasonLabel} season to gameweek ${data.latestGameweek} · ${state.tab === "players" && state.scope === "all" ? "Premier League and Champions League" : "Premier League"} matches, with FPL prices and ownership`
              : "Loading this season's stats…"}
          </p>
        </div>
        <div className="sx-head-actions">
          <div className="sx-tabs" role="tablist" aria-label="Explore">
            {(["players", "teams"] as const).map((tab) => (
              <button key={tab} role="tab" aria-selected={state.tab === tab}
                className={state.tab === tab ? "active" : ""}
                onClick={() => update({ tab, sort: null })}>
                {tab === "players" ? "Players" : "Teams"}
              </button>
            ))}
          </div>
          <MenuButton label="Views" icon={<BookmarkIcon />} open={menu === "views"} onToggle={() => setMenu(menu === "views" ? null : "views")}>
            <ViewsMenu views={views} onApply={(v) => { navigate(`/stats?${v.search}`); setMenu(null); }}
              onSave={saveView}
              onDelete={(name) => { const next = views.filter((v) => v.name !== name); setViews(next); writeStorage(VIEWS_KEY, next); }} />
          </MenuButton>
          <button className="sx-btn" onClick={copyLink}><LinkIcon /> <span>Copy link</span></button>
        </div>
      </header>

      <section className="sx-bar" aria-label="View controls">
        <div className="sx-bar-top">
          {state.tab === "players" && (
            <div className="sx-lenses" role="group" aria-label="Lens">
              {lensEntries.map(([key, l]) => (
                <button key={key} aria-pressed={state.lens === key} className={state.lens === key ? "active" : ""}
                  onClick={() => update({ lens: key, sort: null })}>
                  {l.label}
                </button>
              ))}
            </div>
          )}
          {state.tab === "players" && (
            <div className="sx-positions" role="group" aria-label="Position">
              {POSITIONS.map((p) => (
                <button key={p} aria-pressed={state.position === p} className={state.position === p ? "active" : ""}
                  title={POSITION_TITLES[p]} onClick={() => update({ position: p, sort: null })}>
                  {p === "ALL" ? "All" : p === "GKP" ? "GK" : p}
                </button>
              ))}
            </div>
          )}
          <div className="sx-controls-end">
            <label className="sx-search">
              <SearchIcon size={16} />
              <span className="sr-only">Search players or clubs</span>
              <input value={state.query} placeholder={state.tab === "players" ? "Player or club" : "Club"}
                onChange={(e) => update({ query: e.target.value })} />
            </label>
            {state.tab === "players" && data && (
              <MenuButton label="Columns" icon={<ColumnsIcon />} open={menu === "columns"} onToggle={() => setMenu(menu === "columns" ? null : "columns")}>
                <ColumnsMenu catalogue={data.catalogue} lensKeys={columns.map((c) => c.key).filter((k) => !state.extra.includes(k))}
                  extra={state.extra} onChange={(extra) => update({ extra })} />
              </MenuButton>
            )}
          </div>
        </div>
        <div className="sx-bar-filters">
          <Controls state={view} update={update} tab={state.tab} uclRule={data?.uclClubRule} compact />
        </div>
      </section>

      {data && isPink && <PinkKey tab={state.tab} defcon={state.tab === "players" && state.lens === "defence" && state.norm === "p90"} />}

      {data && !isPink && (
        <p className="sx-key" aria-hidden="true">
          <span><i className="sx-key-ramp" /> Darker to brighter: lower to higher, {state.tab === "players" ? "within position" : "among the 20 clubs"}</span>
          <span><i className="top" /> Top 7%{state.tab === "players" ? " of the position" : ""}</span>
          {state.tab === "players" && state.lens === "defence" && state.norm === "p90" && (
            <span className="sx-wide-only">CBIT / CBIRT: lime when averaging FPL's 10 (DEF) or 12 (MID, FWD) for defensive points</span>
          )}
          <span className="sx-key-note">
            <span className="sx-wide-only">Hover or focus a cell for its exact rank. "–" means not enough minutes or no data.</span>
            <span className="sx-phone-only">{state.norm === "p90" ? (state.tab === "players" ? "Per 90. " : "Per match. ") : ""}Tap a number for its rank{state.tab === "players" ? ", a name for the profile" : ""}.</span>
          </span>
        </p>
      )}

      <div className="sx-phonebar">
        <button className="sx-btn" onClick={() => setSheetOpen(true)} aria-haspopup="dialog">
          <SlidersIcon /> {isPink
            ? <span>Change view{activeFilters ? ` (${activeFilters} filter${activeFilters === 1 ? "" : "s"})` : ""}</span>
            : <span>Filters{activeFilters ? ` (${activeFilters})` : ""}</span>}
        </button>
        <label className="sx-search">
          <SearchIcon size={16} />
          <span className="sr-only">Search players or clubs</span>
          <input value={state.query} placeholder="Search" onChange={(e) => update({ query: e.target.value })} />
        </label>
      </div>

      {error && (
        <div className="sx-state" role="alert">
          <h2>Couldn't load the stats</h2>
          <p>The server didn't answer ({error}). Try again in a moment; your view is kept in the link.</p>
          <button className="sx-btn" onClick={() => window.location.reload()}>Try again</button>
        </div>
      )}

      {!error && !data && <SkeletonTable />}

      {data && state.tab === "players" && (
        <PlayerTable
          rows={rows}
          columns={columns}
          state={view}
          smallSample={smallSample}
          sortKey={sortKey}
          uclTeams={uclTeams}
          selected={selected}
          watchlist={watchlist}
          cell={cellOf}
          onSort={(key) => update({ sort: key, dir: sortKey === key && state.dir === "desc" ? "asc" : "desc" })}
          onOpen={(id) => navigate(`/players/${id}`)}
          onSelect={toggleSelect}
          onWatch={toggleWatch}
          onReset={reset}
        />
      )}

      {data && state.tab === "teams" && (
        <TeamTable teams={data.teams} catalogue={data.teamCatalogue} state={view}
          onSort={(key) => update({ sort: key, dir: state.sort === key && state.dir === "desc" ? "asc" : "desc" })} />
      )}

      {data && isPink && (
        <p className="pink-note sx-pink-note">
          {state.tab === "players"
            ? <>{rows.length} player{rows.length === 1 ? "" : "s"} shown, each with {minMinutes}+ minutes. {state.norm === "p90" ? "Per 90 uses Premier League minutes alone for stats marked PL only. " : ""}Market columns are built from Official FPL data, xCS is our estimate, and the rest are match stats.</>
            : <>The 20 Premier League clubs. {state.norm === "p90" ? "Per match divides by matches played. " : ""}Champions League club stats aren't loaded yet.</>}
        </p>
      )}

      {selected.length > 0 && data && (
        <div className="sx-tray" role="region" aria-label="Selected players">
          <div className="sx-tray-chips">
            {selected.map((id) => {
              const p = data.players.find((pl) => pl.id === id);
              return (
                <span key={id} className="sx-chip">
                  {p?.name ?? id}
                  <button aria-label={`Remove ${p?.name ?? id}`} onClick={() => toggleSelect(id)}><CloseIcon size={14} /></button>
                </span>
              );
            })}
            <span className="sx-tray-count">{selected.length}/{MAX_COMPARE}</span>
          </div>
          <div className="sx-tray-actions">
            <button className="sx-btn" onClick={() => setSelected([])}>Clear</button>
            <button className="sx-btn" onClick={sendToChartLab} disabled={chartable.length < 2}
              title={chartable.length < 2 ? "Chart Lab doesn't have this lens's stats yet" : `Scatter ${chartable[0]?.label} against ${chartable[1]?.label}`}>
              <ChartIcon /> <span>Chart Lab</span>
            </button>
            <button className={isPink ? "pink-btn" : "aero-button primary"} disabled={selected.length < 2}
              onClick={() => navigate(`/compare?ids=${selected.join(",")}`)}>
              <CompareIcon /> Compare {selected.length > 1 ? selected.length : ""}
            </button>
          </div>
        </div>
      )}

      <FilterSheet open={sheetOpen} onClose={() => setSheetOpen(false)} activeFilters={activeFilters} onReset={reset}
        resultLabel={state.tab === "players" ? `Show ${rows.length} player${rows.length === 1 ? "" : "s"}` : "Show clubs"}>
        {isPink ? (
          // The Pink on phones: one button opens every control, so the table
          // comes first. Same controls and state as the desktop bar.
          <>
            <section className="sx-sheet-part" aria-labelledby="sx-sheet-table">
              <SectionHead as="h3" id="sx-sheet-table" small>Table</SectionHead>
              <div className="sx-tabs" role="tablist" aria-label="Explore">
                {(["players", "teams"] as const).map((tab) => (
                  <button key={tab} role="tab" aria-selected={state.tab === tab} className={state.tab === tab ? "active" : ""}
                    onClick={() => update({ tab, sort: null })}>
                    {tab === "players" ? "Players" : "Teams"}
                  </button>
                ))}
              </div>
              {state.tab === "players" && (
                <>
                  <div className="sx-lenses" role="group" aria-label="Lens">
                    {lensEntries.map(([key, l]) => (
                      <button key={key} aria-pressed={state.lens === key} className={state.lens === key ? "active" : ""}
                        onClick={() => update({ lens: key, sort: null })}>
                        {l.label}
                      </button>
                    ))}
                  </div>
                  <div className="sx-positions" role="group" aria-label="Position">
                    {POSITIONS.map((p) => (
                      <button key={p} aria-pressed={state.position === p} className={state.position === p ? "active" : ""}
                        aria-label={POSITION_TITLES[p]} onClick={() => update({ position: p, sort: null })}>
                        {p === "ALL" ? "All" : p === "GKP" ? "GK" : p}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </section>
            <section className="sx-sheet-part" aria-labelledby="sx-sheet-filters">
              <SectionHead as="h3" id="sx-sheet-filters" small>Filters</SectionHead>
              <Controls state={view} update={update} tab={state.tab} stacked uclRule={data?.uclClubRule} />
            </section>
            {state.tab === "players" && data && (
              <section className="sx-sheet-part" aria-labelledby="sx-sheet-columns">
                <SectionHead as="h3" id="sx-sheet-columns" small>Columns</SectionHead>
                <ColumnsMenu catalogue={data.catalogue} lensKeys={columns.map((c) => c.key).filter((k) => !state.extra.includes(k))}
                  extra={state.extra} onChange={(extra) => update({ extra })} autoFocus={false} />
              </section>
            )}
            <section className="sx-sheet-part" aria-labelledby="sx-sheet-views">
              <SectionHead as="h3" id="sx-sheet-views" small>Saved views</SectionHead>
              <ViewsMenu views={views} inputId="sx-sheet-view-name"
                onApply={(v) => { navigate(`/stats?${v.search}`); setSheetOpen(false); }}
                onSave={saveView}
                onDelete={(name) => { const next = views.filter((v) => v.name !== name); setViews(next); writeStorage(VIEWS_KEY, next); }} />
              <button className="sx-btn sx-sheet-copy" onClick={copyLink}><LinkIcon /> <span>Copy link to this view</span></button>
            </section>
          </>
        ) : (
          <Controls state={view} update={update} tab={state.tab} stacked uclRule={data?.uclClubRule} />
        )}
      </FilterSheet>

      {toast && <div className="sx-toast" role="status">{toast}</div>}
    </main>
  );
}

interface CellInfo {
  value: number | null;
  text: string;
  missing?: string; // the words The Pink prints when value is null
  pct: number | null;
  shade: Shade | null;
  tip?: string;
  label: string;
}

function cellClass(info: CellInfo): string {
  let cls = "sx-num sx-cell";
  if (info.value === null) cls += " na";
  else if (info.shade?.top) cls += " top";
  else if (info.shade && info.shade.level >= 0.4) cls += " strong";
  return cls;
}

function cellStyle(info: CellInfo): React.CSSProperties | undefined {
  if (isPink) return undefined; // The Pink prints a tone step instead of a wash
  if (!info.shade || info.shade.top) return undefined;
  return { ["--sx-level" as string]: info.shade.level.toFixed(3) };
}

// The Pink: shading becomes a halftone strip under the number, in four tone
// steps by size within the cohort, and solid for the top ~7% (or a player
// averaging FPL's defensive-points threshold). The number is always printed,
// and the cell's label carries the percentile in words.
function toneOf(info: CellInfo): string | undefined {
  if (!isPink || !info.shade) return undefined;
  if (info.shade.top) return "top";
  const level = info.shade.level;
  return level >= 0.75 ? "80" : level >= 0.5 ? "60" : level >= 0.25 ? "40" : "20";
}

// Missing values: "–" in the classic look; words in The Pink, never 0.
function CellText({ info }: { info: CellInfo }) {
  if (isPink && info.value === null) return <Missing>{info.missing ?? "no data"}</Missing>;
  return <>{info.text}</>;
}

// Provenance badge: the classic chip, or the Pink's ProvTag (words plus line form).
function Badge({ kind, title, children }: { kind: "scope" | "estimate" | "official"; title?: string; children: string }) {
  if (!isPink) return <span className="sx-badge" title={title}>{children}</span>;
  return <span className="sx-prov" title={title}><ProvTag kind={kind}>{children}</ProvTag></span>;
}

// ------------------------------------------------------------ controls

function Segmented<T extends string>({ label, value, options, onChange, disabled, compact, hideLabel }: {
  label: string;
  value: T;
  options: { value: T; label: string; disabled?: string; title?: string }[];
  onChange: (v: T) => void;
  disabled?: string;
  compact?: boolean;
  hideLabel?: boolean;
}) {
  return (
    <fieldset className={`sx-field${compact ? " inline" : ""}`} disabled={Boolean(disabled)} title={disabled}>
      <legend className={compact ? "sr-only" : undefined}>{label}</legend>
      {compact && !hideLabel && <span className="sx-legend" aria-hidden="true">{label}</span>}
      <div className="sx-seg">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value}
            className={value === o.value ? "active" : ""}
            disabled={Boolean(o.disabled)} title={o.disabled ?? o.title}
            onClick={() => onChange(o.value)}>
            {o.label}
            {o.disabled && <span className="sx-soon">soon</span>}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Controls({ state, update, tab, stacked, compact, uclRule }: {
  state: ExplorerState;
  update: (patch: Partial<ExplorerState>) => void;
  tab: ExplorerState["tab"];
  stacked?: boolean;
  compact?: boolean;
  uclRule?: string;
}) {
  const perLabel = tab === "teams" ? "Per match" : "Per 90";
  const field = `sx-field${compact ? " inline" : ""}`;
  return (
    <div className={`sx-control-row${stacked ? " stacked" : ""}`}>
      <Segmented label="Stats from" value={state.scope} compact={compact}
        options={compact
          ? [{ value: "pl", label: "PL", title: "Premier League only" }, { value: "all", label: "PL + UCL", title: "Premier League plus Champions League" }]
          : [{ value: "pl", label: "Premier League" }, { value: "all", label: "PL + Champions League" }]}
        onChange={(scope) => update({ scope })}
        disabled={tab === "teams" ? "Champions League club stats aren't loaded yet; Teams shows the Premier League only." : undefined} />
      <label className={field} title={uclRule ? `Counts as a Champions League club: ${uclRule}` : undefined}>
        <span className="sx-legend">{compact ? "UCL clubs" : "Champions League clubs"}</span>
        <select className="aero-select" value={state.club} onChange={(e) => update({ club: e.target.value as ExplorerState["club"] })}>
          <option value="all">Include</option>
          <option value="only">Only these</option>
          <option value="exclude">Exclude</option>
        </select>
      </label>
      <Segmented label="Show" value={state.norm} compact={compact} hideLabel
        options={[{ value: "p90", label: perLabel }, { value: "total", label: "Totals" }]}
        onChange={(norm) => update({ norm })} />
      <p className="sx-window" title="Last 6 and last 3 gameweeks need per-match stats, which are coming next">
        Season to date<span> · last 6 and last 3 coming</span>
      </p>
      {tab === "players" && (
        <>
          <label className={`${field} sx-field-narrow`}>
            <span className="sx-legend" title="Starts at this season's bar: 40% of the league minutes so far, at least 270">Min minutes</span>
            <input className="aero-input" type="number" min={0} step={90} inputMode="numeric" value={state.minMinutes}
              onChange={(e) => update({ minMinutes: Math.max(0, Number(e.target.value) || 0) })} />
          </label>
          <label className={`${field} sx-field-narrow`}>
            <span className="sx-legend">Max £</span>
            <input className="aero-input" type="number" min={3.5} step={0.1} inputMode="decimal" placeholder="Any"
              value={state.maxPrice ?? ""} onChange={(e) => update({ maxPrice: e.target.value ? Number(e.target.value) : null })} />
          </label>
          <label className="sx-check">
            <input type="checkbox" checked={state.watchOnly} onChange={(e) => update({ watchOnly: e.target.checked })} />
            Watchlist only
          </label>
        </>
      )}
    </div>
  );
}

// The Pink's key: what the halftone strip under each number means.
function PinkKey({ tab, defcon }: { tab: ExplorerState["tab"]; defcon: boolean }) {
  return (
    <div className="sx-pkey">
      <p>
        <span className="sx-pkey-ramp" aria-hidden="true">
          <i data-tone="20" /><i data-tone="40" /><i data-tone="60" /><i data-tone="80" />
        </span>
        Strip under each number: lighter to darker is lower to higher, {tab === "players" ? "within the player's position" : "among the 20 clubs"}
      </p>
      <p>
        <span className="sx-pkey-ramp" aria-hidden="true"><i data-tone="top" /></span>
        {defcon ? "Solid: top 7%, or averaging FPL's 10 (DEF) or 12 (MID, FWD) CBIT / CBIRT for defensive points" : `Solid: top 7%${tab === "players" ? " of the position" : ""}`}
      </p>
      <p className="sx-pkey-note">
        <span className="sx-wide-only">Hover or focus a number for its exact rank. </span>
        <span className="sx-phone-only">Tap a number for its rank. </span>
        {tab === "players" ? "Words such as “low mins” mean too few minutes or no data, never zero." : "“No data” means the stat isn't recorded, never zero."}
      </p>
    </div>
  );
}

function MenuButton({ label, icon, open, onToggle, children }: {
  label: string; icon: React.ReactNode; open: boolean; onToggle: () => void; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onToggle(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onToggle(); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open, onToggle]);
  return (
    <div className="sx-menu" ref={ref}>
      <button className="sx-btn" aria-expanded={open} aria-haspopup="true" onClick={onToggle}>{icon} <span>{label}</span></button>
      {open && <div className="sx-menu-panel">{children}</div>}
    </div>
  );
}

function ViewsMenu({ views, onApply, onSave, onDelete, inputId = "sx-view-name" }: {
  views: SavedView[]; onApply: (v: SavedView) => void; onSave: (name: string) => void; onDelete: (name: string) => void; inputId?: string;
}) {
  const [name, setName] = useState("");
  return (
    <div className="sx-views">
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onSave(name.trim()); setName(""); } }}>
        <label className="sx-legend" htmlFor={inputId}>Save this view</label>
        <div className="sx-inline">
          <input id={inputId} className="aero-input" value={name} placeholder="e.g. Cheap mids, no UCL" onChange={(e) => setName(e.target.value)} />
          <button className={isPink ? "pink-btn" : "aero-button primary"} type="submit" disabled={!name.trim()}>Save</button>
        </div>
      </form>
      {views.length ? (
        <ul>
          {views.map((v) => (
            <li key={v.name}>
              <button className="sx-view" onClick={() => onApply(v)}>{v.name} <ChevronIcon size={14} /></button>
              <button className="sx-icon-btn" aria-label={`Delete view ${v.name}`} onClick={() => onDelete(v.name)}><CloseIcon size={14} /></button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sx-muted">Saved views live in this browser. Use Copy link to share one.</p>
      )}
    </div>
  );
}

function ColumnsMenu({ catalogue, lensKeys, extra, onChange, autoFocus = true }: {
  catalogue: Stat[]; lensKeys: string[]; extra: string[]; onChange: (extra: string[]) => void; autoFocus?: boolean;
}) {
  const [q, setQ] = useState("");
  const groups = useMemo(() => {
    const out = new Map<string, Stat[]>();
    for (const s of catalogue) {
      if (q && !`${s.label} ${s.help}`.toLowerCase().includes(q.toLowerCase())) continue;
      out.set(s.group, [...(out.get(s.group) ?? []), s]);
    }
    return out;
  }, [catalogue, q]);
  return (
    <div className="sx-columns">
      <label className="sx-search sx-search-wide">
        <SearchIcon size={16} />
        <span className="sr-only">Find a stat</span>
        <input autoFocus={autoFocus} value={q} placeholder="Find a stat" onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="sx-columns-list">
        {[...groups.entries()].map(([group, stats]) => (
          <fieldset key={group}>
            <legend>{group}</legend>
            {stats.map((s) => {
              const inLens = lensKeys.includes(s.key);
              return (
                <label key={s.key} className="sx-check" title={inLens ? "Part of this lens" : s.help}>
                  <input type="checkbox" checked={inLens || extra.includes(s.key)} disabled={inLens}
                    onChange={(e) => onChange(e.target.checked ? [...extra, s.key] : extra.filter((k) => k !== s.key))} />
                  {s.label}
                  {s.plOnly && s.source === "Opta" && <Badge kind="scope">PL only</Badge>}
                  {s.source === "Estimate" && <Badge kind="estimate">Estimate</Badge>}
                  {isPink && s.source === "FPL" && <Badge kind="official">Official FPL</Badge>}
                </label>
              );
            })}
          </fieldset>
        ))}
        {!groups.size && <p className="sx-muted">No curated stat matches “{q}”.</p>}
      </div>
      <p className="sx-muted sx-columns-foot">Coming next: search all 290+ raw stats, not just this curated set.</p>
    </div>
  );
}

// --------------------------------------------------------------- tables

function PlayerTable({ rows, columns, state, smallSample, sortKey, uclTeams, selected, watchlist, cell, onSort, onOpen, onSelect, onWatch, onReset }: {
  rows: ExplorerPlayer[];
  columns: Stat[];
  state: ExplorerState;
  smallSample: number;
  sortKey: string;
  uclTeams: Set<number>;
  selected: number[];
  watchlist: number[];
  cell: (stat: Stat, player: ExplorerPlayer) => CellInfo;
  onSort: (key: string) => void;
  onOpen: (id: number) => void;
  onSelect: (id: number) => void;
  onWatch: (id: number) => void;
  onReset: () => void;
}) {
  const groups: { group: string; span: number }[] = [];
  for (const c of columns) {
    const last = groups[groups.length - 1];
    if (last && last.group === c.group) last.span += 1;
    else groups.push({ group: c.group, span: 1 });
  }
  const [active, setActive] = useState({ r: 0, c: 0 });
  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const focusCell = (r: number, c: number) => {
    const rr = Math.max(0, Math.min(rows.length - 1, r));
    const cc = Math.max(0, Math.min(columns.length - 1, c));
    setActive({ r: rr, c: cc });
    tbodyRef.current?.querySelector<HTMLElement>(`td[data-r="${rr}"][data-c="${cc}"]`)?.focus();
  };
  const onCellKey = (e: React.KeyboardEvent<HTMLTableSectionElement>) => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>("td[data-r]");
    if (!cell) return;
    const r = Number(cell.dataset.r);
    const c = Number(cell.dataset.c);
    const moves: Record<string, [number, number]> = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] };
    if (moves[e.key]) {
      e.preventDefault();
      focusCell(r + moves[e.key][0], c + moves[e.key][1]);
    } else if (e.key === "Enter") {
      onOpen(rows[r].id);
    }
  };
  const dirFor = (key: string): "asc" | "desc" | null => (sortKey === key ? (state.sort ? state.dir : key === "name" ? "asc" : "desc") : null);
  const ariaSort = (key: string) => {
    const d = dirFor(key);
    return d === "asc" ? "ascending" : d === "desc" ? "descending" : "none";
  };

  if (!rows.length) {
    return (
      <div className="sx-state">
        <h2>No players match this view</h2>
        <p>
          {state.watchOnly
            ? "Your watchlist has no one who fits these filters. Star players from the table or their profile to add them."
            : `Nobody with ${state.minMinutes}+ minutes fits these filters. Lower the minimum minutes, raise the max price or include Champions League clubs.`}
        </p>
        <button className="sx-btn" onClick={onReset}>Reset all filters</button>
      </div>
    );
  }

  return (
    <div className="sx-table-wrap" tabIndex={0} aria-label="Player stats table, scrolls sideways">
      <table className="sx-table">
        <caption className="sr-only">
          {rows.length} players. Cells are shaded by percentile within each player's position; the percentile is included in each cell's label. Use the arrow keys to move between cells and Enter to open a player's profile.
        </caption>
        <thead>
          <tr className="sx-group-row">
            <th className="sx-frozen" scope="col" aria-hidden="true" />
            <th scope="colgroup" colSpan={2} className="sx-group sx-wide-only">FPL</th>
            {groups.map((g, i) => <th key={`${g.group}-${i}`} scope="colgroup" colSpan={g.span} className="sx-group">{g.group}</th>)}
          </tr>
          <tr>
            <th className="sx-frozen" scope="col" aria-sort={ariaSort("name")}>
              <button className="sx-sort" onClick={() => onSort("name")}>Player <SortIcon size={14} dir={dirFor("name")} /></button>
            </th>
            <th scope="col" className="sx-num sx-wide-only">£</th>
            <th scope="col" className="sx-num sx-wide-only" aria-sort={ariaSort("minutes")}>
              <button className="sx-sort" onClick={() => onSort("minutes")}>Mins <SortIcon size={14} dir={dirFor("minutes")} /></button>
            </th>
            {columns.map((c) => (
              <th key={c.key} scope="col" className="sx-num" aria-sort={ariaSort(c.key)}>
                <button className="sx-sort" onClick={() => onSort(c.key)} title={c.help}>
                  <span className="sx-col-label">
                    {c.label}
                    {state.norm === "p90" && isNormalised(c) && <small>/90</small>}
                  </span>
                  <SortIcon size={14} dir={dirFor(c.key)} />
                </button>
                {state.scope === "all" && c.plOnly && c.source === "Opta" && (
                  <Badge kind="scope" title="The Champions League feed has no xG data, so this column counts Premier League matches only.">PL only</Badge>
                )}
                {c.source === "Estimate" && <Badge kind="estimate" title={c.help}>Estimate</Badge>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody ref={tbodyRef} onKeyDown={onCellKey}>
          {rows.map((p, rowIndex) => {
            const inUcl = p.teamId !== null && uclTeams.has(p.teamId);
            const isSel = selected.includes(p.id);
            const watched = watchlist.includes(p.id);
            return (
              <tr key={p.id} className={isSel ? "selected" : ""}>
                <th scope="row" className="sx-frozen">
                  <div className="sx-player">
                    <input type="checkbox" checked={isSel} onChange={() => onSelect(p.id)}
                      disabled={!isSel && selected.length >= MAX_COMPARE}
                      aria-label={`Select ${p.name} to compare`} />
                    <button className={`sx-star${watched ? " on" : ""}`} onClick={() => onWatch(p.id)}
                      aria-pressed={watched} aria-label={watched ? `Remove ${p.name} from watchlist` : `Add ${p.name} to watchlist`}>
                      <StarIcon size={16} filled={watched} />
                    </button>
                    <button className="sx-name" onClick={() => onOpen(p.id)}>
                      <span className="sx-name-line">
                        <strong>{p.name}</strong>
                        <PriceChangeBadge athleteId={p.id} />
                        {inUcl && <span className="sx-ucl" title="Club plays in the Champions League">UCL</span>}
                        {p.status && p.status !== "a" && (
                          <span className={`sx-status s-${p.status}`} title={p.news || "Availability flag"}>
                            {p.status === "d" ? "Doubt" : "Out"}
                          </span>
                        )}
                      </span>
                      <span className="sx-sub">
                        <span className="sx-wide-only">{p.team} · {p.position}</span>
                        {isPink && p.fpl.fpl_price == null
                          ? <span className="sx-phone-only">{p.team}{state.position === "ALL" ? ` ${p.position}` : ""}</span>
                          : <span className="sx-phone-only">{p.team}{state.position === "ALL" ? ` ${p.position}` : ""} £{(p.fpl.fpl_price ?? 0).toFixed(1)}</span>}
                      </span>
                    </button>
                  </div>
                </th>
                <td className="sx-num sx-wide-only">
                  {isPink && p.fpl.fpl_price == null ? <Missing>no price</Missing> : (p.fpl.fpl_price ?? 0).toFixed(1)}
                </td>
                <td className="sx-num sx-dim sx-wide-only">{Math.round(minutesFor(p, state.scope))}{minutesFor(p, "pl") < smallSample && <span className="sx-small" title={`Small sample: under ${smallSample} league minutes, so per-90 numbers can swing on a game or two`}>small sample</span>}</td>
                {columns.map((c, colIndex) => {
                  const info = cell(c, p);
                  return (
                    <td key={c.key} className={cellClass(info)} style={cellStyle(info)} aria-label={info.label}
                      data-r={rowIndex} data-c={colIndex} data-tone={toneOf(info)}
                      tabIndex={active.r === rowIndex && active.c === colIndex ? 0 : -1}
                      onFocus={() => setActive({ r: rowIndex, c: colIndex })}
                      data-tip={info.tip}>
                      <CellText info={info} />
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <TableTooltip />
    </div>
  );
}

function TeamTable({ teams, catalogue, state, onSort }: {
  teams: ExplorerTeam[]; catalogue: TeamStatDef[]; state: ExplorerState; onSort: (key: string) => void;
}) {
  if (!teams.length) {
    return (
      <div className="sx-state">
        <h2>Club stats aren't here yet</h2>
        <p>They arrive with the stats update after each gameweek. Check back after the next update.</p>
      </div>
    );
  }
  const q = state.query.trim().toLowerCase();
  const perMatch = state.norm === "p90";
  const valueOf = (t: ExplorerTeam, d: TeamStatDef): number | null => {
    const v = t.stats[d.key];
    if (v === null || v === undefined) return null;
    const played = t.stats.gamesPlayed ?? 0;
    return perMatch && d.perMatch ? (played ? v / played : null) : v;
  };
  const sortKey = state.sort && catalogue.some((d) => d.key === state.sort) ? state.sort : "expectedGoals";
  const sortDef = catalogue.find((d) => d.key === sortKey)!;
  const visible = teams
    .filter((t) => (state.club === "only" ? t.inUcl : state.club === "exclude" ? !t.inUcl : true))
    .filter((t) => !q || t.name.toLowerCase().includes(q) || t.short.toLowerCase().includes(q))
    .sort((a, b) => {
      const cmp = (valueOf(a, sortDef) ?? -Infinity) - (valueOf(b, sortDef) ?? -Infinity);
      return (state.sort ? state.dir : "desc") === "asc" ? cmp : -cmp;
    });
  const groups: { group: string; span: number }[] = [];
  for (const d of catalogue) {
    const last = groups[groups.length - 1];
    if (last && last.group === d.group) last.span += 1;
    else groups.push({ group: d.group, span: 1 });
  }
  const fmt = (d: TeamStatDef, v: number | null) => {
    if (v === null) return "–";
    if (d.format === "percent") return `${v.toFixed(1)}%`;
    return perMatch && d.perMatch ? v.toFixed(2) : String(Math.round(v * 100) / 100);
  };
  return (
    <div className="sx-table-wrap" tabIndex={0} aria-label="Club stats table, scrolls sideways">
      <table className="sx-table">
        <caption className="sr-only">Premier League clubs. Cells are shaded by percentile among all 20 clubs.</caption>
        <thead>
          <tr className="sx-group-row">
            <th className="sx-frozen" scope="col" aria-hidden="true" />
            {groups.map((g, i) => <th key={`${g.group}-${i}`} scope="colgroup" colSpan={g.span} className="sx-group">{g.group}</th>)}
          </tr>
          <tr>
            <th className="sx-frozen" scope="col">Club</th>
            {catalogue.map((d) => (
              <th key={d.key} scope="col" className="sx-num" aria-sort={sortKey === d.key ? ((state.sort ? state.dir : "desc") === "asc" ? "ascending" : "descending") : "none"}>
                <button className="sx-sort" onClick={() => onSort(d.key)} title={d.help}>
                  <span className="sx-col-label">{d.label}{perMatch && d.perMatch && <small>/match</small>}</span>
                  <SortIcon size={14} dir={sortKey === d.key ? (state.sort ? state.dir : "desc") : null} />
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visible.map((t) => (
            <tr key={t.id}>
              <th scope="row" className="sx-frozen">
                <div className="sx-team-name"><strong>{t.name}</strong>{t.inUcl && <span className="sx-ucl">UCL</span>}</div>
              </th>
              {catalogue.map((d) => {
                const v = valueOf(t, d);
                const cohort = teams.map((x) => valueOf(x, d)).filter((x): x is number => x !== null).sort((a, b) => a - b);
                const pct = d.key === "gamesPlayed" ? null : percentile(v, cohort, Boolean(d.lowerIsBetter));
                const sh = pct === null ? null : shade(
                  { key: d.key, lowerIsBetter: Boolean(d.lowerIsBetter) } as Stat, "MID", v, cohort, pct, state.norm,
                );
                const tip = pct === null ? undefined : `${ordinal(pct)} percentile among ${cohort.length} clubs`;
                const info: CellInfo = { value: v, text: fmt(d, v), missing: "no data", pct, shade: sh, tip, label: `${d.label} ${fmt(d, v)}${tip ? `, ${tip}` : ""}` };
                return (
                  <td key={d.key} className={cellClass(info)} style={cellStyle(info)} aria-label={info.label} data-tip={tip}
                    data-tone={toneOf(info)}>
                    <CellText info={info} />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <TableTooltip />
    </div>
  );
}

// Floating explanation for shaded cells (mouse, focus, tap); screen readers get the same
// text from each cell's aria-label.
function TableTooltip() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const wrap = ref.current?.parentElement;
    if (!wrap) return;
    const over = (e: MouseEvent) => {
      const cell = (e.target as HTMLElement).closest<HTMLElement>("td[data-tip]");
      if (!cell) { setTip(null); return; }
      const r = cell.getBoundingClientRect();
      setTip({ text: cell.dataset.tip ?? "", x: r.left + r.width / 2, y: r.top });
    };
    const leave = () => setTip(null);
    const focus = (e: FocusEvent) => over(e as unknown as MouseEvent);
    // Touch has no hover: a tap shows the rank (focus does the same on most
    // browsers, but iOS doesn't focus table cells).
    const tap = (e: MouseEvent) => over(e);
    wrap.addEventListener("mouseover", over);
    wrap.addEventListener("mouseleave", leave);
    wrap.addEventListener("focusin", focus);
    wrap.addEventListener("focusout", leave);
    wrap.addEventListener("click", tap);
    wrap.addEventListener("scroll", leave);
    return () => {
      wrap.removeEventListener("mouseover", over);
      wrap.removeEventListener("mouseleave", leave);
      wrap.removeEventListener("focusin", focus);
      wrap.removeEventListener("focusout", leave);
      wrap.removeEventListener("click", tap);
      wrap.removeEventListener("scroll", leave);
    };
  }, []);
  return (
    <div ref={ref} aria-hidden="true">
      {tip && <div className="sx-tip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
    </div>
  );
}

function SkeletonTable() {
  return (
    <div className="sx-table-wrap sx-skeleton" aria-busy="true" aria-label="Loading stats">
      {Array.from({ length: 12 }).map((_, i) => <div key={i} className="sx-skel-row" />)}
    </div>
  );
}

// ----------------------------------------------------------- filter sheet

function FilterSheet({ open, onClose, activeFilters, onReset, resultLabel, children }: {
  open: boolean; onClose: () => void; activeFilters: number; onReset: () => void; resultLabel: string; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className="sx-sheet" onClose={onClose} aria-labelledby="sx-sheet-title">
      <header>
        <h2 id="sx-sheet-title">{isPink ? "Change the view" : "Filters"}</h2>
        <button className="sx-icon-btn" onClick={onClose} aria-label={isPink ? "Close" : "Close filters"}><CloseIcon /></button>
      </header>
      <div className="sx-sheet-body">{children}</div>
      <footer>
        <button className="sx-btn" onClick={onReset} disabled={!activeFilters}>Reset</button>
        <button className={isPink ? "pink-btn" : "aero-button primary"} onClick={onClose}>{resultLabel}</button>
      </footer>
    </dialog>
  );
}

export default StatsExplorerPage;

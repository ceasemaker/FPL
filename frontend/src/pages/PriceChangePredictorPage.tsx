import { useEffect, useId, useMemo, useState } from "react";
import { track, trackDebounced } from "../lib/analytics";
import "./PriceChangePredictorPage.css";
import { PlayerModal } from "../components/PlayerModal";
import { PriceTracker } from "../components/priceChange/PriceTracker";
import { colour, series as chartSeries } from "../styles/tokens";
import { errorMessage, fetchJson } from "../lib/fetchJson";
import { loadState } from "../lib/loadState";

interface PriceSignalPlayer {
  id: number;
  web_name: string;
  team: string | null;
  now_cost: number;
  transfer_delta: number;
  signal: number;
  selected_by_percent: number | null;
  cost_change_event: number | null;
  status: string | null;
  image_url: string | null;
}

interface OfficialPriceChanges {
  risers: PriceSignalPlayer[];
  fallers: PriceSignalPlayer[];
  riser_count: number;
  faller_count: number;
}

interface PredictorResponse {
  risers: PriceSignalPlayer[];
  fallers: PriceSignalPlayer[];
  /** Price changes the FPL API has already applied — facts, not estimates. */
  official?: OfficialPriceChanges;
  limit: number;
}

interface PriceHistoryPoint {
  timestamp: string;
  value: number;
}

interface PriceHistorySeries {
  player_id: number;
  web_name: string;
  team: string | null;
  direction: "in" | "out";
  metric: "transfers" | "ownership";
  points: PriceHistoryPoint[];
}

interface PriceHistoryResponse {
  snapshot_count: number;
  latest_snapshot: string;
  series: PriceHistorySeries[];
}

interface PlayerSearchResult {
  id: number;
  web_name: string;
  team: string | null;
  now_cost: number;
  image_url: string | null;
}

const formatCost = (cost: number) => `£${(cost / 10).toFixed(1)}m`;
// The history API answers for up to 50 hand-picked players (PRICE_HISTORY_MAX_PLAYERS).
const MAX_TRACKED_PLAYERS = 50;

function Sparkline({
  series,
  accent,
}: {
  series: PriceHistorySeries;
  accent: "rise" | "fall";
}) {
  const gradientId = useId();
  const width = 180;
  const height = 70;
  const padding = 6;
  const values = series.points.map((p) => p.value);
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 1);
  const range = max - min || 1;

  const points = series.points.map((point, index) => {
    const x = padding + (index / Math.max(1, values.length - 1)) * (width - padding * 2);
    const y = padding + ((max - point.value) / range) * (height - padding * 2);
    return [x, y];
  });

  const linePath = points.length
    ? `M ${points.map((p) => p.join(",")).join(" L ")}`
    : "";
  const areaPath = points.length
    ? `${linePath} L ${width - padding},${height - padding} L ${padding},${height - padding} Z`
    : "";

  return (
    <svg className={`sparkline ${accent}`} viewBox={`0 0 ${width} ${height}`} role="img">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={accent === "rise" ? colour.accent : colour.negative} stopOpacity="0.55" />
          <stop offset="100%" stopColor={accent === "rise" ? colour.accent : colour.negative} stopOpacity="0.05" />
        </linearGradient>
      </defs>
      {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}
      {linePath && (
        <path
          d={linePath}
          fill="none"
          stroke={accent === "rise" ? colour.accent : colour.negative}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

function MultiLineChart({
  series,
  yLabel,
  valueFormatter,
}: {
  series: PriceHistorySeries[];
  yLabel: string;
  valueFormatter?: (value: number) => string;
}) {
  const width = 720;
  const height = 280;
  const padding = 44;
  const rightPadding = 56;
  const palette = chartSeries.slice(0, 5);
  const formatValue = valueFormatter ?? ((value: number) => value.toFixed(1));

  const allValues = series.flatMap((item) => item.points.map((point) => point.value));
  const min = Math.min(...allValues, 0);
  const max = Math.max(...allValues, 1);
  const range = max - min || 1;
  const pointCount = Math.max(...series.map((item) => item.points.length), 2);
  const chartWidth = width - padding - rightPadding;
  const chartHeight = height - padding * 2;

  const xFor = (index: number) => padding + (index / (pointCount - 1)) * chartWidth;
  const yFor = (value: number) => padding + ((max - value) / range) * chartHeight;
  const xLabels = series[0]?.points.length ? [0, Math.floor((pointCount - 1) / 2), pointCount - 1] : [];
  const yTicks = 4;
  const yLabels = Array.from({ length: yTicks + 1 }, (_, idx) => max - (range * idx) / yTicks);

  return (
    <div className="ownership-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img">
        <defs>
          {/* White plot ground, matching the surrounding cards. */}
          <linearGradient id="ownership-bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={colour.surface} />
            <stop offset="100%" stopColor={colour.raised} />
          </linearGradient>
          {palette.map((color, idx) => (
            <linearGradient key={color} id={`line-${idx}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={color} stopOpacity="0.5" />
              <stop offset="60%" stopColor={color} stopOpacity="1" />
              <stop offset="100%" stopColor={color} stopOpacity="0.6" />
            </linearGradient>
          ))}
        </defs>
        <rect x="0" y="0" width={width} height={height} fill="url(#ownership-bg)" />
        <g className="ownership-grid">
          {Array.from({ length: yTicks + 1 }).map((_, idx) => {
            const y = padding + (idx / yTicks) * chartHeight;
            return (
              <line
                key={`y-${idx}`}
                x1={padding}
                x2={width - rightPadding}
                y1={y}
                y2={y}
              />
            );
          })}
          {Array.from({ length: 5 }).map((_, idx) => {
            const x = padding + (idx / 4) * chartWidth;
            return (
              <line
                key={`x-${idx}`}
                x1={x}
                x2={x}
                y1={padding}
                y2={height - padding}
              />
            );
          })}
        </g>
        <g className="ownership-axis">
          {yLabels.map((value, idx) => {
            const y = yFor(value);
            return (
              <g key={`y-${idx}`}>
                <text x={padding - 8} y={y + 4} textAnchor="end">
                  {formatValue(Math.max(0, value))}
                </text>
              </g>
            );
          })}
          {xLabels.map((index) => {
            const point = series[0]?.points[index];
            if (!point) return null;
            const date = new Date(point.timestamp);
            const label = date.toLocaleDateString("en-GB", { month: "short", day: "numeric" });
            const x = xFor(index);
            return (
              <text key={`x-${index}`} x={x} y={height - 8} textAnchor="middle">{label}</text>
            );
          })}
          <text x={padding} y={padding - 10} className="ownership-axis-label">{yLabel}</text>
          <text x={width / 2} y={height - 2} textAnchor="middle" className="ownership-axis-label">Date</text>
        </g>
        {series.map((item, idx) => {
          const color = palette[idx % palette.length];
          const points = item.points.map((point, index) => [xFor(index), yFor(point.value)]);
          const path = points.length ? `M ${points.map((p) => p.join(",")).join(" L ")}` : "";
          const lastPoint = points[points.length - 1];
          return (
            <g key={item.player_id}>
              <path
                d={path}
                fill="none"
                stroke={`url(#line-${idx % palette.length})`}
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ filter: `drop-shadow(0 0 6px ${color})` }}
              />
              {lastPoint && (
                <circle
                  cx={lastPoint[0]}
                  cy={lastPoint[1]}
                  r="4.5"
                  fill={color}
                  stroke={colour.white}
                  strokeWidth="1.5"
                />
              )}
            </g>
          );
        })}
      </svg>
      <div className="ownership-legend">
        {series.map((item, idx) => (
          <div key={item.player_id} className="ownership-legend-item">
            <span className="legend-dot" style={{ background: palette[idx % palette.length] }} />
            <span>
              {item.web_name} {item.team ? `(${item.team})` : ""}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function PriceChangePredictorPage() {
  const [data, setData] = useState<PredictorResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalPlayerId, setModalPlayerId] = useState<number | null>(null);

  const [historySeries, setHistorySeries] = useState<PriceHistorySeries[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  // Each section says when its own load failed, and can be asked again.
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [pulseError, setPulseError] = useState<string | null>(null);
  const [pulseExtraError, setPulseExtraError] = useState<string | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);
  const [pulseSearchError, setPulseSearchError] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState({ signals: 0, history: 0, pulse: 0, pulseExtra: 0, custom: 0 });
  const retry = (key: keyof typeof attempts) => setAttempts((a) => ({ ...a, [key]: a[key] + 1 }));
  const [pulseSeries, setPulseSeries] = useState<PriceHistorySeries[]>([]);
  const [pulseLoading, setPulseLoading] = useState(true);
  const [pulseDirection, setPulseDirection] = useState<"in" | "out">("in");
  const [pulseSearchQuery, setPulseSearchQuery] = useState("");
  const [pulseSearchResults, setPulseSearchResults] = useState<PlayerSearchResult[]>([]);
  const [pulseSearchLoading, setPulseSearchLoading] = useState(false);
  const [pulseTrackedPlayers, setPulseTrackedPlayers] = useState<
    Array<{ id: number; web_name: string; team: string | null; direction: "in" | "out" }>
  >([]);
  const [pulseExtraSeries, setPulseExtraSeries] = useState<PriceHistorySeries[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PlayerSearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchDirection, setSearchDirection] = useState<"in" | "out">("in");
  const [trackedPlayers, setTrackedPlayers] = useState<
    Array<{ id: number; web_name: string; team: string | null; direction: "in" | "out" }>
  >([]);
  const [customSeries, setCustomSeries] = useState<PriceHistorySeries[]>([]);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        setData(await fetchJson<PredictorResponse>("/api/price-predictor/?limit=10", undefined, { what: "The transfer signals" }));
      } catch (err) {
        setError(errorMessage(err, "The transfer signals"));
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [attempts.signals]);

  useEffect(() => {
    const loadHistory = async () => {
      setHistoryLoading(true);
      setHistoryError(null);
      try {
        const payload = await fetchJson<PriceHistoryResponse>("/api/price-predictor/history/?top=5&limit=30", undefined, { what: "The transfer momentum charts" });
        setHistorySeries(payload.series || []);
      } catch (err) {
        setHistoryError(errorMessage(err, "The transfer momentum charts"));
      } finally {
        setHistoryLoading(false);
      }
    };
    loadHistory();
  }, [attempts.history]);

  useEffect(() => {
    let alive = true;
    const loadPulse = async () => {
      setPulseLoading(true);
      setPulseError(null);
      try {
        const payload = await fetchJson<PriceHistoryResponse>(
          `/api/price-predictor/history/?top=5&limit=30&direction=${pulseDirection}`, undefined, { what: "The transfer pulse" }
        );
        if (alive) setPulseSeries(payload.series || []);
      } catch (err) {
        // The chart on screen belongs to the other direction, so it goes too.
        if (alive) { setPulseSeries([]); setPulseError(errorMessage(err, "The transfer pulse")); }
      } finally {
        if (alive) setPulseLoading(false);
      }
    };
    loadPulse();
    return () => { alive = false; };
  }, [pulseDirection, attempts.pulse]);

  useEffect(() => {
    if (pulseSearchQuery.trim().length < 2) {
      setPulseSearchError(null);
      setPulseSearchResults([]);
      return;
    }
    const handle = setTimeout(async () => {
      setPulseSearchLoading(true);
      setPulseSearchError(null);
      try {
        const payload = await fetchJson<{ players: PlayerSearchResult[] }>(`/api/players/?search=${encodeURIComponent(pulseSearchQuery)}&page=1&page_size=8`, undefined, { what: "The player search" });
        setPulseSearchResults(payload.players);
        if (payload.players.length === 0) setPulseSearchError(`No players match "${pulseSearchQuery.trim()}".`);
      } catch (err) {
        setPulseSearchResults([]);
        setPulseSearchError(errorMessage(err, "The player search"));
      } finally {
        setPulseSearchLoading(false);
      }
    }, 250);
    return () => clearTimeout(handle);
  }, [pulseSearchQuery]);

  useEffect(() => {
    if (pulseTrackedPlayers.length === 0) {
      setPulseExtraSeries([]);
      return;
    }
    const ids = pulseTrackedPlayers.map((player) => player.id).join(",");
    const directions = pulseTrackedPlayers.map((player) => player.direction).join(",");
    const loadPulseExtras = async () => {
      setPulseExtraError(null);
      try {
        const payload = await fetchJson<PriceHistoryResponse>(
          `/api/price-predictor/history/?player_ids=${ids}&directions=${directions}&limit=30`, undefined, { what: "The trend for the players you added" }
        );
        setPulseExtraSeries(payload.series || []);
      } catch (err) {
        setPulseExtraError(errorMessage(err, "The trend for the players you added"));
      }
    };
    loadPulseExtras();
  }, [pulseTrackedPlayers, attempts.pulseExtra]);

  useEffect(() => {
    if (searchQuery.trim().length < 2) {
      setSearchError(null);
      setSearchResults([]);
      return;
    }
    const handle = setTimeout(async () => {
      setSearchLoading(true);
      setSearchError(null);
      try {
        const payload = await fetchJson<{ players: PlayerSearchResult[] }>(`/api/players/?search=${encodeURIComponent(searchQuery)}&page=1&page_size=8`, undefined, { what: "The player search" });
        setSearchResults(payload.players);
        if (payload.players.length === 0) setSearchError(`No players match "${searchQuery.trim()}".`);
      } catch (err) {
        setSearchResults([]);
        setSearchError(errorMessage(err, "The player search"));
      } finally {
        setSearchLoading(false);
      }
    }, 250);
    return () => clearTimeout(handle);
  }, [searchQuery]);

  useEffect(() => {
    if (trackedPlayers.length === 0) {
      setCustomSeries([]);
      return;
    }
    const ids = trackedPlayers.map((player) => player.id).join(",");
    const directions = trackedPlayers.map((player) => player.direction).join(",");
    const loadCustom = async () => {
      setCustomError(null);
      try {
        const payload = await fetchJson<PriceHistoryResponse>(
          `/api/price-predictor/history/?player_ids=${ids}&directions=${directions}&limit=30`, undefined, { what: "The trend for your tracked players" }
        );
        setCustomSeries(payload.series || []);
      } catch (err) {
        setCustomError(errorMessage(err, "The trend for your tracked players"));
      }
    };
    loadCustom();
  }, [trackedPlayers, attempts.custom]);

  const historyState = loadState({ loading: historyLoading, failed: !!historyError, count: historySeries.length });
  const topIn = useMemo(() => historySeries.filter((series) => series.direction === "in"), [historySeries]);
  const topOut = useMemo(() => historySeries.filter((series) => series.direction === "out"), [historySeries]);

  const addTrackedPlayer = (player: PlayerSearchResult) => {
    const alreadyAdded = trackedPlayers.some(
      (tracked) => tracked.id === player.id && tracked.direction === searchDirection
    );
    if (alreadyAdded || trackedPlayers.length >= MAX_TRACKED_PLAYERS) return;
    setTrackedPlayers((prev) => [
      ...prev,
      { id: player.id, web_name: player.web_name, team: player.team, direction: searchDirection },
    ]);
    setSearchQuery("");
    setSearchResults([]);
  };

  const addPulsePlayer = (player: PlayerSearchResult) => {
    const direction = pulseDirection;
    const alreadyAdded = pulseTrackedPlayers.some(
      (tracked) => tracked.id === player.id && tracked.direction === direction
    );
    if (alreadyAdded || pulseTrackedPlayers.length >= MAX_TRACKED_PLAYERS) return;
    setPulseTrackedPlayers((prev) => [
      ...prev,
      { id: player.id, web_name: player.web_name, team: player.team, direction },
    ]);
    setPulseSearchQuery("");
    setPulseSearchResults([]);
  };

  const removePulsePlayer = (playerId: number, direction: "in" | "out") => {
    setPulseTrackedPlayers((prev) => prev.filter((player) => !(player.id === playerId && player.direction === direction)));
  };

  const removeTrackedPlayer = (playerId: number, direction: "in" | "out") => {
    setTrackedPlayers((prev) => prev.filter((player) => !(player.id === playerId && player.direction === direction)));
  };

  const renderSeriesCards = (seriesList: PriceHistorySeries[]) => {
    return seriesList.map((series) => {
      const values = series.points.map((p) => p.value);
      const delta = values.length ? values[values.length - 1] - values[0] : 0;
      const accent = series.direction === "in" ? "rise" : "fall";
      return (
        <article
          key={`${series.player_id}-${series.direction}`}
          className={`predictor-graph-card ${accent} clickable`}
          onClick={() => setModalPlayerId(series.player_id)}
        >
          <div>
            <div className="predictor-name">{series.web_name}</div>
            <div className="predictor-meta">
              {series.team || "—"} • {series.direction === "in" ? "Transfers in" : "Transfers out"}
            </div>
            <div className={`predictor-delta ${delta >= 0 ? "positive" : "negative"}`}>
              {delta >= 0 ? "+" : ""}
              {delta.toLocaleString()}
            </div>
          </div>
          <Sparkline series={series} accent={accent} />
        </article>
      );
    });
  };

  const official = data?.official ?? null;

  return (
    <main className="aero-page predictor-page">
      <div className="aero-header">
        <div>
          <h1>Price changes</h1>
          <p>
            FPL's own price-change tracker: who is close to rising or falling at the
            next price-change run, then the changes already applied this gameweek.
          </p>
        </div>
      </div>

      {error && <p className="aero-error" role="alert">{error} <button type="button" className="aero-button" onClick={() => retry("signals")}>Try again</button></p>}

      <PriceTracker onOpen={setModalPlayerId} />

      {/* Facts first. */}
      <section className="aero-card predictor-official">
        <header className="aero-card-title">
          <div>
            <h2>Price changes this gameweek</h2>
            <p>Straight from the official FPL bootstrap — no estimation.</p>
          </div>
          <span className="aero-chip accent">Official</span>
        </header>
        {official ? (
          <div className="official-grid">
            <div>
              <h3>
                Risen <span>{official.riser_count}</span>
              </h3>
              <div className="official-list">
                {official.risers.length ? (
                  official.risers.map((player) => (
                    <button
                      key={player.id}
                      className="official-row"
                      onClick={() => setModalPlayerId(player.id)}
                    >
                      <span className="official-name">{player.web_name}</span>
                      <span className="official-meta">{player.team || "—"}</span>
                      <span className="official-cost">{formatCost(player.now_cost)}</span>
                      <b className="aero-positive">
                        +£{Math.abs((player.cost_change_event ?? 0) / 10).toFixed(1)}m
                      </b>
                    </button>
                  ))
                ) : (
                  <p className="aero-empty">No rises recorded yet this gameweek.</p>
                )}
              </div>
            </div>
            <div>
              <h3>
                Fallen <span>{official.faller_count}</span>
              </h3>
              <div className="official-list">
                {official.fallers.length ? (
                  official.fallers.map((player) => (
                    <button
                      key={player.id}
                      className="official-row"
                      onClick={() => setModalPlayerId(player.id)}
                    >
                      <span className="official-name">{player.web_name}</span>
                      <span className="official-meta">{player.team || "—"}</span>
                      <span className="official-cost">{formatCost(player.now_cost)}</span>
                      <b className="aero-negative">
                        −£{Math.abs((player.cost_change_event ?? 0) / 10).toFixed(1)}m
                      </b>
                    </button>
                  ))
                ) : (
                  <p className="aero-empty">No falls recorded yet this gameweek.</p>
                )}
              </div>
            </div>
          </div>
        ) : (
          <p className="aero-empty">Official price changes are unavailable right now.</p>
        )}
      </section>

      <p className="aero-note">
        Everything below is an <strong>estimate</strong>. The official FPL API publishes
        actual price changes and transfer counts but no probability of a future change, so
        these panels rank transfer momentum — they do not predict a price move, and we do
        not show a probability we cannot validate.
      </p>

      <section className="glow-card predictor-transfer">
        <div className="glow-card-content">
          <div className="predictor-chart-header">
            <div>
              <div className="section-title">Transfer pulse <span className="aero-chip">Estimated</span></div>
              <p className="section-subtitle">Top 5 transfer momentum trends from recent snapshots.</p>
            </div>
            <label className="predictor-filter">
              <span>Show</span>
              <select value={pulseDirection} onChange={(event) => { setPulseDirection(event.target.value as "in" | "out"); track("Price Monitor Direction Changed", { panel: "transfer_pulse", direction: event.target.value }); }}>
                <option value="in">Most transferred in</option>
                <option value="out">Most transferred out</option>
              </select>
            </label>
            {pulseLoading && <div className="predictor-loading">Loading pulse...</div>}
          </div>
          <div className="predictor-search pulse-search">
            <div className="predictor-search-input">
              <input
                type="text"
                value={pulseSearchQuery}
                onChange={(event) => { setPulseSearchQuery(event.target.value); trackDebounced("Price Monitor Search Used", event.target.value.trim() ? { query_length: event.target.value.trim().length, panel: "transfer_pulse" } : null, "price-pulse-search"); }}
                placeholder="Search a player to overlay their trend..."
              />
              {pulseSearchLoading && <div className="predictor-search-loading">Searching...</div>}
              {!pulseSearchLoading && pulseSearchError && <div className="predictor-search-loading" role="status">{pulseSearchError}</div>}
              {pulseSearchResults.length > 0 && (
                <div className="predictor-search-results">
                  {pulseSearchResults.map((player) => (
                    <button key={player.id} type="button" onClick={() => addPulsePlayer(player)}>
                      <span>{player.web_name}</span>
                      <span className="predictor-search-meta">{player.team || "—"}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {pulseTrackedPlayers.length > 0 && (
              <div className="predictor-selected">
                {pulseTrackedPlayers.map((player) => (
                  <button
                    key={`${player.id}-${player.direction}`}
                    type="button"
                    className="predictor-chip"
                    onClick={() => removePulsePlayer(player.id, player.direction)}
                  >
                    {player.web_name} {player.team ? `(${player.team})` : ""} •{" "}
                    {player.direction === "in" ? "IN" : "OUT"}
                    <span aria-hidden="true">×</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {pulseError && <p className="aero-error" role="alert">{pulseError} <button type="button" className="aero-button" onClick={() => retry("pulse")}>Try again</button></p>}
          {pulseExtraError && <p className="aero-error" role="alert">{pulseExtraError} <button type="button" className="aero-button" onClick={() => retry("pulseExtra")}>Try again</button></p>}
          {loadState({ loading: pulseLoading, failed: !!pulseError, count: pulseSeries.length + pulseExtraSeries.length }) === "empty" && <div className="predictor-empty">No transfer history has been recorded yet.</div>}
          {pulseSeries.length + pulseExtraSeries.length > 0 && (
            <MultiLineChart
              series={[...pulseSeries, ...pulseExtraSeries]}
              yLabel="Transfers"
              valueFormatter={(value) => Math.round(value).toLocaleString()}
            />
          )}
        </div>
      </section>

      <section className="glow-card predictor-board">
        <div className="glow-card-content">
          {loading && <div className="predictor-loading">Loading signals...</div>}
          {!loading && data && data.risers.length + data.fallers.length === 0 && <div className="predictor-empty">No transfer signals have been recorded yet.</div>}
          {!loading && data && data.risers.length + data.fallers.length > 0 && (
            <div className="predictor-grid">
              <div>
                <h3>Strongest net transfers in</h3>
                <div className="predictor-list">
                  {data.risers.map((player) => (
                    <article
                      key={player.id}
                      className="predictor-card rise clickable"
                      onClick={() => setModalPlayerId(player.id)}
                    >
                      <img src={player.image_url || ""} alt={player.web_name} />
                      <div>
                        <div className="predictor-name">{player.web_name}</div>
                        <div className="predictor-meta">
                          {player.team || "—"} • {formatCost(player.now_cost)}
                        </div>
                      </div>
                      <div className="predictor-signal">
                        <span>Net {player.transfer_delta.toLocaleString()}</span>
                        <small>Momentum {player.signal}%</small>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
              <div>
                <h3>Strongest net transfers out</h3>
                <div className="predictor-list">
                  {data.fallers.map((player) => (
                    <article
                      key={player.id}
                      className="predictor-card fall clickable"
                      onClick={() => setModalPlayerId(player.id)}
                    >
                      <img src={player.image_url || ""} alt={player.web_name} />
                      <div>
                        <div className="predictor-name">{player.web_name}</div>
                        <div className="predictor-meta">
                          {player.team || "—"} • {formatCost(player.now_cost)}
                        </div>
                      </div>
                      <div className="predictor-signal">
                        <span>Net {player.transfer_delta.toLocaleString()}</span>
                        <small>Momentum {player.signal}%</small>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="glow-card predictor-charts">
        <div className="glow-card-content">
          <div className="predictor-chart-header">
            <div>
              <div className="section-title">Transfer momentum <span className="aero-chip">Estimated</span></div>
              <p className="section-subtitle">Top 5 movers by net transfers. Momentum only — not a price forecast.</p>
            </div>
            {historyLoading && <div className="predictor-loading">Loading charts...</div>}
          </div>
          {historyError && <p className="aero-error" role="alert">{historyError} <button type="button" className="aero-button" onClick={() => retry("history")}>Try again</button></p>}
          {historyState === "empty" && <div className="predictor-empty">No transfer history has been recorded yet.</div>}
          {historyState === "ready" && <div className="predictor-chart-grid">
            <div>
              <h3>Top 5 In</h3>
              <div className="predictor-chart-list">{renderSeriesCards(topIn)}</div>
            </div>
            <div>
              <h3>Top 5 Out</h3>
              <div className="predictor-chart-list">{renderSeriesCards(topOut)}</div>
            </div>
          </div>}
        </div>
      </section>

      <section className="glow-card predictor-custom">
        <div className="glow-card-content">
          <div className="section-title">Track Players</div>
          <p className="section-subtitle">Search, click, and add players to plot their transfer trend lines.</p>
          <div className="predictor-search">
            <div className="predictor-search-input">
              <input
                value={searchQuery}
                onChange={(event) => { setSearchQuery(event.target.value); trackDebounced("Price Monitor Search Used", event.target.value.trim() ? { query_length: event.target.value.trim().length, panel: "track_players" } : null, "price-track-search"); }}
                placeholder="Search player..."
              />
              {searchLoading && <span className="predictor-search-loading">Searching...</span>}
              {!searchLoading && searchError && <span className="predictor-search-loading" role="status">{searchError}</span>}
              {searchResults.length > 0 && (
                <div className="predictor-search-results">
                  {searchResults.map((player) => (
                    <button
                      key={player.id}
                      type="button"
                      onClick={() => addTrackedPlayer(player)}
                    >
                      <span>{player.web_name}</span>
                      <span className="predictor-search-meta">{player.team || "—"}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <label className="predictor-search-direction">
              Direction
              <select value={searchDirection} onChange={(event) => { setSearchDirection(event.target.value as "in" | "out"); track("Price Monitor Direction Changed", { panel: "track_players", direction: event.target.value }); }}>
                <option value="in">Transfers in</option>
                <option value="out">Transfers out</option>
              </select>
            </label>
          </div>

          {trackedPlayers.length === 0 && <div className="predictor-empty">No players tracked yet.</div>}
          {trackedPlayers.length > 0 && customError && <p className="aero-error" role="alert">{customError} <button type="button" className="aero-button" onClick={() => retry("custom")}>Try again</button></p>}
          {trackedPlayers.length > 0 && (
            <div className="predictor-chart-list">
              {customSeries.map((series) => (
                <article
                  key={`${series.player_id}-${series.direction}`}
                  className={`predictor-graph-card ${series.direction === "in" ? "rise" : "fall"} clickable`}
                  onClick={() => setModalPlayerId(series.player_id)}
                >
                  <div>
                    <div className="predictor-name">{series.web_name}</div>
                    <div className="predictor-meta">
                      {series.team || "—"} • {series.direction === "in" ? "Transfers in" : "Transfers out"}
                    </div>
                    <button
                      className="predictor-remove"
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        removeTrackedPlayer(series.player_id, series.direction);
                      }}
                    >
                      Remove
                    </button>
                  </div>
                  <Sparkline series={series} accent={series.direction === "in" ? "rise" : "fall"} />
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {modalPlayerId !== null && (
        <PlayerModal
          playerId={modalPlayerId}
          onClose={() => setModalPlayerId(null)}
        />
      )}
    </main>
  );
}

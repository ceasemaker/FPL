import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { RadarChart } from "../components/RadarChart";
import { PlayerGameLog } from "../components/PlayerGameLog";
import {
  ALL_STAT_GROUPS,
  availabilityLabel,
  bestIndexes,
  decisionMetrics,
  formatNumber,
  formatPrice,
  MINUTES_METRICS,
  POSITION_SHORT,
  SET_PIECE_METRICS,
  type DetailedPlayer,
} from "../components/compare/compareModel";
import { useComparePlayers } from "../components/compare/useComparePlayers";
import "./ComparePage.css";

const TEAM_BADGE_BASE = "https://resources.premierleague.com/premierleague25/badges-alt/";

function getTeamBadgeUrl(teamCode: number | null): string | null {
  if (!teamCode) return null;
  return `${TEAM_BADGE_BASE}${teamCode}.svg`;
}

export function ComparePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { players, isLoading, error } = useComparePlayers(searchParams.get("ids"));
  const [profilePlayerId, setProfilePlayerId] = useState<number | null>(null);

  useEffect(() => {
    setProfilePlayerId((current) => current ?? players[0]?.id ?? null);
  }, [players]);

  const columns = useMemo(
    () => ({ "--compare-players": players.length }) as CSSProperties,
    [players.length],
  );
  const nextGameweek = players.find((p) => p.next_gameweek)?.next_gameweek ?? null;
  const hasPredictions = players.some((p) => (p.upcoming_predictions ?? []).length > 0);

  if (isLoading) {
    return (
      <main className="aero-page compare-page">
        <p className="aero-loading">Loading players…</p>
      </main>
    );
  }

  if (error || players.length < 2) {
    return (
      <main className="aero-page compare-page">
        <div className="aero-header">
          <div>
            <h1>Compare players</h1>
            <p>Pick at least two players from the Players page to see them side by side.</p>
          </div>
        </div>
        <p className="aero-error">{error || "Not enough players selected"}</p>
        <button className="aero-button primary" onClick={() => navigate("/players")}>
          Back to players
        </button>
      </main>
    );
  }

  return (
    <main className="aero-page compare-page">
      <div className="aero-header">
        <div>
          <h1>Compare players</h1>
          <p>
            {nextGameweek
              ? `Decision view for Gameweek ${nextGameweek} and the run that follows.`
              : "Side-by-side decision view."}
          </p>
        </div>
        <button className="aero-button ghost" onClick={() => navigate("/players")}>
          Back to players
        </button>
      </div>

      {/* Player identity row — stays at the top of every comparison. */}
      <section className="compare-identity" style={columns}>
        <div className="compare-row-label" />
        {players.map((player) => {
          const badge = getTeamBadgeUrl(player.team_code);
          const availability = availabilityLabel(player);
          return (
            <article key={player.id} className="compare-player">
              <div className="compare-player-face">
                <img
                  src={
                    player.image_url ||
                    `https://fantasy.premierleague.com/dist/img/shirts/standard/shirt_${player.team_code}-220.webp`
                  }
                  alt={player.web_name}
                  loading="lazy"
                />
              </div>
              <h2>{player.web_name}</h2>
              <p className="compare-player-meta">
                {badge && <img className="compare-badge" src={badge} alt="" />}
                <span>{player.team ?? "—"}</span>
                <span className="aero-chip">{POSITION_SHORT[player.element_type] ?? "?"}</span>
              </p>
              <p className="compare-player-price">
                <strong>{formatPrice(player.now_cost)}</strong>
                <span>{formatNumber(player.selected_by_percent, 1)}% owned</span>
              </p>
              <span className={`compare-availability ${availability.tone}`}>{availability.text}</span>
            </article>
          );
        })}
      </section>

      {/* The decision itself: the handful of numbers that actually pick a player. */}
      <section className="aero-card compare-block">
        <header className="aero-card-title">
          <div>
            <h3>Decision snapshot</h3>
            <p>Best value in each row is highlighted.</p>
          </div>
        </header>
        <div className="compare-grid" style={columns}>
          {decisionMetrics(players).map((metric) => (
            <DecisionRow
              key={metric.key}
              label={metric.label}
              players={players}
              value={metric.value}
              format={metric.format}
              higherIsBetter={metric.higherIsBetter}
              hint={metric.hint}
              columns={columns}
            />
          ))}
        </div>
        {!hasPredictions && (
          <p className="aero-note compare-note">
            Expected points above come from the official FPL projection. No stored model
            projection exists for these players yet, so none is shown rather than a guess.
          </p>
        )}
      </section>

      {/* Fixtures: who they actually face, not just an averaged number. */}
      <section className="aero-card compare-block">
        <header className="aero-card-title">
          <div>
            <h3>Upcoming fixtures</h3>
            <p>Next five matches with difficulty rating.</p>
          </div>
        </header>
        <div className="compare-grid" style={columns}>
          <div className="compare-row" style={columns}>
            <div className="compare-row-label">Schedule</div>
            {players.map((player) => (
              <div key={player.id} className="compare-cell">
                <div className="compare-fixtures">
                  {(player.upcoming_fixtures ?? []).length > 0 ? (
                    player.upcoming_fixtures!.map((fixture) => (
                      <span key={`${player.id}-${fixture.event}`} className="compare-fixture">
                        <span className="aero-fdr" data-fdr={fixture.difficulty ?? ""}>
                          {fixture.difficulty ?? "—"}
                        </span>
                        <b>{fixture.opponent ?? "—"}</b>
                        <small>
                          GW{fixture.event} · {fixture.is_home ? "H" : "A"}
                        </small>
                      </span>
                    ))
                  ) : (
                    <p className="aero-empty">No scheduled fixtures.</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Minutes risk and role — the two things that most often break a pick. */}
      <div className="compare-split">
        <section className="aero-card compare-block">
          <header className="aero-card-title">
            <div>
              <h3>Minutes &amp; start risk</h3>
              <p>Will they actually play?</p>
            </div>
          </header>
          <div className="compare-grid" style={columns}>
            {MINUTES_METRICS.map((metric) => (
              <DecisionRow
                key={metric.key}
                label={metric.label}
                players={players}
                value={metric.value}
                format={metric.format}
                higherIsBetter={metric.higherIsBetter}
                columns={columns}
              />
            ))}
            <div className="compare-row" style={columns}>
              <div className="compare-row-label">Availability</div>
              {players.map((player) => {
                const availability = availabilityLabel(player);
                return (
                  <div key={player.id} className="compare-cell">
                    <span className={`compare-availability ${availability.tone}`}>
                      {availability.text}
                    </span>
                    {player.news && <small className="compare-news">{player.news}</small>}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="aero-card compare-block">
          <header className="aero-card-title">
            <div>
              <h3>Set-piece role</h3>
              <p>Order in the queue (1 is first choice).</p>
            </div>
          </header>
          <div className="compare-grid" style={columns}>
            {SET_PIECE_METRICS.map((metric) => (
              <DecisionRow
                key={metric.key}
                label={metric.label}
                players={players}
                value={metric.value}
                format={metric.format}
                higherIsBetter={metric.higherIsBetter}
                columns={columns}
              />
            ))}
          </div>
        </section>
      </div>

      {/* Recent form */}
      <section className="aero-card compare-block">
        <header className="aero-card-title">
          <div>
            <h3>Recent form</h3>
            <p>Last five gameweeks.</p>
          </div>
        </header>
        <div className="compare-columns" style={columns}>
          {players.map((player) => (
            <div key={player.id} className="compare-form-column">
              <h4>{player.web_name}</h4>
              {(player.fixtureHistory ?? []).length > 0 ? (
                player.fixtureHistory!.map((fixture, index) => (
                  <div key={index} className="compare-form-row">
                    <span className="compare-form-gw">GW{fixture.event}</span>
                    <span className="compare-form-opponent">
                      {fixture.opponent_team_short} ({fixture.was_home ? "H" : "A"})
                    </span>
                    <span className="compare-form-detail">
                      {fixture.minutes}&apos;
                      {fixture.goals_scored > 0 && ` · ${fixture.goals_scored}G`}
                      {fixture.assists > 0 && ` · ${fixture.assists}A`}
                      {fixture.bonus > 0 && ` · ${fixture.bonus}B`}
                    </span>
                    <span
                      className={`compare-form-points ${
                        fixture.total_points >= 10
                          ? "great"
                          : fixture.total_points >= 6
                            ? "good"
                            : fixture.total_points >= 3
                              ? "ok"
                              : "poor"
                      }`}
                    >
                      {fixture.total_points}
                    </span>
                  </div>
                ))
              ) : (
                <p className="aero-empty">No recent games.</p>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="aero-card compare-block compare-profiles">
        <header className="aero-card-title">
          <div>
            <h3>Full player profile</h3>
            <p>Position percentiles and the complete official gameweek log for every player in this comparison.</p>
          </div>
        </header>
        <div className="compare-profile-tabs" role="tablist" aria-label="Compared player profiles">
          {players.map((player) => (
            <button
              key={player.id}
              type="button"
              role="tab"
              aria-selected={profilePlayerId === player.id}
              className={profilePlayerId === player.id ? "active" : ""}
              onClick={() => setProfilePlayerId(player.id)}
            >
              {player.web_name}
            </button>
          ))}
        </div>
        {profilePlayerId !== null && <PlayerGameLog playerId={profilePlayerId} />}
      </section>

      {/* Attribute radar */}
      <section className="aero-card compare-block">
        <header className="aero-card-title">
          <div>
            <h3>Player attributes</h3>
            <p>Relative strengths across the profile.</p>
          </div>
        </header>
        <div className="compare-radar">
          <RadarChart
            playerIds={players.map((p) => p.id)}
            height={460}
            width={460}
            showBreakdown
            hideOnError={false}
          />
        </div>
      </section>

      {/* Everything else stays available, just out of the decision path. */}
      <details className="aero-card compare-block compare-details">
        <summary>All statistics</summary>

        {ALL_STAT_GROUPS.map((group) => (
          <StatGroup key={group.title} title={group.title} columns={columns}>
            {group.rows.map((row) => (
              <StatRow key={row.label} label={row.label} players={players} columns={columns} accessor={row.value} />
            ))}
          </StatGroup>
        ))}

        {players.some((p) => (p.europeanMatches ?? []).length > 0) && (
          <div className="compare-euro">
            <h4>European &amp; cup matches</h4>
            <div className="compare-columns" style={columns}>
              {players.map((player) => (
                <div key={player.id} className="compare-form-column">
                  <h4>{player.web_name}</h4>
                  {(player.europeanMatches ?? []).length > 0 ? (
                    player.europeanMatches!.map((match, index) => (
                      <div key={index} className="compare-euro-match">
                        <span className="aero-chip">{match.competition_short}</span>
                        <b>
                          {match.home_team} {match.home_score ?? "-"}–{match.away_score ?? "-"}{" "}
                          {match.away_team}
                        </b>
                        <small>
                          {match.minutes_played}&apos;
                          {match.goals > 0 && ` · ${match.goals}G`}
                          {match.assists > 0 && ` · ${match.assists}A`}
                          {match.rating !== null && ` · ${match.rating.toFixed(1)} rating`}
                        </small>
                      </div>
                    ))
                  ) : (
                    <p className="aero-empty">No European or cup games.</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </details>
    </main>
  );
}

/** One decision metric across every player, with the best value highlighted. */
function DecisionRow({
  label,
  players,
  value,
  format,
  higherIsBetter = true,
  hint,
  columns,
}: {
  label: string;
  players: DetailedPlayer[];
  value: (player: DetailedPlayer) => number | null;
  format: (value: number | null) => string;
  higherIsBetter?: boolean;
  hint?: string;
  columns: CSSProperties;
}) {
  const winners = bestIndexes(players, value, higherIsBetter);
  return (
    <div className="compare-row" style={columns}>
      <div className="compare-row-label">
        {label}
        {hint && <small>{hint}</small>}
      </div>
      {players.map((player, index) => (
        <div key={player.id} className={`compare-cell${winners.has(index) ? " best" : ""}`}>
          <strong>{format(value(player))}</strong>
        </div>
      ))}
    </div>
  );
}

function StatGroup({
  title,
  children,
  columns,
}: {
  title: string;
  children: ReactNode;
  columns: CSSProperties;
}) {
  return (
    <div className="compare-stat-group">
      <h4>{title}</h4>
      <div className="compare-grid" style={columns}>
        {children}
      </div>
    </div>
  );
}

function StatRow({
  label,
  players,
  accessor,
  columns,
}: {
  label: string;
  players: DetailedPlayer[];
  accessor: (player: DetailedPlayer) => string | number;
  columns: CSSProperties;
}) {
  return (
    <div className="compare-row" style={columns}>
      <div className="compare-row-label">{label}</div>
      {players.map((player) => (
        <div key={player.id} className="compare-cell">
          <strong>{accessor(player)}</strong>
        </div>
      ))}
    </div>
  );
}

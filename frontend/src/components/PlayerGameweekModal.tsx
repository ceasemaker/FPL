import { useEffect, useState } from "react";
import { errorMessage, fetchJson, isAbort } from "../lib/fetchJson";
import "./PlayerGameweekModal.css";

interface PlayerGameweekModalProps {
  playerId: number;
  playerName: string;
  /** Team CODE (badge asset key), not the 1-20 team id. */
  playerTeam: number;
  playerPosition: number;
  gameweek: number;
  onClose: () => void;
}

interface PlayerStats {
  minutes: number;
  goals_scored: number;
  assists: number;
  clean_sheets: number;
  goals_conceded: number;
  own_goals: number;
  penalties_saved: number;
  penalties_missed: number;
  yellow_cards: number;
  red_cards: number;
  saves: number;
  bonus: number;
  bps: number;
  influence: string;
  creativity: string;
  threat: string;
  ict_index: string;
  total_points: number;
}

interface PlayerExplain {
  fixture: number;
  stats: Array<{
    identifier: string;
    points: number;
    value: number;
  }>;
}

const PlayerGameweekModal: React.FC<PlayerGameweekModalProps> = ({
  playerId,
  playerName,
  playerTeam,
  playerPosition,
  gameweek,
  onClose,
}) => {
  const [stats, setStats] = useState<PlayerStats | null>(null);
  const [explain, setExplain] = useState<PlayerExplain[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const TEAM_BADGE_BASE = "https://resources.premierleague.com/premierleague25/badges-alt/";

  const getPositionLabel = (elementType: number): string => {
    switch (elementType) {
      case 1:
        return "GKP";
      case 2:
        return "DEF";
      case 3:
        return "MID";
      case 4:
        return "FWD";
      default:
        return "—";
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetchJson<any>(`/api/fpl/event/${gameweek}/live/`, { signal: controller.signal }, { what: "This player's gameweek" })
      .then((data) => {
        const playerData = data.elements.find((el: any) => el.id === playerId);
        if (playerData) {
          setStats(playerData.stats);
          setExplain(playerData.explain || []);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (isAbort(err)) return;
        setError(errorMessage(err, "This player's gameweek"));
        setLoading(false);
      });
    return () => controller.abort();
  }, [playerId, gameweek, attempt]);

  const formatStat = (value: number | string): string => {
    if (typeof value === "string") {
      return parseFloat(value).toFixed(1);
    }
    return value.toString();
  };

  const getStatLabel = (identifier: string): string => {
    const labels: Record<string, string> = {
      minutes: "Minutes played",
      goals_scored: "Goals",
      assists: "Assists",
      clean_sheets: "Clean sheet",
      goals_conceded: "Goals conceded",
      own_goals: "Own goals",
      penalties_saved: "Penalties saved",
      penalties_missed: "Penalties missed",
      yellow_cards: "Yellow card",
      red_cards: "Red card",
      saves: "Saves",
      bonus: "Bonus points",
      bps: "BPS",
    };
    return labels[identifier] || identifier;
  };

  if (loading) {
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal-content gw-stats-modal" onClick={(e) => e.stopPropagation()}>
          <p className="aero-loading">Loading the gameweek…</p>
        </div>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal-content gw-stats-modal" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="modal-close-x" onClick={onClose} aria-label="Close">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </button>
          {/* A failed load says so; "no data" is only for a feed that loaded without this player. */}
          {error
            ? <p role="alert">{error} <button type="button" className="aero-button" onClick={() => setAttempt((n) => n + 1)}>Try again</button></p>
            : <p>No data available for this gameweek.</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content gw-stats-modal" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="modal-close-x" onClick={onClose} aria-label="Close">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
        </button>

        <div className="gw-modal-header">
          <h2>{playerName}</h2>
          <p className="gw-modal-subtitle">
            <span className="gw-position-badge">{getPositionLabel(playerPosition)}</span>
            <img
              src={`${TEAM_BADGE_BASE}${playerTeam}.svg`}
              alt="Team"
              className="gw-team-badge"
            />
            <span>Gameweek {gameweek}</span>
          </p>
        </div>

        <div className="gw-total-points">
          <div className="gw-points-label">Total points</div>
          <div className="gw-points-value">{stats.total_points}</div>
        </div>

        {explain.length > 0 && (
          <div className="gw-points-breakdown">
            <h3>Where the points came from</h3>
            {explain.map((fixture, idx) => (
              <div key={idx} className="gw-fixture-breakdown">
                {explain.length > 1 && (
                  <div className="gw-fixture-label">Fixture {idx + 1}</div>
                )}
                <div className="gw-breakdown-list">
                  {fixture.stats.map((stat, statIdx) => (
                    <div key={statIdx} className="gw-breakdown-item">
                      <span className="gw-breakdown-stat">
                        {getStatLabel(stat.identifier)}
                        {stat.value > 0 && ` (${stat.value})`}
                      </span>
                      <span className={`gw-breakdown-points ${stat.points > 0 ? 'positive' : stat.points < 0 ? 'negative' : ''}`}>
                        {stat.points > 0 ? '+' : ''}{stat.points}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="gw-stats-grid">
          <div className="gw-stat-card">
            <div className="gw-stat-label">Minutes</div>
            <div className="gw-stat-value">{stats.minutes}</div>
          </div>
          
          <div className="gw-stat-card">
            <div className="gw-stat-label">Goals</div>
            <div className="gw-stat-value">{stats.goals_scored}</div>
          </div>
          
          <div className="gw-stat-card">
            <div className="gw-stat-label">Assists</div>
            <div className="gw-stat-value">{stats.assists}</div>
          </div>
          
          <div className="gw-stat-card">
            <div className="gw-stat-label">Bonus</div>
            <div className="gw-stat-value">{stats.bonus}</div>
          </div>
          
          {stats.clean_sheets > 0 && (
            <div className="gw-stat-card">
              <div className="gw-stat-label">Clean sheet</div>
              <div className="gw-stat-value">Yes</div>
            </div>
          )}
          
          {stats.saves > 0 && (
            <div className="gw-stat-card">
              <div className="gw-stat-label">Saves</div>
              <div className="gw-stat-value">{stats.saves}</div>
            </div>
          )}
          
          {stats.goals_conceded > 0 && (
            <div className="gw-stat-card">
              <div className="gw-stat-label">Goals conceded</div>
              <div className="gw-stat-value">{stats.goals_conceded}</div>
            </div>
          )}
          
          {stats.yellow_cards > 0 && (
            <div className="gw-stat-card warning">
              <div className="gw-stat-label">Yellow cards</div>
              <div className="gw-stat-value">{stats.yellow_cards}</div>
            </div>
          )}
          
          {stats.red_cards > 0 && (
            <div className="gw-stat-card danger">
              <div className="gw-stat-label">Red cards</div>
              <div className="gw-stat-value">{stats.red_cards}</div>
            </div>
          )}
          
          {stats.penalties_saved > 0 && (
            <div className="gw-stat-card">
              <div className="gw-stat-label">Penalties saved</div>
              <div className="gw-stat-value">{stats.penalties_saved}</div>
            </div>
          )}
          
          {stats.penalties_missed > 0 && (
            <div className="gw-stat-card danger">
              <div className="gw-stat-label">Penalties missed</div>
              <div className="gw-stat-value">{stats.penalties_missed}</div>
            </div>
          )}
          
          {stats.own_goals > 0 && (
            <div className="gw-stat-card danger">
              <div className="gw-stat-label">Own goals</div>
              <div className="gw-stat-value">{stats.own_goals}</div>
            </div>
          )}
        </div>

        <div className="gw-advanced-stats">
          <h3>FPL's own measures</h3>
          <div className="gw-advanced-grid">
            <div className="gw-advanced-item">
              <span className="gw-advanced-label">BPS</span>
              <span className="gw-advanced-value">{stats.bps}</span>
            </div>
            <div className="gw-advanced-item">
              <span className="gw-advanced-label">Influence</span>
              <span className="gw-advanced-value">{formatStat(stats.influence)}</span>
            </div>
            <div className="gw-advanced-item">
              <span className="gw-advanced-label">Creativity</span>
              <span className="gw-advanced-value">{formatStat(stats.creativity)}</span>
            </div>
            <div className="gw-advanced-item">
              <span className="gw-advanced-label">Threat</span>
              <span className="gw-advanced-value">{formatStat(stats.threat)}</span>
            </div>
            <div className="gw-advanced-item">
              <span className="gw-advanced-label">ICT Index</span>
              <span className="gw-advanced-value">{formatStat(stats.ict_index)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PlayerGameweekModal;

import { useEffect, useState } from "react";
import type { DetailedPlayer } from "./compareModel";

// Use empty string for API base URL to use relative paths (proxied through Vite)
const API_BASE_URL = "";

// Everything Compare shows for each player: his record, his last five FPL
// gameweeks, and his last European and cup matches. `ids` is the comma list
// from the address (?ids=1,2,3); fewer than two is an error, as before.
export function useComparePlayers(ids: string | null) {
  const [players, setPlayers] = useState<DetailedPlayer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const playerIds = ids?.split(",").map(Number) || [];

    if (playerIds.length < 2) {
      setPlayers([]);
      setError("Please select at least 2 players to compare");
      setIsLoading(false);
      return;
    }
    // A later list replaces this one; its answers are dropped if they come late.
    let alive = true;
    setIsLoading(true);
    setError(null);

    // Fetch bootstrap-static for team names, then player data + summaries
    fetch(`${API_BASE_URL}/api/fpl/bootstrap-static/`)
      .then((res) => res.json())
      .then((bootstrapData) => {
        // Create team lookup map
        const teamsMap = new Map<number, { name: string; short_name: string }>();
        (bootstrapData.teams || []).forEach((team: any) => {
          teamsMap.set(team.id, {
            name: team.name,
            short_name: team.short_name,
          });
        });

        // Fetch player details, FPL summaries, and European matches in parallel
        return Promise.all(
          playerIds.map((id) =>
            Promise.all([
              fetch(`${API_BASE_URL}/api/players/${id}/`, {
                headers: { Accept: "application/json" },
              }).then((res) => res.json()),
              fetch(`${API_BASE_URL}/api/fpl/element-summary/${id}/`)
                .then((res) => res.json())
                .catch(() => ({ history: [] })), // Handle missing summaries gracefully
              fetch(`${API_BASE_URL}/api/sofasport/player/${id}/recent-matches/?limit=10`)
                .then((res) => res.json())
                .catch(() => ({ matches: [] })), // Handle missing European data gracefully
            ]).then(([playerData, summaryData, europeanData]) => {
              const history = (summaryData.history || [])
                .slice(-5)
                .reverse()
                .map((h: any) => {
                  const opponentTeam = teamsMap.get(h.opponent_team);
                  return {
                    event: h.round,
                    opponent_team: opponentTeam?.name || "Unknown",
                    opponent_team_short: opponentTeam?.short_name || "UNK",
                    was_home: h.was_home,
                    total_points: h.total_points || 0,
                    minutes: h.minutes || 0,
                    goals_scored: h.goals_scored || 0,
                    assists: h.assists || 0,
                    clean_sheets: h.clean_sheets || 0,
                    bonus: h.bonus || 0,
                  };
                });

              const europeanMatches = (europeanData.matches || [])
                .filter((m: any) => m.competition_short !== "PL")
                .slice(0, 5);

              return {
                ...playerData,
                fixtureHistory: history,
                europeanMatches: europeanMatches,
              };
            })
          )
        );
      })
      .then((playersData) => {
        if (!alive) return;
        setPlayers(playersData);
        setError(null);
      })
      .catch((err) => {
        if (!alive) return;
        console.error("Failed to load players", err);
        setError(err.message ?? "Unexpected error");
      })
      .finally(() => {
        if (alive) setIsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [ids]);

  return { players, isLoading, error };
}

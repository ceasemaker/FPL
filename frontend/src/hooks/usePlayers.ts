import { useState, useEffect } from "react";

export interface Player {
  id: number;
  first_name: string;
  second_name: string;
  web_name: string;
  team: string | null;
  team_id: number | null;
  team_code: number | null;
  now_cost: number;
  total_points: number;
  form: number | null;
  avg_fdr: number | null;
  element_type: number;
  image_url: string | null;
  status: string | null;
  goals_scored: number;
  assists: number;
  expected_goals: number | null;
  expected_assists: number | null;
  clean_sheets: number;
  /** Estimated by the API from expected goals conceded; FPL does not publish it. */
  expected_clean_sheets: number;
  points_last_3: number;
  minutes_last_3: number;
  news: string | null;
  news_added: string | null;
  /** FPL's chance of playing next round; null when there's no flag. */
  chance: number | null;
  selected_by_percent: number | null;
  /** Set pieces he takes most for his club this season (Opta counts). */
  set_pieces: string[];
}

interface PlayersResponse {
  players: Player[];
  count: number;
}

const API_URL = import.meta.env.VITE_API_PLAYERS_URL ?? "/api/players/";

/** What to tell the user when the list can't be loaded; never the raw error. */
export const PLAYERS_LOAD_ERROR = "We couldn't load the players just now. Check your connection and try again.";

/**
 * Every player, loaded once. Searching and filtering happen in the browser
 * (see components/players/playerSearch.ts), so typing never refetches.
 */
export function usePlayers() {
  const [data, setData] = useState<PlayersResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);

    const url = new URL(API_URL, window.location.origin);
    url.searchParams.append("page_size", "1000");

    fetch(url.toString(), {
      headers: { Accept: "application/json" },
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Request failed with status ${response.status}`);
        }
        const payload: PlayersResponse = await response.json();
        if (!Array.isArray(payload?.players)) {
          throw new Error("Players response had no player list");
        }
        if (isMounted) {
          setData(payload);
          setError(null);
        }
      })
      .catch((err) => {
        if (isMounted) {
          console.error("Failed to load players", err);
          setError(PLAYERS_LOAD_ERROR);
        }
      })
      .finally(() => {
        if (isMounted) {
          setIsLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [attempt]);

  return {
    data,
    isLoading,
    error,
    retry: () => setAttempt((n) => n + 1),
  };
}

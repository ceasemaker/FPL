import { useEffect, useState } from "react";

// /api/price-predictor/: the price changes FPL has already applied this
// gameweek (`official`, facts), plus our ranking of net transfers in and out
// (`risers`, `fallers`: momentum only, not a forecast). Shared by the classic
// Price Monitor and The Pink's Price changes view.

export interface PriceSignalPlayer {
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

export interface OfficialPriceChanges {
  risers: PriceSignalPlayer[];
  fallers: PriceSignalPlayer[];
  riser_count: number;
  faller_count: number;
}

export interface PredictorResponse {
  risers: PriceSignalPlayer[];
  fallers: PriceSignalPlayer[];
  /** Price changes the FPL API has already applied — facts, not estimates. */
  official?: OfficialPriceChanges;
  limit: number;
}

export function usePricePredictor(): { data: PredictorResponse | null; loading: boolean; error: string | null } {
  const [data, setData] = useState<PredictorResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch("/api/price-predictor/?limit=10");
        if (!response.ok) throw new Error("Failed to load price predictors.");
        const payload = (await response.json()) as PredictorResponse;
        setData(payload);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load price predictors.");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  return { data, loading, error };
}

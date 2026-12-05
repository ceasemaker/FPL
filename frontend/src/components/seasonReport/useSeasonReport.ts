import { useEffect, useMemo, useState } from "react";
import { loadExplorer } from "../statsExplorer/StatSheet";
import type { ExplorerPayload } from "../statsExplorer/explorerModel";
import { buildReport, type Report } from "./reportModel";

// One player's season report for one season: the Stats Explorer feed (loaded
// once per season and shared with the stat sheet) run through buildReport.
// Used by the season report page and the season report section of The Pink's
// player page, so both print the same numbers.
//
// `payload` is undefined while loading and null if the feed failed; `report`
// is null when the feed has no Premier League stats for the player.
export function useSeasonReport(
  playerId: number,
  season: number | null,
  current: number | null,
  name: string | undefined,
): { payload: ExplorerPayload | null | undefined; report: Report | null } {
  const [payload, setPayload] = useState<ExplorerPayload | null | undefined>(undefined);

  useEffect(() => {
    if (!season) return;
    let alive = true;
    setPayload(undefined);
    loadExplorer(season).then((d) => { if (alive) setPayload(d); });
    return () => { alive = false; };
  }, [season]);

  const report = useMemo(
    () => (payload ? buildReport(payload, playerId, { name, finished: !!current && payload.season < current }) : null),
    [payload, playerId, name, current],
  );
  return { payload, report };
}

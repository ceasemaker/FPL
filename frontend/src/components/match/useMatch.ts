import { useEffect, useMemo, useState } from "react";
import { buildTimeline, slots, type MatchData } from "./matchModel";

// One match for the Match page (classic and The Pink): the data, refreshed
// every minute while the game is on, its timeline, and the one minute cursor
// that drives the momentum band, the pitch and the events panel.
export function useMatch(matchId: string | undefined) {
  const [data, setData] = useState<MatchData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const [tick, setTick] = useState(0);

  useEffect(() => { setData(null); setTick(0); }, [matchId]);
  useEffect(() => {
    let alive = true;
    setError(null);
    fetch(`/api/matches/${matchId}/`)
      .then((r) => { if (!r.ok) throw new Error(r.status === 404 ? "We don't have this match." : "Something went wrong loading this match. Try again in a minute."); return r.json() as Promise<MatchData>; })
      .then((d) => { if (alive) setData(d); })
      .catch((e: Error) => { if (alive && tick === 0) setError(e.message); });  // a failed refresh keeps what's shown
    return () => { alive = false; };
  }, [matchId, tick]);

  // While the game is on, or it has kicked off and the feed hasn't caught up, refresh every minute.
  useEffect(() => {
    if (!data) return;
    const id = window.setInterval(() => {
      const ko = data.kickoff ? Date.parse(data.kickoff) : NaN;
      if (data.status === "live" || (data.status === "upcoming" && ko <= Date.now() && Date.now() - ko < 3 * 3_600_000)) setTick((t) => t + 1);
    }, 60_000);
    return () => window.clearInterval(id);
  }, [data]);

  const timeline = useMemo(() => (data ? buildTimeline(data) : null), [data]);
  const slotMap = useMemo(() => (data ? slots(data) : {}), [data]);

  // Open on the moment that decided it (a red card), else full time.
  useEffect(() => {
    if (!timeline) return;
    const red = timeline.events.find((e) => e.kind === "second_yellow" || e.kind === "red");
    setCursor(red ? red.idx : timeline.end - 1);
  }, [timeline]);

  useEffect(() => {
    if (data) document.title = `${data.home.name} ${data.score ? `${data.score[0]}–${data.score[1]}` : "v"} ${data.away.name} · AeroFPL`;
  }, [data]);

  return { data, error, timeline, slotMap, cursor, setCursor };
}

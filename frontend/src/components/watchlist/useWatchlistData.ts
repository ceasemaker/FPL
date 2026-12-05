import { track } from "@amplitude/unified";
import { type FormEvent, useEffect, useState } from "react";
import { getSyncCode, mergeRemoteWatchlist, readWatchlist, setSyncCode } from "../../hooks/useWatchlist";
import type { WatchPayload } from "./watchlistModel";

// What the watchlist shows for each starred player (/api/watchlist/): price,
// status, form, projections and the next gameweeks' fixtures. Shared by the
// classic /watchlist page and The Pink's Watching view.
export function useWatchlistData(ids: number[]): { data: WatchPayload | null; error: string | null } {
  const [data, setData] = useState<WatchPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = ids.join(",");
  useEffect(() => {
    if (!ids.length) { setData({ gameweeks: [], players: [], fixtureModel: false }); return; }
    let alive = true;
    fetch(`/api/watchlist/?ids=${key}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => { if (alive) setData(d); })
      .catch(() => { if (alive) setError("Your watchlist couldn't be loaded. Try again in a minute."); });
    return () => { alive = false; };
  }, [key]);
  return { data, error };
}

// The sync code (the transfer planner's): one code carries plans and watchlist
// across devices. Create one, join one, copy it, or stop syncing here.
export function useWatchlistSync() {
  const [code, setCode] = useState<string | null>(getSyncCode);
  const [entry, setEntry] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    const r = await fetch("/api/planner/sync/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ watchlist: readWatchlist() }) }).catch(() => null);
    setBusy(false);
    if (!r?.ok) { setMsg("Couldn't create a code. Try again."); return; }
    const d = await r.json();
    setSyncCode(d.code); setCode(d.code); setMsg(null); track("Planner Sync Created", { from: "watchlist" });
  };
  const join = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await fetch(`/api/planner/sync/${entry.trim().toLowerCase()}/`).catch(() => null);
    setBusy(false);
    if (!r?.ok) { setMsg("Nothing is saved under that code."); return; }
    const d = await r.json();
    setSyncCode(d.code); setCode(d.code); mergeRemoteWatchlist(d.watchlist, d.code);
    setMsg("Synced. Players from both devices are on your list.");
  };
  const copy = () => { if (code) navigator.clipboard?.writeText(code).then(() => setMsg("Copied.")); };
  const stop = () => { setSyncCode(null); setCode(null); setMsg("This device has stopped syncing. Your list stays here."); };

  return { code, entry, setEntry, msg, busy, create, join, copy, stop };
}

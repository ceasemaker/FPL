// The Pink's Players section (Design.md; .impeccable/shape/2026-12-05-structure.md,
// the Players row). Shown in place of the classic /players only when the
// preview is on.
//
// A simple searchable list first, then views that absorb today's separate
// pages: Cards (the old grid), Compare (/compare), Price changes
// (/price-monitor), Watching (/watchlist) and Defensive points (/defcon).
// Each view is a link (?view=compare and so on), so it can be shared. The
// logic behind each view is the classic page's own, from components/compare,
// components/watchlist, components/priceChange and components/defcon.
import { useEffect } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { usePlayers } from "../../../hooks/usePlayers";
import { useWatchlist } from "../../../hooks/useWatchlist";
import { PlayerList } from "./PlayerList";
import { PinkCompare } from "./PinkCompare";
import { PinkPriceChanges } from "./PinkPriceChanges";
import { PinkWatching } from "./PinkWatching";
import { PinkDefensive } from "./PinkDefensive";
import "./PinkPlayers.css";

export type PlayersView = "list" | "cards" | "compare" | "prices" | "watching" | "defensive";

const VIEWS: { key: PlayersView; label: string; title: string }[] = [
  { key: "list", label: "List", title: "Players" },
  { key: "cards", label: "Cards", title: "Players" },
  { key: "compare", label: "Compare", title: "Compare players" },
  { key: "prices", label: "Price changes", title: "Price changes" },
  { key: "watching", label: "Watching", title: "Watching" },
  { key: "defensive", label: "Defensive points", title: "Defensive points" },
];

export function viewFrom(param: string | null): PlayersView {
  return VIEWS.some((v) => v.key === param) ? (param as PlayersView) : "list";
}

// A link to another view keeps what still applies there: the search and
// availability filter between List and Cards, the picked players in Compare.
function viewHref(view: PlayersView, params: URLSearchParams, pathname: string): string {
  const next = new URLSearchParams();
  if (view !== "list") next.set("view", view);
  if (view === "list" || view === "cards") {
    for (const key of ["search", "status"]) { const v = params.get(key); if (v) next.set(key, v); }
  }
  if (view === "compare" && params.get("ids")) next.set("ids", params.get("ids")!);
  const qs = next.toString();
  return `${pathname}${qs ? `?${qs}` : ""}`;
}

export function PinkPlayers() {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const view = viewFrom(params.get("view"));
  const current = VIEWS.find((v) => v.key === view)!;
  const { ids: watching } = useWatchlist();
  // One load of every player, shared by the list, the cards and the Compare picker.
  const players = usePlayers("");

  useEffect(() => { document.title = `${current.title} · AeroFPL`; }, [current.title]);

  return (
    <main className="pink-sheet ppl">
      <section className="ppl-lead" data-pink-lead aria-labelledby="ppl-h">
        <h1 id="ppl-h" className="ppl-lead__h">{current.title}</h1>
        <p className="ppl-standfirst">{standfirst(view, players.data?.players.length ?? null)}</p>
      </section>

      <nav className="ppl-views" aria-label="Players views">
        {VIEWS.map((v) => (
          <Link key={v.key} to={viewHref(v.key, params, pathname)} aria-current={v.key === view ? "page" : undefined}>
            {v.label}
            {v.key === "watching" && watching.length > 0 && <span className="ppl-views__n"> ({watching.length})</span>}
          </Link>
        ))}
      </nav>

      {(view === "list" || view === "cards") && <PlayerList layout={view} players={players} />}
      {view === "compare" && <PinkCompare players={players.data?.players ?? null} />}
      {view === "prices" && <PinkPriceChanges />}
      {view === "watching" && <PinkWatching />}
      {view === "defensive" && <PinkDefensive />}
    </main>
  );
}

function standfirst(view: PlayersView, count: number | null): string {
  switch (view) {
    case "list":
    case "cards":
      return `${count != null ? `All ${count} players in the game` : "Every player in the game"}, with price, ownership, form and the next three fixtures. Search by name, sort any column, or open a view below.`;
    case "compare":
      return "Two or more players side by side: the numbers that decide a transfer, their fixtures, minutes and set pieces.";
    case "prices":
      return "Who is close to a price rise or fall at the next change, by FPL's own tracker, and the changes already made this gameweek.";
    case "watching":
      return "The players you're keeping an eye on. Star a player anywhere on the site to add him here.";
    case "defensive":
      return "Who earns FPL's 2 defensive-contribution points most reliably, match after match.";
  }
}

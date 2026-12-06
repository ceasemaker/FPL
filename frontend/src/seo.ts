import { useEffect } from "react";
import { useLocation } from "react-router-dom";

// Browser-tab titles. They match the titles the server sends in index.html
// (django_etl/fpl_platform/seo.py), so search engines see the same title
// whether or not they run the app. Keep the two lists in step.
export const DEFAULT_TITLE = "AeroFPL: Fantasy Premier League stats, fixtures and planner";

const PAGE_TITLES: Record<string, string> = {
  "/": DEFAULT_TITLE,
  "/players": "FPL player stats and prices · AeroFPL",
  "/fixtures": "FPL fixture planner and difficulty · AeroFPL",
  "/matches": "Premier League matches and results · AeroFPL",
  "/teams": "Premier League teams · AeroFPL",
  "/compare": "Compare FPL players · AeroFPL",
  "/analyse": "Analyse any FPL manager · AeroFPL",
  "/my-team": "My FPL team this week · AeroFPL",
  "/live": "FPL live points and live mini-league table · AeroFPL",
  "/planner": "FPL transfer planner · AeroFPL",
  "/rate-my-team": "Rate my FPL team · AeroFPL",
  "/defcon": "FPL defensive contribution (DEFCON) points · AeroFPL",
  "/decision-lab": "FPL transfer decision lab · AeroFPL",
  "/price-monitor": "FPL price changes · AeroFPL",
  "/stats": "Premier League player stats explorer · AeroFPL",
  "/chart-lab": "FPL chart lab · AeroFPL",
  "/watchlist": "Watchlist · AeroFPL",
  "/model-lab": "Model lab · AeroFPL",
};

export const playerTitle = (name: string) => `${name} FPL stats, price and fixtures · AeroFPL`;
export const reportTitle = (name: string) => `${name} season report · AeroFPL`;
export const teamTitle = (name: string) => `${name} fixtures, results and FPL players · AeroFPL`;

/** Sets the tab title for fixed pages; player, team and report pages set their own once loaded. */
export function useRouteTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    const title = PAGE_TITLES[pathname.replace(/\/+$/, "") || "/"];
    if (title) document.title = title;
  }, [pathname]);
}

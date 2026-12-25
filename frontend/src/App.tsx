import { Suspense, lazy } from "react";
import { Routes, Route, Navigate, Link } from "react-router-dom";
import { HomePage } from "./pages/HomePage";

const PlayersPage = lazy(() => import("./pages/PlayersPage").then((m) => ({ default: m.PlayersPage })));
const ComparePage = lazy(() => import("./pages/ComparePage").then((m) => ({ default: m.ComparePage })));
const AnalyzeManagerPage = lazy(() => import("./pages/AnalyzeManagerPage").then((m) => ({ default: m.AnalyzeManagerPage })));
const FixturesPage = lazy(() => import("./pages/FixturesPage").then((m) => ({ default: m.FixturesPage })));
const PriceMonitorPage = lazy(() => import("./pages/PriceChangePredictorPage").then((m) => ({ default: m.PriceChangePredictorPage })));
const StatsExplorerPage = lazy(() => import("./pages/StatsExplorerPage").then((m) => ({ default: m.StatsExplorerPage })));
const ChartLabPage = lazy(() => import("./pages/ChartLabPage").then((m) => ({ default: m.ChartLabPage })));
const MatchesPage = lazy(() => import("./pages/MatchesPage").then((m) => ({ default: m.MatchesPage })));
const TeamPage = lazy(() => import("./pages/TeamPage").then((m) => ({ default: m.TeamPage })));
const TeamsPage = lazy(() => import("./pages/TeamPage").then((m) => ({ default: m.TeamsPage })));
const PlayerPage = lazy(() => import("./pages/PlayerPage").then((m) => ({ default: m.PlayerPage })));
const SeasonReportPage = lazy(() => import("./pages/SeasonReportPage").then((m) => ({ default: m.SeasonReportPage })));
const PlannerPage = lazy(() => import("./pages/PlannerPage").then((m) => ({ default: m.PlannerPage })));
const DefconPage = lazy(() => import("./pages/DefconPage").then((m) => ({ default: m.DefconPage })));
const MyTeamPage = lazy(() => import("./pages/MyTeamPage").then((m) => ({ default: m.MyTeamPage })));
const RateTeamPage = lazy(() => import("./pages/RateTeamPage").then((m) => ({ default: m.RateTeamPage })));
const WatchlistPage = lazy(() => import("./pages/WatchlistPage").then((m) => ({ default: m.WatchlistPage })));
const MatchPage = lazy(() => import("./pages/MatchPage").then((m) => ({ default: m.MatchPage })));
const MatchFromFixture = lazy(() => import("./pages/MatchPage").then((m) => ({ default: m.MatchFromFixture })));
const ModelLabPage = lazy(() => import("./pages/ModelLabPage").then((m) => ({ default: m.ModelLabPage })));
const DecisionDashboardPage = lazy(() => import("./pages/DecisionDashboardPage").then((m) => ({ default: m.DecisionDashboardPage })));

import { Navigation } from "./components/Navigation";
import { RouteErrorBoundary } from "./components/AppErrorBoundary";
import { useRouteTitle } from "./seo";


export default function App() {
  useRouteTitle();
  return (
    <>
      <Navigation />
      {/* A crash on one page shows a message here; the menu above keeps working. */}
      <RouteErrorBoundary>
      <Suspense fallback={<RouteSkeleton />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/players" element={<PlayersPage />} />
          <Route path="/players/:playerId" element={<PlayerPage />} />
          <Route path="/players/:playerId/report" element={<SeasonReportPage />} />
          <Route path="/fixtures" element={<FixturesPage />} />
          <Route path="/matches" element={<MatchesPage />} />
          <Route path="/teams" element={<TeamsPage />} />
          <Route path="/teams/:teamId" element={<TeamPage />} />
          <Route path="/matches/fixture/:fixtureId" element={<MatchFromFixture />} />
          <Route path="/matches/:matchId" element={<MatchPage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/analyse" element={<AnalyzeManagerPage />} />
          <Route path="/analyze" element={<Navigate to="/analyse" replace />} />
          <Route path="/my-team" element={<MyTeamPage />} />
          <Route path="/planner" element={<PlannerPage />} />
          <Route path="/watchlist" element={<WatchlistPage />} />
          <Route path="/team-news" element={<Navigate to="/players?status=flagged" replace />} />
          <Route path="/rate-my-team" element={<RateTeamPage />} />
          <Route path="/defcon" element={<DefconPage />} />
          <Route path="/decision-lab" element={<DecisionDashboardPage />} />
          <Route path="/price-monitor" element={<PriceMonitorPage />} />
          <Route path="/stats" element={<StatsExplorerPage />} />
          <Route path="/chart-lab" element={<ChartLabPage />} />
          <Route path="/model-lab" element={<ModelLabPage />} />

          {/* Retired routes kept as redirects so existing links keep working. */}
          <Route path="/optimize" element={<Navigate to="/decision-lab?mode=optimizer" replace />} />
          <Route path="/price-predictor" element={<Navigate to="/price-monitor" replace />} />
          <Route path="*" element={<NotFound />} />

        </Routes>
      </Suspense>
      </RouteErrorBoundary>
    </>
  );
}

// Shown while a page's script loads. It fills the same column and height as a
// real page, so nothing jumps when the page arrives.
function RouteSkeleton() {
  return (
    <main className="aero-page route-skeleton" aria-busy="true" aria-label="Loading page">
      <div className="route-skeleton-title" />
      <div className="route-skeleton-body" />
    </main>
  );
}

// A mistyped or out-of-date link used to show an empty page under the menu.
function NotFound() {
  return (
    <main className="aero-page mp-page tp-page">
      <header className="tp-index-head">
        <h1>Page not found</h1>
        <p>There's nothing at this address. Try the <Link to="/">homepage</Link>, the <Link to="/players">players</Link> or the <Link to="/matches">matches</Link>.</p>
      </header>
    </main>
  );
}

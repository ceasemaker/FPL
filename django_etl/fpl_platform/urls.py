from django.contrib import admin
from django.urls import path, re_path

from fpl_platform.seo import sitemap_xml
from fpl_platform.views import spa_index

from etl.forecast.views import forecast_lab

from etl.api_views import (
    chart_lab_players,
    chart_lab_series,
    stats_explorer,
    usage_chart,
    turnover_chart,
    leap_chart,
    holdup_chart,
    clutch_chart,
    price_changes,
    match_page,
    home_squads,
    home_top100_managers,
    match_calendar,
    team_page,
    team_list,
    player_page,
    planner,
    planner_leagues,
    planner_league,
    planner_sync,
    defcon,
    rate_my_team,
    watchlist,
    match_for_fixture,
    landing_snapshot,
    fixtures_by_gameweek,
    fixtures_ticker,
    price_change_predictor,
    price_predictor_history,
    image_proxy,
    players_list,
    player_detail,
    player_gameweeks,
    decision_dashboard,
    decision_research_report,
    player_analysis,
    player_analysis_catalogue,
    player_analysis_report,
    optimize_team,
    # SofaSport endpoints
    player_radar_attributes,
    player_season_stats,
    player_heatmap,
    player_match_stats,
    compare_players_radar,
    player_recent_matches,
    upcoming_fixtures_with_odds,
    # Top 100 endpoints
    top100_template,
    best_value_players,
    top100_points_chart,
    top100_transfers,
    top100_differentials,
)
from etl.health_views import data_health
from etl.fpl_proxy_views import (
    proxy_manager_summary,
    proxy_manager_history,
    proxy_manager_picks,
    proxy_bootstrap_static,
    proxy_event_live,
    proxy_fixtures,
    proxy_player_summary,
)


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/landing/", landing_snapshot, name="landing-snapshot"),
    path("api/health/data/", data_health, name="data-health"),
    path("api/fixtures/", fixtures_by_gameweek, name="fixtures-by-gameweek"),
    path("api/fixtures/ticker/", fixtures_ticker, name="fixtures-ticker"),
    path("api/price-predictor/", price_change_predictor, name="price-change-predictor"),
    path("api/price-predictor/history/", price_predictor_history, name="price-predictor-history"),
    path("api/image-proxy/", image_proxy, name="image-proxy"),
    path("api/players/", players_list, name="players-list"),
    path("api/players/<int:player_id>/", player_detail, name="player-detail"),
    path("api/players/<int:player_id>/page/", player_page, name="player-page"),
    path("api/players/<int:player_id>/gameweeks/", player_gameweeks, name="player-gameweeks"),
    path("api/chart-lab/players/", chart_lab_players, name="chart-lab-players"),
    path("api/stats-explorer/", stats_explorer, name="stats-explorer"),
    path("api/chart-lab/usage/", usage_chart, name="chart-lab-usage"),
    path("api/chart-lab/turnover/", turnover_chart, name="chart-lab-turnover"),
    path("api/chart-lab/leap/", leap_chart, name="chart-lab-leap"),
    path("api/chart-lab/holdup/", holdup_chart, name="chart-lab-holdup"),
    path("api/chart-lab/clutch/", clutch_chart, name="chart-lab-clutch"),
    path("api/price-changes/", price_changes, name="price-changes"),
    path("api/matches/calendar/", match_calendar, name="match-calendar"),
    path("api/home/squads/", home_squads, name="home-squads"),
    path("api/home/top100-managers/", home_top100_managers, name="home-top100-managers"),
    path("api/planner/sync/", planner_sync, name="planner-sync-new"),
    path("api/planner/sync/<str:code>/", planner_sync, name="planner-sync"),
    path("api/planner/league/<int:league_id>/", planner_league, name="planner-league"),
    path("api/planner/<int:manager_id>/leagues/", planner_leagues, name="planner-leagues"),
    path("api/planner/<int:manager_id>/", planner, name="planner"),
    path("api/defcon/", defcon, name="defcon"),
    path("api/rate-my-team/<int:manager_id>/", rate_my_team, name="rate-my-team"),
    path("api/watchlist/", watchlist, name="watchlist"),
    path("api/teams/", team_list, name="team-list"),
    path("api/teams/<str:team_id>/", team_page, name="team-page"),
    path("api/matches/<str:match_id>/", match_page, name="match-page"),
    path("api/matches/fixture/<int:fixture_id>/", match_for_fixture, name="match-for-fixture"),
    path("api/forecast-lab/", forecast_lab, name="forecast-lab"),
    path("api/chart-lab/series/", chart_lab_series, name="chart-lab-series"),
    path("api/decision-dashboard/", decision_dashboard, name="decision-dashboard"),
    path("api/decision-dashboard/research-report/", decision_research_report, name="decision-research-report"),
    path("api/decision-dashboard/players/", player_analysis_catalogue, name="player-analysis-catalogue"),
    path("api/decision-dashboard/player-analysis/", player_analysis, name="player-analysis"),
    path("api/decision-dashboard/player-report/", player_analysis_report, name="player-analysis-report"),
    path("api/optimize-team/", optimize_team, name="optimize-team"),
    
    # SofaSport API endpoints
    path("api/sofasport/player/<int:player_id>/radar/", player_radar_attributes, name="player-radar-attributes"),
    path("api/sofasport/player/<int:player_id>/season-stats/", player_season_stats, name="player-season-stats"),
    path("api/sofasport/player/<int:player_id>/heatmap/<int:gameweek>/", player_heatmap, name="player-heatmap"),
    path("api/sofasport/player/<int:player_id>/match-stats/<int:gameweek>/", player_match_stats, name="player-match-stats"),
    path("api/sofasport/player/<int:player_id>/recent-matches/", player_recent_matches, name="player-recent-matches"),
    path("api/sofasport/compare/radar/", compare_players_radar, name="compare-players-radar"),
    path("api/fixtures/upcoming/", upcoming_fixtures_with_odds, name="upcoming-fixtures-odds"),
    
    # FPL API Proxy endpoints
    path("api/fpl/entry/<int:manager_id>/", proxy_manager_summary, name="fpl-manager-summary"),
    path("api/fpl/entry/<int:manager_id>/history/", proxy_manager_history, name="fpl-manager-history"),
    path("api/fpl/entry/<int:manager_id>/event/<int:event_id>/picks/", proxy_manager_picks, name="fpl-manager-picks"),
    path("api/fpl/bootstrap-static/", proxy_bootstrap_static, name="fpl-bootstrap-static"),
    path("api/fpl/event/<int:event_id>/live/", proxy_event_live, name="fpl-event-live"),
    path("api/fpl/fixtures/", proxy_fixtures, name="fpl-fixtures"),
    path("api/fpl/element-summary/<int:player_id>/", proxy_player_summary, name="fpl-player-summary"),
    

    # Top 100 Manager endpoints
    path("api/top100/template/", top100_template, name="top100-template"),
    path("api/top100/best-value/", best_value_players, name="top100-best-value"),
    path("api/top100/chart/", top100_points_chart, name="top100-chart"),
    path("api/top100/transfers/", top100_transfers, name="top100-transfers"),
    path("api/top100/differentials/", top100_differentials, name="top100-differentials"),
]

# Everything that is not an API, admin or static path is the React app.
urlpatterns += [
    path("sitemap.xml", sitemap_xml, name="sitemap"),
    re_path(r"^(?!api/|admin/|static/|assets/).*$", spa_index, name="spa-index"),
]

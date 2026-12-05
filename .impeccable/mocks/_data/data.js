// Illustrative data for the 5 Dec 2026 direction mocks. Shaped like the real
// API responses (/api/landing/, /api/home/squads/, /api/players/:id) but the
// numbers are made up for the mock. Every direction reads this one file so the
// three directions show the same facts.
window.AERO = {
  now: "2026-12-09T17:32:00Z",
  landing: {
    current_gameweek: 14,
    deadline: { gameweek: 15, time: "2026-12-09T18:30:00Z" },
    pulse: { last_updated: "2026-12-09T17:05:00Z" },
    captain_status: "ok",
    captain_recommendation: {
      athlete_id: 430, web_name: "Haaland", team_short_name: "MCI", game_week: 15,
      predicted_points: 7.8, image_url: "https://resources.premierleague.com/premierleague25/photos/players/110x140/223094.png",
      source: "stored_model_projection", experimental: true
    },
    captain_record: {
      experimental: true,
      backtest: { seasons: ["2023/24", "2024/25", "2025/26"], weeks: 114, model: 5.9, version: "v3", passed: false,
        versus: [{ rule: "most_owned", label: "Captain the most-owned player", points: 7.1, difference: -1.2, low: -1.9, high: -0.5, required: true }] },
      live: { season: "2026/27", weeks: 14, rules: [
        { rule: "model", label: "Model pick", points: 6.4, weeks: 14 },
        { rule: "most_owned", label: "Most-owned player", points: 7.0, weeks: 14 }] }
    }
  },
  // Flagged players, most-owned first (status, chance_of_playing_next_round, news, selected_by_percent)
  flagged: [
    { id: 17, web_name: "Saka", team: "ARS", pos: "MID", now_cost: 10.1, status: "d", chance: 75, news: "Hamstring tightness", news_added: "2026-12-08T14:10:00Z", selected_by_percent: 31.2, mine: true },
    { id: 220, web_name: "Gabriel", team: "ARS", pos: "DEF", now_cost: 6.2, status: "i", chance: 0, news: "Knee injury. Expected back 26 Dec", news_added: "2026-12-06T09:30:00Z", selected_by_percent: 22.0, mine: false },
    { id: 182, web_name: "Palmer", team: "CHE", pos: "MID", now_cost: 10.4, status: "d", chance: 50, news: "Groin injury", news_added: "2026-12-09T11:45:00Z", selected_by_percent: 18.4, mine: true },
    { id: 61, web_name: "Tavernier", team: "BOU", pos: "MID", now_cost: 6.3, status: "s", chance: 0, news: "Suspended until 13 Dec", news_added: "2026-12-07T16:00:00Z", selected_by_percent: 16.3, mine: false },
    { id: 375, web_name: "Isak", team: "LIV", pos: "FWD", now_cost: 9.0, status: "d", chance: 75, news: "Knock", news_added: "2026-12-09T08:20:00Z", selected_by_percent: 14.9, mine: false },
    { id: 391, web_name: "Wirtz", team: "LIV", pos: "MID", now_cost: 8.4, status: "d", chance: 25, news: "Ankle injury", news_added: "2026-12-08T19:05:00Z", selected_by_percent: 12.7, mine: false }
  ],
  // Price monitor estimate: progress towards the next change (100 = changes tonight)
  priceRisers: [
    { web_name: "Semenyo", team: "BOU", pos: "MID", now_cost: 8.3, progress: 97, net_transfers: 412000 },
    { web_name: "Mbeumo", team: "MUN", pos: "MID", now_cost: 8.1, progress: 91, net_transfers: 288000 },
    { web_name: "Gyökeres", team: "ARS", pos: "FWD", now_cost: 9.2, progress: 86, net_transfers: 241000 },
    { web_name: "Haaland", team: "MCI", pos: "FWD", now_cost: 15.7, progress: 80, net_transfers: 196000 }
  ],
  priceFallers: [
    { web_name: "Palmer", team: "CHE", pos: "MID", now_cost: 10.4, progress: 94, net_transfers: -356000 },
    { web_name: "Saka", team: "ARS", pos: "MID", now_cost: 10.1, progress: 72, net_transfers: -203000 }
  ],
  // Top 100 managers' captains for GW15 (count of 100)
  top100Captains: [
    { web_name: "Haaland", team: "MCI", count: 71 },
    { web_name: "Salah", team: "LIV", count: 9 },
    { web_name: "Semenyo", team: "BOU", count: 6 },
    { web_name: "Gyökeres", team: "ARS", count: 5 },
    { web_name: "Others", team: null, count: 9 }
  ],
  comingUp: [
    { day: "Wed 9 Dec", time: "19:30", comp: "PL", home: "BOU", away: "CHE" },
    { day: "Wed 9 Dec", time: "20:00", comp: "PL", home: "MCI", away: "BRE" },
    { day: "Thu 10 Dec", time: "17:45", comp: "UEL", home: "Roma", away: "AVL" },
    { day: "Thu 10 Dec", time: "20:00", comp: "PL", home: "LIV", away: "LEE" },
    { day: "Sat 12 Dec", time: "15:00", comp: "PL", home: "WOL", away: "ARS" }
  ],
  top100Team: [
    { web_name: "Raya", team: "ARS", pos: "GKP", own: 49 },
    { web_name: "Gabriel", team: "ARS", pos: "DEF", own: 52 }, { web_name: "De Cuyper", team: "BHA", pos: "DEF", own: 60 }, { web_name: "Vuskovic", team: "BHA", pos: "DEF", own: 52 },
    { web_name: "Groß", team: "BHA", pos: "MID", own: 58 }, { web_name: "Semenyo", team: "BOU", pos: "MID", own: 55 }, { web_name: "Tavernier", team: "BOU", pos: "MID", own: 52 }, { web_name: "Saka", team: "ARS", pos: "MID", own: 47 },
    { web_name: "Haaland", team: "MCI", pos: "FWD", own: 91, captain: true }, { web_name: "Isak", team: "LIV", pos: "FWD", own: 51 }, { web_name: "Gyökeres", team: "ARS", pos: "FWD", own: 44 }
  ],
  // Five-gameweek runs (FPL difficulty 1-5), easiest first
  fixtureRuns: [
    { team: "BHA", fixtures: [["bur", 2], ["WOL", 2], ["lee", 2], ["SUN", 2], ["eve", 3]] },
    { team: "MCI", fixtures: [["BRE", 2], ["che", 4], ["WHU", 2], ["new", 4], ["LEE", 2]] },
    { team: "ARS", fixtures: [["wol", 2], ["CRY", 3], ["bur", 2], ["AVL", 3], ["sun", 2]] },
    { team: "CHE", fixtures: [["bou", 3], ["MCI", 4], ["new", 4], ["ARS", 4], ["tot", 3]] }
  ],
  valuePicks: [
    { web_name: "De Cuyper", team: "BHA", pos: "DEF", now_cost: 5.3, form: 7.3, points: 60 },
    { web_name: "Vuskovic", team: "BHA", pos: "DEF", now_cost: 5.1, form: 6.7, points: 52 },
    { web_name: "Groß", team: "BHA", pos: "MID", now_cost: 6.2, form: 3.7, points: 58 }
  ],
  // Player page: Haaland, 2026/27 through GW14
  player: {
    id: 430, web_name: "Haaland", first_name: "Erling", second_name: "Haaland", team: "Man City", team_short: "MCI", pos: "FWD",
    image_url: "https://resources.premierleague.com/premierleague25/photos/players/110x140/223094.png",
    now_cost: 15.7, selected_by_percent: 77.9, status: "a", form: 9.0, total_points: 118, minutes: 1164, starts: 13,
    price_progress: 80, // FPL estimate towards a rise
    summary: "Haaland has 14 league goals in 13 starts this season, the most of any player. His chances are the best in the league too: 0.97 expected goals per 90, 1st of 22 forwards. He is the Top 100's captain for Gameweek 15, and Man City play Brentford at home.",
    next: [["BRE", "H", 2, 15], ["CHE", "A", 4, 16], ["WHU", "H", 2, 17], ["NEW", "A", 4, 18], ["LEE", "H", 2, 19]],
    gameLog: [
      { gw: 10, opp: "TOT", ha: "H", result: "W 3-1", min: 90, g: 2, a: 0, xg: 1.41, pts: 13 },
      { gw: 11, opp: "LIV", ha: "A", result: "D 1-1", min: 90, g: 0, a: 0, xg: 0.38, pts: 2 },
      { gw: 12, opp: "NFO", ha: "H", result: "W 2-0", min: 78, g: 1, a: 1, xg: 0.92, pts: 9 },
      { gw: 13, opp: "AVL", ha: "A", result: "L 1-2", min: 90, g: 1, a: 0, xg: 0.66, pts: 6 },
      { gw: 14, opp: "FUL", ha: "H", result: "W 4-0", min: 84, g: 2, a: 1, xg: 1.87, pts: 15 }
    ],
    // Percentiles within forwards, per 90, min 600 PL minutes (PL only)
    compares: [
      { label: "Goals", per90: 1.08, rank: 1, of: 22, pct: 98 },
      { label: "Expected goals (xG)", per90: 0.97, rank: 1, of: 22, pct: 98 },
      { label: "Shots in the box", per90: 3.49, rank: 1, of: 22, pct: 98 },
      { label: "Big chances", per90: 1.31, rank: 2, of: 22, pct: 93 },
      { label: "Chances created", per90: 0.62, rank: 14, of: 22, pct: 38 },
      { label: "Ball recoveries", per90: 1.10, rank: 21, of: 22, pct: 5 }
    ],
    competitions: [
      { comp: "Premier League", apps: 13, goals: 14, assists: 3, xg: 12.6, source: "Official FPL + PL stats" },
      { comp: "Champions League", apps: 5, goals: 6, assists: 1, xg: null, source: "UCL: no xG" }
    ]
  }
};

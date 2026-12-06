import { track } from "@amplitude/unified";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { SquadPitch, type SquadPlayer } from "../components/SquadPitch";
import "./MyTeamPage.css";
import "./LivePage.css";

// Live gameweek (/live): your points as the games are played, with FPL's
// auto-subs, the vice-captain rule and provisional bonus worked out as FPL
// will at the end of the gameweek, and a live table for any of your
// mini-leagues with effective ownership inside it. All of it is FPL's own
// numbers and rules (/api/live/...); nothing here is a prediction.

const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };

type State = "done" | "playing" | "to_play" | "blank";
interface Game { opp: string; home: boolean; state: Exclude<State, "blank">; kickoff: string | null; minutes: number; score: [number, number] | null }
interface LivePlayer {
  id: number; slot: number; name: string; team: string; teamShort: string; position: SquadPlayer["position"];
  multiplier: number; points: number; counted: number; minutes: number; bonus: number; provisional: number; status: State;
  captain: boolean; vice: boolean; subIn: boolean; subOut: boolean; games: Game[];
}
interface GameweekHead { id: number; over: boolean; updatedAt: string; games: { done: number; playing: number; toPlay: number } }
interface Fixture { id: number; home: string; away: string; homeScore: number | null; awayScore: number | null; state: "done" | "playing" | "to_play"; minutes: number; kickoff: string | null }
interface LiveData {
  gameweek: GameweekHead; manager: { id: number; team: string };
  points: number; gross: number; hits: number; chip: string | null; chipName: string | null; benchPoints: number; playersLeft: number;
  total: number; before: number; players: LivePlayer[]; subs: { out: number; in: number }[]; waiting: { out: number; in: number | null }[];
  captainPlayed: boolean; fixtures: Fixture[];
}
interface LeagueRow { entry: number; team: string; you: boolean; outside: boolean; gw: number; hits: number; chip: string | null; left: number; total: number; liveRank?: number; startRank?: number; captainName: string | null; captainPlayed: boolean }
interface Swing { id: number; name: string; teamShort: string; position: string; eo: number; yours: number; diff: number; points: number; status: State }
interface LeagueData { league: { id: number; name: string; more: boolean; shown: number }; gameweek: GameweekHead; rows: LeagueRow[]; missing: number; pending: number; youMissing: boolean; helping: Swing[]; hurting: Swing[] }

const time = (iso: string | null) => iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "";
const day = (iso: string | null) => iso ? new Date(iso).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" }).replace(",", "") : "";

// What a plate says about a player's game: the score once it has started, the kick-off before.
const gameText = (g: Game) => {
  // Plates are narrow: the opponent, then the kick-off, the minute or (H)/(A) once it's over.
  if (g.state === "to_play") return `${g.opp} ${time(g.kickoff)}`;
  if (g.state === "playing") return `${g.opp} ${g.minutes}'`;
  return `${g.opp} (${g.home ? "H" : "A"})`;
};
const pts = (n: number) => `${n} ${Math.abs(n) === 1 ? "pt" : "pts"}`;
const statusText: Record<State, string> = { done: "done", playing: "playing now", to_play: "still to play", blank: "no game" };

function GamesStrip({ fixtures }: { fixtures: Fixture[] }) {
  return (
    <ul className="lv-games" aria-label="This gameweek's games">
      {fixtures.map((f) => (
        <li key={f.id} className={`lv-game ${f.state}`}>
          <span>{f.home}</span>
          <b>{f.state === "to_play" ? day(f.kickoff) : `${f.homeScore ?? 0}–${f.awayScore ?? 0}`}</b>
          <span>{f.away}</span>
          <small>{f.state === "done" ? "Full time" : f.state === "playing" ? `${f.minutes}'` : ""}</small>
        </li>
      ))}
    </ul>
  );
}

function YourTeam({ data }: { data: LiveData }) {
  const byId = new Map(data.players.map((p) => [p.id, p]));
  const xi = data.players.filter((p) => p.slot <= 11).map((p) => p.id);
  const bench = data.players.filter((p) => p.slot > 11).map((p) => p.id);
  const captain = data.players.find((p) => p.captain)?.id ?? -1;
  const vice = data.players.find((p) => p.vice)?.id ?? -1;
  const name = (id: number | null) => (id != null ? byId.get(id)?.name : null) ?? "";
  const waitingIn = new Set(data.waiting.map((w) => w.in));
  const captainName = data.players.find((p) => p.captain)?.name;
  const viceName = data.players.find((p) => p.vice)?.name;
  const viceTakesOver = data.players.some((p) => p.vice && p.multiplier > 1);
  const vp = data.players.find((p) => p.vice);
  const viceMayPlay = !!vp && vp.minutes === 0 && (vp.status === "to_play" || vp.status === "playing");
  const viceIsOn = viceTakesOver && !viceMayPlay; // he has played: the armband is his
  const anyProvisional = data.players.some((p) => p.provisional > 0 && (p.multiplier > 0 || p.slot <= 11));
  return (
    <section className="aero-card mt-pitch-card">
      <div className="mt-pitch-head">
        <h2>Live points</h2>
        <div className="mt-chips">
          {data.chipName && <span className="mt-chip">{data.chipName}</span>}
          {data.hits > 0 && <span className="mt-chip none">−{data.hits} transfer cost</span>}
        </div>
      </div>
      <SquadPitch
        squad={{ players: data.players, xi, bench, captain, vice }}
        detail={(p) => { const g = byId.get(p.id)?.games ?? []; return g.length === 0 ? "No game" : g.length > 1 ? `${g.length} games` : gameText(g[0]); }}
        stat={(p) => { const x = byId.get(p.id)!; return String(x.multiplier > 1 ? x.counted : x.points); }}
        tag={(p) => {
          const x = byId.get(p.id)!;
          if (x.subOut) return { text: "Off", tone: "off" };
          if (x.subIn) return { text: "On", tone: "on" };
          if (x.status === "playing" && x.minutes > 0) return { text: "Live", tone: "live" };
          return null;
        }}
        muted={(p) => { const x = byId.get(p.id)!; return x.subOut || (x.slot > 11 && !x.subIn && !waitingIn.has(x.id) && data.chip !== "bboost"); }}
        describe={(p) => {
          const x = byId.get(p.id)!;
          return `${x.points} point${x.points === 1 ? "" : "s"}${x.multiplier > 1 ? `, ${x.counted} with the armband` : ""}${x.provisional ? `, including ${x.provisional} provisional bonus` : ""}, ${statusText[x.status]}${x.subIn ? ", auto-subbed on" : x.subOut ? ", auto-subbed off" : ""}`;
        }}
      />
      <div className="lv-notes">
        {data.subs.length > 0 && <p><b>Auto-subs:</b> {data.subs.map((s) => `${name(s.in)} on for ${name(s.out)}`).join("; ")}.</p>}
        {data.waiting.length > 0 && <p><b>Waiting:</b> {data.waiting.map((w) => w.in ? `${name(w.out)} didn't play; ${name(w.in)} comes on if he plays` : `${name(w.out)} didn't play; his sub depends on the one before`).join("; ")}.</p>}
        {!data.captainPlayed && captainName && (
          <p><b>Captain:</b> {viceIsOn ? `${captainName} didn't play, so the armband passes to ${viceName}.` : viceMayPlay ? `${captainName} didn't play; ${viceName} takes the armband if he plays and is in the side.` : `${captainName} didn't play, and nor did the vice-captain, so nobody's points are ${data.chip === "3xc" ? "tripled" : "doubled"}.`}</p>
        )}
      </div>
      <p className="mt-key">
        <b>Numbers on the plates</b> are each player's points so far; the captain's are shown doubled{data.chip === "3xc" ? " (tripled with the triple captain)" : ""}.
        {anyProvisional ? " They include provisional bonus, worked out from the bonus points system for games whose bonus FPL hasn't confirmed; it can change until the final whistle." : ""}
        {" "}Auto-subs follow FPL's rules: a starter who didn't play is replaced, once his club's games are over, by the first bench player who played and keeps a valid formation.
        {" "}FPL applies them at the end of the gameweek, so its own app shows them later.
      </p>
    </section>
  );
}

function MiniLeague({ managerId, gameweekOver }: { managerId: number; gameweekOver: boolean }) {
  const [leagues, setLeagues] = useState<{ id: number; name: string; rank: number | null }[] | null>(null);
  const [leaguesError, setLeaguesError] = useState(false);
  const shown = useRef<number | null>(null);
  const [leagueId, setLeagueId] = useState<number | null>(() => { const v = safeGet("aero_live_league"); return v && /^\d+$/.test(v) ? Number(v) : null; });
  const [data, setData] = useState<LeagueData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const [stuck, setStuck] = useState(false); // a 4xx: refreshing won't change the answer

  useEffect(() => {
    let alive = true;
    setLeagues(null); setLeaguesError(false);
    fetch(`/api/planner/${managerId}/leagues/`).then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then((d) => {
      if (!alive) return;
      setLeagues(d.leagues);
      setLeagueId((cur) => (cur && d.leagues.some((l: { id: number }) => l.id === cur) ? cur : d.leagues[0]?.id ?? null));
    }).catch(() => alive && setLeaguesError(true));
    return () => { alive = false; };
  }, [managerId]);

  useEffect(() => {
    // Only a league from this manager's own list (the remembered one may be another manager's).
    if (!leagueId || !leagues?.some((l) => l.id === leagueId)) return;
    let alive = true;
    setLoading(true); setError(null);
    if (shown.current !== leagueId) setData(null); // never show one league's table under another's name
    fetch(`/api/live/league/${leagueId}/?manager=${managerId}`)
      .then(async (r) => {
        if (!r.ok) {
          if (alive && (r.status === 403 || r.status === 409)) setStuck(true); // not your league, or not started
          throw new Error((await r.json().catch(() => ({}))).error ?? "That league couldn't be loaded. Try again in a minute.");
        }
        if (alive) setStuck(false);
        return r.json() as Promise<LeagueData>;
      })
      .then((d) => { if (!alive) return; shown.current = leagueId; setData(d); safeSet("aero_live_league", String(leagueId)); if (tick === 0) track("Live League Loaded"); })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [leagueId, leagues, managerId, tick]);
  useEffect(() => setStuck(false), [leagueId]); // a refusal for one league says nothing about the next

  useEffect(() => {
    if (gameweekOver || stuck) return;
    const t = window.setInterval(() => { if (document.visibilityState === "visible") setTick((n) => n + 1); }, 60_000);
    return () => window.clearInterval(t);
  }, [gameweekOver, stuck]);

  if (leaguesError) return <p className="aero-error" role="alert">Your mini-leagues couldn't be loaded from FPL just now. Try again in a minute.</p>;
  if (leagues && leagues.length === 0) return <section className="aero-card lv-empty"><p>You aren't in any private mini-leagues. The live table works for invitational leagues, the ones you join with a code.</p></section>;

  const ranked = data?.rows.filter((r) => !r.outside) ?? [];
  const outside = data?.rows.find((r) => r.outside);
  const move = (r: LeagueRow) => (r.startRank ?? 0) - (r.liveRank ?? 0);
  const row = (r: LeagueRow) => (
    <tr key={r.entry} className={r.you ? "you" : undefined}>
      <td className="num">{r.outside ? "–" : r.liveRank}{!r.outside && move(r) !== 0 && <span className={`lv-move ${move(r) > 0 ? "up" : "down"}`} aria-label={move(r) > 0 ? `up ${move(r)}` : `down ${-move(r)}`}>{move(r) > 0 ? "▲" : "▼"}{Math.abs(move(r))}</span>}</td>
      <td className="team">{r.team}{r.you && <span className="lv-you">You</span>}</td>
      <td className="num"><b>{r.gw}</b>{r.hits > 0 && <small> (−{r.hits})</small>}</td>
      <td className="num">{r.total.toLocaleString("en-GB")}</td>
      <td className={`cap${r.captainPlayed ? "" : " missed"}`}>{r.captainName ?? "–"}</td>
      <td className="chip">{r.chip ?? ""}</td>
      <td className="num">{r.left}</td>
    </tr>
  );
  const swingList = (items: Swing[], empty: string) => items.length === 0 ? <p className="lv-dim">{empty}</p> : (
    <ul className="lv-swing">
      {items.map((s) => (
        <li key={s.id}>
          <Link to={`/players/${s.id}`}>{s.name}</Link> <span className="lv-dim">{s.teamShort}</span>
          <span className="lv-eo">League {s.eo}% · you {s.yours}%</span>
          <span className={`lv-state ${s.status}`}>{s.status === "to_play" ? "still to play" : s.status === "blank" ? "no game" : `${pts(s.points)}, ${s.status === "playing" ? "playing" : "done"}`}</span>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <div className="lv-league-bar">
        <label htmlFor="lv-league">Mini-league</label>
        <select id="lv-league" className="aero-select" value={leagueId ?? ""} onChange={(e) => setLeagueId(Number(e.target.value))} disabled={!leagues}>
          {(leagues ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        {loading && <span className="lv-dim">Loading…</span>}
      </div>
      {error && <p className="aero-error" role="alert">{error}</p>}
      {data && (
        <>
          <section className="aero-card lv-table-card">
            <div className="lv-table-wrap">
              <table className="lv-table">
                <thead><tr><th className="num">Live rank</th><th>Team</th><th className="num">GW</th><th className="num">Total</th><th>Captain</th><th className="chip">Chip</th><th className="num">Left</th></tr></thead>
                <tbody>
                  {ranked.map(row)}
                  {outside && <tr className="lv-gap"><td colSpan={7}>You, outside the top {data.league.shown}</td></tr>}
                  {outside && row(outside)}
                </tbody>
              </table>
            </div>
            <p className="mt-key">
              <b>Live rank</b> is by total points with this gameweek's live score{data.league.more ? `, among the top ${data.league.shown} of the league` : ""}; the arrows show the change since the gameweek began.
              {" "}<b>Left</b> counts players still to play, including bench players who may come on. A struck-through captain didn't play.
              {data.pending > 0 ? ` ${data.pending} more team${data.pending > 1 ? "s are" : " is"} still loading${gameweekOver ? "; reload the page to see them" : " and will appear on the next refresh"}.` : ""}
              {data.missing > 0 ? ` ${data.missing} team${data.missing > 1 ? "s" : ""} couldn't be loaded from FPL and ${data.missing > 1 ? "are" : "is"} left out${gameweekOver ? "; reload the page to try again" : " until the next refresh"}.` : ""}
            </p>
          </section>
          {data.youMissing ? <p className="aero-error">Your own team couldn't be loaded from FPL just now, so there's nothing to compare the league with. {gameweekOver ? "Reload the page to try again." : "It will try again in a minute."}</p> : <div className="lv-swing-grid">
            <section className="aero-card lv-swing-card">
              <h2>Hurting you</h2>
              <p className="lv-dim">The league owns them more than you do. Every point they score moves your rivals up.</p>
              {swingList(data.hurting, "No player the league leans on that you don't have.")}
            </section>
            <section className="aero-card lv-swing-card">
              <h2>Helping you</h2>
              <p className="lv-dim">You own them more than the league does. Every point they score moves you up.</p>
              {swingList(data.helping, "Your team is close to the league's; no big differentials.")}
            </section>
          </div>}
          <p className="mt-key lv-eo-key"><b>Effective ownership</b> is the share of the league's teams counting a player after auto-subs, with a captain counted twice (so it can pass 100%).</p>
        </>
      )}
    </>
  );
}

export function LivePage() {
  const [params, setParams] = useSearchParams();
  const initial = params.get("manager") ?? safeGet("fpl_manager_id") ?? "";
  const [draft, setDraft] = useState(initial);
  const [managerId, setManagerId] = useState<number | null>(/^\d+$/.test(initial) ? Number(initial) : null);
  const [data, setData] = useState<LiveData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const tab = params.get("view") === "league" ? "league" : "team";
  const current = useRef<number | null>(managerId);
  current.current = managerId;

  const load = useCallback((id: number, quiet: boolean) => {
    if (!quiet) { setLoading(true); setError(null); }
    return fetch(`/api/live/${id}/`)
      .then(async (r) => {
        if (!r.ok) {
          const msg = r.status === 404 ? (await r.json().catch(() => ({}))).error : null;
          throw new Error(msg ? `${msg}${msg.includes("manager ID") ? " It's the number in your team's points page address." : ""}` : "FPL didn't answer just now. Try again in a minute.");
        }
        return r.json() as Promise<LiveData>;
      })
      .then((d) => {
        if (current.current !== id) return; // the visitor has moved on to another team
        setData(d); setError(null); setRefreshFailed(false); safeSet("fpl_manager_id", String(d.manager.id)); if (!quiet) track("Live Loaded"); })
      .catch((e: Error) => { if (current.current !== id) return; if (quiet) setRefreshFailed(true); else setError(e.message); })
      .finally(() => { if (!quiet && current.current === id) setLoading(false); });
  }, []);

  useEffect(() => { if (managerId) load(managerId, tick > 0); }, [managerId, tick, load]);

  // While games are on, refresh every minute (only when the tab is visible).
  const over = data?.gameweek.over ?? true;
  useEffect(() => {
    if (!managerId || over) return;
    const t = window.setInterval(() => { if (document.visibilityState === "visible") setTick((n) => n + 1); }, 60_000);
    return () => window.clearInterval(t);
  }, [managerId, over]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const id = draft.trim();
    if (!/^\d+$/.test(id)) { setError("Your manager ID is a number, like 576154."); return; }
    setParams({ manager: id }, { replace: true });
    current.current = Number(id);
    setManagerId(Number(id));
    setTick(0);
    if (managerId === Number(id) && tick === 0) load(Number(id), false); // same team again: the effect won't re-run, so ask directly
  };

  if (!data) {
    return (
      <main className="aero-page mt-page">
        <header className="aero-header"><div><h1>Live gameweek</h1><p>Your points as the games are played, with auto-subs and provisional bonus, and a live table for your mini-leagues.</p></div></header>
        <form className="mt-load" onSubmit={submit}>
          <label htmlFor="lv-id">FPL manager ID</label>
          <input id="lv-id" inputMode="numeric" placeholder="e.g. 576154" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" className="aero-button primary" disabled={loading}>{loading ? "Loading…" : "Show live points"}</button>
        </form>
        <p className="mt-hint">Your manager ID is the number in the address of your team's Points page on the FPL site: fantasy.premierleague.com/entry/<b>576154</b>/event/8. No login needed.</p>
        {error && <p className="aero-error" role="alert">{error}</p>}
      </main>
    );
  }

  const g = data.gameweek;
  const games = (n: number) => `${n} game${n === 1 ? "" : "s"}`;
  const statusLine = g.over ? "All games finished" : g.games.playing ? `${games(g.games.playing)} on now` : g.games.toPlay ? `${games(g.games.toPlay)} to play` : "Bonus to be confirmed";
  const setTab = (v: "team" | "league") => setParams((p) => { const n = new URLSearchParams(p); n.set("manager", String(data.manager.id)); if (v === "league") n.set("view", "league"); else n.delete("view"); return n; }, { replace: true });

  return (
    <main className="aero-page mt-page lv-page">
      <header className="mt-head">
        <div>
          <p className="mt-eyebrow">Gameweek {g.id} · {g.over ? "final" : "live"}</p>
          <h1>{data.manager.team || "Your team"}</h1>
          <p className="mt-sub">
            {refreshFailed ? <>Couldn't refresh just now; showing {time(g.updatedAt)}</> : <>Updated {time(g.updatedAt)}{!g.over && ", refreshes every minute"}</>}
            {" · "}<button type="button" className="mt-link" onClick={() => { setData(null); setManagerId(null); setDraft(""); setParams({}, { replace: true }); }}>Load another team</button>
          </p>
        </div>
        <div className="mt-deadline">
          <span className={`lv-pulse${g.games.playing ? " on" : ""}`} aria-hidden="true" />
          <span><small>{g.games.done} of {g.games.done + g.games.playing + g.games.toPlay} games done</small>{statusLine}</span>
        </div>
      </header>

      <section className="mt-stats" aria-label="Live this gameweek">
        <div><small>Live points</small><b>{data.points}</b><span>{data.hits ? `${data.gross} less ${data.hits} transfer cost` : data.chipName ?? "this gameweek"}</span></div>
        <div><small>Total</small><b>{data.total.toLocaleString("en-GB")}</b><span>{data.before.toLocaleString("en-GB")} before this gameweek</span></div>
        <div><small>Players left</small><b>{data.playersLeft}</b><span>still to play</span></div>
        <div><small>Bench</small><b>{data.chip === "bboost" ? "Counting" : data.benchPoints}</b><span>{data.chip === "bboost" ? "bench boost" : "points left on the bench"}</span></div>
      </section>

      <nav className="mt-tabs" aria-label="Live views">
        {tab === "team" ? <span aria-current="page">Your team</span> : <Link to={`/live?manager=${data.manager.id}`} onClick={(e) => { e.preventDefault(); setTab("team"); }}>Your team</Link>}
        {tab === "league" ? <span aria-current="page">Mini-league</span> : <Link to={`/live?manager=${data.manager.id}&view=league`} onClick={(e) => { e.preventDefault(); setTab("league"); }}>Mini-league</Link>}
        <Link to={`/my-team?manager=${data.manager.id}`}>Next gameweek</Link>
      </nav>

      {tab === "team" ? (
        <>
          <YourTeam data={data} />
          <section className="aero-card lv-games-card">
            <h2>Games</h2>
            <GamesStrip fixtures={data.fixtures} />
          </section>
        </>
      ) : (
        <MiniLeague managerId={data.manager.id} gameweekOver={g.over} />
      )}
    </main>
  );
}

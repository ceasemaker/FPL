import { track } from "@amplitude/unified";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CHIP_NAMES, lineupAt, money, projected, sheetPoints, type ChipKey, type PlannerData } from "../components/planner/planModel";
import { SquadPitch, type SquadPlayer } from "../components/SquadPitch";
import { apiErrorMessage } from "../utils/apiError";
import "./MyTeamPage.css";

// My team (/my-team): your FPL team for the coming gameweek on the pitch, as
// FPL has it set now, with each player's fixture and projected points, the
// deadline, bank, free transfers and chips left. Planning lives in the
// transfer planner; this page is the "how does my team look this week" view.
// It reads the same /api/planner/<id>/ payload as the planner.

const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };

const deadlineText = (iso: string | null | undefined) => {
  if (!iso) return null;
  const d = new Date(iso);
  return d.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(",", "");
};

const timeLeft = (iso: string | null | undefined) => {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return null;
  const h = Math.floor(ms / 3_600_000);
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h ${Math.floor((ms % 3_600_000) / 60_000)}m`;
};

export function MyTeamPage() {
  const [params, setParams] = useSearchParams();
  const initial = params.get("manager") ?? safeGet("fpl_manager_id") ?? "";
  const [draft, setDraft] = useState(initial);
  const [managerId, setManagerId] = useState<number | null>(/^\d+$/.test(initial) ? Number(initial) : null);
  const [data, setData] = useState<PlannerData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Re-render once a minute so the deadline countdown stays true.
  const [, setNow] = useState(0);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(t); }, []);

  useEffect(() => {
    if (!managerId) return;
    let alive = true;
    setLoading(true); setError(null);
    fetch(`/api/planner/${managerId}/`)
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 404 ? "We couldn't find that FPL manager ID. It's the number in your team's points page address." : await apiErrorMessage(r, "Something went wrong loading your team. Try again in a minute."));
        return r.json() as Promise<PlannerData>;
      })
      .then((d) => {
        if (!alive) return;
        setData(d);
        safeSet("fpl_manager_id", String(d.managerId));
        track("My Team Loaded");
      })
      .catch((e: Error) => { if (alive) setError(e.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [managerId, attempt]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const id = draft.trim();
    if (!/^\d+$/.test(id)) { setError("Your manager ID is a number, like 576154."); return; }
    setParams({ manager: id }, { replace: true });
    setManagerId(Number(id));
    setAttempt((n) => n + 1);
  };

  const view = useMemo(() => {
    if (!data) return null;
    const gw = data.nextGameweek;
    const byId = new Map(data.players.map((p) => [p.id, p]));
    const sheet = lineupAt(data, { name: "", transfers: [] }, gw, byId);
    const pts = sheetPoints(data, sheet, gw);
    const fixtureText = (team: string) => {
      const fx = data.fixtures[team]?.[String(gw)]?.fixtures ?? [];
      return fx.length ? fx.map((f) => `${f.opp} (${f.home ? "H" : "A"})`).join(", ") : "No game";
    };
    // A double gameweek won't fit two fixtures on a plate; the full list goes to screen readers.
    const plateText = (team: string) => {
      const n = data.fixtures[team]?.[String(gw)]?.fixtures.length ?? 0;
      return n > 1 ? `${n} games` : fixtureText(team);
    };
    // A squad player FPL no longer lists (left the league mid-season) has no player row: leave him out.
    const players: (SquadPlayer & { fixture: string; plate: string; xp: number | null })[] = data.squad.flatMap((s) => {
      const p = byId.get(s.id);
      if (!p) return [];
      return [{ id: p.id, name: p.name, team: p.team, teamShort: p.teamShort, position: (p.position || "MID") as SquadPlayer["position"], points: p.points, fixture: fixtureText(p.team), plate: plateText(p.team), xp: projected(data, p.id, gw) }];
    });
    const available = [...sheet.xi, ...sheet.bench].some((id) => projected(data, id, gw) != null);
    const deadline = data.gameweeks.find((g) => g.gameweek === gw)?.deadline ?? null;
    const chips = data.chips.filter((c) => c.available).map((c) => CHIP_NAMES[c.key as ChipKey] ?? c.name);
    const fplOnly = new Set(data.projections.fplOnly);
    const anyFplOnly = [...sheet.xi, ...sheet.bench].some((id) => fplOnly.has(id));
    return { gw, sheet, pts, players, deadline, chips, anyFplOnly, available };
  }, [data]);

  if (!data || !view) {
    return (
      <main className="aero-page mt-page">
        <header className="aero-header"><div><h1>My team</h1><p>Your FPL team for the coming gameweek: fixtures, projected points, the deadline and what you have left to play with.</p></div></header>
        <form className="mt-load" onSubmit={submit}>
          <label htmlFor="mt-id">FPL manager ID</label>
          <input id="mt-id" inputMode="numeric" placeholder="e.g. 576154" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" className="aero-button primary" disabled={loading}>{loading ? "Loading…" : "Show my team"}</button>
        </form>
        <p className="mt-hint">Your manager ID is the number in the address of your team's Points page on the FPL site: fantasy.premierleague.com/entry/<b>576154</b>/event/8. No login needed.</p>
        {error && <p className="aero-error" role="alert">{error}</p>}
      </main>
    );
  }

  const { gw, sheet, pts, players, deadline, chips, anyFplOnly, available } = view;
  const record = data.projections.record;
  const left = timeLeft(deadline);
  const xpById = new Map(players.map((p) => [p.id, p]));

  return (
    <main className="aero-page mt-page">
      <header className="mt-head">
        <div>
          <p className="mt-eyebrow">Gameweek {gw}</p>
          <h1>{data.teamName}</h1>
          <p className="mt-sub">
            {data.overallRank != null && <>Overall rank {data.overallRank.toLocaleString("en-GB")}</>}
            {data.points != null && <> · {data.points.toLocaleString("en-GB")} points</>}
            {" · "}<button type="button" className="mt-link" onClick={() => { setData(null); setManagerId(null); setDraft(""); setParams({}, { replace: true }); }}>Load another team</button>
          </p>
        </div>
        {deadline && (
          <div className="mt-deadline">
            <span className="mt-clock" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="10" cy="10" r="7.5" /><path d="M10 6v4l2.5 2" /></svg>
            </span>
            <span><small>Deadline</small>{deadlineText(deadline)}</span>
            {left && <b>{left}</b>}
          </div>
        )}
      </header>

      <section className="mt-stats" aria-label="This week">
        <div><small>Projected points</small>{available ? <><b>{pts.total.toFixed(1)}</b><span>XI {pts.xi.toFixed(1)}, captain +{pts.captain.toFixed(1)}</span></> : <><b>Not yet</b><span>no forecast for gameweek {gw} yet</span></>}</div>
        <div><small>Free transfers</small><b>{data.freeTransfers}</b><span>estimate</span></div>
        <div><small>Bank</small><b>{money(data.bank)}</b></div>
        <div><small>Team value</small><b>{data.teamValue != null ? money(data.teamValue) : "–"}</b></div>
      </section>

      <nav className="mt-tabs" aria-label="My team tools">
        <span aria-current="page">This week</span>
        <Link to={`/planner?manager=${data.managerId}`}>Plan transfers</Link>
        <Link to={`/rate-my-team?manager=${data.managerId}`}>Rate my team</Link>
        <Link to="/analyse">Season history</Link>
      </nav>

      <section className="aero-card mt-pitch-card">
        <div className="mt-pitch-head">
          <h2>Your team</h2>
          <div className="mt-chips" aria-label="Chips left">
            {chips.length ? chips.map((c) => <span key={c} className="mt-chip">{c}</span>) : <span className="mt-chip none">No chips left</span>}
          </div>
        </div>
        <SquadPitch
          squad={{ players, xi: sheet.xi, bench: sheet.bench, captain: sheet.captain ?? -1, vice: sheet.vice ?? -1 }}
          detail={(p) => xpById.get(p.id)?.plate ?? p.teamShort}
          stat={(p) => { const x = xpById.get(p.id)?.xp; return x != null ? x.toFixed(1) : "–"; }}
          describe={(p) => { const x = xpById.get(p.id); return `${x?.fixture ?? ""}, ${x?.xp != null ? `${x.xp.toFixed(1)} projected points` : "no projection"}`; }}
        />
        <p className="mt-key">
          <b>This is your team from gameweek {data.currentGameweek}</b>, the latest picks FPL makes public. Transfers and captain changes you've made since show here once the gameweek {gw} deadline passes; try them out in the <Link to={`/planner?manager=${data.managerId}`}>transfer planner</Link>.
          {" "}<b>Numbers on the plates</b> are projected points for gameweek {gw} from the AeroFPL forecast.
          {record ? ` Tested on ${record.playerWeeks.toLocaleString("en-GB")} player-weeks across ${record.seasons.join(", ")}, it was off by ${record.modelError.toFixed(2)} points a week on average, against ${record.formError.toFixed(2)} for a guess from form alone.` : ""}
          {" "}It is a guide, not a promise.{anyFplOnly ? " Players it has no history for show FPL's own expected points." : ""}
        </p>
      </section>
    </main>
  );
}

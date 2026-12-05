import { type FormEvent, useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { track } from "@amplitude/unified";
import { isPink } from "../edition";
import { ThisWeek } from "../components/myTeam/ThisWeek";
import { OpenPlansByCode, PlannerPage } from "./PlannerPage";
import { RatingResults, useRating } from "./RateTeamPage";
import { ManagerAnalysis } from "./AnalyzeManagerPage";
import "./MatchPage.css";
import "./TeamPage.css";
import "./PlannerPage.css";
import "./PlayerPage.css";
import "./RateTeamPage.css";
import "./AnalyzeManagerPage.css";
import "../styles/pink/my-team.css";

// My team (/my-team), The Pink only for now: the Transfer planner, Rate my team
// and Analyse Manager behind one FPL ID, as four tabs. Each tab is the same
// component the old page uses, so the two never drift apart. The ID is the one
// every tool already shares in this browser (fpl_manager_id): no accounts.

const ID_KEY = "fpl_manager_id";
const TABS = [
  { key: "week", label: "This week" },
  { key: "plan", label: "Plan" },
  { key: "rating", label: "Rating" },
  { key: "season", label: "Season" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };
const asId = (v: string | null) => (v && /^\d+$/.test(v.trim()) ? Number(v.trim()) : null);

export function MyTeamPage() {
  // Until the switch PR, the classic edition keeps the old pages.
  if (!isPink) return <Navigate to="/planner" replace />;
  return <MyTeam />;
}

function MyTeam() {
  const [params] = useSearchParams();
  const asked = params.get("tab");
  const tab: TabKey = TABS.some((t) => t.key === asked) ? (asked as TabKey) : "week";
  const [id, setId] = useState<number | null>(() => asId(safeGet(ID_KEY)));
  const [changing, setChanging] = useState(false);

  useEffect(() => { document.title = "My team · AeroFPL"; }, []);

  const choose = (next: number) => {
    safeSet(ID_KEY, String(next));
    setId(next);
    setChanging(false);
    track("My Team ID Set");
  };

  return (
    <main className="pink-sheet mt-page">
      <header className="mt-lead" data-pink-lead>
        <h1 className="mt-banner">My team</h1>
        <p className="mt-standfirst">Your squad for the deadline, your transfer plans, your rating and your season, from one FPL ID.</p>
        {id != null && !changing ? (
          <p className="mt-idline">
            <span>FPL ID <b>{id}</b></span>
            <span className="mt-idline__note">Remembered in this browser. There are no accounts.</span>
            <button type="button" className="mt-textbtn" onClick={() => setChanging(true)}>Change ID</button>
          </p>
        ) : (
          <IdForm initial={id} onChoose={choose} onCancel={id != null ? () => setChanging(false) : undefined} />
        )}
      </header>

      {id != null && (
        <>
          <nav className="mt-tabs" aria-label="My team">
            {TABS.map((t) => (
              <Link key={t.key} to={t.key === "week" ? "/my-team" : `/my-team?tab=${t.key}`} aria-current={tab === t.key ? "page" : undefined}>
                {t.label}
              </Link>
            ))}
          </nav>
          <section className={`mt-panel mt-panel--${tab}`} aria-label={TABS.find((t) => t.key === tab)!.label}>
            {tab === "week" && <ThisWeek managerId={id} onChangeId={() => setChanging(true)} />}
            {tab === "plan" && <PlannerPage key={id} managerId={id} />}
            {tab === "rating" && <RatingTab id={id} />}
            {tab === "season" && (
              <div className="analyze-page">
                <h2 className="pink-head">Season</h2>
                <ManagerAnalysis key={id} managerId={String(id)} />
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}

function IdForm({ initial, onChoose, onCancel }: { initial: number | null; onChoose: (id: number) => void; onCancel?: () => void }) {
  const [draft, setDraft] = useState(initial != null ? String(initial) : "");
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next = asId(draft);
    if (next == null) { setError("Enter the number in your FPL team's address, for example 1234567."); return; }
    onChoose(next);
  };
  return (
    <div className="mt-idform">
      <form className="mt-idform__row" onSubmit={submit}>
        <label htmlFor="mt-id">Your FPL ID</label>
        <input id="mt-id" inputMode="numeric" autoComplete="off" placeholder="e.g. 1234567" value={draft}
          onChange={(e) => { setDraft(e.target.value); setError(null); }} aria-describedby="mt-id-help" />
        <button type="submit" className="pink-btn">Show my team</button>
        {onCancel && <button type="button" className="mt-textbtn" onClick={onCancel}>Cancel</button>}
      </form>
      {error && <p className="mt-error" role="alert">{error}</p>}
      <p className="pink-note" id="mt-id-help">
        We remember your ID in this browser only. There are no accounts. Your ID is the number in the address of your
        team's Points page on the FPL site: fantasy.premierleague.com/entry/<b>1234567</b>/event/1.
      </p>
      {initial == null && <OpenPlansByCode onManager={onChoose} />}
    </div>
  );
}

function RatingTab({ id }: { id: number }) {
  const { data, error, loading } = useRating(id);
  return (
    <div className="mp-page tp-page pl-page rt-page">
      <h2 className="pink-head">Rating</h2>
      <p className="mt-tabnote">Your squad's projected points over the next gameweeks, ranked against the top 100 managers' squads.</p>
      <RatingResults data={data} error={error} loading={loading} planHref="/my-team?tab=plan" />
    </div>
  );
}

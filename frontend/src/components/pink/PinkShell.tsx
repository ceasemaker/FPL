// The Pink's page shell, shown in place of <Navigation /> when the preview is
// on: the edition line (which doubles as the data freshness line), the
// AeroFPL masthead, the seven-item section index, and on phones the pinned
// deadline strip. Figures come from /api/landing/ (and the played gameweek's
// fixtures, to tell whether it is live); anything missing is left out rather
// than guessed.
import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { editionHref } from "../../edition";
import { useLandingData } from "../../hooks/useLandingData";
import { editionGameweek, playedGameweek, type Deadline, type GameweekFixture } from "./editionGameweek";
import "./PinkShell.css";

// The seven sections (.impeccable/shape/2026-12-05-structure.md). `match`
// lists today's routes that live under a section until the page PRs move them.
const sections: { to: string; label: string; match?: string[] }[] = [
  { to: "/", label: "Home" },
  { to: "/matches", label: "Matches", match: ["/fixtures"] },
  { to: "/players", label: "Players", match: ["/compare", "/watchlist", "/team-news", "/price-monitor", "/defcon"] },
  { to: "/stats", label: "Stats Explorer" },
  { to: "/teams", label: "Teams" },
  { to: "/my-team", label: "My team", match: ["/planner", "/rate-my-team", "/analyse"] },
  { to: "/chart-lab", label: "Labs", match: ["/model-lab", "/decision-lab"] },
];

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

function updatedAt(iso: string): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return sameDay(at, new Date()) ? time : `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${time}`;
}

// The edition's gameweek, by the same rule as the Home banner: the one being
// played while it is live, the next one once it has finished. Null until the
// played gameweek's fixtures have loaded, so it never shows a wrong number.
function useEditionGameweek(deadline: Deadline | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const played = playedGameweek(deadline, now);
  const url = played !== null && played >= 1 ? `/api/fixtures/?gameweek=${played}` : null;
  const [loaded, setLoaded] = useState<{ url: string; fixtures: GameweekFixture[] | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((body: { fixtures: GameweekFixture[] }) => setLoaded({ url, fixtures: body.fixtures ?? [] }))
      .catch((e) => { if (e.name !== "AbortError") setLoaded({ url, fixtures: null }); });
    return () => controller.abort();
  }, [url]);
  const fixtures = loaded && loaded.url === url ? loaded.fixtures : undefined;
  return editionGameweek(deadline, fixtures, now);
}

export function PinkShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const { data, error } = useLandingData();
  const [query, setQuery] = useState("");
  const indexRef = useRef<HTMLElement>(null);

  const current = (to: string, match: string[] = []) =>
    to === "/" ? location.pathname === "/" : [to, ...match].some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`));

  const search = (event: FormEvent) => {
    event.preventDefault();
    if (query.trim()) navigate(`/players?search=${encodeURIComponent(query.trim())}`);
  };

  const deadline = data?.deadline ?? null;
  const edition = useEditionGameweek(deadline);
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  return (
    <header className="pink-shell">
      <div className="pink-edition">
        <p className="pink-edition__line">
          {edition && <span><strong>Gameweek {edition.gameweek} edition</strong></span>}
          <span>{today}</span>
          {data && (
            <span className="pink-edition__fresh">
              Data through GW{data.current_gameweek}
              {data.pulse.last_updated && <> · updated {updatedAt(data.pulse.last_updated)}</>}
            </span>
          )}
          {error && <span className="pink-edition__fresh">Data status unavailable</span>}
          <span className="pink-edition__preview">
            Preview: The Pink · <a href={editionHref("classic", location)}>Switch back</a>
          </span>
        </p>
        <form className="pink-search" role="search" onSubmit={search}>
          <label htmlFor="pink-search-q">Search</label>
          <input id="pink-search-q" placeholder="Player name" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} />
        </form>
      </div>

      <Link className="pink-masthead" to="/">AeroFPL</Link>

      <nav className="pink-index" aria-label="Sections" ref={indexRef}>
        {sections.map((s) => (
          <Link key={s.to} to={s.to} aria-current={current(s.to, s.match) ? "page" : undefined}>
            {s.label}
          </Link>
        ))}
      </nav>

      {deadline && <DeadlineStrip gameweek={deadline.gameweek} time={deadline.time} fallback={indexRef} />}
    </header>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");

function clock(ms: number): string {
  const days = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  if (days > 0) return `${days}d ${h}h`;
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

// Phones only (CSS hides it above 760px). It slides in once the page's lead
// has scrolled away: a page marks its banner with `data-pink-lead`; without
// one, the section index stands in. It repeats the banner, so it is hidden
// from screen readers and its link is out of the tab order (Design.md).
function DeadlineStrip({ gameweek, time, fallback }: { gameweek: number; time: string; fallback: RefObject<HTMLElement> }) {
  const end = new Date(time).getTime();
  const [now, setNow] = useState(() => Date.now());
  const [show, setShow] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      const lead = document.querySelector("[data-pink-lead]") ?? fallback.current;
      setShow(lead ? lead.getBoundingClientRect().bottom <= 0 : false);
    };
    const onScroll = () => { if (!frame) frame = window.requestAnimationFrame(check); };
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [fallback]);

  const left = end - now;
  if (!Number.isFinite(left) || left <= 0) return null;

  return (
    <div className={`pink-strip${show ? " is-shown" : ""}`} aria-hidden="true">
      <span>GW{gameweek} deadline <b>{clock(left)}</b></span>
      <Link to="/my-team" tabIndex={-1}>Check my team</Link>
    </div>
  );
}

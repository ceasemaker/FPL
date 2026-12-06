import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ChartLabIcon,
  MatchesIcon,
  MenuIcon,
  OverviewIcon,
  PlannerIcon,
  PlayersIcon,
  StatsExplorerIcon,
  TeamsIcon,
} from "./navIcons";
import "./Navigation.css";

// Seven sections, always on the left. Each section's own pages show as
// sub-links underneath it, but only while you're inside that section, so the
// menu stays short. Every existing page is reachable from here.
type SubLink = { to: string; label: string };
type Section = { to: string; label: string; icon: JSX.Element; sub?: SubLink[]; match?: string[] };

const sections: Section[] = [
  { to: "/", label: "Home", icon: <OverviewIcon /> },
  {
    to: "/matches",
    label: "Matches",
    icon: <MatchesIcon />,
    sub: [
      { to: "/matches", label: "Fixtures and results" },
      { to: "/fixtures", label: "Fixture runs" },
    ],
  },
  {
    to: "/players",
    label: "Players",
    icon: <PlayersIcon />,
    sub: [
      { to: "/players", label: "All players" },
      { to: "/watchlist", label: "Watchlist" },
      { to: "/price-monitor", label: "Price changes" },
      { to: "/defcon", label: "Defensive points" },
      { to: "/compare", label: "Compare" },
    ],
  },
  { to: "/stats", label: "Stats explorer", icon: <StatsExplorerIcon /> },
  { to: "/teams", label: "Teams", icon: <TeamsIcon /> },
  {
    to: "/my-team",
    label: "My team",
    icon: <PlannerIcon />,
    sub: [
      { to: "/my-team", label: "This week" },
      { to: "/live", label: "Live gameweek" },
      { to: "/planner", label: "Transfer planner" },
      { to: "/rate-my-team", label: "Rate my team" },
      { to: "/analyse", label: "Analyse a manager" },
    ],
  },
  {
    to: "/chart-lab",
    label: "Labs",
    icon: <ChartLabIcon />,
    sub: [
      { to: "/chart-lab", label: "Chart lab" },
      { to: "/model-lab", label: "Model lab" },
      { to: "/decision-lab", label: "Decision lab" },
    ],
  },
];

const within = (path: string, to: string) => path === to || path.startsWith(`${to}/`);

function sectionOf(path: string): Section | undefined {
  if (path === "/") return sections[0];
  return sections.find((s) => s.to !== "/" && [s.to, ...(s.sub ?? []).map((l) => l.to), ...(s.match ?? [])].some((p) => within(path, p)));
}

export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="15" fill="#111214" />
      <path d="M14 50 32 13l18 37" fill="none" stroke="#a5ff01" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="38" r="6.5" fill="#fff" />
    </svg>
  );
}

export function Navigation() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const current = sectionOf(pathname);

  // Close the phone drawer on navigation and on Escape.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <header className="command-bar">
        <button
          className="command-menu-button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          aria-expanded={open}
          aria-controls="primary-navigation"
        >
          <MenuIcon />
        </button>
        <Link to="/" className="command-bar-brand"><LogoMark size={24} /><span>AeroFPL</span></Link>
      </header>
      <div className={`command-scrim${open ? " open" : ""}`} onClick={() => setOpen(false)} aria-hidden="true" />
      <nav id="primary-navigation" className={`command-nav${open ? " open" : ""}`} aria-label="Primary navigation">
        <Link to="/" className="command-brand" aria-label="AeroFPL home">
          <LogoMark />
          <span>AeroFPL</span>
        </Link>
        <ul className="command-nav-links">
          {sections.map((section) => {
            const active = current === section;
            return (
              <li key={section.label}>
                <Link
                  to={section.to}
                  className={`command-section${active ? " active" : ""}`}
                  aria-current={active && !section.sub && pathname === section.to ? "page" : undefined}
                >
                  <i aria-hidden="true">{section.icon}</i>
                  <span>{section.label}</span>
                </Link>
                {active && section.sub && (
                  <ul className="command-sub" aria-label={`${section.label} pages`}>
                    {section.sub.map((link) => {
                      const on = within(pathname, link.to);
                      return (
                        <li key={link.to}>
                          <Link to={link.to} className={on ? "active" : ""} aria-current={on ? "page" : undefined}>
                            {link.label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}

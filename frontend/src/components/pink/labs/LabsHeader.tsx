// The Labs header in The Pink, shared by Chart Lab, Model Lab and Decision
// Lab: a small index of the three tools (the section index's "Labs" link
// lands on Chart Lab, so this is where the other two are found), then the
// tool's own lead. No route of its own: a /labs page can come with the
// switch to The Pink.
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ProvTag } from "../Pink";
import "./labs.css";

export type LabTool = "chart" | "model" | "decision";

export const LAB_TOOLS: { id: LabTool; to: string; name: string; what: string }[] = [
  { id: "chart", to: "/chart-lab", name: "Chart Lab", what: "Rank and compare players on any stat this season, one question at a time." },
  { id: "model", to: "/model-lab", name: "Model Lab", what: "How our points forecast is tested, and how its captain picks are doing." },
  { id: "decision", to: "/decision-lab", name: "Decision Lab", what: "Player projections and transfer ideas from a saved model run. A prototype." },
];

export function LabsHeader({ current, standfirst, children }: { current: LabTool; standfirst: ReactNode; children?: ReactNode }) {
  const tool = LAB_TOOLS.find((t) => t.id === current) ?? LAB_TOOLS[0];
  return (
    <>
      <nav className="pink-labs" aria-label="Labs tools">
        <p className="pink-labs__intro">
          <strong>Labs</strong> Tools we are still testing. Their numbers are tests and estimates, not advice.
        </p>
        <ul>
          {LAB_TOOLS.map((t) => (
            <li key={t.id}>
              <Link to={t.to} aria-current={t.id === current ? "page" : undefined}>
                <b>{t.name}</b>
                <span>{t.what}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <header className="pink-lab-lead" data-pink-lead>
        <div className="pink-lab-lead__title">
          <h1>{tool.name}</h1>
          <ProvTag kind="estimate">Labs tool</ProvTag>
        </div>
        <p className="pink-lab-lead__standfirst">{standfirst}</p>
        {children}
      </header>
    </>
  );
}

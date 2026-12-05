// Shared building blocks for The Pink (Design.md). Styles live in
// styles/pink/pink-components.css and only apply with the preview on.
// See styles/pink/README.md for when to use each one.
import type { CSSProperties, ReactNode } from "react";

export type Provenance = "official" | "estimate" | "scope" | "stale";

// Provenance tag. The words always say the state; the line form backs it up.
// official = solid black, estimate = dashed, scope = solid outline,
// stale = struck through ("Out of date"). A scope tag needs its own words
// ("PL only").
const defaultWords: Record<Provenance, string> = { official: "Official FPL", estimate: "Estimate", scope: "", stale: "Out of date" };

export function ProvTag({ kind, children }: { kind: Provenance; children?: ReactNode }) {
  return <span className={`pink-tag pink-tag--${kind}`}>{children ?? defaultWords[kind]}</span>;
}

// Section head: capitals from CSS, so type the heading in sentence case.
// `tag` sits at the right end of the heading rule.
export function SectionHead({
  as: Tag = "h2",
  id,
  small = false,
  tag,
  children,
}: {
  as?: "h2" | "h3";
  id?: string;
  small?: boolean;
  tag?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Tag id={id} className={`pink-head${small ? " pink-head--small" : ""}`}>
      <span>{children}</span>
      {tag}
    </Tag>
  );
}

// Anything we estimate goes in a dashed box with an Estimate tag.
export function EstimateBox({
  title,
  id,
  tag = "Estimate",
  children,
}: {
  title: ReactNode;
  id?: string;
  tag?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="pink-estimate">
      <SectionHead id={id} small tag={<ProvTag kind="estimate">{tag}</ProvTag>}>{title}</SectionHead>
      {children}
    </div>
  );
}

// Halftone ranked bar. Bar length is the only encoding, the printed value
// sits beside it, and `label` is read to screen readers in place of the bar
// (say what the bar means, e.g. "62% of the way to a rise").
export function RankedBar({
  value,
  max,
  display,
  label,
  kind = "default",
}: {
  value: number;
  max: number;
  display: ReactNode;
  label: string;
  kind?: "default" | "official" | "estimate";
}) {
  const share = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const fill = { "--pink-fill": `${share}%` } as CSSProperties;
  return (
    <div className="pink-ranked">
      <span className={`pink-bar${kind === "default" ? "" : ` pink-bar--${kind}`}`} role="img" aria-label={label}>
        <i style={fill} />
      </span>
      <span className="pink-ranked__value">{display}</span>
    </div>
  );
}

// Missing data, written as words ("no xG"), never as 0.
export function Missing({ children }: { children: ReactNode }) {
  return <em className="pink-missing">{children}</em>;
}

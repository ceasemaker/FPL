// Design tokens for code that draws with JavaScript (SVG attributes, canvas).
// Mirrors the CSS custom properties in design-system.css; keep the two in step.
// Light theme: white cards on a soft grey page, graphite ink, lime only as a
// fill behind dark text. Marks and text that must read on white use `accent`.

export const colour = {
  ink: "#111214",
  surface: "#ffffff",
  raised: "#eef0f3",
  text: "#111214",
  textDim: "#50545c",
  textMuted: "#6e727a",
  white: "#ffffff",
  lime: "#a5ff01",
  /* Green that reads on white: chart lines, highlighted bars, green text. */
  accent: "#4f8a00",
  /* Graphite bars; a highlighted bar turns lime. */
  bar: "#3a3d44",
  /* Pale green track for a rise. */
  limeDeep: "#bcd98f",
  negative: "#d1293f",
  /* Red text on white panels, and its pale track. */
  negativeSoft: "#b8233a",
  negativeDeep: "#f1bcc4",
  warn: "#b7791f",
  yellowCard: "#f2c218",
  /* Neutral marks: "before" dots, unhighlighted points. */
  mark: "#9a9da4",
  grid: "rgba(16,17,20,0.08)",
} as const;

/* Categorical series, Apple's light-mode system colours after our green. */
export const series = [colour.accent, "#0071e3", "#c98f00", "#e0284f", "#9b4fd6", "#e07800"] as const;

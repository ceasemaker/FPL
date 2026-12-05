// Design tokens for code that draws with JavaScript (SVG attributes, canvas).
// Mirrors the CSS custom properties in design-system.css; keep the two in step.
//
// With The Pink preview on (src/edition.ts), the same names return Pink
// values instead, mirroring styles/pink/pink-tokens.css. The names keep their
// classic meaning: `ink` is the page ground (now the pink paper), `text` is
// the ink, and every accent or status colour becomes the one black ink.

import { isPink } from "../edition";

const classic = {
  ink: "#101011",
  surface: "#1b1b1d",
  raised: "#262628",
  text: "#f5f5f7",
  textDim: "#a1a1a6",
  textMuted: "#86868b",
  white: "#ffffff",
  lime: "#a5ff01",
  /* A dark lime for bars and lines that sit behind a lime highlight. */
  limeDeep: "#5f7a2e",
  negative: "#ff4c5e",
  /* Coral text on dark panels, and its dark track. */
  negativeSoft: "#ff7a87",
  negativeDeep: "#7a3b3b",
  warn: "#e2b75b",
  yellowCard: "#f5d64c",
  /* Neutral marks: "before" dots, unhighlighted points. */
  mark: "#6b6b6b",
};

// The Pink: one ink on three papers (Design.md, Colors). Only these values.
const pinkInk = {
  pink: "#f2d3c7",
  pinkDeep: "#e9c0b1",
  pinkPale: "#f7e2d9",
  ink: "#1a1414",
  inkSoft: "#4a3530",
  inkMuted: "#6b4f48",
};

const pink: typeof classic = {
  ink: pinkInk.pink,
  surface: pinkInk.pinkPale,
  raised: pinkInk.pinkDeep,
  text: pinkInk.ink,
  textDim: pinkInk.inkSoft,
  textMuted: pinkInk.inkSoft,
  white: pinkInk.ink,
  lime: pinkInk.ink,
  limeDeep: pinkInk.inkSoft,
  negative: pinkInk.ink,
  negativeSoft: pinkInk.inkSoft,
  negativeDeep: pinkInk.pinkDeep,
  warn: pinkInk.inkSoft,
  /* Lighter than the red card's solid ink, so the two still differ. */
  yellowCard: pinkInk.inkMuted,
  mark: pinkInk.inkSoft,
};

export const colour = isPink ? pink : classic;

/* Categorical series, Apple's dark-mode system colours after our lime. In The
 * Pink there is one ink, so series step through ink weights; charts with more
 * than three series must also tell them apart by dash or label. */
export const series = isPink
  ? [pinkInk.ink, pinkInk.inkSoft, pinkInk.inkMuted, pinkInk.ink, pinkInk.inkSoft, pinkInk.inkMuted]
  : [classic.lime, "#64d2ff", "#ffd60a", "#ff6482", "#bf5af2", "#ff9f0a"];

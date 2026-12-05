import { parseFormula, type FormulaNode } from "../../utils/formula.ts";

// Plain-word labels for Chart Lab formulas. Chart titles, axis titles and
// subtitles use these; the raw formula only shows where someone edits it.

// Short nouns for each stat key, written to sit inside a sentence.
const NOUNS: Record<string, string> = {
  pts: "points",
  mins: "minutes",
  starts: "starts",
  g: "goals",
  a: "assists",
  xg: "expected goals",
  xa: "expected assists",
  xgi: "expected goal involvements",
  cs: "clean sheets",
  gc: "goals conceded",
  xgc: "expected goals conceded",
  saves: "saves",
  bonus: "bonus points",
  bps: "bonus system score",
  inf: "influence",
  cre: "creativity",
  thr: "threat",
  ict: "ICT index",
  yc: "yellow cards",
  rc: "red cards",
  xcs: "expected clean sheets",
  price: "price (£m)",
  own: "ownership (%)",
  usage: "usage rate",
  touches: "touches",
  btouch: "touches in the box",
  shots: "shots",
  created: "chances created",
  lost: "possession lost",
  drib: "dribbles completed",
  layoff: "lay-offs",
  aerial: "aerial duels won",
  fouled: "fouls won",
  clutch: "league points won by his goals",
  clutchnp: "league points won by his non-penalty goals",
  decisive: "goals that changed the result",
};

// Whole formulas with a better phrase than the word-by-word reading.
// Keys are the formula with spaces removed.
const PHRASES: Record<string, string> = {
  "per90(xg+xa)": "expected goals + assists per 90",
  "per90(xa+xg)": "expected goals + assists per 90",
  "per90(xgi)": "expected goals + assists per 90",
  "xg+xa": "expected goals + assists",
  "pts/price": "points per £m",
  "g-xg": "goals minus expected goals",
  "cs-xcs": "clean sheets minus expected clean sheets",
};

const normalise = (formula: string) => formula.replace(/\s+/g, "").toLowerCase();

function nounFor(name: string, metricLabels: Record<string, string>): string {
  if (NOUNS[name]) return NOUNS[name];
  const label = metricLabels[name];
  // Fall back to the server's label without its bracketed notes.
  return label ? label.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase() : name;
}

function describe(node: FormulaNode, labels: Record<string, string>, nested = false): string {
  switch (node.kind) {
    case "num":
      return String(node.value);
    case "var":
      return nounFor(node.name, labels);
    case "neg":
      return `minus ${describe(node.arg, labels, true)}`;
    case "call": {
      const [first, second] = node.args;
      const inner = describe(first, labels, true);
      switch (node.name) {
        case "per90": return `${inner} per 90`;
        case "sqrt": return `square root of ${inner}`;
        case "log": return `log of ${inner}`;
        case "abs": return `${inner}, ignoring sign`;
        case "min": return second ? `lower of ${inner} and ${describe(second, labels, true)}` : inner;
        case "max": return second ? `higher of ${inner} and ${describe(second, labels, true)}` : inner;
        default: return inner;
      }
    }
    case "bin": {
      const left = describe(node.left, labels, true), right = describe(node.right, labels, true);
      const text = node.op === "+" ? `${left} plus ${right}`
        : node.op === "-" ? `${left} minus ${right}`
        : node.op === "*" ? `${left} × ${right}`
        : node.op === "/" ? `${left} per ${right}`
        : `${left} to the power ${right}`;
      // A compound inside another compound reads ambiguously; brackets keep it honest.
      return nested && (node.op === "+" || node.op === "-") ? `(${text})` : text;
    }
  }
}

/**
 * A formula in words, lower case so it fits in a sentence:
 * "per90(xg)" -> "expected goals per 90". Falls back to the formula itself
 * when it does not parse (the editor shows the error).
 */
export function describeFormula(formula: string, metricLabels: Record<string, string> = {}): string {
  const phrase = PHRASES[normalise(formula)];
  if (phrase) return phrase;
  try {
    const known = new Set([...Object.keys(NOUNS), ...Object.keys(metricLabels)]);
    return describe(parseFormula(formula, known), metricLabels);
  } catch {
    return formula;
  }
}

/** The same, starting with a capital letter, for titles and axis labels. */
export function formulaTitle(formula: string, metricLabels: Record<string, string> = {}): string {
  const text = describeFormula(formula, metricLabels);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const sameFormula = (a: string, b: string) => normalise(a) === normalise(b);

export const POSITION_WORDS: Record<string, string> = {
  ALL: "all positions", GKP: "goalkeepers", DEF: "defenders", MID: "midfielders", FWD: "forwards",
};

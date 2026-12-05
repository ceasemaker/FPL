// Design audit: counts how far the stylesheets stray from the design system.
// Run from frontend/: `node scripts/design-audit.mjs` (add --list to see values).
// Targets come from REDESIGN_PLAN.md section 1.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../src/", import.meta.url).pathname;
// Token files: the only places a raw colour value may live.
const TOKEN_FILES = ["styles/design-system.css", "styles/tokens.ts"];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

// The Pink preview (Design.md) has its own rules, checked in the Pink section
// below; its files are left out of the classic measures so those still
// describe the classic look alone.
const isPinkFile = (f) => /\/(styles|components)\/pink\//.test(f);
const allFiles = walk(root).filter((f) => /\.(css|tsx?)$/.test(f) && !/\.test\.ts$/.test(f));
const files = allFiles.filter((f) => !isPinkFile(f));
const css = files.filter((f) => f.endsWith(".css"));
const read = (f) => readFileSync(f, "utf8");

const distinct = (list, re) => {
  const seen = new Map();
  for (const f of list) for (const m of read(f).matchAll(re)) {
    const v = m[1].trim().replace(/\s+/g, " ");
    seen.set(v, (seen.get(v) ?? 0) + 1);
  }
  return seen;
};

// Radii: count the lengths in use. Circles (50%), 0 and inherit are shapes,
// not radii; a calc() built on a token counts as that token.
const radii = () => {
  const seen = new Map();
  for (const f of css) for (const m of read(f).matchAll(/border(?:-[a-z]+)*-radius:\s*([^;}]+)/g)) {
    const value = m[1].replace("!important", "").trim();
    const parts = value.startsWith("calc(") ? (value.match(/var\(--[\w-]+\)/g) ?? [value]) : value.split(/\s+/);
    for (const part of parts) {
      if (["0", "50%", "inherit"].includes(part)) continue;
      seen.set(part, (seen.get(part) ?? 0) + 1);
    }
  }
  return seen;
};

// Breakpoints: count widths, treating a min-width one pixel past a max-width
// as the same breakpoint (1068 and 1069).
const breakpoints = () => {
  const seen = new Map();
  for (const f of css) for (const m of read(f).matchAll(/\((max|min)-width:\s*(\d+)px\)/g)) {
    const px = Number(m[2]) - (m[1] === "min" ? 1 : 0);
    seen.set(`${px}px`, (seen.get(`${px}px`) ?? 0) + 1);
  }
  return seen;
};

const rows = [
  ["Font sizes", distinct(css, /font-size:\s*([^;}]+)/g), 7],
  ["Font weights", distinct(css, /font-weight:\s*([^;}]+)/g), 3],
  ["Letter-spacing values", distinct(css, /letter-spacing:\s*([^;}]+)/g), 3],
  ["Corner radii", radii(), 4],
  ["Breakpoints", breakpoints(), 2],
  ["Raw hex colours (outside tokens)", distinct(files.filter((f) => !TOKEN_FILES.some((t) => f.endsWith(t))), /(#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b)/g), 0],
];

// Token integrity: every --aero-*/--fs-* used is defined, and none is defined as itself.
const tokenProblems = () => {
  const all = allFiles.map(read).join("\n");
  const defined = new Set([...all.matchAll(/(--(?:aero|fs)-[\w-]+)\s*:/g)].map((m) => m[1]));
  const used = new Set([...all.matchAll(/var\((--(?:aero|fs)-[\w-]+)/g)].map((m) => m[1]));
  const selfRef = [...all.matchAll(/(--[\w-]+)\s*:\s*var\((--[\w-]+)\)/g)].filter((m) => m[1] === m[2]).map((m) => m[1]);
  return [...selfRef.map((t) => `${t} (defined as itself)`), ...[...used].filter((t) => !defined.has(t)).map((t) => `${t} (undefined)`)];
};

const count = (list, re) => list.reduce((n, f) => n + (read(f).match(re)?.length ?? 0), 0);
const singles = [
  ["All-caps labels", count(css, /text-transform:\s*uppercase/g), 0],
  ["Inline style={{}} in TSX", count(files.filter((f) => f.endsWith(".tsx")), /style=\{\{/g), null],
];

const list = process.argv.includes("--list");
const pad = (s, n) => String(s).padEnd(n);
console.log(`${pad("Measure", 36)}${pad("Now", 8)}Target`);
for (const [name, map, target] of rows) {
  console.log(`${pad(name, 36)}${pad(map.size, 8)}${target}`);
  if (list) console.log("   ", [...map].sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v} (${n})`).join(", "));
}
for (const [name, n, target] of singles) console.log(`${pad(name, 36)}${pad(n, 8)}${target ?? "-"}`);
const problems = tokenProblems();
console.log(`${pad("Broken tokens", 36)}${pad(problems.length, 8)}0`);
if (problems.length) {
  console.log("   ", problems.join(", "));
  process.exitCode = 1;
}

// ---- The Pink: one ink on three papers, square corners, flat paper.
// Checks every stylesheet under styles/pink/ and components/pink/, plus the
// Pink palette in styles/tokens.ts.
const PINK_VALUES = ["#f2d3c7", "#e9c0b1", "#f7e2d9", "#1a1414", "#4a3530", "#6b4f48", "rgba(26, 20, 20, 0.28)"];
const PINK_TOKEN_FILE = "styles/pink/pink-tokens.css";
const NAMED = /\b(white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|gold|lime|navy|teal|cyan|magenta)\b/;
const pinkCss = allFiles.filter((f) => isPinkFile(f) && f.endsWith(".css"));
const pinkProblems = [];
const where = (f, text, index) => `${f.slice(root.length)}:${text.slice(0, index).split("\n").length}`;

for (const f of pinkCss) {
  const text = read(f).replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  // Colours: raw values only as the ink and paper token definitions.
  for (const m of text.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([^)]*\)/g)) {
    const line = text.slice(text.lastIndexOf("\n", m.index) + 1, text.indexOf("\n", m.index));
    const ok = f.endsWith(PINK_TOKEN_FILE) && PINK_VALUES.includes(m[0].toLowerCase()) && /^\s*--(pink|ink|rule|hair)[\w-]*\s*:/.test(line);
    if (!ok) pinkProblems.push(`${where(f, text, m.index)} colour ${m[0]} (use the ink and paper tokens)`);
  }
  for (const m of text.matchAll(/(?:^|[;{\s])((?:color|background(?:-color)?|border(?:-[a-z]+)*|outline(?:-color)?|fill|stroke|caret-color|text-decoration(?:-color)?)\s*:\s*([^;}]+))/g)) {
    const value = m[2].replace(/var\([^)]*\)/g, "");
    if (NAMED.test(value)) pinkProblems.push(`${where(f, text, m.index)} named colour in "${m[1].trim()}"`);
  }
  // Radius: only 0 and 50% (the player dot).
  for (const m of text.matchAll(/border(?:-[a-z]+)*-radius\s*:\s*([^;}]+)/g)) {
    const value = m[1].replace("!important", "").trim();
    if (!["0", "50%"].includes(value)) pinkProblems.push(`${where(f, text, m.index)} radius ${value} (only 0 or 50%)`);
  }
  // Shadows: none at all.
  for (const m of text.matchAll(/(box-shadow|text-shadow)\s*:\s*([^;}]+)/g)) {
    if (m[2].replace("!important", "").trim() !== "none") pinkProblems.push(`${where(f, text, m.index)} ${m[1]} ${m[2].trim()} (newsprint is flat)`);
  }
  for (const m of text.matchAll(/drop-shadow\(/g)) pinkProblems.push(`${where(f, text, m.index)} drop-shadow (newsprint is flat)`);
}

// tokens.ts: the Pink palette holds only the ink and paper values.
const tokensTs = read(join(root, "styles/tokens.ts"));
const pinkPalette = tokensTs.match(/const pinkInk = \{([\s\S]*?)\};/);
if (!pinkPalette) pinkProblems.push("styles/tokens.ts: pinkInk palette not found");
else for (const m of pinkPalette[1].matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
  if (!PINK_VALUES.includes(m[0].toLowerCase())) pinkProblems.push(`styles/tokens.ts pinkInk ${m[0]} (not an ink or paper token)`);
}

console.log("");
console.log(`The Pink (${pinkCss.length} stylesheets)`);
console.log(`${pad("Colours outside ink and paper", 36)}${pad(pinkProblems.filter((p) => /colour|pinkInk/.test(p)).length, 8)}0`);
console.log(`${pad("Radii other than 0 and 50%", 36)}${pad(pinkProblems.filter((p) => /radius/.test(p)).length, 8)}0`);
console.log(`${pad("Shadows", 36)}${pad(pinkProblems.filter((p) => /shadow/.test(p)).length, 8)}0`);
if (pinkProblems.length) {
  for (const p of pinkProblems) console.log("   ", p);
  process.exitCode = 1;
}

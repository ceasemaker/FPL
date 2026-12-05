// The Players list (default view) and the Cards view: one search, one set of
// filters, one sort. A ruled table on desktop, compact rows with a sort
// control on phones, photo cards in the Cards view. Every row and card is a
// real link to the player's page.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { Player } from "../../../hooks/usePlayers";
import { usePriceChanges } from "../../../hooks/usePriceChanges";
import { availability, AVAILABILITY_FILTERS, matchesAvailability, SET_PIECE_LABEL, splitNews, type AvailabilityFilter } from "../../availability";
import { likelyProgress } from "../../priceChange/priceModel";
import { filterPlayers, nextSort, positionLabel, sortPlayers, type SortConfig, type SortField } from "../../players/playersModel";
import { WatchStar } from "../../WatchStar";
import { Missing, ProvTag } from "../Pink";
import { DifficultyKey, FixtureRun, money, PHONE, PriceMove, Segmented, SortHead, useMediaQuery, useNextFixtures } from "./parts";

const PAGE = 50;

// Column heads (and the phone sort menu). Names, clubs, positions and fixtures
// start A to Z / easiest first; numbers start high to low.
const COLUMNS: { field: SortField; label: string; first: "asc" | "desc"; menu: string }[] = [
  { field: "web_name", label: "Player", first: "asc", menu: "Name" },
  { field: "team", label: "Club", first: "asc", menu: "Club" },
  { field: "element_type", label: "Pos", first: "asc", menu: "Position" },
  { field: "now_cost", label: "Price", first: "desc", menu: "Price" },
  { field: "price_change", label: "Price change", first: "desc", menu: "Price change" },
  { field: "selected_by_percent", label: "Owned", first: "desc", menu: "Ownership" },
  { field: "form", label: "Form", first: "desc", menu: "Form" },
  { field: "total_points", label: "Pts", first: "desc", menu: "Points" },
  { field: "avg_fdr", label: "Next 3", first: "asc", menu: "Next three fixtures" },
];
const column = (field: SortField) => COLUMNS.find((c) => c.field === field)!;

const POSITIONS: [string, string][] = [["all", "All"], ["1", "GKP"], ["2", "DEF"], ["3", "MID"], ["4", "FWD"]];

// Typed numbers: "" or anything that isn't a number means no limit.
const num = (text: string): number | null => {
  const v = Number(text.replace(",", ".").replace(/[£m\s]/gi, ""));
  return text.trim() === "" || !Number.isFinite(v) ? null : v;
};

interface Loaded { data: { players: Player[] } | null; isLoading: boolean; error: string | null }

export function PlayerList({ layout, players }: { layout: "list" | "cards"; players: Loaded }) {
  const [params, setParams] = useSearchParams();
  const phone = useMediaQuery(PHONE);
  const prices = usePriceChanges();
  const next = useNextFixtures();

  // Search and availability live in the address: the masthead search and
  // Home's flagged-players link land here with them set.
  const search = params.get("search") ?? "";
  const statusParam = params.get("status") as AvailabilityFilter | null;
  const status: AvailabilityFilter = AVAILABILITY_FILTERS.some(([k]) => k === statusParam) ? statusParam! : "all";
  const setParam = (key: string, value: string | null) => {
    const nextParams = new URLSearchParams(params);
    if (value) nextParams.set(key, value); else nextParams.delete(key);
    setParams(nextParams, { replace: true });
  };

  const [position, setPosition] = useState("all");
  const [team, setTeam] = useState("all");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxFdr, setMaxFdr] = useState("");
  const [chosenSort, setChosenSort] = useState<SortConfig | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const injuryView = !["all", "fit"].includes(status);
  // Looking at injuries: the ones that hit the most managers first, as on the classic page.
  const sort: SortConfig = chosenSort ?? (injuryView ? { field: "selected_by_percent", direction: "desc" } : { field: "total_points", direction: "desc" });
  const onSort = (field: SortField) => setChosenSort(nextSort(sort, field, column(field).first));

  const all = players.data?.players ?? [];
  const teams = useMemo(() => Array.from(new Set(all.map((p) => p.team).filter((t): t is string => Boolean(t)))).sort(), [all]);
  const limits = { minPrice: num(minPrice), maxPrice: num(maxPrice), maxFdr: num(maxFdr) };
  const priceProgress = (id: number) => likelyProgress(prices?.byId.get(id));

  const rows = useMemo(() => {
    const list = filterPlayers(all, { team, position, search, ...limits }, (p) => matchesAvailability(status, p.status, p.chance));
    return sortPlayers(list, sort, priceProgress);
  }, [all, team, position, search, limits.minPrice, limits.maxPrice, limits.maxFdr, status, sort.field, sort.direction, prices]);

  // A new search or filter starts from the top of the list again.
  useEffect(() => { setLimit(PAGE); }, [team, position, search, minPrice, maxPrice, maxFdr, status, sort.field, sort.direction]);

  const active = [position !== "all", team !== "all", limits.minPrice !== null, limits.maxPrice !== null, limits.maxFdr !== null, status !== "all"].filter(Boolean).length;
  const clear = () => { setPosition("all"); setTeam("all"); setMinPrice(""); setMaxPrice(""); setMaxFdr(""); setParam("status", null); };
  const shown = rows.slice(0, limit);
  const sortWords = `${column(sort.field).menu}, ${sort.direction === "desc" ? "high to low" : "low to high"}`;

  const filters = (
    <Filters
      position={position} setPosition={setPosition} team={team} setTeam={setTeam} teams={teams}
      minPrice={minPrice} setMinPrice={setMinPrice} maxPrice={maxPrice} setMaxPrice={setMaxPrice}
      maxFdr={maxFdr} setMaxFdr={setMaxFdr} status={status} setStatus={(s) => setParam("status", s === "all" ? null : s)}
      priceClash={limits.minPrice !== null && limits.maxPrice !== null && limits.minPrice > limits.maxPrice}
    />
  );

  return (
    <section className="ppl-list" aria-labelledby="ppl-list-h">
      <h2 id="ppl-list-h" className="sr-only">{layout === "cards" ? "Player cards" : "Player list"}</h2>
      <div className="ppl-toolbar">
        <label className="ppl-search">
          <span>Search</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setParam("search", e.target.value || null)}
            placeholder="Name or club"
            autoComplete="off"
          />
        </label>
        <button
          type="button"
          className="ppl-filters-btn"
          aria-expanded={filtersOpen}
          aria-controls="ppl-filters"
          onClick={() => setFiltersOpen((o) => !o)}
        >
          Filters{active > 0 ? ` (${active})` : ""}
        </button>
        {(phone || layout === "cards") && <SortMenu sort={sort} setSort={setChosenSort} />}
      </div>

      {phone ? (
        <FilterSheet open={filtersOpen} onClose={() => setFiltersOpen(false)} onClear={clear} count={rows.length}>{filters}</FilterSheet>
      ) : (
        filtersOpen && (
          <div id="ppl-filters" className="ppl-filters" role="group" aria-label="Filters">
            {filters}
            <button type="button" className="ppl-link-btn" onClick={clear} disabled={active === 0}>Clear filters</button>
          </div>
        )
      )}

      {players.error ? (
        <p className="ppl-empty" role="alert">The players couldn't be loaded. Try again in a minute.</p>
      ) : players.isLoading && !players.data ? (
        <p className="ppl-empty">Loading players…</p>
      ) : (
        <>
          <p className="ppl-count" aria-live="polite">
            {rows.length === all.length ? `${rows.length} players` : `${rows.length} of ${all.length} players`}
            {injuryView && !chosenSort ? ", most owned first" : ""}.
          </p>
          {rows.length === 0 ? (
            <p className="ppl-empty">
              No players match.{" "}
              {(active > 0 || search) && <button type="button" className="ppl-link-btn" onClick={() => { clear(); setParam("search", null); }}>Clear search and filters</button>}
            </p>
          ) : layout === "cards" ? (
            <Cards players={shown} prices={prices} next={next} />
          ) : phone ? (
            <Rows players={shown} prices={prices} next={next} />
          ) : (
            <Table players={shown} prices={prices} next={next} sort={sort} onSort={onSort} sortWords={sortWords} />
          )}
          {rows.length > limit && (
            <button type="button" className="ppl-more" onClick={() => setLimit((n) => n + PAGE)}>
              Show {Math.min(PAGE, rows.length - limit)} more of {rows.length - limit}
            </button>
          )}
          <DifficultyKey />
          <p className="pink-note">
            Prices, points, form, ownership and difficulty are official FPL figures. Price change is FPL's own estimate of how close
            each player is to a rise or fall at the next change, shown only where FPL rates one likely. Capitals in the fixtures are
            home games, lower case away.
          </p>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- filters

function Filters(props: {
  position: string; setPosition: (v: string) => void;
  team: string; setTeam: (v: string) => void; teams: string[];
  minPrice: string; setMinPrice: (v: string) => void;
  maxPrice: string; setMaxPrice: (v: string) => void;
  maxFdr: string; setMaxFdr: (v: string) => void;
  status: AvailabilityFilter; setStatus: (v: AvailabilityFilter) => void;
  priceClash: boolean;
}) {
  return (
    <div className="ppl-filter-grid">
      <div className="ppl-field ppl-field--wide">
        <span className="ppl-field__label" id="ppl-pos-l">Position</span>
        <Segmented label="Position" value={props.position} options={POSITIONS} onChange={props.setPosition} />
      </div>
      <label className="ppl-field">
        <span className="ppl-field__label">Club</span>
        <select value={props.team} onChange={(e) => props.setTeam(e.target.value)}>
          <option value="all">All clubs</option>
          {props.teams.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <fieldset className="ppl-field ppl-field--price">
        <legend className="ppl-field__label">Price, £m</legend>
        <label><span className="sr-only">Lowest price in £m</span>
          <input type="number" inputMode="decimal" min="3.5" max="16" step="0.1" placeholder="From" value={props.minPrice} onChange={(e) => props.setMinPrice(e.target.value)} />
        </label>
        <span aria-hidden="true">to</span>
        <label><span className="sr-only">Highest price in £m</span>
          <input type="number" inputMode="decimal" min="3.5" max="16" step="0.1" placeholder="Any" value={props.maxPrice} onChange={(e) => props.setMaxPrice(e.target.value)} />
        </label>
        {props.priceClash && <p className="ppl-field__warn" role="status">The lowest price is above the highest, so nobody fits.</p>}
      </fieldset>
      <label className="ppl-field">
        <span className="ppl-field__label">Fixture difficulty, next 3, up to</span>
        <input type="number" inputMode="decimal" min="1" max="5" step="0.1" placeholder="Any (1 to 5)" value={props.maxFdr} onChange={(e) => props.setMaxFdr(e.target.value)} />
      </label>
      <label className="ppl-field">
        <span className="ppl-field__label">Availability</span>
        <select value={props.status} onChange={(e) => props.setStatus(e.target.value as AvailabilityFilter)}>
          {AVAILABILITY_FILTERS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </label>
    </div>
  );
}

// On phones the filters open as a sheet from the foot of the screen: a modal
// <dialog>, so focus stays inside and Escape closes it.
function FilterSheet({ open, onClose, onClear, count, children }: { open: boolean; onClose: () => void; onClear: () => void; count: number; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} id="ppl-filters" className="ppl-sheet" aria-labelledby="ppl-sheet-h" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="ppl-sheet__body">
        <div className="ppl-sheet__head">
          <h2 id="ppl-sheet-h" className="pink-head pink-head--small"><span>Filters</span></h2>
        </div>
        {children}
        <div className="ppl-sheet__foot">
          <button type="button" className="ppl-link-btn" onClick={onClear}>Clear filters</button>
          <button type="button" className="pink-btn" onClick={onClose}>Show {count} player{count === 1 ? "" : "s"}</button>
        </div>
      </div>
    </dialog>
  );
}

function SortMenu({ sort, setSort }: { sort: SortConfig; setSort: (s: SortConfig) => void }) {
  return (
    <div className="ppl-sortmenu">
      <label>
        <span>Sort by</span>
        <select value={sort.field} onChange={(e) => { const field = e.target.value as SortField; setSort({ field, direction: column(field).first }); }}>
          {COLUMNS.map((c) => <option key={c.field} value={c.field}>{c.menu}</option>)}
        </select>
      </label>
      <button type="button" className="ppl-sortmenu__dir" onClick={() => setSort({ ...sort, direction: sort.direction === "desc" ? "asc" : "desc" })}>
        {sort.direction === "desc" ? "High to low" : "Low to high"}
        <span className="sr-only">: change the order</span>
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- pieces

type Prices = ReturnType<typeof usePriceChanges>;
type Next = ReturnType<typeof useNextFixtures>;

// FPL's flag in words, then what's wrong and when he's back.
function Status({ player }: { player: Player }) {
  const flag = availability(player.status, player.chance);
  const { injury, detail } = splitNews(player.news);
  const pieces = player.set_pieces ?? [];
  if (!flag && !pieces.length) return null;
  return (
    <span className="ppl-status">
      {flag && <span className={`ppl-flag ppl-flag--${flag.tone}`}>{flag.text}</span>}
      {flag && (injury || detail) && <span className="ppl-news">{[injury, detail].filter(Boolean).join(" · ")}</span>}
      {pieces.length > 0 && <span className="ppl-pieces" title={`Takes most of ${player.team ?? "his club"}'s set pieces of these kinds this season`}>{pieces.map((k) => SET_PIECE_LABEL[k] ?? k).join(" · ")}</span>}
    </span>
  );
}

const owned = (p: Player) => (p.selected_by_percent != null ? `${p.selected_by_percent.toFixed(1)}%` : null);
const form = (p: Player) => (p.form != null ? p.form.toFixed(1) : null);

function Table({ players, prices, next, sort, onSort, sortWords }: {
  players: Player[]; prices: Prices; next: Next; sort: SortConfig; onSort: (f: SortField) => void; sortWords: string;
}) {
  const head = (field: SortField, className?: string, extra?: ReactNode) => (
    <SortHead key={field} label={column(field).label} active={sort.field === field} dir={sort.direction} onSort={() => onSort(field)} className={className}>{extra}</SortHead>
  );
  return (
    <div className="pink-scroll-x">
      <table className="pink-table ppl-table">
        <caption className="sr-only">Players, sorted by {sortWords}. Column heads sort the table.</caption>
        <thead>
          <tr>
            {head("web_name", "ppl-col-name")}
            {head("team", "ppl-col-text")}
            {head("element_type", "ppl-col-text")}
            {head("now_cost")}
            {head("price_change", "ppl-col-move", <ProvTag kind="estimate">FPL estimate</ProvTag>)}
            {head("selected_by_percent")}
            {head("form")}
            {head("total_points")}
            {head("avg_fdr", "ppl-col-fx")}
          </tr>
        </thead>
        <tbody>
          {players.map((p) => (
            <tr key={p.id}>
              <th scope="row" className="ppl-col-name">
                <span className="ppl-namecell">
                  <Link to={`/players/${p.id}`} className="ppl-name">{p.web_name}</Link>
                  <WatchStar id={p.id} name={p.web_name} size={18} />
                </span>
                <Status player={p} />
              </th>
              <td className="ppl-col-text">{p.team ?? <Missing>no club</Missing>}</td>
              <td className="ppl-col-text">{positionLabel(p.element_type)}</td>
              <td>{money(p.now_cost)}</td>
              <td className="ppl-col-move"><PriceMove change={prices?.byId.get(p.id)} loaded={prices !== null} /></td>
              <td>{owned(p) ?? <Missing>not known</Missing>}</td>
              <td>{form(p) ?? <Missing>no form</Missing>}</td>
              <td className="ppl-pts">{p.total_points}</td>
              <td className="ppl-col-fx"><FixtureRun teamId={p.team_id} next={next.data} failed={next.failed} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Phones: one compact row per player. The whole row opens his page.
function Rows({ players, prices, next }: { players: Player[]; prices: Prices; next: Next }) {
  return (
    <ol className="ppl-rows">
      {players.map((p) => (
        <li key={p.id} className="ppl-row">
          <p className="ppl-row__top">
            <Link to={`/players/${p.id}`} className="ppl-name ppl-stretch">{p.web_name}</Link>
            <span className="ppl-row__price">{money(p.now_cost)}</span>
          </p>
          <p className="ppl-row__meta">
            {p.team ?? "no club"} · {positionLabel(p.element_type)} · {p.total_points} pts · form {form(p) ?? "none"} · {owned(p) ?? "ownership not known"} owned
          </p>
          <Status player={p} />
          <div className="ppl-row__foot">
            <FixtureRun teamId={p.team_id} next={next.data} failed={next.failed} />
            <PriceMove change={prices?.byId.get(p.id)} loaded={prices !== null} />
          </div>
          <span className="ppl-row__star"><WatchStar id={p.id} name={p.web_name} size={18} /></span>
        </li>
      ))}
    </ol>
  );
}

const shirt = (p: Player) => `https://fantasy.premierleague.com/dist/img/shirts/standard/shirt_${p.team_code}-220.webp`;

function Cards({ players, prices, next }: { players: Player[]; prices: Prices; next: Next }) {
  return (
    <ul className="ppl-cards">
      {players.map((p) => (
        <li key={p.id}>
          <article className="ppl-card">
            <div className="pink-photo ppl-card__photo">
              <img
                src={p.image_url || shirt(p)}
                alt=""
                loading="lazy"
                onError={(e) => { const img = e.currentTarget; if (img.src !== shirt(p)) { img.onerror = null; img.src = shirt(p); } }}
              />
            </div>
            <h3 className="ppl-card__name"><Link to={`/players/${p.id}`} className="ppl-stretch">{p.web_name}</Link></h3>
            <p className="ppl-card__meta">{p.team ?? "no club"} · {positionLabel(p.element_type)} · {money(p.now_cost)}</p>
            <Status player={p} />
            <dl className="ppl-card__facts">
              <div><dt>Points</dt><dd>{p.total_points}</dd></div>
              <div><dt>Form</dt><dd>{form(p) ?? <Missing>none</Missing>}</dd></div>
              <div><dt>Owned</dt><dd>{owned(p) ?? <Missing>not known</Missing>}</dd></div>
            </dl>
            <p className="ppl-card__label">Next 3</p>
            <FixtureRun teamId={p.team_id} next={next.data} failed={next.failed} />
            <p className="ppl-card__label">Price change <ProvTag kind="estimate">FPL estimate</ProvTag></p>
            <PriceMove change={prices?.byId.get(p.id)} loaded={prices !== null} />
            <span className="ppl-card__star"><WatchStar id={p.id} name={p.web_name} size={18} /></span>
          </article>
        </li>
      ))}
    </ul>
  );
}

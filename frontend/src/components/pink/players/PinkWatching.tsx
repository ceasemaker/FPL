// Watching view (?view=watching): the classic /watchlist in The Pink. Same
// list (useWatchlist), same data (useWatchlistData), same order and fixture
// bands (watchlistModel), same sync code (useWatchlistSync).
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { direction, usePriceChanges } from "../../../hooks/usePriceChanges";
import { useWatchlist } from "../../../hooks/useWatchlist";
import { useWatchlistData, useWatchlistSync } from "../../watchlist/useWatchlistData";
import { addCandidates, band, cellNote, money, next3, watchRows, type WatchCell, type WatchPlayer, type WatchSort } from "../../watchlist/watchlistModel";
import { WatchStar } from "../../WatchStar";
import { Missing, ProvTag, SectionHead } from "../Pink";
import { PHONE, PriceMove, Segmented, useMediaQuery } from "./parts";

const POSITIONS: [string, string][] = [["all", "Everyone"], ["GKP", "GKP"], ["DEF", "DEF"], ["MID", "MID"], ["FWD", "FWD"]];
const SORTS: [WatchSort, string][] = [["added", "As added"], ["projected", "Projected, next 3"], ["move", "Closest to a price rise"], ["form", "Form"], ["price", "Price"]];

function Cells({ cells, pos, gw }: { cells: WatchCell[]; pos: string; gw: number }) {
  if (!cells.length) return <span className="ppl-fx ppl-fx--blank"><Missing>blank</Missing><span className="sr-only">: no game in gameweek {gw}</span></span>;
  return (
    <span className="ppl-fx">
      {cells.map((c, i) => (
        <span key={i} className="ppl-fx__one">
          <span className="ppl-fx__opp" aria-hidden="true">{c.home ? c.opp : c.opp.toLowerCase()}</span>
          <span className="ppl-fdr ppl-fdr--band" data-band={band(c, pos) || ""} aria-hidden="true" />
          <span className="ppl-fx__d" aria-hidden="true">{cellNote(c, pos)}</span>
          <span className="sr-only">Gameweek {gw}: {c.opp} {c.home ? "at home" : "away"}, {cellNote(c, pos)}</span>
        </span>
      ))}
    </span>
  );
}

export function PinkWatching() {
  const { ids } = useWatchlist();
  const { data, error } = useWatchlistData(ids);
  const prices = usePriceChanges();
  const phone = useMediaQuery(PHONE);
  const [sort, setSort] = useState<WatchSort>("added");
  const [pos, setPos] = useState("all");
  const [q, setQ] = useState("");

  const gws = data?.gameweeks ?? [];
  const rows = useMemo(() => watchRows(data, ids, pos, sort, (id) => prices?.byId.get(id)?.progress ?? null), [data, ids, pos, sort, prices]);
  const rising = rows.filter((p) => direction(prices?.byId.get(p.id) ?? null) === "rise");
  const flagged = rows.filter((p) => p.status !== "a");
  const candidates = addCandidates(prices?.players ?? [], ids, q);

  const flag = (p: WatchPlayer) => p.status === "a" ? null
    : <span className={`ppl-flag ppl-flag--${p.status === "s" ? "ban" : p.status === "d" && (p.chance ?? 0) >= 75 ? "likely" : p.status === "d" ? "doubt" : "out"}`} title={p.news}>
        {p.chance != null && p.status === "d" ? `${p.chance}%` : p.status === "s" ? "Suspended" : "Out"}
      </span>;
  const projected = (p: WatchPlayer) => {
    const first = p.projected[String(gws[0])];
    return first != null ? <><b>{first.toFixed(1)}</b> <small className="ppl-hint">{next3(p, gws).toFixed(1)} in 3</small></> : <Missing>none</Missing>;
  };

  return (
    <div className="ppl-watch">
      <section aria-labelledby="ppl-w-h">
        <SectionHead id="ppl-w-h" small tag={ids.length ? <span className="ppl-head-count">{ids.length} player{ids.length === 1 ? "" : "s"}</span> : undefined}>Your watchlist</SectionHead>

        <div className="ppl-picker">
          <label className="ppl-search ppl-search--picker">
            <span>Add</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a name" autoComplete="off" />
          </label>
          {candidates.length > 0 && (
            <ul className="ppl-results ppl-results--stars" aria-label="Matching players">
              {candidates.map((p) => (
                <li key={p.id}>
                  <WatchStar id={p.id} name={p.name} size={18} />
                  <span><b>{p.name}</b> {p.team} · {p.position} · £{p.price.toFixed(1)}m</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {error && <p className="ppl-empty" role="alert">{error}</p>}
        {!data && !error && <p className="ppl-empty">Loading your watchlist…</p>}
        {data && ids.length === 0 && (
          <p className="ppl-empty">Nothing on your watchlist yet. Add a player above, or tap the star beside a player wherever you see one.</p>
        )}

        {data && ids.length > 0 && (
          <>
            {(rising.length > 0 || flagged.length > 0) && (
              <p className="ppl-summary">
                {rising.length > 0 && <>{rising.map((p) => p.name).join(", ")} {rising.length === 1 ? "is" : "are"} likely to rise in price soon, by FPL's estimate. </>}
                {flagged.length > 0 && <>{flagged.map((p) => p.name).join(", ")} {flagged.length === 1 ? "is" : "are"} flagged by FPL.</>}
              </p>
            )}
            <div className="ppl-toolbar ppl-toolbar--quiet">
              <Segmented label="Position" value={pos} options={POSITIONS} onChange={setPos} />
              <label className="ppl-sortmenu">
                <span>Order</span>
                <select value={sort} onChange={(e) => setSort(e.target.value as WatchSort)}>
                  {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
            </div>

            {rows.length === 0 ? <p className="ppl-empty">Nobody in this position on your list.</p> : phone ? (
              <ol className="ppl-rows">
                {rows.map((p) => (
                  <li key={p.id} className="ppl-row">
                    <p className="ppl-row__top">
                      <Link to={`/players/${p.id}`} className="ppl-name ppl-stretch">{p.name}</Link>
                      <span className="ppl-row__price">{money(p.price)}</span>
                    </p>
                    <p className="ppl-row__meta">{p.teamShort} · {p.position} · form {p.form.toFixed(1)} · {p.ownership.toFixed(1)}% owned {flag(p)}</p>
                    <p className="ppl-row__meta">Projected {projected(p)}</p>
                    <div className="ppl-row__foot">
                      <span className="ppl-fx-run">{gws.map((g) => <Cells key={g} gw={g} pos={p.position} cells={p.fixtures[String(g)] ?? []} />)}</span>
                      <PriceMove change={prices?.byId.get(p.id)} loaded={prices !== null} />
                    </div>
                    <span className="ppl-row__star"><WatchStar id={p.id} name={p.name} size={18} /></span>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="pink-scroll-x">
                <table className="pink-table ppl-table ppl-watch-table">
                  <thead>
                    <tr>
                      <th scope="col">Player</th>
                      <th scope="col">Price</th>
                      <th scope="col" className="ppl-col-move">Price change <ProvTag kind="estimate">FPL estimate</ProvTag></th>
                      <th scope="col">Form</th>
                      <th scope="col">Projected <ProvTag kind="estimate">Estimate</ProvTag></th>
                      <th scope="col" className="ppl-col-fx">Next {gws.length}</th>
                      <th scope="col">Starts</th>
                      <th scope="col">Owned</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => (
                      <tr key={p.id}>
                        <th scope="row" className="ppl-col-name">
                          <span className="ppl-namecell">
                            <Link to={`/players/${p.id}`} className="ppl-name">{p.name}</Link>
                            <WatchStar id={p.id} name={p.name} size={18} />
                          </span>
                          <span className="ppl-status"><span className="ppl-news">{p.teamShort} · {p.position}</span>{flag(p)}</span>
                        </th>
                        <td>{money(p.price)}</td>
                        <td className="ppl-col-move"><PriceMove change={prices?.byId.get(p.id)} loaded={prices !== null} /></td>
                        <td>{p.form.toFixed(1)}</td>
                        <td>{projected(p)}</td>
                        <td className="ppl-col-fx"><span className="ppl-fx-run">{gws.map((g) => <Cells key={g} gw={g} pos={p.position} cells={p.fixtures[String(g)] ?? []} />)}</span></td>
                        <td>{p.rotation?.clubGames ? `${p.rotation.starts}/${p.rotation.clubGames}` : <Missing>not known</Missing>}</td>
                        <td>{p.ownership.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="ppl-key" aria-hidden="true">
              <span>{data.fixtureModel ? "Fixture outlook" : "FPL difficulty"}</span>
              <span><i className="ppl-fdr ppl-fdr--band" data-band="1" />best</span>
              <span><i className="ppl-fdr ppl-fdr--band" data-band="3" /></span>
              <span><i className="ppl-fdr ppl-fdr--band" data-band="5" />worst</span>
            </p>
            <p className="pink-note">
              Fixtures: {data.fixtureModel
                ? "clean-sheet chance for goalkeepers and defenders, projected goals for midfielders and forwards, from our fixture model (an estimate)"
                : "FPL's difficulty rating"}. Capitals are home games. Projected is our forecast where we have the player, FPL's expected
              points otherwise. Starts: in the club's last games, every competition.
            </p>
          </>
        )}
      </section>

      <hr className="pink-band" />
      <Sync />
    </div>
  );
}

// Same code as the transfer planner's: one code carries plans and watchlist.
function Sync() {
  const { code, entry, setEntry, msg, busy, create, join, copy, stop } = useWatchlistSync();
  return (
    <section className="ppl-sync" aria-labelledby="ppl-sync-h">
      <SectionHead id="ppl-sync-h" small>On your other devices</SectionHead>
      {code ? (
        <>
          <p className="ppl-sync__text">Synced under <b className="ppl-code">{code}</b>. Enter the code on another device, here or in the transfer planner, to see the same list. Changes save as you make them.</p>
          <div className="ppl-sync__row">
            <button type="button" className="ppl-link-btn" onClick={copy}>Copy the code</button>
            <button type="button" className="ppl-link-btn" onClick={stop}>Stop syncing here</button>
          </div>
        </>
      ) : (
        <form onSubmit={join}>
          <p className="ppl-sync__text">Saved in this browser only. To keep the same list on your phone and laptop, create a sync code, or enter one you made here or in the transfer planner. No account needed; anyone with the code can see and change the list.</p>
          <div className="ppl-sync__row">
            <button type="button" className="pink-btn" onClick={create} disabled={busy}>Create a sync code</button>
            <span>or</span>
            <label className="ppl-search ppl-search--code">
              <span className="sr-only">Sync code</span>
              <input value={entry} onChange={(e) => setEntry(e.target.value)} placeholder="Enter a code" autoComplete="off" />
            </label>
            <button type="submit" className="ppl-link-btn" disabled={busy || entry.trim().length < 6}>Use code</button>
          </div>
        </form>
      )}
      {msg && <p className="pink-note" role="status">{msg}</p>}
    </section>
  );
}

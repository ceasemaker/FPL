// Defensive points view (?view=defensive): the classic /defcon in The Pink.
// Same data (useDefcon) and the same filter and order (defconModel).
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { defconRows, defconThreshold, hitRatePerMillion, type DefconPosition, type DefconRow, type DefconSort } from "../../defcon/defconModel";
import { useDefcon } from "../../defcon/useDefcon";
import { WatchStar } from "../../WatchStar";
import { ProvTag, RankedBar, SectionHead } from "../Pink";
import { money, PHONE, Segmented, useMediaQuery } from "./parts";

const POSITIONS: [DefconPosition, string][] = [["DEF", "Defenders"], ["MID", "Midfielders"], ["FWD", "Forwards"]];
const ACTIONS: Record<DefconPosition, string> = {
  DEF: "clearances, blocks, interceptions and tackles",
  MID: "clearances, blocks, interceptions, tackles and recoveries",
  FWD: "clearances, blocks, interceptions, tackles and recoveries",
};

// The last few matches: a filled square is a match with the points.
function Recent({ p }: { p: DefconRow }) {
  return (
    <span className="ppl-dc-recent" role="img" aria-label={`Points in ${p.recentHits} of the last ${p.recentMatches} matches`}>
      {p.recent.map((r) => <i key={r.gw} className={r.hits ? "hit" : ""} title={`GW${r.gw}: ${r.dc} actions${r.hits ? ", points" : ""}`} />)}
    </span>
  );
}

export function PinkDefensive() {
  const { data, error } = useDefcon();
  const phone = useMediaQuery(PHONE);
  const [pos, setPos] = useState<DefconPosition>("DEF");
  const [minMatches, setMinMatches] = useState(4);
  const [maxPriceText, setMaxPriceText] = useState("");
  const [sort, setSort] = useState<DefconSort>("hitRate");
  const parsed = Number(maxPriceText.replace(",", "."));
  const maxPrice = maxPriceText.trim() === "" || !Number.isFinite(parsed) ? null : parsed;

  const rows = useMemo(() => defconRows(data?.players ?? [], pos, minMatches, maxPrice, sort), [data, pos, minMatches, maxPrice, sort]);
  const top = rows[0];
  const threshold = defconThreshold(data, pos);
  const recentLabel = data ? `Last ${data.recentGameweeks} GWs` : "Recent";
  const SORTS: [DefconSort, string][] = [["hitRate", "Hit rate"], ["recent", recentLabel], ["perMatch", "Actions a match"], ["points", "DEFCON pts"], ["value", "Hit rate per £m"]];
  const head = (key: DefconSort, label: string) => (
    <th key={key} scope="col" aria-sort={sort === key ? "descending" : "none"} className={key === "hitRate" ? "ppl-col-move" : undefined}>
      <button type="button" className="ppl-sort" onClick={() => setSort(key)}>
        <span>{label}</span>
        <svg className="ppl-sort__mark" width="8" height="6" viewBox="0 0 8 6" aria-hidden="true" focusable="false"><path d="M4 6 8 0H0z" fill={sort === key ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1" /></svg>
      </button>
    </th>
  );

  return (
    <section className="ppl-dc" aria-labelledby="ppl-dc-h">
      <SectionHead id="ppl-dc-h" small tag={<ProvTag kind="official">From FPL's figures</ProvTag>}>Defensive contribution points</SectionHead>
      <p className="ppl-summary">
        A {pos === "DEF" ? "defender" : pos === "MID" ? "midfielder" : "forward"} gets 2 points for {threshold} or more {ACTIONS[pos]} in a match.
        {data?.available && top && <> {top.name} ({top.teamShort}) has reached the bar in {top.hits} of {top.matches} matches ({Math.round(top.hitRate * 100)}%), averaging {top.perMatch} actions a match{top.recentMatches ? `, and ${top.recentHits} of the last ${top.recentMatches}` : ""}. Through gameweek {data.gameweek}.</>}
      </p>

      <div className="ppl-toolbar ppl-toolbar--quiet">
        <Segmented<DefconPosition> label="Position" value={pos} options={POSITIONS} onChange={setPos} />
        <label className="ppl-sortmenu">
          <span>At least</span>
          <select value={minMatches} onChange={(e) => setMinMatches(Number(e.target.value))}>
            {[1, 3, 4, 6].map((n) => <option key={n} value={n}>{n} match{n === 1 ? "" : "es"}</option>)}
          </select>
        </label>
        <label className="ppl-sortmenu ppl-sortmenu--price">
          <span>Price up to, £m</span>
          <input type="number" inputMode="decimal" min="3.5" max="16" step="0.1" placeholder="Any" value={maxPriceText} onChange={(e) => setMaxPriceText(e.target.value)} />
        </label>
        {phone && (
          <label className="ppl-sortmenu">
            <span>Order by</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as DefconSort)}>
              {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
        )}
      </div>

      {error && <p className="ppl-empty" role="alert">Defensive points couldn't be loaded. Try again in a minute.</p>}
      {!data && !error && <p className="ppl-empty">Loading defensive points…</p>}
      {data && !data.available && <p className="ppl-empty">Defensive contributions are still being loaded for this season.</p>}
      {data && data.available && (rows.length === 0 ? <p className="ppl-empty">No players match.</p> : phone ? (
        <ol className="ppl-rows">
          {rows.map((p) => (
            <li key={p.id} className="ppl-row">
              <p className="ppl-row__top">
                <Link to={`/players/${p.id}`} className="ppl-name ppl-stretch">{p.name}</Link>
                <span className="ppl-row__price">{money(p.price)}</span>
              </p>
              <p className="ppl-row__meta">{p.teamShort} · {p.hits} of {p.matches} matches · {p.perMatch.toFixed(1)} actions a match · {p.points} pts</p>
              <div className="ppl-row__foot">
                <RankedBar value={p.hitRate * 100} max={100} display={`${Math.round(p.hitRate * 100)}%`} label={`Reached the bar in ${Math.round(p.hitRate * 100)}% of matches`} />
                <Recent p={p} />
              </div>
              <span className="ppl-row__star"><WatchStar id={p.id} name={p.name} size={18} /></span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="pink-scroll-x">
          <table className="pink-table ppl-table ppl-dc-table">
            <caption className="sr-only">{POSITIONS.find(([k]) => k === pos)![1]}, ordered by {SORTS.find(([k]) => k === sort)![1].toLowerCase()}. Column heads change the order.</caption>
            <thead>
              <tr>
                <th scope="col" className="ppl-col-name">Player</th>
                {SORTS.map(([k, l]) => head(k, l))}
                <th scope="col">Price</th>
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
                    <span className="ppl-status"><span className="ppl-news">{p.teamShort}</span></span>
                  </th>
                  <td className="ppl-col-move">
                    <RankedBar value={p.hitRate * 100} max={100} display={`${Math.round(p.hitRate * 100)}%`} label={`Reached the bar in ${Math.round(p.hitRate * 100)}% of matches`} />
                    <small className="ppl-hint">{p.hits} of {p.matches}</small>
                  </td>
                  <td><Recent p={p} /></td>
                  <td>{p.perMatch.toFixed(1)}</td>
                  <td>{p.points}</td>
                  <td>{hitRatePerMillion(p).toFixed(0)}</td>
                  <td>{money(p.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <p className="pink-note">
        From FPL's own defensive-contribution figures, match by match. A filled square is a match with the points. "Hit rate per £m"
        is the hit rate (%) divided by price, so the cheap reliable ones rank highest.
      </p>
    </section>
  );
}

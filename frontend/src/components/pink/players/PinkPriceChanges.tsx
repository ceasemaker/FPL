// Price changes view (?view=prices): the classic Price Monitor's two facts-
// and-estimates blocks in The Pink. FPL's own tracker (an estimate, in a
// dashed box, labelled as FPL's as the classic page does) and the changes FPL
// has already made this gameweek (official). The classic page's transfer
// momentum charts stay on /price-monitor for now.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { usePriceChanges } from "../../../hooks/usePriceChanges";
import { usePricePredictor, type PriceSignalPlayer } from "../../../hooks/usePricePredictor";
import { Countdown } from "../../priceChange/PriceChange";
import { direction, pct, trackerRows, type TrackerFilter } from "../../priceChange/priceModel";
import { EstimateBox, Missing, ProvTag, RankedBar, SectionHead } from "../Pink";
import { money, Segmented } from "./parts";

const PAGE = 30;
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function PinkPriceChanges() {
  const data = usePriceChanges();
  const official = usePricePredictor();
  const [filter, setFilter] = useState<TrackerFilter>("all");
  const [limit, setLimit] = useState(PAGE);
  const rows = useMemo(() => trackerRows(data?.players ?? [], filter), [data, filter]);
  const next = data?.meta.deadlines[0];

  return (
    <div className="ppl-prices">
      <section className="ppl-prices__tracker" aria-labelledby="ppl-pc-h">
        <EstimateBox id="ppl-pc-h" title="Close to a price change" tag="FPL estimate">
          <p className="ppl-prices__when">
            {next ? <>Next change <Countdown to={next} />, at {time(next)} your time.</> :data ? "FPL hasn't said when the next change runs." : "Loading FPL's price tracker…"}
          </p>
          <Segmented<TrackerFilter>
            label="Show"
            value={filter}
            options={[["all", "Everyone"], ["rise", "Likely to rise"], ["drop", "Likely to fall"]]}
            onChange={(f) => { setFilter(f); setLimit(PAGE); }}
          />
          {!data ? null : rows.length === 0 ? (
            <p className="ppl-empty">Nobody in this group right now.</p>
          ) : (
            <div className="pink-scroll-x">
              <table className="pink-table ppl-pc-table">
                <caption className="sr-only">FPL's estimate of each player's progress towards the next price change</caption>
                <thead>
                  <tr>
                    <th scope="col">Player</th>
                    <th scope="col" className="ppl-col-text">FPL's call</th>
                    <th scope="col" className="ppl-col-move">Progress</th>
                    <th scope="col">Predicted</th>
                    <th scope="col" className="ppl-col-text">Ownership</th>
                    <th scope="col">Price</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, limit).map((p) => {
                    const dir = direction(p);
                    const share = Math.abs(p.progress ?? 0);
                    return (
                      <tr key={p.id}>
                        <th scope="row">
                          <Link to={`/players/${p.id}`} className="ppl-name">{p.name}</Link>
                          <small className="ppl-hint">{p.team ?? "club not known"} · {p.position}</small>
                        </th>
                        <td className="ppl-col-text">
                          {p.label}
                          {p.lockedUntil && <small className="ppl-hint">Locked until {new Date(p.lockedUntil).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</small>}
                        </td>
                        <td className="ppl-col-move">
                          {p.progress === null ? <Missing>no figure</Missing> : (
                            <RankedBar
                              kind="estimate"
                              value={share}
                              max={100}
                              display={pct(p.progress)}
                              label={`${Math.round(share)}% of the way to a ${p.progress < 0 ? "fall" : "rise"}${dir === "hold" ? ", not rated likely" : ""}`}
                            />
                          )}
                        </td>
                        <td>{p.predicted === null ? <Missing>no figure</Missing> : pct(p.predicted)}</td>
                        <td className="ppl-col-text">{p.trend === "up" ? "Rising" : p.trend === "down" ? "Falling" : "Flat"}</td>
                        <td>£{p.price.toFixed(1)}m</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {rows.length > limit && (
            <button type="button" className="ppl-more" onClick={() => setLimit((n) => n + PAGE)}>Show {Math.min(PAGE, rows.length - limit)} more of {rows.length - limit}</button>
          )}
        </EstimateBox>
        <p className="pink-note">
          FPL's own price-change tracker: how far each player is towards the next change (100% means it is due), and FPL's call on
          whether it will happen. It updates every 15 minutes{data?.meta.lastUpdated ? `, last at ${time(data.meta.lastUpdated)}` : ""}. It is an
          estimate: FPL doesn't publish the rule, and players can be locked after a change.
        </p>
      </section>

      <section className="ppl-prices__official" aria-labelledby="ppl-pc-off-h">
        <SectionHead id="ppl-pc-off-h" small tag={<ProvTag kind="official" />}>Changed this gameweek</SectionHead>
        {official.error ? (
          <p className="ppl-empty" role="alert">This gameweek's price changes couldn't be loaded.</p>
        ) : !official.data ? (
          <p className="ppl-empty">Loading…</p>
        ) : !official.data.official ? (
          <p className="ppl-empty">FPL's price changes are unavailable right now.</p>
        ) : (
          <>
            <Changed title="Risen" count={official.data.official.riser_count} players={official.data.official.risers} sign="+" none="No rises yet this gameweek." />
            <Changed title="Fallen" count={official.data.official.faller_count} players={official.data.official.fallers} sign="−" none="No falls yet this gameweek." />
          </>
        )}
        <p className="pink-note">Straight from FPL: changes already made, no estimating. Prices change overnight.</p>
      </section>
    </div>
  );
}

function Changed({ title, count, players, sign, none }: { title: string; count: number; players: PriceSignalPlayer[]; sign: "+" | "−"; none: string }) {
  return (
    <div className="ppl-changed">
      <h3 className="ppl-changed__h">{title} <span>{count}</span></h3>
      {players.length === 0 ? <p className="ppl-empty">{none}</p> : (
        <ul className="ppl-changed__list">
          {players.map((p) => (
            <li key={p.id}>
              <Link to={`/players/${p.id}`} className="ppl-name">{p.web_name}</Link>
              <span className="ppl-hint">{p.team ?? "club not known"} · now {money(p.now_cost)}</span>
              <b>{sign}£{Math.abs((p.cost_change_event ?? 0) / 10).toFixed(1)}m</b>
            </li>
          ))}
        </ul>
      )}
      {count > players.length && <p className="ppl-hint">Showing {players.length} of {count}.</p>}
    </div>
  );
}

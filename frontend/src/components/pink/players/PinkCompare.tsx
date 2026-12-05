// Compare view (?view=compare&ids=1,2): the classic /compare in The Pink.
// Same data (useComparePlayers) and the same rows (compareModel's metrics),
// printed as ruled tables, with a picker to add and remove players here.
import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { Player } from "../../../hooks/usePlayers";
import {
  ALL_STAT_GROUPS,
  availabilityLabel,
  bestIndexes,
  decisionMetrics,
  formatPrice,
  MINUTES_METRICS,
  POSITION_SHORT,
  SET_PIECE_METRICS,
  type DetailedPlayer,
  type Metric,
} from "../../compare/compareModel";
import { useComparePlayers } from "../../compare/useComparePlayers";
import { matchesSearch, positionLabel } from "../../players/playersModel";
import { Missing, ProvTag, SectionHead } from "../Pink";
import { money } from "./parts";

const MAX = 5;

export function PinkCompare({ players }: { players: Player[] | null }) {
  const [params, setParams] = useSearchParams();
  const raw = params.get("ids");
  const ids = useMemo(() => (raw ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0), [raw]);
  const setIds = (next: number[]) => {
    const p = new URLSearchParams(params);
    if (next.length) p.set("ids", next.join(",")); else p.delete("ids");
    setParams(p, { replace: true });
  };
  const byId = useMemo(() => new Map((players ?? []).map((p) => [p.id, p])), [players]);
  const enough = ids.length >= 2;
  const compared = useComparePlayers(enough ? ids.join(",") : null);

  return (
    <section className="ppl-compare" aria-labelledby="ppl-cmp-pick-h">
      <SectionHead id="ppl-cmp-pick-h" small>Who to compare</SectionHead>
      <Picker ids={ids} setIds={setIds} players={players} byId={byId} />

      {!enough ? (
        <p className="ppl-empty">Pick at least two players to see them side by side. Up to {MAX} fit on one sheet.</p>
      ) : compared.isLoading ? (
        <p className="ppl-empty">Loading the comparison…</p>
      ) : compared.error || compared.players.length < 2 ? (
        <p className="ppl-empty" role="alert">The comparison couldn't be loaded. Try again in a minute.</p>
      ) : (
        <Comparison players={compared.players} />
      )}
    </section>
  );
}

function Picker({ ids, setIds, players, byId }: { ids: number[]; setIds: (ids: number[]) => void; players: Player[] | null; byId: Map<number, Player> }) {
  const [q, setQ] = useState("");
  const matches = q.trim().length >= 2 && players ? players.filter((p) => !ids.includes(p.id) && matchesSearch(p, q)).slice(0, 8) : [];
  const full = ids.length >= MAX;
  return (
    <div className="ppl-picker">
      <ul className="ppl-chips" aria-label="Players in this comparison">
        {ids.map((id) => {
          const p = byId.get(id);
          const name = p?.web_name ?? `Player ${id}`;
          return (
            <li key={id}>
              <span>{name}{p && <small> {p.team} · {positionLabel(p.element_type)}</small>}</span>
              <button type="button" onClick={() => setIds(ids.filter((x) => x !== id))} aria-label={`Remove ${name} from the comparison`}>Remove</button>
            </li>
          );
        })}
      </ul>
      <label className="ppl-search ppl-search--picker">
        <span>Add</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={full ? `Up to ${MAX} players` : "Type a name"} disabled={full} autoComplete="off" />
      </label>
      {matches.length > 0 && (
        <ul className="ppl-results" aria-label="Matching players">
          {matches.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => { setIds([...ids, p.id]); setQ(""); }}>
                <b>{p.web_name}</b> {p.team} · {positionLabel(p.element_type)} · {money(p.now_cost)}
                <span className="sr-only">: add to the comparison</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim().length >= 2 && players && matches.length === 0 && <p className="ppl-field__warn">Nobody else matches “{q.trim()}”.</p>}
    </div>
  );
}

// A value, or the metric's word for "none" (never a zero or a dash).
function Value({ metric, player }: { metric: Metric; player: DetailedPlayer }) {
  const v = metric.value(player);
  return v === null || !Number.isFinite(v) ? <Missing>{metric.missing ?? "not known"}</Missing> : <>{metric.format(v)}</>;
}

function MetricRows({ metrics, players }: { metrics: Metric[]; players: DetailedPlayer[] }) {
  return (
    <>
      {metrics.map((m) => {
        const best = bestIndexes(players, m.value, m.higherIsBetter ?? true);
        return (
          <tr key={m.key}>
            <th scope="row">
              {m.label}
              {m.source === "official" && <> <ProvTag kind="official" /></>}
              {m.source === "estimate" && <> <ProvTag kind="estimate">Our estimate</ProvTag></>}
              {m.hint && m.source !== "official" && m.source !== "estimate" && <small className="ppl-hint">{m.hint}</small>}
            </th>
            {players.map((p, i) => (
              <td key={p.id} className={best.has(i) ? "ppl-best" : undefined}>
                <Value metric={m} player={p} />
                {best.has(i) && <span className="sr-only"> (best)</span>}
              </td>
            ))}
          </tr>
        );
      })}
    </>
  );
}

function Sheet({ id, title, tag, players, children, note }: { id: string; title: string; tag?: ReactNode; players: DetailedPlayer[]; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="ppl-cmp-block" aria-labelledby={id}>
      <SectionHead id={id} small tag={tag}>{title}</SectionHead>
      <div className="pink-scroll-x">
        <table className="pink-table ppl-cmp-table" style={{ minWidth: `${160 + players.length * 150}px` }}>
          <thead>
            <tr>
              <td />
              {players.map((p) => <th key={p.id} scope="col"><Link to={`/players/${p.id}`}>{p.web_name}</Link></th>)}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
      {note && <p className="pink-note">{note}</p>}
    </section>
  );
}

function Comparison({ players }: { players: DetailedPlayer[] }) {
  const metrics = decisionMetrics(players);
  const hasPredictions = metrics.some((m) => m.source === "estimate");
  const nextGw = players.find((p) => p.next_gameweek)?.next_gameweek ?? null;
  return (
    <div className="ppl-cmp">
      <Sheet id="ppl-cmp-who" title={nextGw ? `Side by side for Gameweek ${nextGw}` : "Side by side"} players={players}>
        <tr>
          <th scope="row">Club and position</th>
          {players.map((p) => <td key={p.id}>{p.team ?? <Missing>no club</Missing>} · {POSITION_SHORT[p.element_type] ?? "?"}</td>)}
        </tr>
        <tr>
          <th scope="row">Price</th>
          {players.map((p) => <td key={p.id}>{formatPrice(p.now_cost)}</td>)}
        </tr>
        <tr>
          <th scope="row">Availability</th>
          {players.map((p) => {
            const a = availabilityLabel(p);
            return <td key={p.id}><span className={a.tone === "ok" ? undefined : "ppl-flag ppl-flag--doubt"}>{a.text}</span>{p.news && <small className="ppl-hint">{p.news}</small>}</td>;
          })}
        </tr>
      </Sheet>

      <hr className="pink-band" />
      <Sheet
        id="ppl-cmp-decide"
        title="Decision snapshot"
        players={players}
        note={<>The best figure in each row is underlined. Expected points are FPL's own projection.{hasPredictions
          ? " The model projection is our own estimate, not an official figure."
          : " No model projection exists for these players yet, so none is shown rather than a guess."}</>}
      >
        <MetricRows metrics={metrics} players={players} />
      </Sheet>

      <Sheet id="ppl-cmp-fx" title="Next five fixtures" tag={<ProvTag kind="official" />} players={players} note="FPL's difficulty, 2 easy to 5 hard. Capitals are home games, lower case away.">
        <tr>
          <th scope="row">Fixtures</th>
          {players.map((p) => (
            <td key={p.id} className="ppl-cmp-fx">
              {(p.upcoming_fixtures ?? []).length === 0 ? <Missing>no fixtures</Missing> : (
                <span className="ppl-fx-run">
                  {p.upcoming_fixtures!.map((f) => (
                    <span key={f.event} className="ppl-fx">
                      <span className="ppl-fx__one">
                        <span className="ppl-fx__opp" aria-hidden="true">{f.is_home ? f.opponent ?? "?" : (f.opponent ?? "?").toLowerCase()}</span>
                        <span className="ppl-fdr" data-d={f.difficulty ?? ""} aria-hidden="true" />
                        <span className="ppl-fx__d" aria-hidden="true">GW{f.event} · {f.difficulty ?? "–"}</span>
                        <span className="sr-only">Gameweek {f.event}: {f.opponent ?? "opponent not known"} {f.is_home ? "at home" : "away"}, difficulty {f.difficulty ?? "not known"}</span>
                      </span>
                    </span>
                  ))}
                </span>
              )}
            </td>
          ))}
        </tr>
      </Sheet>

      <hr className="pink-band" />
      <div className="ppl-cmp-cols">
        <Sheet id="ppl-cmp-min" title="Minutes and start risk" players={players}>
          <MetricRows metrics={MINUTES_METRICS} players={players} />
        </Sheet>
        <Sheet id="ppl-cmp-set" title="Set-piece role" players={players} note="Order in the queue: 1 is first choice.">
          <MetricRows metrics={SET_PIECE_METRICS} players={players} />
        </Sheet>
      </div>

      <hr className="pink-band" />
      <Sheet id="ppl-cmp-form" title="Last five gameweeks" tag={<ProvTag kind="official" />} players={players} note="Official FPL points, most recent first.">
        {[0, 1, 2, 3, 4].map((i) => (
          <tr key={i}>
            <th scope="row">{["Latest", "Previous", "Third latest", "Fourth latest", "Fifth latest"][i]}</th>
            {players.map((p) => {
              const f = p.fixtureHistory?.[i];
              return (
                <td key={p.id}>
                  {f ? <><b>{f.total_points} pts</b> <small className="ppl-hint">GW{f.event} {f.was_home ? f.opponent_team_short : f.opponent_team_short.toLowerCase()} · {f.minutes}'{f.goals_scored > 0 ? ` · ${f.goals_scored}G` : ""}{f.assists > 0 ? ` · ${f.assists}A` : ""}{f.bonus > 0 ? ` · ${f.bonus}B` : ""}</small></> : <Missing>no game</Missing>}
                </td>
              );
            })}
          </tr>
        ))}
      </Sheet>

      <details className="ppl-cmp-all">
        <summary>All statistics</summary>
        {ALL_STAT_GROUPS.map((g) => (
          <Sheet key={g.title} id={`ppl-cmp-${g.title.replace(/\W+/g, "-").toLowerCase()}`} title={g.title} players={players}>
            {g.rows.map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                {players.map((p) => { const v = r.value(p); return <td key={p.id}>{v === "—" ? <Missing>none</Missing> : v}</td>; })}
              </tr>
            ))}
          </Sheet>
        ))}
      </details>
      <p className="pink-note">Each player's page has his full gameweek log and how he ranks in his position.</p>
    </div>
  );
}

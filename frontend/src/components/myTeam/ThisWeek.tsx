import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { lineupAt, money, projected, type PlannerData, type PlannerPlayer } from "../planner/planModel";
import { direction, usePriceChanges } from "../../hooks/usePriceChanges";
import { EstimateBox, Missing, ProvTag, RankedBar, SectionHead } from "../pink/Pink";
import { PitchBrand } from "../PitchBrand";

// My team's default tab: what needs doing before the deadline. Everything here
// comes from the planner's endpoint (the squad as FPL last confirmed it, FPL's
// flags, the projections the planner shows) and FPL's own price-change
// tracker. Nothing is worked out that the planner doesn't already show.

const ROWS = ["GKP", "DEF", "MID", "FWD"] as const;
const STATUS_WORD: Record<string, string> = { d: "Doubtful", i: "Injured", s: "Suspended", u: "Unavailable", n: "Unavailable" };
const EMPTY_PLAN = { name: "", transfers: [] };

const when = (iso: string | null | undefined) => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
};

export function ThisWeek({ managerId, onChangeId }: { managerId: number; onChangeId: () => void }) {
  const [data, setData] = useState<PlannerData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null); setError(null);
    fetch(`/api/planner/${managerId}/`)
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 404 ? "We couldn't find that FPL ID." : "Something went wrong loading your team. Try again in a minute.");
        return r.json() as Promise<PlannerData>;
      })
      .then((d) => { if (alive) setData(d); })
      .catch((e: Error) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [managerId]);

  if (error) {
    return (
      <div className="mt-week">
        <p className="mt-error" role="alert">{error}</p>
        <button type="button" className="mt-textbtn" onClick={onChangeId}>Change ID</button>
      </div>
    );
  }
  if (!data) return <div className="mt-week"><p className="pink-note" aria-busy="true">Loading your team…</p></div>;
  return <Week data={data} />;
}

function Week({ data }: { data: PlannerData }) {
  const prices = usePriceChanges();
  const byId = useMemo(() => new Map(data.players.map((p) => [p.id, p])), [data]);
  const next = data.nextGameweek;
  const squad = data.squad.map((s) => byId.get(s.id)).filter((p): p is PlannerPlayer => Boolean(p));
  // FPL's confirmed team sheet, as the planner starts from it.
  const sheet = lineupAt(data, EMPTY_PLAN, next, byId);
  const confirmed = data.squad.find((s) => s.captain)?.id ?? null;
  const vice = data.squad.find((s) => s.vice)?.id ?? null;
  const deadline = when(data.gameweeks.find((g) => g.gameweek === next)?.deadline);

  const flagged = squad.filter((p) => p.status !== "a").sort((a, b) => (a.chance ?? -1) - (b.chance ?? -1));
  const drops = prices
    ? squad.map((p) => ({ p, c: prices.byId.get(p.id) ?? null })).filter(({ c }) => direction(c) === "drop")
      .sort((a, b) => (a.c?.progress ?? 0) - (b.c?.progress ?? 0))
    : [];
  const nextRun = when(prices?.meta.deadlines?.[0]);

  // The highest projected starter, from the same projections the planner shows.
  const ranked = sheet.xi.map((id) => ({ id, pts: projected(data, id, next) })).filter((r) => r.pts != null).sort((a, b) => b.pts! - a.pts!);
  const top = ranked[0] ?? null;
  const topIsFplOnly = top != null && data.projections.fplOnly.includes(top.id);
  const record = data.projections.record;

  const name = (id: number | null) => (id != null ? byId.get(id)?.name : undefined);

  return (
    <div className="mt-week">
      <div className="mt-weekhead">
        <SectionHead tag={<ProvTag kind="official" />}>{data.teamName || "Your team"}</SectionHead>
        <p className="mt-facts">
          {deadline && <span>Gameweek {next} deadline: <b>{deadline}</b></span>}
          {data.overallRank != null && <span>Overall rank <b>{data.overallRank.toLocaleString("en-GB")}</b></span>}
          {data.points != null && <span><b>{data.points.toLocaleString("en-GB")}</b> points</span>}
          <span>Bank <b>{money(data.bank)}</b></span>
        </p>
      </div>

      <div className="mt-cols">
        <section className="mt-col" aria-labelledby="mt-flag-h">
          <SectionHead id="mt-flag-h" small tag={<ProvTag kind="official" />}>Flagged in your squad</SectionHead>
          {flagged.length === 0 ? <p className="mt-empty">None of your 15 players is flagged.</p> : (
            <ul className="mt-flags">
              {flagged.map((p) => (
                <li key={p.id}>
                  <span className={`mt-chance${p.chance === 0 ? " is-out" : ""}`}>
                    {p.chance != null ? <b>{p.chance}%</b> : null}
                    <small>{STATUS_WORD[p.status] ?? "Flagged"}</small>
                  </span>
                  <span className="mt-flags__who">
                    <Link to={`/players/${p.id}`} className="mt-name">{p.name}</Link>
                    <small>{p.teamShort} · {p.position} · {money(p.price)}</small>
                    <span className="mt-news">{p.news || <Missing>no news line</Missing>}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="pink-note">FPL's flags and chance of playing, as published. Players with no chance figure show the status only.</p>
        </section>

        <section className="mt-col" aria-labelledby="mt-drop-h">
          <EstimateBox id="mt-drop-h" title="Price drop risk" tag="Estimate">
            {!prices ? <p className="mt-empty">Price-change estimates aren't available right now.</p>
              : drops.length === 0 ? <p className="mt-empty">None of your squad is likely to drop at the next price change.</p> : (
                <ul className="mt-drops">
                  {drops.map(({ p, c }) => (
                    <li key={p.id}>
                      <span className="mt-drops__who">
                        <Link to={`/players/${p.id}`} className="mt-name">{p.name}</Link>
                        <small>{p.teamShort} · {money(p.price)} · {c!.label.toLowerCase()}</small>
                      </span>
                      {c!.progress != null
                        ? <RankedBar kind="estimate" value={Math.abs(c!.progress)} max={100} display={`${Math.abs(c!.progress).toFixed(0)}%`} label={`${Math.abs(c!.progress).toFixed(0)}% of the way to a fall`} />
                        : <Missing>no progress figure</Missing>}
                    </li>
                  ))}
                </ul>
              )}
            <p className="pink-note">
              FPL's own estimate for the next price change: the bar is how far each player is towards a fall.
              {nextRun ? ` Next change: ${nextRun}.` : ""} It updates every 15 minutes and can turn.
            </p>
          </EstimateBox>
        </section>

        <section className="mt-col" aria-labelledby="mt-cap-h">
          <SectionHead id="mt-cap-h" small tag={<ProvTag kind="official" />}>Captain</SectionHead>
          <p className="mt-captain">{name(confirmed) ?? <Missing>no captain found</Missing>}</p>
          <p className="mt-sub">{vice != null ? <>Vice-captain {name(vice)}. </> : null}Your armband as FPL last confirmed it, in gameweek {data.currentGameweek}. Changes you have made since stay private until the deadline.</p>
          <div className="mt-projected">
            <SectionHead as="h3" small tag={<ProvTag kind="estimate" />}>Highest projected starter</SectionHead>
            {top ? (
              <p className="mt-sub">
                <b className="mt-name">{name(top.id)}</b>, {top.pts!.toFixed(1)} points in gameweek {next}
                {top.id === confirmed ? ", already your captain." : "."}
              </p>
            ) : <p className="mt-empty">No projections for gameweek {next} yet.</p>}
            <p className="pink-note">
              {topIsFplOnly ? "This figure is FPL's own expected points for the next gameweek. "
                : record ? `From the AeroFPL forecast: tested on ${record.playerWeeks.toLocaleString("en-GB")} player-weeks, it was off by ${record.modelError.toFixed(2)} points a week on average, against ${record.formError.toFixed(2)} for form alone. ` : ""}
              A guide, not a promise.
            </p>
          </div>
        </section>
      </div>

      <section className="mt-squad" aria-labelledby="mt-pitch-h">
        <SectionHead id="mt-pitch-h" small tag={<ProvTag kind="official" />}>Your team for gameweek {next}</SectionHead>
        <Pitch data={data} byId={byId} xi={sheet.xi} bench={sheet.bench} captain={confirmed} vice={vice} />
        <p className="pink-note">
          Your starting XI and bench as FPL last confirmed them (gameweek {data.currentGameweek}), with each player's gameweek {next} opponent; capitals are home games.
          Flagged players show their chance of playing. <Link to="/my-team?tab=plan">Plan transfers and your team sheet</Link>.
        </p>
      </section>
    </div>
  );
}

function Pitch({ data, byId, xi, bench, captain, vice }: {
  data: PlannerData; byId: Map<number, PlannerPlayer>; xi: number[]; bench: number[]; captain: number | null; vice: number | null;
}) {
  const next = data.nextGameweek;
  const man = (id: number) => {
    const p = byId.get(id);
    if (!p) return null;
    const fx = data.fixtures[p.team]?.[String(next)]?.fixtures ?? [];
    const opp = fx.length ? fx.map((f) => (f.home ? f.opp.toUpperCase() : f.opp.toLowerCase())).join(", ") : "no game";
    const mark = id === captain ? "C" : id === vice ? "V" : null;
    const flag = p.status !== "a" ? (p.chance != null ? `${p.chance}%` : STATUS_WORD[p.status] ?? "flagged") : null;
    return (
      <li className="mt-man" key={id}>
        <span className="mt-dot pink-dot" aria-hidden="true">{mark && <b>{mark}</b>}</span>
        <Link className="mt-man__n" to={`/players/${id}`}>{p.name}</Link>
        <span className="mt-man__o">
          {p.teamShort} · {opp}{flag && <> · <b>{flag}</b></>}
          {mark && <span className="sr-only">{mark === "C" ? ", captain" : ", vice-captain"}</span>}
        </span>
      </li>
    );
  };
  return (
    <div className="mt-pitchwrap">
      <div className="mt-pitch">
        <PitchBrand />
        {ROWS.map((pos) => (
          <ul className="mt-line" key={pos} aria-label={pos === "GKP" ? "Goalkeeper" : pos === "DEF" ? "Defenders" : pos === "MID" ? "Midfielders" : "Forwards"}>
            {xi.filter((id) => byId.get(id)?.position === pos).map(man)}
          </ul>
        ))}
      </div>
      <div className="mt-bench">
        <span className="mt-bench__label">Bench</span>
        <ul className="mt-line" aria-label="Bench, in substitution order">{bench.map(man)}</ul>
      </div>
    </div>
  );
}

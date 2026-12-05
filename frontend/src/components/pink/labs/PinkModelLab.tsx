// Model Lab in The Pink: the forecast's live shadow record and its backtest,
// plain words first, then ruled tables and halftone ranked bars. The data
// and the helpers are the classic page's (components/modelLab/modelLab.ts);
// only the printing differs. Nothing here is a prediction: every number is
// a past result, and the captain model is labelled Experimental beside its
// record until it passes its test.
import type { ReactNode } from "react";
import {
  CAPTAIN_BASELINES, captainSentence, deadlineText, LINEUP_BASELINES, liveTotals, METHOD_NOTES, resultWords,
  seasonLabel, SHORT_LABELS, signed, STRATEGY_ORDER, type Evaluation, type Interval, type LabPayload,
} from "../../modelLab/modelLab";
import { Missing, ProvTag, RankedBar, SectionHead } from "../Pink";
import { LabsHeader } from "./LabsHeader";

const points = (v: number, digits = 2) => v.toFixed(digits);

function ComparisonTable({ caption, rows }: { caption: string; rows: { key: string; label: string; interval: Interval }[] }) {
  return (
    <div className="pink-scroll-x">
      <table className="pink-table pink-lab-compare">
        <caption className="pink-lab-caption">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Compared with</th>
            <th scope="col">Difference a week</th>
            <th scope="col">Likely range</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, label, interval }) => (
            <tr key={key}>
              <th scope="row">{label}</th>
              <td className="pink-lab-figure">{signed(interval.mean)}</td>
              <td>{signed(interval.low)} to {signed(interval.high)}</td>
              <td><strong>{resultWords(interval)}</strong></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LiveRecord({ data, tag }: { data: LabPayload; tag: ReactNode }) {
  const totals = liveTotals(data.totals);
  const max = Math.max(0, ...totals.map((t) => t.points));
  const waiting = data.nextGameweek && data.nextDeadline
    ? `${data.nextPickLogged ? "Picks for" : "The first picks are logged before"} gameweek ${data.nextGameweek} (deadline ${deadlineText(data.nextDeadline)})${data.nextPickLogged ? " are logged" : ""}. They appear here when the deadline passes and are scored when the gameweek finishes.`
    : "No picks logged yet.";
  return (
    <section className="pink-lab-band" aria-labelledby="pml-live">
      <SectionHead id="pml-live" tag={tag}>This season, live</SectionHead>
      <p className="pink-lab-text">
        Before each deadline we log the captain four ways: our model, FPL's expected points, FPL's most captained player and the
        priciest attacker. Each is frozen when the deadline passes, so none of them could see the result.
      </p>
      {data.record.length === 0 ? (
        <p className="pink-lab-empty">{waiting}</p>
      ) : (
        <div className="pink-lab-cols">
          <div>
            <div className="pink-scroll-x">
              <table className="pink-table pink-lab-live">
                <caption className="pink-lab-caption">Each method's captain and the points he scored (single, not doubled)</caption>
                <thead>
                  <tr>
                    <th scope="col">GW</th>
                    {STRATEGY_ORDER.map((s) => <th key={s} scope="col">{SHORT_LABELS[s]}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {data.record.map((week) => {
                    const scored = Object.values(week.picks).map((p) => p.points).filter((p): p is number => p !== null);
                    const best = week.settled && scored.length ? Math.max(...scored) : null;
                    return (
                      <tr key={week.gameweek}>
                        <th scope="row">{week.gameweek}</th>
                        {STRATEGY_ORDER.map((s) => {
                          const pick = week.picks[s];
                          if (!pick) return <td key={s}><Missing>no pick</Missing></td>;
                          return (
                            <td key={s}>
                              <span className="pink-lab-pick">{pick.player}</span>
                              {pick.points === null
                                ? <Missing>not scored yet</Missing>
                                : <b className={pick.points === best ? "pink-lab-top" : undefined}>
                                    {pick.points}{pick.points === best && <span className="pink-lab-sr"> (top score this week)</span>}
                                  </b>}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {data.nextPickLogged && data.nextGameweek && data.nextDeadline && (
              <p className="pink-note">Picks for gameweek {data.nextGameweek} are logged and appear when its deadline passes ({deadlineText(data.nextDeadline)}).</p>
            )}
          </div>
          <div>
            <SectionHead as="h3" small>Points so far</SectionHead>
            {totals.length ? (
              <ol className="pink-lab-ranked">
                {totals.map((t) => (
                  <li key={t.key}>
                    <span className="pink-lab-ranked__name">{t.label}</span>
                    <RankedBar value={t.points} max={max} display={t.points} label={`${t.label}: ${t.points} points in ${t.weeks} gameweeks`} />
                  </li>
                ))}
              </ol>
            ) : <p className="pink-lab-empty">No gameweek with our model's pick has finished yet.</p>}
            <p className="pink-note">Totals count only finished gameweeks with a pick from our model. Points are single, not doubled.</p>
          </div>
        </div>
      )}
    </section>
  );
}

function CaptainTest({ ev, tag }: { ev: Evaluation; tag: ReactNode }) {
  const perWeek = ev.captain.points_per_week;
  const bars = [{ key: "model", label: "Our model" }, ...Object.entries(CAPTAIN_BASELINES).map(([key, label]) => ({ key, label }))]
    .filter((b) => perWeek[b.key] !== undefined)
    .map((b) => ({ ...b, value: perWeek[b.key] }))
    .sort((a, b) => b.value - a.value);
  const max = Math.max(0, ...bars.map((b) => b.value));
  const rules = Object.entries(CAPTAIN_BASELINES).filter(([k]) => ev.captain.versus[k]).map(([key, label]) => ({ key, label, interval: ev.captain.versus[key] }));
  return (
    <section className="pink-lab-band" aria-labelledby="pml-captain">
      <SectionHead id="pml-captain" tag={tag}>The captain test</SectionHead>
      <div className="pink-lab-cols pink-lab-cols--even">
        <div>
          <p className="pink-lab-caption">Captain points a week, single not doubled</p>
          <ol className="pink-lab-ranked">
            {bars.map((b) => (
              <li key={b.key} className={b.key === "model" ? "is-ours" : undefined}>
                <span className="pink-lab-ranked__name">{b.label}</span>
                <RankedBar value={b.value} max={max} display={points(b.value)} label={`${b.label}: ${points(b.value)} points a week`} />
              </li>
            ))}
          </ol>
          <p className="pink-note">
            Over {ev.captain.weeks} gameweeks in {ev.testSeasons.join(", ")}, each week using only the weeks before it.
            {perWeek.best !== undefined && <> The best possible captain scored {points(perWeek.best)} a week.</>}
          </p>
        </div>
        <div>
          <ComparisonTable caption="Our model's captain points a week, minus each rule's" rows={rules} />
          <p className="pink-note">
            The likely range is the 95% range from re-sampling those {ev.captain.weeks} weeks. When it sits above zero, the model clearly
            beat that rule; to pass, it must beat every rule. The top-100 managers' captain is the hardest and is flattered: those managers are in the sample
            because their choices worked out.
          </p>
        </div>
      </div>
      <SectionHead as="h3" small>By season</SectionHead>
      <div className="pink-scroll-x">
        <table className="pink-table pink-lab-seasons">
          <caption className="pink-lab-caption">Captain points a week (single), season by season</caption>
          <thead>
            <tr>
              <th scope="col">Season</th>
              <th scope="col">Our model</th>
              {Object.entries(CAPTAIN_BASELINES).map(([k, l]) => <th key={k} scope="col">{l}</th>)}
            </tr>
          </thead>
          <tbody>
            {Object.entries(ev.captain.by_season).map(([season, row]) => (
              <tr key={season}>
                <th scope="row">{seasonLabel(season)}</th>
                <td>{row.model !== undefined ? points(row.model) : <Missing>no result</Missing>}</td>
                {Object.keys(CAPTAIN_BASELINES).map((k) => <td key={k}>{row[k] !== undefined ? points(row[k]) : <Missing>no result</Missing>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function LineupTest({ ev }: { ev: Evaluation }) {
  const perWeek = ev.lineup.points_per_week;
  const rules = Object.entries(LINEUP_BASELINES).filter(([k]) => ev.lineup.versus[k]).map(([key, label]) => ({ key, label, interval: ev.lineup.versus[key] }));
  return (
    <section aria-labelledby="pml-lineup">
      <SectionHead id="pml-lineup" small>The lineup test</SectionHead>
      <p className="pink-lab-text">
        On the real 15-man squads of the top-100 managers ({ev.lineup.squad_weeks.toLocaleString("en-GB")} squad-weeks), our model picks the
        XI and captain. Everyone is scored with ordinary autosubs and no chips.
      </p>
      <ComparisonTable caption="Our model's points a week, minus each way of picking" rows={rules} />
      <p className="pink-note">
        Points a week: our model {points(perWeek.model, 1)}, the managers {points(perWeek.manager, 1)}, form {points(perWeek.form, 1)}.
        The managers knew things the model doesn't yet: team news, injuries on the day, penalty duty.
      </p>
    </section>
  );
}

function Accuracy({ ev }: { ev: Evaluation }) {
  const a = ev.accuracy;
  return (
    <section aria-labelledby="pml-accuracy">
      <SectionHead id="pml-accuracy" small>Forecast accuracy</SectionHead>
      <p className="pink-lab-text">
        Across {a.player_weeks.toLocaleString("en-GB")} player-weeks with a fixture, the forecast missed a player's score by {points(a.model_mae)} points
        on average, against {points(a.form_mae)} for last-six form.
      </p>
      <table className="pink-table">
        <thead>
          <tr><th scope="col">Forecast</th><th scope="col">Average miss (points)</th><th scope="col">Correlation</th></tr>
        </thead>
        <tbody>
          <tr><th scope="row">Our model</th><td>{points(a.model_mae)}</td><td>{points(a.model_corr)}</td></tr>
          <tr><th scope="row">Last-six form</th><td>{points(a.form_mae)}</td><td>{points(a.form_corr)}</td></tr>
        </tbody>
      </table>
      <p className="pink-note">A smaller miss is better. Correlation is higher when the forecast orders players more like their real scores.</p>
    </section>
  );
}

export function PinkModelLab({ data, error }: { data: LabPayload | null; error: string | null }) {
  const ev = data?.evaluation ?? null;
  const tag = data?.accepted ? <ProvTag kind="scope">Passed its test</ProvTag> : <ProvTag kind="estimate">Experimental</ProvTag>;
  const standfirst = error
    ? "We could not load the model's record just now."
    : !data ? "Loading the model's record."
    : !ev ? "Our points forecast has not been tested on this server yet, so it shows no picks here."
    : captainSentence(ev, data.accepted);

  return (
    <main className="aero-page pink-lab pink-model-lab">
      <LabsHeader current="model" standfirst={standfirst}>
        {ev && (
          <p className="pink-lab-lead__meta">
            Tested week by week on {ev.testSeasons.join(", ")}, each week using only the weeks before it
            {data?.model.trainedThrough && <>. Live model {data.model.version}, trained through {seasonLabel(data.model.trainedThrough.season)} gameweek {data.model.trainedThrough.gameweek}{data.model.trainingRows !== null && <> on {data.model.trainingRows.toLocaleString("en-GB")} player-weeks</>}</>}.
          </p>
        )}
      </LabsHeader>

      {error && (
        <section className="pink-lab-band" role="alert">
          <SectionHead small>The record did not load</SectionHead>
          <p className="pink-lab-text">The server didn't answer ({error}). Try again in a moment.</p>
          <button type="button" className="pink-btn" onClick={() => window.location.reload()}>Try again</button>
        </section>
      )}
      {!error && !data && <div className="pink-lab-loading" role="status">Loading the model's record…</div>}

      {data && <LiveRecord data={data} tag={tag} />}
      {ev && <CaptainTest ev={ev} tag={tag} />}
      {ev && (
        <div className="pink-lab-band pink-lab-cols pink-lab-cols--even">
          <LineupTest ev={ev} />
          <Accuracy ev={ev} />
        </div>
      )}
      {data && (
        <section className="pink-lab-band" aria-labelledby="pml-method">
          <SectionHead id="pml-method" small>What the model uses, and what it doesn't</SectionHead>
          <ul className="pink-lab-list">
            {METHOD_NOTES.map((note) => <li key={note}>{note}</li>)}
          </ul>
        </section>
      )}
    </main>
  );
}

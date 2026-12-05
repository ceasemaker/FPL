import { useSearchParams } from "react-router-dom";
import { rankText, type Report, type ReportRow } from "../../seasonReport/reportModel";
import { useSeasonReport } from "../../seasonReport/useSeasonReport";
import { ordinal } from "../../statsExplorer/explorerModel";
import { Missing, ProvTag, RankedBar, SectionHead } from "../Pink";

// The season report as a section of the player page (it was its own page at
// /players/:id/report). Same feed and the same buildReport as that page, via
// useSeasonReport; this season or last, picked with ?season= as before.

const label = (season: number) => `${season}/${String((season + 1) % 100).padStart(2, "0")}`;

export function PinkSeasonReport({ playerId, name, current }: { playerId: number; name: string; current: number }) {
  const [params, setParams] = useSearchParams();
  const season = Number(params.get("season")) || current;
  const { payload, report } = useSeasonReport(playerId, season, current, name);

  const pick = (s: number) => {
    const next = new URLSearchParams(params);
    if (s === current) next.delete("season"); else next.set("season", String(s));
    setParams(next, { replace: true, preventScrollReset: true });
  };

  return (
    <section id="season-report" className="pk-block pk-report" aria-labelledby="pk-report">
      <SectionHead id="pk-report" tag={<ProvTag kind="scope">PL only</ProvTag>}>Season report</SectionHead>
      <div className="pk-report__tools" role="group" aria-label="Season">
        {[current - 1, current].map((s) => (
          <button key={s} type="button" className="pk-seg" aria-pressed={season === s} onClick={() => pick(s)}>{label(s)}</button>
        ))}
      </div>

      {payload === undefined && <p className="pk-status" aria-busy="true">Loading the season report…</p>}
      {payload === null && <p className="pk-status" role="alert">The season's stats couldn't be loaded. Try again in a minute.</p>}
      {payload && !report && <p className="pk-status"><Missing>No Premier League stats for him in {label(season)}.</Missing></p>}
      {report && <ReportBody report={report} />}
    </section>
  );
}

function ReportBody({ report }: { report: Report }) {
  return (
    <>
      <p className="pk-report__summary">{report.summary.join(" ")}</p>
      {report.smallSample && <p className="pink-note">Only {report.minutes.toLocaleString("en-GB")} league minutes so far, so these ranks can swing on a game or two.</p>}

      <dl className="pk-facts pk-facts--four">
        {report.headline.map((h) => (
          <div key={h.label}><dt>{h.label}</dt><dd>{h.value === "–" ? <Missing>None</Missing> : h.value}</dd></div>
        ))}
      </dl>

      {report.ranked && (
        <div className="pk-cols pk-cols--even">
          <ListPanel title="Strengths" rows={report.strengths} report={report} empty="Nothing at the 80th percentile or above yet." />
          <ListPanel title="Weaker areas" rows={report.weaker} report={report} empty="Nothing below the 25th percentile." />
        </div>
      )}

      {report.sections.map((s, i) => (
        <div key={s.title} className="pk-block">
          <SectionHead as="h3" id={`pk-report-${i}`} small>{s.title}</SectionHead>
          <div className="pink-scroll-x">
            <table className="pink-table pk-report__table" aria-labelledby={`pk-report-${i}`}>
              <thead>
                <tr>
                  <th scope="col">Stat</th><th scope="col">Season</th><th scope="col">Per 90</th>
                  {report.ranked && <><th scope="col" className="pk-report__pct">Among {report.positionName}</th><th scope="col">Rank</th></>}
                </tr>
              </thead>
              <tbody>
                {s.rows.map((r) => (
                  <tr key={r.stat.key}>
                    <th scope="row" title={r.stat.help}>{r.stat.label}</th>
                    <td>{r.total == null ? <Missing>Not available</Missing> : r.totalDisplay}</td>
                    <td>{!r.per90 ? "–" : r.value == null ? <Missing>Not available</Missing> : r.display}</td>
                    {report.ranked && (
                      <>
                        <td className="pk-report__pct">
                          {r.pct == null ? <Missing>Not ranked</Missing>
                            : <RankedBar value={Math.max(r.pct, 2)} max={100} display={ordinal(Math.round(r.pct))} label={`${ordinal(Math.round(r.pct))} percentile among ${report.positionName}`} />}
                        </td>
                        <td>{r.rank ? `${ordinal(r.rank)} of ${report.group}` : <Missing>Not ranked</Missing>}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <p className="pink-note">
        {report.ranked
          ? `Compared with the ${report.group} ${report.positionName} who played at least ${report.minMinutes.toLocaleString("en-GB")} Premier League minutes in ${report.seasonLabel}. `
          : ""}
        Refreshed overnight. Per 90 where it applies; a dash means the stat is a season figure only.
      </p>
    </>
  );
}

function ListPanel({ title, rows, report, empty }: { title: string; rows: ReportRow[]; report: Pick<Report, "group" | "positionName">; empty: string }) {
  const id = `pk-list-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id}>
      <SectionHead as="h3" id={id} small>{title}</SectionHead>
      {rows.length === 0 ? <p className="pk-status"><Missing>{empty}</Missing></p> : (
        <ul className="pk-list">
          {rows.map((r) => (
            <li key={r.stat.key}>
              <span className="pk-list__stat">{r.stat.label}</span>
              <b>{r.display}{r.per90 && <small> per 90</small>}</b>
              <em>{rankText(r, report)}</em>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

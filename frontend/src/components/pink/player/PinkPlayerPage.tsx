import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { direction, usePriceChange, usePriceChanges } from "../../../hooks/usePriceChanges";
import { POSITION_WORD, summary, type LogRow, type PlayerData } from "../../../pages/playerPageModel";
import { compById } from "../../match/competitions";
import { Countdown } from "../../priceChange/PriceChange";
import { StatSheet, useWatch } from "../../statsExplorer/StatSheet";
import { EstimateBox, Missing, ProvTag, RankedBar, SectionHead } from "../Pink";
import { PinkSeasonReport } from "./PinkSeasonReport";
import "./PinkPlayerPage.css";

// The player page in The Pink (Design.md; mock: .impeccable/mocks/the-pink/
// player.html). Same payload as the classic page, printed as a feature: the
// name as the lead, FPL's facts, how he compares, what's next, the price
// estimate, the game log, his season report and the full stat sheet.

const POSITION_PLURAL: Record<string, string> = { GKP: "Goalkeepers", DEF: "Defenders", MID: "Midfielders", FWD: "Forwards" };

// FPL's availability codes, in words.
const STATUS_WORD: Record<string, string> = { a: "Available", d: "Doubtful", i: "Injured", s: "Suspended", u: "Unavailable", n: "Not available" };

const LOG_PREVIEW = 5;
const isLeague = (competitionId: number) => compById(competitionId).group === "league";

export function PinkPlayerPage() {
  const { playerId } = useParams();
  const [data, setData] = useState<PlayerData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null); setError(null);
    fetch(`/api/players/${playerId}/page/`)
      .then((r) => { if (!r.ok) throw new Error(r.status === 404 ? "We don't have this player." : "Something went wrong loading this player. Try again in a minute."); return r.json() as Promise<PlayerData>; })
      .then((d) => { if (alive) setData(d); })
      .catch((e: Error) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [playerId]);

  useEffect(() => { if (data) document.title = `${data.name} · AeroFPL`; }, [data]);

  if (error) {
    return (
      <main className="pink-sheet pk-player">
        <p className="pk-crumbs"><Link to="/players">Players</Link></p>
        <p className="pk-status" role="alert">{error} <Link to="/players">Back to Players</Link></p>
      </main>
    );
  }
  if (!data) return <main className="pink-sheet pk-player" aria-busy="true"><p className="pk-status">Loading the player…</p></main>;

  const flagged = data.status !== "a" && data.news;

  return (
    <main className="pink-sheet pk-player">
      <nav className="pk-crumbs" aria-label="Breadcrumb">
        <Link to="/players">Players</Link><span aria-hidden="true"> / </span>
        <span>{POSITION_PLURAL[data.position] ?? "Players"}</span>
        {data.team.id && <><span aria-hidden="true"> / </span><Link to={`/teams/${data.team.id}`}>{data.team.name}</Link></>}
      </nav>

      <Feature data={data} />
      {flagged && (
        <p className="pk-news" role="status">
          <ProvTag kind="official">{STATUS_WORD[data.status] ?? "Flagged"}</ProvTag>{" "}
          {data.news}{data.chance != null ? ` (${data.chance}% chance of playing next round).` : ""}
        </p>
      )}

      <div className="pk-cols">
        <section aria-labelledby="pk-fpl">
          <SectionHead id="pk-fpl" tag={<ProvTag kind="official" />}>In FPL this gameweek</SectionHead>
          <Facts data={data} />
          <PriceEstimate data={data} />
          <Fixtures data={data} />
        </section>
        <section aria-labelledby="pk-cmp">
          <Compare data={data} />
        </section>
      </div>

      <hr className="pink-band" />
      <div className="pk-cols">
        <section aria-labelledby="pk-games">
          <GameLog data={data} />
        </section>
        <section aria-labelledby="pk-comps">
          <Competitions data={data} />
        </section>
      </div>

      <hr className="pink-band" />
      <PinkSeasonReport playerId={data.id} name={data.short} current={data.season} />

      <hr className="pink-band" />
      <section className="pk-block pk-stats" aria-labelledby="pk-sheet">
        <SectionHead id="pk-sheet">Full stat sheet</SectionHead>
        <p className="pink-note">Every season stat, the same numbers as the Stats Explorer: Premier League, Champions League and both together.</p>
        <StatSheet playerId={data.id} />
      </section>
    </main>
  );
}

// ---- The lead: feature-size name, the deck, a halftone photo, the standfirst.

function Feature({ data }: { data: PlayerData }) {
  return (
    <article className="pk-feature" data-pink-lead>
      <h1>{data.short}</h1>
      <p className="pk-deck">
        {data.name !== data.short && <span>{data.name}</span>}
        {data.team.id ? <span><Link to={`/teams/${data.team.id}`}>{data.team.name}</Link></span> : null}
        <span>{POSITION_WORD[data.position] ?? data.position}</span>
        <span>{data.price != null ? `£${data.price.toFixed(1)}m` : <Missing>No price</Missing>}</span>
        <span>{STATUS_WORD[data.status] ?? "Status unknown"}</span>
      </p>
      <Photo code={data.code} />
      <p className="standfirst pk-standfirst">{summary(data)}</p>
      <Actions id={data.id} />
    </article>
  );
}

// The larger photo first, the small one if that fails, and nothing at all
// (not a broken image) if neither is there.
function Photo({ code }: { code: number }) {
  const sources = [
    `https://resources.premierleague.com/premierleague/photos/players/250x250/p${code}.png`,
    `https://resources.premierleague.com/premierleague25/photos/players/110x140/${code}.png`,
  ];
  const [at, setAt] = useState(0);
  if (at >= sources.length) return null;
  return (
    <figure className="pink-photo pk-photo">
      <img src={sources[at]} alt="" onError={() => setAt((n) => n + 1)} />
    </figure>
  );
}

// Watch (the Stats Explorer's watchlist) and compare (opens the explorer with
// him already picked for its comparison).
function Actions({ id }: { id: number }) {
  const [watched, toggle] = useWatch(id);
  return (
    <p className="pk-actions">
      <button type="button" className="pink-btn" aria-pressed={watched} onClick={toggle}>{watched ? "Watching" : "Watch him"}</button>
      <Link className="pk-link" to={`/stats?compare=${id}`}>Compare in Stats Explorer</Link>
    </p>
  );
}

// ---- FPL's own numbers.

function Facts({ data }: { data: PlayerData }) {
  const f = data.fpl;
  const facts: [string, React.ReactNode, string?][] = [
    ["Total points", f.points],
    ["Points a game", f.ppg.toFixed(1)],
    ["Form", f.form.toFixed(1), "FPL form"],
    ["League minutes", f.minutes.toLocaleString("en-GB")],
    ["Expected points, next gameweek", f.epNext != null ? f.epNext.toFixed(1) : <Missing>Not given</Missing>, "FPL's figure"],
    ["Owned by", `${data.ownership.toFixed(1)}%`],
    ["Transferred in", f.transfersInEvent.toLocaleString("en-GB"), "this gameweek"],
    ["Transferred out", f.transfersOutEvent.toLocaleString("en-GB"), "this gameweek"],
  ];
  return (
    <dl className="pk-facts">
      {facts.map(([k, v, s]) => <div key={k}><dt>{k}</dt><dd>{v}{s && <small>{s}</small>}</dd></div>)}
    </dl>
  );
}

// FPL's own price-change estimate, in the dashed box every estimate goes in.
function PriceEstimate({ data }: { data: PlayerData }) {
  const all = usePriceChanges();
  const change = usePriceChange(data.id);
  if (!all) return null;  // still loading
  const progress = change?.progress ?? null;
  const next = all.meta.deadlines[0];
  return (
    <div className="pk-price">
      <EstimateBox title="Price change" tag="FPL's estimate">
        {change == null || progress === null ? (
          <p className="pk-price__text"><Missing>No price-change estimate for him at the moment.</Missing></p>
        ) : (
          <>
            <p className="pk-price__text">
              <strong>{change.label}.</strong>{" "}
              {direction(change) === "hold" && Math.abs(progress) < 1
                ? `${data.short}'s price is not moving at the moment`
                : `${data.short} is ${Math.abs(progress).toFixed(0)}% of the way to a price ${progress >= 0 ? "rise" : "fall"}`}
              {data.price != null ? ` from £${data.price.toFixed(1)}m` : ""}, on FPL's own tracker.
            </p>
            <RankedBar
              value={Math.abs(progress)}
              max={100}
              display={`${Math.abs(progress).toFixed(0)}%`}
              label={`${Math.abs(progress).toFixed(0)}% of the way to a price ${progress >= 0 ? "rise" : "fall"}`}
              kind="estimate"
            />
          </>
        )}
        {change?.lockedUntil && <p className="pink-note">His price is locked until {new Date(change.lockedUntil).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}.</p>}
        {next && <p className="pink-note">Next price change <Countdown to={next} />.</p>}
      </EstimateBox>
    </div>
  );
}

// ---- What's next: five fixtures with a halftone difficulty strip and its number.

const TONE: Record<number, string> = { 1: "", 2: "pink-tone-20", 3: "pink-tone-40", 4: "pink-tone-80", 5: "pink-tone-solid" };

function Fixtures({ data }: { data: PlayerData }) {
  const next = data.upcoming.slice(0, 5);
  return (
    <div className="pk-block">
      <SectionHead id="pk-next" small>What's next</SectionHead>
      {next.length === 0 ? <p className="pink-note"><Missing>No upcoming games stored.</Missing></p> : (
        <>
          <ol className="pk-next" aria-labelledby="pk-next" style={{ gridTemplateColumns: `repeat(${next.length}, minmax(0, 1fr))` }}>
            {next.map((u) => (
              <li key={u.matchId}>
                <Link to={`/matches/${u.matchId}`}>
                  <span className="pk-next__gw">{u.gameweek != null && isLeague(u.competitionId) ? `GW${u.gameweek}` : u.competition}</span>
                  <span className="pk-next__opp" title={u.opp.name}>{u.opp.short || u.opp.name}</span>
                  <span className="pk-next__ha">{u.home ? "Home" : "Away"}</span>
                  {u.difficulty != null ? (
                    <>
                      <span className={`pk-fdr ${TONE[u.difficulty] ?? ""}`} aria-hidden="true" />
                      <span className="pk-next__d">Difficulty {u.difficulty}</span>
                    </>
                  ) : <span className="pk-next__d"><Missing>No FPL rating</Missing></span>}
                  <span className="pk-next__date">{new Date(u.kickoff).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</span>
                </Link>
              </li>
            ))}
          </ol>
          <p className="pk-key" aria-hidden="true">
            <span>FPL difficulty</span>
            <span><i className="pink-tone-20" />2 easy</span>
            <span><i className="pink-tone-40" />3</span>
            <span><i className="pink-tone-80" />4 hard</span>
            <span><i className="pink-tone-solid" />5</span>
          </p>
          <p className="pink-note">{data.team.name}'s next games in every competition. Difficulty is FPL's own 1 to 5 rating, given for league games only.</p>
        </>
      )}
    </div>
  );
}

// ---- How he compares: per 90 in the league, ranked within his position.

function Compare({ data }: { data: PlayerData }) {
  const c = data.compare;
  return (
    <>
      <SectionHead id="pk-cmp" tag={<ProvTag kind="scope">PL only</ProvTag>}>How he compares</SectionHead>
      {!c.qualified || !c.rows.length ? (
        <p className="pk-status"><Missing>Not enough league minutes yet to compare fairly.</Missing> He needs {c.minMinutes.toLocaleString("en-GB")}.</p>
      ) : (
        <ul className="pk-compare">
          {c.rows.map((r) => (
            <li key={r.key}>
              <p className="pk-compare__label">{r.label}</p>
              {r.value == null ? (
                // A number we don't have: say so, never a 0.0 and a rank.
                <p className="pk-compare__value"><Missing>Not available</Missing></p>
              ) : (
                <>
                  <p className="pk-compare__value">{r.value.toFixed(r.decimals)}</p>
                  {r.pct != null ? (
                    <RankedBar value={Math.max(r.pct, 2)} max={100} display={`better than ${r.pct}%`} label={`Better than ${r.pct}% of ${c.positionName}`} />
                  ) : <p className="pk-compare__rank"><Missing>Too few to rank</Missing></p>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="pink-note">
        Per 90 minutes in the league, ranked against the {c.poolSize} {c.positionName} with at least {c.minMinutes.toLocaleString("en-GB")} league minutes
        (40% of the league minutes so far, at least 270).
        {c.smallSample && ` He has under ${c.smallSampleMinutes} league minutes, so these can swing on a game or two.`}
      </p>
    </>
  );
}

// ---- The game log. On a phone the opponent stays pinned while the rest of
// the row scrolls sideways; opponent, result and points come first.

function GameLog({ data }: { data: PlayerData }) {
  const [all, setAll] = useState(false);
  const rows = [...data.log].reverse();
  const shown = all ? rows : rows.slice(0, LOG_PREVIEW);
  return (
    <>
      <SectionHead id="pk-games" small>{all || rows.length <= LOG_PREVIEW ? "Every game" : "Last five games"}</SectionHead>
      {rows.length === 0 ? <p className="pk-status"><Missing>No matches stored for him this season.</Missing></p> : (
        <div className="pink-scroll-x pk-log-scroll" role="region" aria-labelledby="pk-games" tabIndex={0}>
          <table className="pink-table pk-log">
            <thead>
              <tr>
                <th scope="col">Opponent</th><th scope="col">Result</th><th scope="col">Points</th>
                <th scope="col">GW</th><th scope="col">Mins</th><th scope="col">Goals</th><th scope="col">Assists</th>
                <th scope="col">xG</th><th scope="col">xA</th><th scope="col">Date</th>
              </tr>
            </thead>
            <tbody>{shown.map((r) => <LogLine key={r.matchId} r={r} />)}</tbody>
          </table>
        </div>
      )}
      {rows.length > LOG_PREVIEW && (
        <button type="button" className="pk-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? `Show the last ${LOG_PREVIEW} only` : `Show every game (${rows.length})`}
        </button>
      )}
      <p className="pink-note">Points are official FPL points, bonus included. Expected goals (xG) and assists (xA) are for league games only. Every competition he was in the squad for is listed.</p>
    </>
  );
}

function LogLine({ r }: { r: LogRow }) {
  const league = isLeague(r.competitionId);
  const blank = r.unused ? "" : null;  // he didn't play: leave the match stats empty
  return (
    <tr className={r.unused ? "pk-unused" : undefined}>
      <th scope="row">
        <Link to={`/matches/${r.matchId}`}>{r.home ? "v" : "at"} {r.opp.name}</Link>
        {!league && <small>{r.competition}</small>}
      </th>
      <td>{r.res ? `${r.res} ${r.gf}–${r.ga}` : <Missing>Not played</Missing>}</td>
      <td className="pk-log__pts">{r.fpl != null ? <><strong>{r.fpl}</strong>{r.bonus ? <small> incl. {r.bonus} bonus</small> : null}</> : <Missing>{league ? "Not recorded" : "Not FPL"}</Missing>}</td>
      <td>{r.gameweek ?? (league ? <Missing>Unknown</Missing> : "–")}</td>
      <td>{r.unused ? "Unused" : <>{r.minutes}{!r.started && <small> sub</small>}</>}</td>
      <td>{blank ?? r.goals}</td>
      <td>{blank ?? r.assists}</td>
      <td>{blank ?? (r.xg != null ? r.xg.toFixed(2) : <Missing>no xG</Missing>)}</td>
      <td>{blank ?? (r.xa != null ? r.xa.toFixed(2) : <Missing>no xA</Missing>)}</td>
      <td>{r.kickoff ? new Date(r.kickoff).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : <Missing>No date</Missing>}</td>
    </tr>
  );
}

// ---- His season in every competition, from the match records.

function Competitions({ data }: { data: PlayerData }) {
  return (
    <>
      <SectionHead id="pk-comps" small>His season, competition by competition</SectionHead>
      {data.byCompetition.length === 0 ? <p className="pk-status"><Missing>No appearances stored this season.</Missing></p> : (
        <div className="pink-scroll-x">
          <table className="pink-table pk-comps">
            <thead><tr><th scope="col">Competition</th><th scope="col">Apps</th><th scope="col">Starts</th><th scope="col">Mins</th><th scope="col">Goals</th><th scope="col">Assists</th></tr></thead>
            <tbody>
              {data.byCompetition.map((c) => (
                <tr key={c.competitionId}>
                  <th scope="row">{c.competition}</th><td>{c.apps}</td><td>{c.starts}</td><td>{c.minutes.toLocaleString("en-GB")}</td><td>{c.goals}</td><td>{c.assists}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="pink-note">Appearances, starts and minutes from the lineups, so this can run a game ahead of the season stats below.</p>
    </>
  );
}

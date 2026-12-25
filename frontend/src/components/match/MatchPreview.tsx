import { Link } from "react-router-dom";
import { availability, splitNews } from "../availability";
import { Crest } from "./icons";
import type { LikelySide, MatchData, TeamNewsSide, TeamRef } from "./matchModel";
import { shownLikelyXI, shownTeamNews, xiBasis, xiLines } from "./previewModel";

// Before kick-off: FPL's injury flags for both clubs, and (league matches) an
// estimated XI from recent starts. Neither is a confirmed team sheet, and each
// says so. Nothing is drawn when the match payload carries neither.

const day = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });

function NewsCard({ team, side }: { team: TeamRef; side: TeamNewsSide | null }) {
  return (
    <section className="mp-sheet" aria-label={`${team.name} team news`}>
      <h3><Crest team={team.id} />{team.name}</h3>
      {side === null ? <p className="mp-note">{team.name} are not in FPL, so there is no team news for them here.</p>
        : side.players.length === 0 ? <p className="mp-note">No players flagged.</p> : (
          <ul className="mp-news">
            {side.players.map((p) => {
              const flag = availability(p.status, p.chance);
              const { injury, detail } = splitNews(p.news);
              return (
                <li key={p.fplId}>
                  <span><Link to={`/players/${p.fplId}`}>{p.name}</Link><small>{p.position}</small></span>
                  {flag && <span className={`av-chip ${flag.tone}`} title={p.status === "d" && p.chance != null ? `${p.chance}% chance of playing, says FPL` : undefined}>{flag.text}</span>}
                  {(injury || detail) && <p>{injury}{injury && detail ? ". " : ""}{detail}</p>}
                </li>
              );
            })}
          </ul>
        )}
      {side?.updated && <p className="mp-note">Latest FPL update {day(side.updated)}.</p>}
    </section>
  );
}

function XiCard({ team, side }: { team: TeamRef; side: LikelySide | null }) {
  return (
    <section className="mp-sheet" aria-label={`${team.name} likely eleven, estimated`}>
      <h3><Crest team={team.id} />{team.name}</h3>
      {side === null ? <p className="mp-note">Not enough recent league games to estimate {team.name}'s team.</p> : (
        <>
          <ul className="mp-xi">
            {xiLines(side.players).map((line) => (
              <li key={line.code}>
                <span className="pos" title={line.label}>{line.code}</span>
                <span className="names">
                  {line.players.map((p) => {
                    const flag = availability(p.status, p.chance);
                    return (
                      <span key={p.fplId}>
                        <Link to={`/players/${p.fplId}`}>{p.name}</Link>
                        <small title={`Started ${p.starts} of the last ${side.games} league games`}>{p.starts}/{side.games}</small>
                        {flag && <span className={`av-chip ${flag.tone}`} title="Doubtful, says FPL">{flag.text === "Doubt" ? "Doubt" : `Doubt ${flag.text}`}</span>}
                      </span>
                    );
                  })}
                </span>
              </li>
            ))}
          </ul>
          <p className="mp-note">{xiBasis(side)}</p>
        </>
      )}
    </section>
  );
}

export function MatchPreview({ data }: { data: MatchData }) {
  const news = shownTeamNews(data), xi = shownLikelyXI(data);
  if (!news && !xi) return null;
  return (
    <>
      {news && (
        <>
          <div className="mp-sec-title"><div><h2>Team news</h2><p>Players FPL flags as injured, doubtful, suspended or not in the squad, with FPL's chance of playing. <span className="mp-badge">Official FPL</span></p></div></div>
          <div className="mp-pre"><NewsCard team={data.home} side={news.home} /><NewsCard team={data.away} side={news.away} /></div>
        </>
      )}
      {xi && (
        <>
          <div className="mp-sec-title"><div><h2>Likely XI <span className="mp-badge">Estimated</span></h2><p>The eleven who started most often in each club's recent league games, leaving out players FPL flags as unavailable. Numbers show starts, for example 4/5. This is not a confirmed team.</p></div></div>
          <div className="mp-pre"><XiCard team={data.home} side={xi.home} /><XiCard team={data.away} side={xi.away} /></div>
        </>
      )}
    </>
  );
}

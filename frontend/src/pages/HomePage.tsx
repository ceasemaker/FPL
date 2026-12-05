import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLandingData } from "../hooks/useLandingData";
import { useBestValuePlayers, useTop100Template } from "../hooks/useTop100Data";
import { PlayerModal } from "../components/PlayerModal";
import { compById } from "../components/match/competitions";
import { Crest } from "../components/match/icons";
import { PriceChangeBadge } from "../components/priceChange/PriceChange";
import { SquadPitch, type Squad, type SquadPlayer } from "../components/SquadPitch";
import type { CaptainRecord, PlayerMover, ValuePlayer } from "../types";
import { isPink } from "../edition";
import "./HomePage.css";

interface Fixture { event:number; opponent:string|null; location:"H"|"A"; difficulty:number|null }
interface FixtureTeam { team_id:number; team_name:string; team_short_name:string; fixtures:Fixture[]; avg_difficulty:number|null }
interface FixtureResponse { start_gameweek:number; teams:FixtureTeam[] }
const positions:Record<string,string>={goalkeepers:"GK",defenders:"DEF",midfielders:"MID",forwards:"FWD"};

// The Pink preview (src/edition.ts) prints its own deadline-first Home; the
// classic Home below is untouched. Loaded on demand so classic visitors
// never download it.
const PinkHome=lazy(()=>import("../components/pink/home/PinkHome").then(m=>({default:m.PinkHome})));

export function HomePage(){
  return isPink?<Suspense fallback={null}><PinkHome/></Suspense>:<ClassicHome/>;
}

function ClassicHome(){
  const navigate=useNavigate();
  const {data,isLoading,error}=useLandingData();
  const {data:elite}=useTop100Template();
  const {data:values}=useBestValuePlayers();
  const [fixtures,setFixtures]=useState<FixtureResponse|null>(null);
  const [modalPlayerId,setModalPlayerId]=useState<number|null>(null);
  const [search,setSearch]=useState("");

  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/fixtures/ticker/?horizon=5",{signal:controller.signal})
      .then(r=>r.ok?r.json():Promise.reject(new Error("Fixtures unavailable")))
      .then(setFixtures)
      .catch(e=>{if(e.name!=="AbortError")console.error(e)});
    return()=>controller.abort();
  },[]);

  // `current_gameweek` on /api/landing/ is the newest gameweek we hold stats
  // for, i.e. the latest COMPLETED gameweek, while the fixtures ticker starts
  // at the next gameweek to be played. Every snapshot that carries its own
  // gameweek has to be checked against the completed one before it can be
  // presented as current, otherwise the page silently mixes seasons.
  const latestCompletedGw=data?.current_gameweek??null;
  const nextGw=fixtures?.start_gameweek??null;
  const eliteGw=elite?.game_week??null;
  const eliteIsCurrent=eliteGw!==null&&latestCompletedGw!==null&&eliteGw===latestCompletedGw;

  const captain=data?.captain_recommendation??null;
  const captainOnHold=data?.captain_status==="unvalidated";
  const easiest=useMemo(()=>fixtures?.teams.filter(t=>t.avg_difficulty!==null).sort((a,b)=>(a.avg_difficulty??9)-(b.avg_difficulty??9))[0],[fixtures]);

  const allValuePlayers=useMemo<ValuePlayer[]>(()=>{
    if(!values)return[];
    return[...values.goalkeepers,...values.defenders,...values.midfielders,...values.forwards];
  },[values]);
  const watchlist=useMemo(()=>{
    if(!values)return[];
    return Object.entries({goalkeepers:values.goalkeepers,defenders:values.defenders,midfielders:values.midfielders,forwards:values.forwards})
      .flatMap(([group,players])=>players.slice(0,2).map(p=>({...p,position:positions[group]})))
      .sort((a,b)=>b.value_score-a.value_score)
      .slice(0,3);
  },[values]);

  const movers=[...(data?.movers.price.risers??[]).slice(0,2),...(data?.movers.price.fallers??[]).slice(0,1)];
  const moveCount=(data?.movers.price.risers.length??0)+(data?.movers.price.fallers.length??0);

  if(error)return <main className="command-page"><div className="command-error">Dashboard data could not be loaded.</div></main>;

  return <main className="command-page">
    <header className="command-toolbar">
      <form className="command-search" onSubmit={(event)=>{event.preventDefault();if(search.trim())navigate(`/players?search=${encodeURIComponent(search.trim())}`)}}><span>⌕</span><input aria-label="Search players" placeholder="Search players…" value={search} onChange={event=>setSearch(event.target.value)}/></form>
      <Link className="gameweek-select" to="/fixtures"><span>□</span> Next: Gameweek {nextGw??"—"}<span>›</span></Link>
    </header>

    <div className="command-heading">
      <div>
        <h1>FPL Command Centre</h1>
        <p>Planning Gameweek {nextGw??"—"} · data through GW{latestCompletedGw??"—"}</p>
      </div>
    </div>

    <p className="freshness-strip" role="status">
      <strong>Data status</strong>
      <span>Official FPL snapshot {data?.pulse.last_updated ? new Date(data.pulse.last_updated).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "not yet available"}</span>
      <span>Results through GW{latestCompletedGw??"—"}</span>
      <span>Fixtures GW{nextGw??"—"} onward</span>
    </p>

    {eliteGw!==null&&!eliteIsCurrent&&
      <p className="freshness-note" role="status">
        Elite-manager data is from GW{eliteGw}; the latest completed gameweek is GW{latestCompletedGw??"—"}. Captaincy and template signals are hidden until that sync catches up.
      </p>}

    <div className="command-layout"><section className="command-main">
      {captain
        ? <article className="captain-hero">
            <div className="captain-copy">
              <span className="eyebrow">Model captain pick for GW{captain.game_week}{captain.experimental&&<b className="captain-experimental">Experimental</b>}</span>
              <h2>Captain <em>{captain.web_name}</em></h2>
              <div className="captain-metrics">
                <div><strong>{captain.predicted_points.toFixed(1)}</strong><span>projected points</span></div>
                <div><strong>{(captain.predicted_points*2).toFixed(1)}</strong><span>captain total</span></div>
                <div className="best-fixture"><b>♜</b><span><strong>{easiest?.team_short_name??"—"}</strong> best fixture run</span></div>
              </div>
            </div>
            {captain.image_url&&<img className="captain-image" src={captain.image_url} alt={captain.web_name}/>}
            <div className="hero-slash"/>
          </article>
        : null}
      {captain&&data?.captain_record&&<CaptainRecordCard record={data.captain_record}/>}
      {captain
        ? null
        : <article className="captain-hero">
            <div className="captain-copy">
              <span className="eyebrow">Captain forecast for GW{nextGw??"—"}</span>
              <h2>Captain pick <em>{isLoading?"loading…":captainOnHold?"on hold":"unavailable"}</em></h2>
              <div className="captain-metrics">
                {captainOnHold
                  ? <div className="captain-hold"><span>Our points model hasn't been validated against past gameweeks yet, so we're not naming a captain.</span></div>
                  : <><div><strong>—</strong><span>projected points</span></div>
                    <div><strong>—</strong><span>captain total</span></div></>}
                <div className="best-fixture"><b>♜</b><span><strong>{easiest?.team_short_name??"—"}</strong> best fixture run</span></div>
              </div>
            </div>
            <div className="hero-slash"/>
          </article>}

      <SquadsCard/>

      <div className="command-middle">
        <article className="command-card outlook-card">
          <CardTitle title="Five-Week Outlook" subtitle={`${easiest?.team_name??"Best fixture run"} · fixture difficulty`}/>
          <div className="outlook-chart">{(easiest?.fixtures??Array.from({length:5},(_,i)=>({event:i,difficulty:null,opponent:"—",location:"H" as const}))).map(f=>{
            const score=f.difficulty?6-f.difficulty:1;
            return <div className="outlook-column" key={f.event}>
              <span className="outlook-score">{f.difficulty??"—"}</span>
              <div className="outlook-bar" style={{height:`${score*13}%`}}/>
              <strong>GW{f.event||"—"}</strong>
              <small>{f.opponent} ({f.location})</small>
            </div>;
          })}</div>
        </article>
        <ComingUp/>
      </div>

      <article className="command-card watch-card">
        <CardTitle title="Players to Watch" subtitle="Best recent value scores" action="View all" href="/players"/>
        <div className="watch-table">
          <div className="watch-head"><span>Player</span><span>Team</span><span>Position</span><span>Price</span><span>Form</span><span>Value</span></div>
          {watchlist.map(p=>{
            const filled=Math.max(0,Math.min(5,Math.round(p.form)));
            return <button className="watch-row" key={p.athlete_id} onClick={()=>setModalPlayerId(p.athlete_id)}>
              <span className="watch-player">{p.image_url?<img src={p.image_url} alt=""/>:<i>{p.web_name[0]}</i>}<strong>{p.web_name}</strong><PriceChangeBadge athleteId={p.athlete_id}/></span>
              <span>{p.team_short_name}</span>
              <span>{p.position}</span>
              <span>{p.now_cost_display}</span>
              <span className="form-blocks" aria-label={`Form ${p.form}`}>{Array.from({length:5},(_,i)=><i key={i} className={i<filled?undefined:"off"}/>)}</span>
              <strong>{p.value_score.toFixed(2)}</strong>
            </button>;
          })}
        </div>
      </article>
    </section>

    <aside className="command-rail">
      <article className="command-card snapshot-card">
        <CardTitle title="Gameweek Pulse"/>
        {data?.deadline&&<Deadline gameweek={data.deadline.gameweek} time={data.deadline.time}/>}
        <div className="snapshot-grid">
          <div><strong>{latestCompletedGw??"—"}</strong><span>Latest completed GW</span></div>
          <div><strong>{data?.pulse.total_points_current?.toLocaleString()??"—"}</strong><span>Points tracked</span></div>
          <div><strong>{moveCount}</strong><span>Price moves</span></div>
        </div>
      </article>

      <article className="command-card signal-card">
        <CardTitle title="Elite Signals" subtitle={eliteIsCurrent?`Top managers · GW${eliteGw}`:undefined}/>
        {eliteIsCurrent
          ? (elite?.most_captained??[]).slice(0,3).map(p=>
              <div className="signal-row" key={p.athlete_id}>
                <div><strong>{p.web_name}</strong><span>Captaincy</span></div>
                <div className="signal-track"><i style={{width:`${Math.min(100,p.percentage)}%`}}/></div>
                <b>{p.percentage.toFixed(0)}%</b>
              </div>)
          : <p className="card-empty">Awaiting a current-gameweek elite-manager sync{eliteGw!==null?` · last synced GW${eliteGw}`:""}.</p>}
      </article>

      <article className="command-card movers-card">
        <CardTitle title="Top Movers" action="View all" href="/price-monitor"/>
        {movers.map((p,i)=><MoverRow key={`${p.id}-${i}`} player={p} onClick={setModalPlayerId}/>)}
      </article>

      <article className="command-card latest-card">
        <CardTitle title="Latest News" action="Review flagged players" href="/players?status=flagged"/>
        {(data?.news??[]).slice(0,3).map(item=>
          <button className="latest-row" key={item.id} onClick={()=>setModalPlayerId(item.id)}>
            <span className="news-status">+</span>
            <div><strong>{item.web_name} ({item.team})</strong><p>{item.news}</p></div>
          </button>)}
      </article>
    </aside></div>

    {isLoading&&<div className="command-loading">Loading live intelligence…</div>}
    {modalPlayerId!==null&&<PlayerModal playerId={modalPlayerId} onClose={()=>setModalPlayerId(null)}/>}
  </main>;
}

// The next deadline as a countdown that keeps itself current.
function Deadline({gameweek,time}:{gameweek:number;time:string}){
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{const t=window.setInterval(()=>setNow(Date.now()),30_000);return()=>window.clearInterval(t);},[]);
  const ms=new Date(time).getTime()-now;
  const h=Math.floor(ms/3_600_000),d=Math.floor(h/24);
  const left=ms<=0?"passed":d>=1?`${d}d ${h%24}h`:`${h}h ${Math.floor((ms%3_600_000)/60_000)}m`;
  return <div className="deadline-row" role="timer" aria-label={`Gameweek ${gameweek} deadline`}>
    <span>GW{gameweek} deadline</span>
    <b>{left}</b>
    <small>{new Date(time).toLocaleString([],{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}</small>
  </div>;
}

function CardTitle({title,subtitle,action,href}:{title:string;subtitle?:string;action?:string;href?:string}){
  return <header className="command-card-title">
    <div><h3>{title}</h3>{subtitle&&<p>{subtitle}</p>}</div>
    {action&&href&&<Link to={href}>{action} ›</Link>}
  </header>;
}

function MoverRow({player,onClick}:{player:PlayerMover;onClick:(id:number)=>void}){
  const rising=player.change_label.includes("↑");
  return <button className="mover-row" onClick={()=>onClick(player.id)}>
    {player.image_url?<img src={player.image_url} alt=""/>:<span className="player-fallback">{player.first_name[0]}</span>}
    <div><strong>{player.first_name} {player.second_name}</strong><small>{player.team} · £{((player.now_cost??0)/10).toFixed(1)}m</small></div>
    <b className={rising?"positive":"negative"}>{rising?"▲":"▼"} £{Math.abs(player.value/10).toFixed(1)}m</b>
  </button>;
}

// The captain pick's track record, in words first: how it did in the backtest
// against simple rules, and how its live picks have scored this season.
function CaptainRecordCard({record}:{record:CaptainRecord}){
  const b=record.backtest;
  const signed=(v:number|null)=>v===null?"—":`${v>=0?"+":"−"}${Math.abs(v).toFixed(1)}`;
  return <article className="command-card captain-record">
    {b&&b.versus.length>0&&<ul className="captain-record-list">
      {b.versus.map(v=><li key={v.rule}>
        <span>vs {v.label}{v.required?"":" (for reference)"}</span>
        <b className={v.difference!==null&&v.low!==null&&v.low>0?"positive":v.difference!==null&&v.high!==null&&v.high<0?"negative":""}>{signed(v.difference)}</b>
      </li>)}
    </ul>}
    <Link className="captain-record-link" to="/model-lab">Full record in Model Lab</Link>
  </article>;
}

// Two full squads on the pitch, one at a time: the team the top 100 managers
// own most, and the most FPL points in each position this season. FPL's squad
// shape and formations, but no budget or three-per-club limit.
interface EliteSquadPlayer extends SquadPlayer { owned: number; started: number }
interface HomeSquads { top100: (Squad<EliteSquadPlayer> & { gameweek: number; managers: number; freeHit: number }) | null; season: (Squad & { points: number }) | null }
interface ManagerSquadPlayer extends SquadPlayer { gwPoints: number | null }
interface TopManager { entry: number; rank: number; name: string; team: string; total: number; gwTotal: number; chip: string | null; xi: number[]; bench: number[]; captain: number | null; vice: number | null }
interface TopManagers { top100: { gameweek: number; players: Record<string, ManagerSquadPlayer>; managers: TopManager[] } | null }
const CHIPS: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain", manager: "Assistant Manager" };
function SquadsCard(){
  const [data,setData]=useState<HomeSquads|null>(null);
  const [failed,setFailed]=useState(false);
  const [view,setView]=useState<"top100"|"managers"|"season">("top100");
  useEffect(()=>{
    fetch("/api/home/squads/").then(r=>r.ok?r.json():Promise.reject(new Error(`HTTP ${r.status}`))).then(setData).catch(()=>setFailed(true));
  },[]);
  const top=data?.top100??null, season=data?.season??null;
  const subtitle=view==="managers"?undefined:view==="top100"
    ?top?`The players most owned by the top 100 managers in their GW${top.gameweek} squads${top.freeHit?` (the ${top.freeHit} on Free Hit counted with their GW${top.gameweek-1} team)`:""}. Starters are the ones they start most, the captain the one they captain most.${top.managers<100?` Counts ${top.managers} of the 100: Free Hit managers with no GW${top.gameweek-1} team stored are left out.`:""}`:undefined
    :season?`The most FPL points in each position so far, whatever the club or price. The starting XI has scored ${season.points} points.`:undefined;
  return <article className="command-card squads-card">
    <header className="command-card-title">
      <div><h3>{view==="top100"?"Top 100 team":view==="managers"?"Top 100 managers":"Team of the season"}</h3>{subtitle&&<p>{subtitle}</p>}</div>
      <div className="aero-segmented" role="group" aria-label="Which team">
        <button type="button" aria-pressed={view==="top100"} onClick={()=>setView("top100")}>Top 100</button>
        <button type="button" aria-pressed={view==="managers"} onClick={()=>setView("managers")}>Managers</button>
        <button type="button" aria-pressed={view==="season"} onClick={()=>setView("season")}>Season</button>
      </div>
    </header>
    {view==="managers"&&<TopManagersBrowser/>}
    {view!=="managers"&&failed&&<p className="card-empty">The teams couldn't be loaded.</p>}
    {view!=="managers"&&!failed&&!data&&<p className="card-empty">Loading the teams…</p>}
    {data&&view==="top100"&&(top
      ?<SquadPitch squad={top} stat={p=>`${p.owned}%`} describe={p=>`owned by ${p.owned}% of the top 100, started by ${p.started}%`}/>
      :<p className="card-empty">No top 100 squads synced yet.</p>)}
    {data&&view==="season"&&(season
      ?<SquadPitch squad={season} stat={p=>`${p.points} pts`} describe={p=>`${p.points} points this season`}/>
      :<p className="card-empty">No points recorded yet this season.</p>)}
  </article>;
}

// The top 100 managers one at a time: each one's own squad for the gameweek,
// as they picked it (a Free Hit squad included). Loaded the first time it opens.
function TopManagersBrowser(){
  const [data,setData]=useState<TopManagers["top100"]|undefined>(undefined);
  const [failed,setFailed]=useState(false);
  const [at,setAt]=useState(0);
  useEffect(()=>{
    fetch("/api/home/top100-managers/").then(r=>r.ok?r.json():Promise.reject(new Error(`HTTP ${r.status}`))).then((d:TopManagers)=>setData(d.top100)).catch(()=>setFailed(true));
  },[]);
  if(failed)return <p className="card-empty">The managers' teams couldn't be loaded.</p>;
  if(data===undefined)return <p className="card-empty">Loading the managers' teams…</p>;
  if(!data||data.managers.length===0)return <p className="card-empty">No top 100 squads synced yet.</p>;
  const m=data.managers[Math.min(at,data.managers.length-1)];
  const squad={players:[...m.xi,...m.bench].map(id=>data.players[id]).filter(Boolean),xi:m.xi,bench:m.bench,captain:m.captain??-1,vice:m.vice??-1};
  const step=(n:number)=>setAt(i=>(i+n+data.managers.length)%data.managers.length);
  return <>
    <p className="squads-note">Each manager's own GW{data.gameweek} squad, as they picked it. The number under each player is what they scored in GW{data.gameweek}.</p>
    <div className="manager-step">
      <button type="button" className="manager-arrow" onClick={()=>step(-1)} aria-label="Previous manager">‹</button>
      <select className="aero-select" aria-label="Choose a manager" value={at} onChange={e=>setAt(Number(e.target.value))}>
        {data.managers.map((x,i)=><option key={x.entry} value={i}>{x.rank}. {x.name} ({x.team})</option>)}
      </select>
      <button type="button" className="manager-arrow" onClick={()=>step(1)} aria-label="Next manager">›</button>
    </div>
    <p className="manager-line">
      <span><b>{m.total.toLocaleString()}</b> points · rank {m.rank}</span>
      <span>GW{data.gameweek}: <b>{m.gwTotal}</b></span>
      {m.chip&&<span className="manager-chip">{CHIPS[m.chip]??m.chip}</span>}
      <Link to={`/analyse?manager=${m.entry}`}>Full history ›</Link>
    </p>
    <SquadPitch squad={squad} stat={p=>p.gwPoints==null?"–":`${p.gwPoints} pts`} describe={p=>p.gwPoints==null?"no GW points yet":`${p.gwPoints} points in GW${data.gameweek}`}/>
  </>;
}

// The next games for the Premier League clubs in every competition, each
// opening its Match page; the full calendar is one click away.
interface UpNext { matchId: string; kickoff: string; competitionId: number; competition: string; home: { id: string; short: string }; away: { id: string; short: string }; status: string }
function ComingUp() {
  const [rows, setRows] = useState<UpNext[] | null>(null);
  useEffect(() => {
    const today = new Date().toLocaleDateString("en-CA");
    fetch(`/api/matches/calendar/?start=${today}&days=10`).then((r) => (r.ok ? r.json() : null))
      .then((d) => setRows(d ? (d.matches as UpNext[]).filter((m) => m.status === "upcoming" && new Date(m.kickoff) > new Date()).slice(0, 5) : []))
      .catch(() => setRows([]));
  }, []);
  return <article className="command-card fixtures-brief">
    <CardTitle title="Coming up" subtitle="Every competition" action="Calendar" href="/matches"/>
    <div className="fixture-list">
      {rows === null && <p className="card-empty">Loading the next games…</p>}
      {rows?.length === 0 && <p className="card-empty">No games in the next ten days.</p>}
      {rows?.map((m) => {
        const comp = compById(m.competitionId, m.competition);
        return <Link className="fixture-row upnext-row" key={m.matchId} to={`/matches/${m.matchId}`}>
          <span className={`club-chip upnext-tag c-${comp.group}`}>{comp.tag}</span>
          <div><strong><Crest team={m.home.id}/>{m.home.short} v {m.away.short}<Crest team={m.away.id}/></strong><small>{new Date(m.kickoff).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</small></div>
        </Link>;
      })}
    </div>
  </article>;
}


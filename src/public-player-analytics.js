// Analytics derived only from completed recorded matches and their individual bag entries.
import {includesPlayer,participated,roundSide,playerStats} from "./player-statistics.js";
import {buildLeaderboard} from "./leaderboard.js";
import {formatLeagueDate} from "./public-discovery-utils.js";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const team=t=>Array.isArray(t)?t:[t];
const isDoubles=m=>Array.isArray(m.a)&&Array.isArray(m.b);
const resultWin=(m,id)=>includesPlayer(m.scoreA>m.scoreB?m.a:m.b,id);
const pct=(a,b)=>b?100*a/b:null;
const fmt=(n,d=1,suffix="")=>n==null?"—":Number(n).toFixed(d)+suffix;
export function playerAnalytics({playerId,players,matches,scorecards,eventById=()=>null,format="all"}){
 const finals=matches.filter(m=>m.status==="Final"&&(format==="all"||(format==="doubles"?isDoubles(m):!Array.isArray(m.a)&&!Array.isArray(m.b))));
 // Group by known tournament date, preserving original recorded order for unknown dates.
 const ordered=finals.map((m,i)=>({m,i,date:eventById(m.eventId)?.date||""})).sort((a,b)=>a.date.localeCompare(b.date)||a.i-b.i);
 const played=ordered.map(x=>x.m).filter(m=>participated(m,playerId));
 const ids=new Set(played.map(m=>m.id));
 const cards=scorecards.filter(r=>ids.has(r.matchId));
 const byMatch=new Map();for(const r of cards){if(!byMatch.has(r.matchId))byMatch.set(r.matchId,[]);byMatch.get(r.matchId).push(r)}
 let bagsIn=0,bagsOn=0,bagsOff=0,validRounds=0;
 const roundTotals=new Map();
 for(const r of cards){
  const side=roundSide(r,playerId);if(!side)continue;
  const a=Number(r[side+"In"]),b=Number(r[side+"On"]);
  if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b<0||a+b>4)continue;
  bagsIn+=a;bagsOn+=b;bagsOff+=4-a-b;validRounds++;
  const t=roundTotals.get(r.matchId)||{points:0,rounds:0};t.points+=3*a+b;t.rounds++;roundTotals.set(r.matchId,t);
 }
 const totals=playerStats(played,cards,playerId);
 const opp=new Map();let streak=0,bestWinStreak=0,margin=0,runningWins=0,runningPoints=0,runningRounds=0,playedCount=0;
 const checkpoints=[],takeEvery=Math.max(1,Math.ceil(played.length/14));
 for(let i=0;i<ordered.length;i++){
  const {m,date}=ordered[i];if(!participated(m,playerId))continue;
  const won=resultWin(m,playerId),sideA=includesPlayer(m.a,playerId);
  playedCount++;runningWins+=Number(won);
  margin+=(sideA?m.scoreA-m.scoreB:m.scoreB-m.scoreA);
  streak=won?streak+1:0;bestWinStreak=Math.max(bestWinStreak,streak);
  const bag=roundTotals.get(m.id)||{points:0,rounds:0};runningPoints+=bag.points;runningRounds+=bag.rounds;
  for(const id of team(sideA?m.b:m.a)){
   const p=players.find(p=>String(p.id)===String(id));if(!p||String(id)===String(playerId))continue;
   const v=opp.get(id)||{id,name:p.name,games:0,wins:0,losses:0,points:0,rounds:0};
   v.games++;v.wins+=Number(won);v.losses+=Number(!won);v.points+=bag.points;v.rounds+=bag.rounds;opp.set(id,v);
  }
  if(playedCount===1||playedCount===played.length||playedCount%takeEvery===0){
   let csr=null;
   if(format!=="all"){
    const rating=buildLeaderboard(players,ordered.slice(0,i+1).map(x=>x.m),format).find(p=>String(p.id)===String(playerId));
    csr=rating?.qualified?rating.csr:null;
   }
   checkpoints.push({match:playedCount,date:formatLeagueDate(date),winPct:pct(runningWins,playedCount),ppr:runningRounds?runningPoints/runningRounds:null,csr});
  }
 }
 return {totals,bagsIn,bagsOn,bagsOff,validRounds,totalBags:validRounds*4,bestWinStreak,averageMargin:played.length?margin/played.length:null,opponents:[...opp.values()].sort((a,b)=>b.games-a.games||a.name.localeCompare(b.name)),checkpoints};
}
function chart(label,points,key,digits=1,suffix=""){
 const rows=points.filter(p=>Number.isFinite(p[key]));
 if(!rows.length)return '<article class="analytics-chart"><h3>'+label+'</h3><p>No recorded data for this format.</p></article>';
 const values=rows.map(p=>p[key]),last=values.at(-1),lo=Math.min(...values),hi=Math.max(...values),pad=Math.max((hi-lo)*.15,key==="csr"?10:0.5),low=Math.max(0,lo-pad),high=hi+pad;
 const x=p=>18+(p.match-rows[0].match)/Math.max(1,rows.at(-1).match-rows[0].match)*284;
 const y=p=>88-(p[key]-low)/(high-low||1)*66;
 const line=rows.map(p=>x(p).toFixed(1)+","+y(p).toFixed(1)).join(" ");
 return '<article class="analytics-chart"><div class="analytics-chart-head"><h3>'+label+'</h3><strong>'+fmt(last,digits,suffix)+'</strong></div><svg role="img" aria-label="'+esc(label)+' progression from '+esc(fmt(values[0],digits,suffix))+' to '+esc(fmt(last,digits,suffix))+'" viewBox="0 0 320 106"><path d="M18 22H302 M18 55H302 M18 88H302" stroke="#c9d6e1" stroke-dasharray="3 4" fill="none"/><polyline points="'+line+'" stroke="#b71d3c" stroke-width="3" fill="none" stroke-linejoin="round" stroke-linecap="round"/>'+rows.map(p=>'<circle cx="'+x(p).toFixed(1)+'" cy="'+y(p).toFixed(1)+'" r="3.1" fill="#173d64"><title>Match '+p.match+': '+esc(fmt(p[key],digits,suffix))+'</title></circle>').join("")+'</svg><div class="analytics-chart-axis"><span>Match '+rows[0].match+'</span><span>Match '+rows.at(-1).match+'</span></div></article>';
}
const metric=(label,value,sub="")=>'<div class="hub-detail-metric"><span>'+label+'</span><strong>'+value+'</strong>'+(sub?'<small>'+sub+'</small>':"")+'</div>';
export function renderAnalytics(a,{format="all",opponentQuery=""}={}){
 const t=a.totals,bagTotal=a.totalBags;
 const bagMetrics=[["Bags In",a.bagsIn,"in"],["Bags On",a.bagsOn,"on"],["Bags Off",a.bagsOff,"off"]];
 const opp=a.opponents.filter(o=>o.name.toLowerCase().includes(opponentQuery.trim().toLowerCase())).slice(0,6);
 return '<div class="analytics-format" role="group" aria-label="Statistics Format">'+[["all","All Formats"],["singles","Singles"],["doubles","Doubles"]].map(([v,l])=>'<button data-action="statsformat:'+v+'" aria-pressed="'+(v===format)+'">'+l+'</button>').join("")+'</div><section class="analytics-panel"><div class="analytics-panel-heading"><h2>Competition Record</h2><span>'+t.games+' Completed Matches</span></div><div class="hub-detail-stats">'+metric("Wins",t.wins)+metric("Losses",t.losses)+metric("Win Percentage",fmt(pct(t.wins,t.games),1,"%"))+metric("Best Win Streak",a.bestWinStreak)+metric("Average Match Margin",fmt(a.averageMargin,1))+metric("Recorded Rounds",t.rounds)+'</div></section><section class="analytics-panel"><div class="analytics-panel-heading"><h2>Throwing Performance</h2><span>'+bagTotal+' Recorded Bags</span></div><div class="analytics-bag-grid">'+bagMetrics.map(([l,n,c])=>'<article class="analytics-bag"><span>'+l+'</span><strong>'+n.toLocaleString()+'</strong><small>'+fmt(pct(n,bagTotal),1,"%")+'</small></article>').join("")+'</div><div class="analytics-distribution" role="img" aria-label="Bag distribution">'+bagMetrics.map(([l,n,c])=>'<span class="bag-'+c+'" style="width:'+(pct(n,bagTotal)||0)+'%" title="'+l+'"></span>').join("")+'</div><div class="hub-detail-stats">'+metric("PPR",fmt(t.ppr,2))+metric("Opponent PPR",fmt(t.opponentPpr,2))+metric("DPR",fmt(t.dpr,2))+metric("Four-Baggers",t.fours)+metric("4-Bagger %",fmt(t.fourBagPct,1,"%"))+metric("Recorded Points",t.points)+'</div></section><section class="analytics-panel"><div class="analytics-panel-heading"><h2>Performance Progression</h2><span>Cumulative</span></div><div class="analytics-chart-grid">'+chart("PPR",a.checkpoints,"ppr",2)+chart("Win Percentage",a.checkpoints,"winPct",1,"%")+(format==="all"?'<article class="analytics-chart"><h3>CSR Progression</h3><p>Select Singles or Doubles to see format-specific rating progression.</p></article>':chart("CSR Progression",a.checkpoints,"csr",0))+'</div><p class="analytics-note">Reconstructed from recorded tournament dates and stored match order; not official historical rating snapshots.</p></section><section class="analytics-panel"><div class="analytics-panel-heading"><h2>Head-to-Head</h2><span>Opponent Matchups</span></div><label class="public-search">Search Opponent<input id="statsOpponentSearch" type="search" placeholder="Opponent Name" value="'+esc(opponentQuery)+'"></label><div class="analytics-opponents">'+(opp.length?opp.map(o=>'<article><strong>'+esc(o.name)+'</strong><span>'+o.games+' Matches</span><span>'+o.wins+'–'+o.losses+'</span><span>'+fmt(pct(o.wins,o.games),1,"%")+' Win</span><span>'+fmt(o.rounds?o.points/o.rounds:null,2)+' PPR</span></article>').join(""):'<p class="public-empty">No opponents match this search.</p>')+'</div><p class="analytics-note">Doubles opponents are counted individually for each opposing team member.</p></section>';
}

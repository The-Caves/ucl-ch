// Shared competition-only dashboard. No practice, contact, registration or account data.
import {includesPlayer,participated,roundSide} from "./player-statistics.js";
import {buildLeaderboard} from "./leaderboard.js";
import {formatLeagueDate,paginateResults,discoveryPager} from "./public-discovery-utils.js";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const team=t=>Array.isArray(t)?t:[t];
const doubles=m=>Array.isArray(m.a)&&Array.isArray(m.b);
const pct=(a,b)=>b?100*a/b:null;
const fmt=(n,d=1,suffix="")=>Number.isFinite(n)?Number(n).toFixed(d)+suffix:"—";
const unknown="unknown";
const tiers=["local","regional","state","national","open","unknown"];
const tierLabel=t=>t==="unknown"?"Unclassified":t.charAt(0).toUpperCase()+t.slice(1);
const monthLabel=m=>m===unknown?"Date Unavailable":new Intl.DateTimeFormat("en-US",{month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(m+"-01T00:00:00Z"));
const names=new Set(["year","month","venue","tournament","tier","opponent"]);
export const DEFAULT_STATS_FILTERS=Object.freeze(Object.fromEntries([...names].map(k=>[k,"all"])));
const dateKey=v=>/^\d{4}-(0[1-9]|1[0-2])-\d{2}/.test(String(v??""))?String(v).slice(0,10):"";
const validSide=(r,s)=>Number.isInteger(r[s+"In"])&&Number.isInteger(r[s+"On"])&&r[s+"In"]>=0&&r[s+"On"]>=0&&r[s+"In"]+r[s+"On"]<=4;
const blank=()=>({games:0,wins:0,losses:0,rounds:0,points:0,opponent:0,fours:0,bagsIn:0,bagsOn:0,bagsOff:0,margin:0,closeGames:0,closeWins:0,roundWin:0,roundTie:0,roundLoss:0,squared:0,distribution:Array(13).fill(0)});
function add(a,r){
 for(const key of Object.keys(a))if(key!=="distribution")a[key]+=r[key];
 for(let i=0;i<13;i++)a.distribution[i]+=r.distribution[i];return a;
}
function finish(a){
 const ppr=a.rounds?a.points/a.rounds:null;
 return {...a,ppr,opponentPpr:a.rounds?a.opponent/a.rounds:null,dpr:a.rounds?(a.points-a.opponent)/a.rounds:null,winPct:pct(a.wins,a.games),fourBagPct:pct(a.fours,a.rounds),averageMargin:a.games?a.margin/a.games:null,consistency:a.rounds?Math.sqrt(Math.max(0,a.squared/a.rounds-ppr*ppr)):null};
}
const aggregate=rows=>finish(rows.reduce((a,r)=>add(a,r.stats),blank()));
function group(rows,key,label){
 const map=new Map();
 for(const r of rows)for(const value of Array.isArray(r[key])?r[key]:[r[key]]){
  if(value==null)continue;
  if(!map.has(value))map.set(value,blank());add(map.get(value),r.stats);
 }
 return [...map].map(([id,a])=>({id,name:label(id),...finish(a)}));
}
function factsFor({playerId,players,matches,scorecards,eventById}){
 const playerNames=new Map(players.map(p=>[String(p.id),p.name]));
 const completed=matches.filter(m=>m.status==="Final"&&m.a!=null&&m.b!=null&&Number.isFinite(m.scoreA)&&Number.isFinite(m.scoreB)&&m.scoreA!==m.scoreB);
 const events=new Map();
 for(const m of completed)if(!events.has(m.eventId))events.set(m.eventId,eventById(m.eventId)||{});
 const ordered=completed.map((m,i)=>({m,i,date:dateKey(events.get(m.eventId)?.date)})).sort((a,b)=>(a.date||"0000").localeCompare(b.date||"0000")||a.i-b.i);
 const byMatch=new Map(),venueNames=new Map(),tournamentNames=new Map(),facts=[];
 for(const {m,date} of ordered){
  if(!participated(m,playerId))continue;
  const e=events.get(m.eventId)||{},sideA=includesPlayer(m.a,playerId);
  const opponents=team(sideA?m.b:m.a).map(String).filter(id=>id!==String(playerId)&&playerNames.has(id));
  const partners=team(sideA?m.a:m.b).map(String).filter(id=>id!==String(playerId)&&playerNames.has(id));
  const venue=e.venue?String(e.venueId||[e.venue,e.city||""].join(" · ")):unknown;
  const tournament=String(m.eventId||unknown),rawTier=String(e.eventTier||e.event_tier||e.tier||"").toLowerCase(),tier=tiers.includes(rawTier)?rawTier:unknown;
  venueNames.set(venue,e.venue?[e.venue,e.city].filter(Boolean).join(" · "):"Venue Unavailable");
  tournamentNames.set(tournament,e.name||"Tournament Unavailable");
  const stats=blank(),margin=sideA?m.scoreA-m.scoreB:m.scoreB-m.scoreA;
  stats.games=1;stats.wins=Number(margin>0);stats.losses=1-stats.wins;stats.margin=margin;
  if(Math.abs(margin)<=3){stats.closeGames=1;stats.closeWins=stats.wins}
  const f={id:m.id,format:doubles(m)?"doubles":"singles",date,year:date.slice(0,4)||unknown,month:date.slice(0,7)||unknown,venue,tournament,tier,opponent:opponents,partner:partners,stats};
  byMatch.set(m.id,f);facts.push(f);
 }
 // Use only individually attributed, complete four-bag outcomes; never count a teammate's throws.
 for(const r of scorecards){const f=byMatch.get(r.matchId),side=f&&roundSide(r,playerId);if(!side||!validSide(r,side)||!validSide(r,side==="a"?"b":"a"))continue;
  const a=f.stats,b=r[side+"In"],o=r[side+"On"],op=side==="a"?"b":"a",p=3*b+o,q=3*r[op+"In"]+r[op+"On"];
  a.rounds++;a.points+=p;a.opponent+=q;a.fours+=Number(b===4);a.bagsIn+=b;a.bagsOn+=o;a.bagsOff+=4-b-o;a.squared+=p*p;a.distribution[p]++;a.roundWin+=Number(p>q);a.roundTie+=Number(p===q);a.roundLoss+=Number(p<q);
 }
 return {ordered,facts,venueNames,tournamentNames,playerNames};
}
export function playerAnalytics({playerId,players,matches,scorecards,eventById=()=>null,format="all",filters={}}){
 const {ordered,facts,venueNames,tournamentNames,playerNames}=factsFor({playerId,players,matches,scorecards,eventById});
 const labels={year:id=>id===unknown?"Date Unavailable":id,month:monthLabel,venue:id=>venueNames.get(id)||"Venue Unavailable",tournament:id=>tournamentNames.get(id)||"Tournament Unavailable",tier:tierLabel,opponent:id=>playerNames.get(id)||"Unknown Player",partner:id=>playerNames.get(id)||"Unknown Player",format:tierLabel};
 const allFilters={...DEFAULT_STATS_FILTERS,...filters};
 const formatFacts=facts.filter(r=>format==="all"||r.format===format);
 // Options remain stable while filtering, so the user can change a selection or reset an empty result.
 const options=Object.fromEntries([...names].map(k=>[k,group(facts,k,labels[k]).map(({id,name})=>({id,name})).sort((a,b)=>k==="year"||k==="month"?b.id.localeCompare(a.id):k==="tier"?tiers.indexOf(a.id)-tiers.indexOf(b.id):a.name.localeCompare(b.name))]));
 const selected=formatFacts.filter(r=>[...names].every(k=>allFilters[k]==="all"||(Array.isArray(r[k])?r[k].includes(allFilters[k]):r[k]===allFilters[k])));
 const totals=aggregate(selected),groups=Object.fromEntries(["month","venue","tournament","tier","opponent","partner","format"].map(k=>[k,group(selected,k,labels[k])]));
 groups.month.sort((a,b)=>a.id.localeCompare(b.id));
 let streak=0,bestWinStreak=0;for(const r of selected){streak=r.stats.wins?streak+1:0;bestWinStreak=Math.max(bestWinStreak,streak)}
 const recent=aggregate(selected.slice(-10));
 // Cumulative scope-specific averages, but CSR uses the complete format's results (not a re-rating of a filtered subset).
 const checkpoints=[],running=blank(),step=Math.max(1,Math.ceil(selected.length/14));
 selected.forEach((r,i)=>{add(running,r.stats);if(i===0||i===selected.length-1||(i+1)%step===0){const t=finish(running);checkpoints.push({match:i+1,date:formatLeagueDate(r.date),winPct:t.winPct,ppr:t.ppr,csr:null})}});
 const formats=["singles","doubles"];
 const careerRatings=Object.fromEntries(formats.map(f=>{const row=buildLeaderboard(players,ordered.map(x=>x.m),f).find(p=>String(p.id)===String(playerId));return [f,row?.qualified?row.csr:null]}));
 const careerCheckpoints=[];
 if(format!=="all"){
  const careerStep=Math.max(1,Math.ceil(formatFacts.length/14));let played=0;
  ordered.forEach(({m,date},i)=>{
   if(!participated(m,playerId)||(doubles(m)?"doubles":"singles")!==format)return;
   played++;if(played!==1&&played!==formatFacts.length&&played%careerStep!==0)return;
   const row=buildLeaderboard(players,ordered.slice(0,i+1).map(x=>x.m),format).find(p=>String(p.id)===String(playerId));
   careerCheckpoints.push({match:played,date:formatLeagueDate(date),csr:row?.qualified?row.csr:null});
  });
 }
 const opponents=groups.opponent.sort((a,b)=>b.games-a.games||a.name.localeCompare(b.name));
 return {totals,options,filters:allFilters,groups,opponents,checkpoints,careerRatings,careerCheckpoints,recent,bestWinStreak,averageMargin:totals.averageMargin,bagsIn:totals.bagsIn,bagsOn:totals.bagsOn,bagsOff:totals.bagsOff,validRounds:totals.rounds,totalBags:totals.rounds*4,tournaments:groups.tournament.length};
}
const metric=(label,value,sub="")=>'<article class="dashboard-kpi"><span>'+label+'</span><strong>'+value+'</strong>'+(sub?'<small>'+sub+'</small>':"")+'</article>';
const select=(id,label,items,value)=>'<label class="dashboard-select" for="'+id+'">'+label+'<select id="'+id+'">'+items.map(({id,name})=>'<option value="'+esc(id)+'" '+(id===value?"selected":"")+'>'+esc(name)+'</option>').join("")+'</select></label>';
const section=(label,sub,body,cls="")=>'<section class="dashboard-panel '+cls+'"><header><h2>'+label+'</h2>'+(sub?'<span>'+sub+'</span>':"")+'</header>'+body+'</section>';
const comparisonMetrics={ppr:{label:"PPR",max:12,d:2},winPct:{label:"Win %",max:100,d:1,suffix:"%"},dpr:{label:"DPR",max:12,d:2},games:{label:"Matches",max:null,d:0},fourBagPct:{label:"4-Bagger %",max:100,d:1,suffix:"%"}};
function barChart(rows,key){
 const def=comparisonMetrics[key]||comparisonMetrics.ppr,values=rows.map(r=>r[key]).filter(Number.isFinite),max=def.max||Math.max(1,...values),signed=key==="dpr";
 return rows.length?'<div class="dashboard-bars">'+rows.map(r=>{const v=r[key],w=Number.isFinite(v)?Math.min(100,Math.abs(v)/max*100):0,style=signed?'left:'+(v<0?50-w/2:50)+'%;width:'+w/2+'%':'left:0;width:'+w+'%';return '<div class="dashboard-bar-row"><span class="dashboard-bar-name">'+esc(r.name)+'</span><div class="dashboard-bar-track '+(signed?"signed":"")+'"><span class="'+(v<0?"negative":"")+'" style="'+style+'"></span></div><strong>'+fmt(v,def.d,def.suffix||"")+'</strong><small>'+r.games+' matches · '+r.rounds+' rounds</small></div>'}).join("")+'</div>':'<p class="dashboard-empty">No recorded matches for this selection.</p>';
}
function monthlyChart(rows,key){
 const def=comparisonMetrics[key]||comparisonMetrics.ppr,max=def.max||Math.max(1,...rows.map(r=>r[key]||0)),signed=key==="dpr";
 if(!rows.length)return '<p class="dashboard-empty">No dated competition matches in this selection.</p>';
 return '<div class="dashboard-month-scroll"><div class="dashboard-month-chart" style="--months:'+rows.length+'">'+rows.map(r=>{
  const value=r[key],fraction=Number.isFinite(value)?Math.min(1,Math.abs(value)/max):0,negative=value<0;
  return '<div class="dashboard-month-col" title="'+esc(r.name+": "+fmt(value,def.d,def.suffix||"")+", "+r.games+" matches, "+r.rounds+" rounds")+'"><strong>'+fmt(value,def.d,def.suffix||"")+'</strong><div class="dashboard-month-track '+(signed?"signed":"")+'"><span class="'+(negative?"negative":"")+'" style="height:'+(fraction*(signed?50:100))+'%;'+(signed?(negative?"top:50%":"bottom:50%"):"bottom:0")+'"></span></div><span>'+esc(r.name)+'</span><small>'+r.games+' M</small></div>';
 }).join("")+'</div></div><p class="dashboard-note">M = completed matches. Use Compare Performance → Month to see recorded round counts and detailed results.</p>';
}
function lineChart(label,points,key,d,suffix=""){
 const rows=points.filter(p=>Number.isFinite(p[key]));
 if(!rows.length)return '<article class="dashboard-chart"><h3>'+label+'</h3><p>No qualified recorded data.</p></article>';
 const values=rows.map(p=>p[key]),last=values.at(-1),min=Math.min(...values),max=Math.max(...values),pad=Math.max((max-min)*.15,key==="csr"?10:.5),lo=Math.max(0,min-pad),hi=Math.min(key==="winPct"?100:key==="ppr"?12:Infinity,max+pad);
 const x=p=>36+(p.match-rows[0].match)/Math.max(1,rows.at(-1).match-rows[0].match)*264,y=p=>90-(p[key]-lo)/(hi-lo||1)*64;
 const poly=rows.map(p=>x(p).toFixed(1)+","+y(p).toFixed(1)).join(" ");
 return '<article class="dashboard-chart"><div class="dashboard-chart-top"><h3>'+label+'</h3><strong>'+fmt(last,d,suffix)+'</strong></div><svg role="img" aria-label="'+esc(label)+' from '+esc(fmt(values[0],d,suffix))+' to '+esc(fmt(last,d,suffix))+'" viewBox="0 0 320 112"><path d="M36 26H300 M36 58H300 M36 90H300" stroke="#cfdae5" stroke-dasharray="3 4" fill="none"/>'+[hi,(hi+lo)/2,lo].map((n,i)=>'<text x="1" y="'+(29+i*32)+'" font-size="9" fill="#536b83">'+fmt(n,key==="csr"?0:1)+'</text>').join("")+'<polyline points="'+poly+'" stroke="#b71d3c" stroke-width="2.8" fill="none" stroke-linejoin="round"/>'+rows.map(p=>'<circle cx="'+x(p).toFixed(1)+'" cy="'+y(p).toFixed(1)+'" r="3" fill="#173d64"><title>'+esc(p.date||"Match "+p.match)+': '+esc(fmt(p[key],d,suffix))+'</title></circle>').join("")+'</svg><div class="dashboard-chart-axis"><span>Match '+rows[0].match+'</span><span>Match '+rows.at(-1).match+'</span></div></article>';
}
function table(rows,kind){
 const opponent=kind==="opponent";
 if(!rows.length)return '<p class="dashboard-empty">'+(opponent?"No opponents match this search.":"No matching records.")+'</p>';
 return '<div class="dashboard-table-scroll"><table class="dashboard-table"><thead><tr><th scope="col">'+(opponent?"Opponent":kind==="partner"?"Partner":"Group")+'</th><th scope="col">Matches</th><th scope="col">W–L</th><th scope="col">Win %</th><th scope="col">PPR</th><th scope="col">DPR</th><th scope="col">Rounds</th></tr></thead><tbody>'+rows.map(r=>'<tr><th scope="row">'+(opponent?'<button class="dashboard-drill" data-action="statsopponent:'+esc(r.id)+'" title="Filter dashboard by '+esc(r.name)+'">'+esc(r.name)+'</button>':esc(r.name))+'</th><td>'+r.games+'</td><td>'+r.wins+'–'+r.losses+'</td><td>'+fmt(r.winPct,1,"%")+'</td><td>'+fmt(r.ppr,2)+'</td><td>'+fmt(r.dpr,2)+'</td><td>'+r.rounds+'</td></tr>').join("")+'</tbody></table></div>';
}
const labelFor={year:"Year",month:"Month",venue:"Venue",tournament:"Tournament",tier:"Event Level",opponent:"Opponent"};
const groupsFor=[["month","Month"],["venue","Venue"],["tournament","Tournament"],["tier","Event Level"],["format","Format"]];
export function renderAnalytics(a,{format="all",opponentQuery="",groupBy="venue",groupMetric="ppr",groupSort="metric",groupPage=1,trendMetric="ppr"}={}){
 const t=a.totals,bagTotal=a.totalBags,bagMetrics=[["Bags In",a.bagsIn,"in"],["Bags On",a.bagsOn,"on"],["Bags Off",a.bagsOff,"off"]];
 const filters=[...names].map(k=>select("statsFilter"+k.charAt(0).toUpperCase()+k.slice(1),labelFor[k],[{id:"all",name:"All "+({year:"Years",month:"Months",venue:"Venues",tournament:"Tournaments",tier:"Levels",opponent:"Opponents"}[k])},...a.options[k]],a.filters[k])).join("");
 const compare=[...(a.groups[groupBy]||[])].sort((x,y)=>groupSort==="name"?(groupBy==="month"?x.id.localeCompare(y.id):x.name.localeCompare(y.name)):groupSort==="matches"?y.games-x.games:(y[groupMetric]??-Infinity)-(x[groupMetric]??-Infinity)||y.games-x.games);
 const page=paginateResults(compare,groupPage,6),metricItems=Object.entries(comparisonMetrics).map(([id,d])=>({id,name:d.label}));
 const opp=a.opponents.filter(o=>o.name.toLowerCase().includes(opponentQuery.trim().toLowerCase())).slice(0,10);
 const monthly=a.groups.month.filter(r=>r.id!==unknown).slice(-12);
 const bagCards=bagMetrics.map(([l,n,c])=>'<div class="dashboard-bag"><i class="bag-'+c+'"></i><span>'+l+'</span><strong>'+n.toLocaleString()+'</strong><small>'+fmt(pct(n,bagTotal),1,"%")+'</small></div>').join("");
 const bagBar='<div class="analytics-distribution" role="img" aria-label="Bag distribution">'+bagMetrics.map(([l,n,c])=>'<span class="bag-'+c+'" style="width:'+(pct(n,bagTotal)||0)+'%" title="'+l+'"></span>').join("")+'</div>';
 const career=metric("Singles CSR",fmt(a.careerRatings.singles,0),"Career Rating")+metric("Doubles CSR",fmt(a.careerRatings.doubles,0),"Career Rating");
 const fields=metric("PPR",fmt(t.ppr,2),t.rounds+" Recorded Rounds")+metric("Win Percentage",fmt(t.winPct,1,"%"),t.wins+" Wins · "+t.losses+" Losses")+metric("DPR",fmt(t.dpr,2),"vs. Opposing Throws")+metric("Completed Matches",t.games,a.tournaments+" Tournaments");
 const recent=metric("Last "+a.recent.games+" Matches",a.recent.wins+"–"+a.recent.losses,fmt(a.recent.ppr,2)+" PPR")+metric("Best Win Streak",a.bestWinStreak+"","In Selected Scope")+metric("Close Matches",fmt(pct(t.closeWins,t.closeGames),1,"%"),t.closeWins+" of "+t.closeGames+" Won (≤3 Points)")+metric("Average Match Margin",fmt(t.averageMargin,1), "Points Per Match");
 const scoreDistribution='<div class="dashboard-round-hist" role="img" aria-label="Recorded round score frequencies">'+t.distribution.map((n,i)=>'<div><strong>'+n+'</strong><span style="height:'+Math.max(0,n/Math.max(1,...t.distribution)*70)+'px"></span><small>'+i+'</small></div>').join("")+'</div>';
 const breakdown=section("Compare Performance","Selected Match Scope",'<div class="dashboard-compare-controls">'+select("statsGroupBy","Group By",groupsFor.map(([id,name])=>({id,name})),groupBy)+select("statsGroupMetric","Compare By",metricItems,groupMetric)+select("statsGroupSort","Sort By",[{id:"metric",name:"Highest Metric"},{id:"matches",name:"Most Matches"},{id:"name",name:"Name / A–Z"}],groupSort)+'</div>'+barChart(page.rows,groupMetric)+table(page.rows,groupBy)+discoveryPager(page,"statsgrouppage")+'<p class="dashboard-note">Showing '+page.start+'–'+page.end+' of '+page.total+' groups. Small samples are descriptive, not rankings.</p>');
 return '<div class="analytics-dashboard"><div class="dashboard-toolbar"><div class="dashboard-toolbar-top"><h2>Competition Filters</h2><button class="dashboard-reset" data-action="statsreset">Reset Filters</button></div><div class="analytics-format" role="group" aria-label="Statistics Format">'+[["all","All Formats"],["singles","Singles"],["doubles","Doubles"]].map(([v,l])=>'<button data-action="statsformat:'+v+'" aria-pressed="'+(v===format)+'">'+l+'</button>').join("")+'</div><div class="dashboard-filters">'+filters+'</div><p class="dashboard-scope" role="status">'+t.games+' Completed Matches · '+t.rounds+' Recorded Rounds · '+a.tournaments+' Tournaments</p></div><div class="dashboard-kpis">'+fields+'</div><div class="dashboard-grid"><div class="dashboard-main">'+section("Monthly Performance","Latest 12 Recorded Months",select("statsTrendMetric","Metric",metricItems,trendMetric)+monthlyChart(monthly,trendMetric))+'</div><div class="dashboard-side">'+section("Bag Distribution",bagTotal+" Recorded Bags",'<div class="dashboard-bags">'+bagCards+'</div>'+bagBar+'<div class="dashboard-small-grid">'+metric("Opponent PPR",fmt(t.opponentPpr,2))+metric("Four-Baggers",t.fours)+metric("4-Bagger %",fmt(t.fourBagPct,1,"%"))+metric("Recorded Points",t.points)+'</div>')+'</div></div>'+breakdown+'<div class="dashboard-grid"><div class="dashboard-main">'+section("Performance Progression","Selected Scope · Cumulative",'<div class="dashboard-dual-chart">'+lineChart("PPR",a.checkpoints,"ppr",2)+lineChart("Win Percentage",a.checkpoints,"winPct",1,"%")+'</div>')+'</div><div class="dashboard-side">'+section("Career Ratings","All Recorded Results",'<div class="dashboard-small-grid">'+career+'</div>'+(format==="all"?'<p class="dashboard-note">Select Singles or Doubles for CSR Progression.</p>':lineChart("CSR Progression",a.careerCheckpoints,"csr",0))+'<p class="dashboard-note">Career CSR does not change when venue, opponent or date filters change. Historical chart reconstructed from recorded match order.</p>')+'</div></div>'+section("Match Form & Consistency","Selected Match Scope",'<div class="dashboard-kpis dashboard-form-kpis">'+recent+'</div><div class="dashboard-form-layout"><div><h3>Round Score Distribution</h3>'+scoreDistribution+'<p class="dashboard-note">Points per individual four-bag round (0–12).</p></div><div class="dashboard-small-grid">'+metric("Round Win %",fmt(pct(t.roundWin,t.rounds),1,"%"))+metric("Round Tie %",fmt(pct(t.roundTie,t.rounds),1,"%"))+metric("Round Loss %",fmt(pct(t.roundLoss,t.rounds),1,"%"))+metric("PPR Std. Dev.",fmt(t.consistency,2),"Lower = Less Variation")+'</div></div>')+section("Head-to-Head","Public Competition Only",'<label class="public-search">Search Opponent<input id="statsOpponentSearch" type="search" placeholder="Opponent Name" value="'+esc(opponentQuery)+'"></label>'+table(opp,"opponent")+'<p class="dashboard-note">Select an opponent to filter the entire dashboard to those matches. Doubles opponents are credited individually for each opposing team member. Showing up to 10 matching players.</p>')+(format!=="singles"?section("Doubles Partners","Team Results, Individual PPR",table([...a.groups.partner].sort((x,y)=>y.games-x.games).slice(0,10),"partner")):"")+'<p class="dashboard-note">Completed competition matches only. Bag statistics require recorded four-bag rounds with individual thrower attribution; personal practice sessions are excluded.</p></div>';
}

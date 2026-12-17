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
 if(allFilters.year==="all"||!allFilters.month.startsWith(allFilters.year))allFilters.month="all";
 const formatFacts=facts.filter(r=>format==="all"||r.format===format);
 // Options remain stable while filtering, so the user can change a selection or reset an empty result.
 const options=Object.fromEntries([...names].map(k=>[k,group(facts,k,labels[k]).map(({id,name})=>({id,name})).sort((a,b)=>k==="year"||k==="month"?b.id.localeCompare(a.id):k==="tier"?tiers.indexOf(a.id)-tiers.indexOf(b.id):a.name.localeCompare(b.name))]));
 const selected=formatFacts.filter(r=>[...names].every(k=>allFilters[k]==="all"||(Array.isArray(r[k])?r[k].includes(allFilters[k]):r[k]===allFilters[k])));
 const totals=aggregate(selected),groups=Object.fromEntries(["month","venue","tournament","tier","opponent","partner","format"].map(k=>[k,group(selected,k,labels[k])]));
 groups.month.sort((a,b)=>a.id.localeCompare(b.id));
 let streak=0,bestWinStreak=0;for(const r of selected){streak=r.stats.wins?streak+1:0;bestWinStreak=Math.max(bestWinStreak,streak)}
 const recent=aggregate(selected.slice(-10));
 // Cumulative scope-specific averages, but CSR uses the complete format's results (not a re-rating of a filtered subset).
 const running=blank(),byMonth=new Map();
 for(const r of selected){add(running,r.stats);if(r.date){const t=finish(running);byMonth.set(r.month,{date:r.date,month:r.month,winPct:t.winPct,ppr:t.ppr});}}
 const checkpoints=[...byMonth.values()];
 const formats=["singles","doubles"],careerSeries={singles:[],doubles:[]};
 const careerRatings=Object.fromEntries(formats.map(f=>{const row=buildLeaderboard(players,ordered.map(x=>x.m),f).find(p=>String(p.id)===String(playerId));return [f,row?.qualified?row.csr:null]}));
 // Each month-end rating is computed from all prior public competition, never the filtered subset.
 const careerMonths=new Map();
 ordered.forEach(({m,date},i)=>{if(date&&participated(m,playerId))careerMonths.set(date.slice(0,7),{i,date});});
 // Include the last final of each month so both formats have complete month-end ordering.
 const monthEnds=new Map();ordered.forEach(({date},i)=>{if(date)monthEnds.set(date.slice(0,7),i);});
 for(const [month,{date}] of careerMonths){
  const prefix=ordered.slice(0,monthEnds.get(month)+1).map(x=>x.m);
  for(const f of formats){const row=buildLeaderboard(players,prefix,f).find(p=>String(p.id)===String(playerId));careerSeries[f].push({month,date,csr:row?.qualified?row.csr:null});}
 }
 const careerCheckpoints=format==="all"?[]:careerSeries[format];
 const opponents=groups.opponent.sort((a,b)=>b.games-a.games||a.name.localeCompare(b.name));
 return {totals,options,filters:allFilters,groups,opponents,checkpoints,careerRatings,careerCheckpoints,careerSeries,recent,bestWinStreak,averageMargin:totals.averageMargin,bagsIn:totals.bagsIn,bagsOn:totals.bagsOn,bagsOff:totals.bagsOff,validRounds:totals.rounds,totalBags:totals.rounds*4,tournaments:groups.tournament.length};
}
const metric=(label,value,sub="")=>'<article class="dashboard-kpi"><span>'+label+'</span><strong>'+value+'</strong>'+(sub?'<small>'+sub+'</small>':"")+'</article>';
const select=(id,label,items,value,disabled=false)=>'<label class="dashboard-select" for="'+id+'">'+label+'<select id="'+id+'"'+(disabled?' disabled':'')+'>'+items.map(({id,name})=>'<option value="'+esc(id)+'" '+(id===value?"selected":"")+'>'+esc(name)+'</option>').join("")+'</select></label>';
export function statsPickerResults(key,options,query=""){
 const needle=String(query).trim().toLowerCase().split(/\s+/).filter(Boolean);
 const matches=options.filter(o=>needle.every(t=>o.name.toLowerCase().includes(t)));
 return '<button type="button" data-action="statschoose:'+esc(key)+':all" class="stats-picker-option">All '+({venue:"Venues",tournament:"Tournaments",opponent:"Opponents"}[key])+'</button>'+matches.slice(0,5).map(o=>'<button type="button" class="stats-picker-option" data-action="statschoose:'+esc(key)+':'+esc(o.id)+'">'+esc(o.name)+'</button>').join("")+(matches.length>5?'<p>Showing 5 of '+matches.length+' · Refine Your Search</p>':matches.length===0?'<p>No matching results.</p>':"");
}
function picker(key,label,options,value){
 const id="statsFilter"+key.charAt(0).toUpperCase()+key.slice(1),selected=options.find(o=>o.id===value),plural={venue:"Venues",tournament:"Tournaments",opponent:"Opponents"}[key];
 return '<div class="dashboard-select"><span>'+label+'</span><input type="hidden" id="'+id+'" value="'+esc(value)+'"><details class="stats-picker" data-stats-picker="'+key+'"><summary aria-label="Choose '+label+'"><span>'+esc(selected?.name||"All "+plural)+'</span><span aria-hidden="true">⌄</span></summary><div class="stats-picker-popup"><input type="search" autocomplete="off" placeholder="Search '+plural+'" aria-label="Search '+plural+'" class="stats-picker-search"><div class="stats-picker-results">'+statsPickerResults(key,options)+'</div></div></details></div>';
}
const section=(label,sub,body,cls="")=>'<section class="dashboard-panel '+cls+'"><header><h2>'+label+'</h2>'+(sub?'<span>'+sub+'</span>':"")+'</header>'+body+'</section>';
const comparisonMetrics={ppr:{label:"PPR",max:12,d:2},winPct:{label:"Win %",max:100,d:1,suffix:"%"},dpr:{label:"DPR",max:12,d:2},games:{label:"Matches",max:null,d:0},fourBagPct:{label:"4-Bagger %",max:100,d:1,suffix:"%"}};
function barChart(rows,key){
 const def=comparisonMetrics[key]||comparisonMetrics.ppr,values=rows.map(r=>r[key]).filter(Number.isFinite),max=def.max||Math.max(1,...values),signed=key==="dpr";
 return rows.length?'<div class="dashboard-bars">'+rows.map(r=>{const v=r[key],w=Number.isFinite(v)?Math.min(100,Math.abs(v)/max*100):0,style=signed?'left:'+(v<0?50-w/2:50)+'%;width:'+w/2+'%':'left:0;width:'+w+'%';return '<div class="dashboard-bar-row"><span class="dashboard-bar-name">'+esc(r.name)+'</span><div class="dashboard-bar-track '+(signed?"signed":"")+'"><span class="'+(v<0?"negative":"")+'" style="'+style+'"></span></div><strong>'+fmt(v,def.d,def.suffix||"")+'</strong><small>'+r.games+' matches · '+r.rounds+' rounds</small></div>'}).join("")+'</div>':'<p class="dashboard-empty">No recorded matches for this selection.</p>';
}
export function monthShift(month,delta){const [year,m]=month.split("-").map(Number),d=new Date(Date.UTC(year,m-1+delta,1));return d.toISOString().slice(0,7)}
export function monthlyWindow(groups,filters,now=new Date().toISOString().slice(0,7)){
 const year=filters.year,month=filters.month;
 const start=year==="all"?monthShift(now,-11):month!=="all"?month:year+"-01";
 const count=year==="all"?12:month!=="all"?1:12;
 if(!/^\d{4}-\d{2}$/.test(start))return [];
 const map=new Map(groups.map(r=>[r.id,r]));
 return Array.from({length:count},(_,i)=>{const id=monthShift(start,i);return map.get(id)||{id,name:monthLabel(id),...finish(blank())};});
}
function monthlyChart(rows,key){
 const def=comparisonMetrics[key]||comparisonMetrics.ppr,max=def.max||Math.max(1,...rows.map(r=>r[key]||0)),signed=key==="dpr";
 if(!rows.length)return '<p class="dashboard-empty">No dated competition matches in this selection.</p>';
 return '<div class="dashboard-month-scroll"><div class="dashboard-month-chart" style="--months:'+rows.length+'">'+rows.map(r=>{
  const value=r[key],fraction=Number.isFinite(value)?Math.min(1,Math.abs(value)/max):0,negative=value<0;
  return '<div class="dashboard-month-col" title="'+esc(r.name+": "+fmt(value,def.d,def.suffix||"")+", "+r.games+" matches, "+r.rounds+" rounds")+'"><strong>'+fmt(value,def.d,def.suffix||"")+'</strong><div class="dashboard-month-track '+(signed?"signed":"")+'"><span class="'+(negative?"negative":"")+'" style="height:'+(fraction*(signed?50:100))+'%;'+(signed?(negative?"top:50%":"bottom:50%"):"bottom:0")+'"></span></div><span>'+esc(r.name)+'</span><small>'+r.games+' '+(r.games===1?'Match':'Matches')+'</small></div>';
 }).join("")+'</div></div>';
}
export function progressionWindow(a,range={},now=new Date().toISOString().slice(0,7)){
 const year=a.filters.year,month=a.filters.month,yearValid=/^\d{4}$/.test(year),defaultEnd=yearValid?(month!=="all"?month:year+"-12"):now,defaultStart=yearValid?(month!=="all"?month:year+"-01"):monthShift(now,-11);
 return {from:range.from||defaultStart,to:range.to||defaultEnd};
}
function lineChart(label,points,key,d,suffix="",range){
 const filtered=points.filter(p=>p.month>=range.from&&p.month<=range.to&&Number.isFinite(p[key]));
 const step=Math.max(1,Math.ceil(filtered.length/60)),rows=filtered.filter((_,i)=>i%step===0||i===filtered.length-1);
 if(!rows.length)return '<article class="dashboard-chart"><h3>'+label+'</h3><p>No recorded data in this period.</p></article>';
 const values=rows.map(p=>p[key]),last=values.at(-1),min=Math.min(...values),max=Math.max(...values),pad=Math.max((max-min)*.15,key==="csr"?10:.5),lo=Math.max(0,min-pad),hi=Math.min(key==="winPct"?100:key==="ppr"?12:Infinity,max+pad);
 const monthIndex=m=>Number(m.slice(0,4))*12+Number(m.slice(5,7))-1,begin=monthIndex(range.from),end=monthIndex(range.to);
 const x=p=>begin===end?168:42+(monthIndex(p.month)-begin)/(end-begin)*258,y=p=>90-(p[key]-lo)/(hi-lo||1)*64;
 const poly=rows.map(p=>x(p).toFixed(1)+","+y(p).toFixed(1)).join(" ");
 return '<article class="dashboard-chart"><div class="dashboard-chart-top"><h3>'+label+'</h3><strong>'+fmt(last,d,suffix)+'</strong></div><svg role="img" aria-label="'+esc(label)+' progression over time" viewBox="0 0 320 112"><path d="M42 26H300 M42 58H300 M42 90H300" stroke="#cfdae5" stroke-dasharray="3 4" fill="none"/>'+[hi,(hi+lo)/2,lo].map((n,i)=>'<text x="1" y="'+(29+i*32)+'" font-size="9" fill="#536b83">'+fmt(n,key==="csr"?0:1)+'</text>').join("")+'<polyline points="'+poly+'" stroke="#b71d3c" stroke-width="2.8" fill="none" stroke-linejoin="round"/>'+rows.map(p=>'<circle cx="'+x(p).toFixed(1)+'" cy="'+y(p).toFixed(1)+'" r="3" fill="#173d64"><title>'+esc(monthLabel(p.month))+': '+esc(fmt(p[key],d,suffix))+'</title></circle>').join("")+'</svg><div class="dashboard-chart-axis"><span>'+esc(monthLabel(range.from))+'</span><span>'+esc(monthLabel(range.to))+'</span></div></article>';
}
function table(rows,kind){
 const opponent=kind==="opponent",partner=kind==="partner",player=opponent||partner;
 if(!rows.length)return '<p class="dashboard-empty">'+(opponent?"No opponents match this search.":"No matching records.")+'</p>';
 if(player)return '<div class="matchup-list">'+rows.map(r=>'<article class="matchup-card"><div class="matchup-head"><button class="dashboard-drill" data-action="playerdetail:'+esc(r.id)+'" title="View '+esc(r.name)+' Profile">'+esc(r.name)+'</button><span>'+r.games+' Matches · '+r.wins+'–'+r.losses+'</span>'+(opponent?'<button class="public-link text matchup-analyze" data-action="statsopponent:'+esc(r.id)+'">Analyze Matches</button>':"")+'</div><div class="matchup-metrics">'+[["Win %",fmt(r.winPct,1,"%")],["PPR",fmt(r.ppr,2)],["Opponent PPR",fmt(r.opponentPpr,2)],["DPR",fmt(r.dpr,2)],["Avg. Margin",fmt(r.averageMargin,1)],["Rounds",r.rounds],["Bags In %",fmt(pct(r.bagsIn,r.rounds*4),1,"%")],["4-Bagger %",fmt(r.fourBagPct,1,"%")]].map(([l,v])=>'<div><span>'+l+'</span><strong>'+v+'</strong></div>').join("")+'</div></article>').join("")+'</div>';
 return '<div class="dashboard-table-scroll"><table class="dashboard-table"><thead><tr><th scope="col">Group</th><th scope="col">Matches</th><th scope="col">W–L</th><th scope="col">Win %</th><th scope="col">PPR</th><th scope="col">DPR</th><th scope="col">Rounds</th></tr></thead><tbody>'+rows.map(r=>'<tr><th scope="row">'+esc(r.name)+'</th><td>'+r.games+'</td><td>'+r.wins+'–'+r.losses+'</td><td>'+fmt(r.winPct,1,"%")+'</td><td>'+fmt(r.ppr,2)+'</td><td>'+fmt(r.dpr,2)+'</td><td>'+r.rounds+'</td></tr>').join("")+'</tbody></table></div>';
}
const labelFor={year:"Year",month:"Month",venue:"Venue",tournament:"Tournament",tier:"Event Level",opponent:"Opponent"};
const groupsFor=[["month","Month"],["venue","Venue"],["tournament","Tournament"],["tier","Event Level"],["format","Format"]];
export function renderAnalytics(a,{format="all",opponentQuery="",groupBy="venue",groupMetric="ppr",groupSort="metric",groupPage=1,trendMetric="ppr",progressionRange={},now=new Date().toISOString().slice(0,7)}={}){
 const t=a.totals,bagTotal=a.totalBags,bagMetrics=[["Bags In",a.bagsIn,"in"],["Bags On",a.bagsOn,"on"],["Bags Off",a.bagsOff,"off"]];
 const filters=[...names].map(k=>{
  if(["venue","tournament","opponent"].includes(k))return picker(k,labelFor[k],a.options[k],a.filters[k]);
  const disabled=k==="month"&&!/^\d{4}$/.test(a.filters.year);
  const options=k==="month"?a.options.month.filter(x=>!disabled&&x.id.startsWith(a.filters.year+"-")):a.options[k];
  return select("statsFilter"+k.charAt(0).toUpperCase()+k.slice(1),labelFor[k],[{id:"all",name:disabled?"Select Year First":"All "+({year:"Years",month:"Months",tier:"Levels"}[k])},...options],a.filters[k],disabled);
 }).join("");
 const range=progressionWindow(a,progressionRange,now),dateControls='<div class="progression-controls"><div class="progression-presets">'+[["3","3 Months"],["6","6 Months"],["12","12 Months"],["all","All Time"]].map(([v,l])=>'<button type="button" data-action="statszoom:'+v+'">'+l+'</button>').join("")+'</div><label>From<input type="month" id="statsProgressFrom" value="'+esc(range.from)+'" max="'+esc(range.to)+'"></label><label>To<input type="month" id="statsProgressTo" value="'+esc(range.to)+'" min="'+esc(range.from)+'"></label></div>';

 const compare=[...(a.groups[groupBy]||[])].sort((x,y)=>groupSort==="name"?(groupBy==="month"?x.id.localeCompare(y.id):x.name.localeCompare(y.name)):groupSort==="matches"?y.games-x.games:(y[groupMetric]??-Infinity)-(x[groupMetric]??-Infinity)||y.games-x.games);
 const page=paginateResults(compare,groupPage,5),metricItems=Object.entries(comparisonMetrics).map(([id,d])=>({id,name:d.label}));
 const opp=a.opponents.filter(o=>o.name.toLowerCase().includes(opponentQuery.trim().toLowerCase())).slice(0,5);
 const monthly=monthlyWindow(a.groups.month,a.filters,now);
 const bagCards=bagMetrics.map(([l,n,c])=>'<div class="dashboard-bag"><i class="bag-'+c+'"></i><span>'+l+'</span><strong>'+n.toLocaleString()+'</strong><small>'+fmt(pct(n,bagTotal),1,"%")+'</small></div>').join("");
 const bagBar='<div class="analytics-distribution" role="img" aria-label="Bag distribution">'+bagMetrics.map(([l,n,c])=>'<span class="bag-'+c+'" style="width:'+(pct(n,bagTotal)||0)+'%" title="'+l+'"></span>').join("")+'</div>';
 const career=metric("Singles CSR",fmt(a.careerRatings.singles,0),"Career Rating")+metric("Doubles CSR",fmt(a.careerRatings.doubles,0),"Career Rating");
 const fields=metric("PPR",fmt(t.ppr,2),t.rounds+" Recorded Rounds")+metric("Win Percentage",fmt(t.winPct,1,"%"),t.wins+" Wins · "+t.losses+" Losses")+metric("DPR",fmt(t.dpr,2),"vs. Opposing Throws")+metric("Completed Matches",t.games,a.tournaments+" Tournaments");
 const recent=metric("Last "+a.recent.games+" Matches",a.recent.wins+"–"+a.recent.losses,fmt(a.recent.ppr,2)+" PPR")+metric("Best Win Streak",a.bestWinStreak+"","In Selected Scope")+metric("Close Matches",fmt(pct(t.closeWins,t.closeGames),1,"%"),t.closeWins+" of "+t.closeGames+" Won (≤3 Points)")+metric("Average Match Margin",fmt(t.averageMargin,1), "Points Per Match");
 const scoreDistribution='<div class="dashboard-round-hist" role="img" aria-label="Recorded round score frequencies">'+t.distribution.map((n,i)=>'<div><strong>'+n+'</strong><span style="height:'+Math.max(0,n/Math.max(1,...t.distribution)*70)+'px"></span><small>'+i+'</small></div>').join("")+'</div>';
 const breakdown=section("Compare Performance","",'<div class="dashboard-compare-controls">'+select("statsGroupBy","Group By",groupsFor.map(([id,name])=>({id,name})),groupBy)+select("statsGroupMetric","Compare By",metricItems,groupMetric)+select("statsGroupSort","Sort By",[{id:"metric",name:"Highest Metric"},{id:"matches",name:"Most Matches"},{id:"name",name:"Name / A–Z"}],groupSort)+'</div>'+barChart(page.rows,groupMetric)+table(page.rows,groupBy)+discoveryPager(page,"statsgrouppage")+'<p class="dashboard-note">Showing '+page.start+'–'+page.end+' of '+page.total+' groups. Small samples are descriptive, not rankings.</p>');
 return '<div class="analytics-dashboard"><div class="dashboard-toolbar"><div class="dashboard-toolbar-top"><h2>Competition Filters</h2><button class="dashboard-reset" data-action="statsreset">Reset Filters</button></div><div class="analytics-format" role="group" aria-label="Statistics Format">'+[["all","All Formats"],["singles","Singles"],["doubles","Doubles"]].map(([v,l])=>'<button data-action="statsformat:'+v+'" aria-pressed="'+(v===format)+'">'+l+'</button>').join("")+'</div><div class="dashboard-filters">'+filters+'</div><p class="dashboard-scope" role="status">'+t.games+' Completed Matches · '+t.rounds+' Recorded Rounds · '+a.tournaments+' Tournaments</p></div><div class="dashboard-kpis">'+fields+'</div><div class="dashboard-grid"><div class="dashboard-main">'+section("Monthly Performance",a.filters.year==="all"?"Last 12 Months":a.filters.month==="all"?a.filters.year:monthLabel(a.filters.month),select("statsTrendMetric","Metric",metricItems,trendMetric)+monthlyChart(monthly,trendMetric))+'</div><div class="dashboard-side">'+section("Bag Distribution",bagTotal+" Recorded Bags",'<div class="dashboard-bags">'+bagCards+'</div>'+bagBar+'<div class="dashboard-small-grid">'+metric("Opponent PPR",fmt(t.opponentPpr,2))+metric("Four-Baggers",t.fours)+metric("4-Bagger %",fmt(t.fourBagPct,1,"%"))+metric("Recorded Points",t.points)+'</div>')+'</div></div>'+breakdown+section("Performance Progression","",dateControls+'<div class="dashboard-ratings">'+career+'</div><div class="dashboard-dual-chart">'+lineChart("PPR",a.checkpoints,"ppr",2,"",range)+lineChart("Win Percentage",a.checkpoints,"winPct",1,"%",range)+(format!=="doubles"?lineChart("Singles CSR Progression",a.careerSeries.singles,"csr",0,"",range):"")+(format!=="singles"?lineChart("Doubles CSR Progression",a.careerSeries.doubles,"csr",0,"",range):"")+'</div><p class="dashboard-note">PPR and win rate are cumulative within the selected competition filters. CSR is reconstructed from career results.</p>')+section("Match Form & Consistency","",'<div class="dashboard-kpis dashboard-form-kpis">'+recent+'</div><div class="dashboard-form-layout"><div><h3>Round Score Distribution</h3>'+scoreDistribution+'<p class="dashboard-note">Points per individual four-bag round (0–12).</p></div><div class="dashboard-small-grid">'+metric("Round Win %",fmt(pct(t.roundWin,t.rounds),1,"%"))+metric("Round Tie %",fmt(pct(t.roundTie,t.rounds),1,"%"))+metric("Round Loss %",fmt(pct(t.roundLoss,t.rounds),1,"%"))+metric("PPR Std. Dev.",fmt(t.consistency,2),"Lower = Less Variation")+'</div></div>')+section("Head-to-Head","",'<label class="public-search">Search Opponent<input id="statsOpponentSearch" type="search" placeholder="Opponent Name" value="'+esc(opponentQuery)+'"></label>'+table(opp,"opponent")+'<p class="dashboard-note">Most-played opponents first (up to five). Analyze Matches filters this dashboard; select a name to view their profile.</p>')+(format!=="singles"?section("Doubles Partners","Team Results, Individual PPR",table([...a.groups.partner].sort((x,y)=>y.games-x.games).slice(0,5),"partner")):"")+'<p class="dashboard-note">Completed competition matches only. Bag statistics require recorded four-bag rounds with individual thrower attribution; personal practice sessions are excluded.</p></div>';
}

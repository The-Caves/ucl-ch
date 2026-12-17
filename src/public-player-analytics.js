// Shared competition-only dashboard. No practice, contact, registration or account data.
import {renderPlayerAvatar} from "./favorites.js";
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
 return {...a,bagInPct:pct(a.bagsIn,a.rounds*4),bagOnPct:pct(a.bagsOn,a.rounds*4),bagOffPct:pct(a.bagsOff,a.rounds*4),ppr,opponentPpr:a.rounds?a.opponent/a.rounds:null,dpr:a.rounds?(a.points-a.opponent)/a.rounds:null,winPct:pct(a.wins,a.games),fourBagPct:pct(a.fours,a.rounds),averageMargin:a.games?a.margin/a.games:null,consistency:a.rounds?Math.sqrt(Math.max(0,a.squared/a.rounds-ppr*ppr)):null};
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
 // Options remain stable while filtering, so the user can change a selection or reset an empty result.
 const options=Object.fromEntries([...names].map(k=>[k,group(facts,k,labels[k]).map(({id,name})=>({id,name})).sort((a,b)=>k==="year"||k==="month"?b.id.localeCompare(a.id):k==="tier"?tiers.indexOf(a.id)-tiers.indexOf(b.id):a.name.localeCompare(b.name))]));
 const formats=["singles","doubles"],careerSeries={singles:[],doubles:[]};
 const careerRatings=Object.fromEntries(formats.map(f=>{const row=buildLeaderboard(players,ordered.map(x=>x.m),f).find(p=>String(p.id)===String(playerId));return [f,row?.qualified?row.csr:null]}));
 // Each competition-day closing rating is computed from all prior public competition, never the filtered subset.
 const careerDates=new Map();
 ordered.forEach(({m,date},i)=>{if(date&&participated(m,playerId))careerDates.set(date,{i,date});});
 // Include the last final of each competition day so both formats have complete day-end ordering.
 const dayEnds=new Map();ordered.forEach(({date},i)=>{if(date)dayEnds.set(date,i);});
 for(const [date] of careerDates){
  const month=date.slice(0,7);
  const prefix=ordered.slice(0,dayEnds.get(date)+1).map(x=>x.m);
  for(const f of formats){const row=buildLeaderboard(players,prefix,f).find(p=>String(p.id)===String(playerId));careerSeries[f].push({month,date,csr:row?.qualified?row.csr:null});}
 }
 function scoped(format="all",filters={}){
 const allFilters={...DEFAULT_STATS_FILTERS,...filters};
 if(allFilters.year==="all"||!allFilters.month.startsWith(allFilters.year))allFilters.month="all";
 const formatFacts=facts.filter(r=>format==="all"||r.format===format);
 const selected=formatFacts.filter(r=>[...names].every(k=>allFilters[k]==="all"||(Array.isArray(r[k])?r[k].includes(allFilters[k]):r[k]===allFilters[k])));
 const totals=aggregate(selected),groups=Object.fromEntries(["month","venue","tournament","tier","opponent","partner","format"].map(k=>[k,group(selected,k,labels[k])]));
 groups.month.sort((a,b)=>a.id.localeCompare(b.id));
 for(const kind of ["opponent","partner"])for(const row of groups[kind]){const p=players.find(v=>String(v.id)===row.id);row.avatar_url=p?.avatar_url||p?.avatarUrl||"";}
 let streak=0,bestWinStreak=0;for(const r of selected){streak=r.stats.wins?streak+1:0;bestWinStreak=Math.max(bestWinStreak,streak)}
 const recent=aggregate(selected.slice(-10));
 // Cumulative scope-specific averages, but CSR uses the complete format's results (not a re-rating of a filtered subset).
 const running=blank(),byDate=new Map();
 for(const r of selected){if(!r.date)continue;add(running,r.stats);const t=finish(running);byDate.set(r.date,{date:r.date,month:r.month,winPct:t.winPct,ppr:t.ppr,bagInPct:t.bagInPct,bagOnPct:t.bagOnPct,bagOffPct:t.bagOffPct,fourBagPct:t.fourBagPct});}
 const checkpoints=[...byDate.values()];
 const careerCheckpoints=format==="all"?[]:careerSeries[format];
 const opponents=groups.opponent.sort((a,b)=>b.games-a.games||a.name.localeCompare(b.name));
 return {totals,options,filters:allFilters,groups,opponents,checkpoints,careerRatings,careerCheckpoints,careerSeries,recent,bestWinStreak,averageMargin:totals.averageMargin,bagsIn:totals.bagsIn,bagsOn:totals.bagsOn,bagsOff:totals.bagsOff,validRounds:totals.rounds,totalBags:totals.rounds*4,tournaments:groups.tournament.length};
 }
 return {...scoped(format,filters),scope:scoped};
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
const comparisonMetrics={ppr:{label:"PPR",max:12,d:2},winPct:{label:"Win %",max:100,d:1,suffix:"%"},dpr:{label:"DPR",max:12,d:2},games:{label:"Matches",max:null,d:0},fourBagPct:{label:"4-Bagger %",max:100,d:1,suffix:"%"},opponentPpr:{label:"O PPR",max:12,d:2},bagInPct:{label:"Bags In %",max:100,d:1,suffix:"%"},bagOnPct:{label:"Bags On %",max:100,d:1,suffix:"%"},bagOffPct:{label:"Bags Off %",max:100,d:1,suffix:"%"},bagsIn:{label:"Bags In",max:null,d:0},bagsOn:{label:"Bags On",max:null,d:0},bagsOff:{label:"Bags Off",max:null,d:0}};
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
export function monthlyScale(rows,key){
 const def=comparisonMetrics[key]||comparisonMetrics.ppr,signed=key==="dpr",peak=Math.max(1,...rows.map(r=>Math.abs(r[key]||0)));
 const max=def.max||Math.ceil(peak/4)*4,min=signed?-max:0;
 return {min,max,ticks:Array.from({length:5},(_,i)=>max-(max-min)*i/4)};
}
function monthlyChart(rows,key){
 const def=comparisonMetrics[key]||comparisonMetrics.ppr,{min,max,ticks}=monthlyScale(rows,key),signed=min<0;
 if(!rows.length)return '<p class="dashboard-empty">No dated competition matches in this selection.</p>';
 return '<div class="dashboard-month-scroll"><div class="dashboard-month-chart" style="--months:'+rows.length+'"><div class="dashboard-month-legend"><div class="month-axis-title">'+esc(def.label)+'</div><div class="month-axis-scale">'+ticks.map((tick,i)=>'<span style="top:'+(i*25)+'%">'+fmt(tick,Number.isInteger(tick)?0:1)+'</span>').join("")+'</div><span class="month-axis-caption">Month</span><span class="month-count-label">Matches</span></div>'+rows.map(r=>{
  const value=r[key],fraction=Number.isFinite(value)?Math.min(1,Math.abs(value)/max):0,negative=value<0;
  return '<div class="dashboard-month-col" title="'+esc(r.name+": "+fmt(value,def.d,def.suffix||"")+", "+r.games+" matches, "+r.rounds+" rounds")+'"><strong>'+fmt(value,def.d,def.suffix||"")+'</strong><div class="dashboard-month-track '+(signed?"signed":"")+'"><span class="'+(negative?"negative":"")+'" style="height:'+(fraction*(signed?50:100))+'%;'+(signed?(negative?"top:50%":"bottom:50%"):"bottom:0")+'"></span></div><span>'+esc(r.name)+'</span><small>'+r.games+'</small></div>';
 }).join("")+'</div></div>';
}
export function progressionWindow(a,range={},now=new Date().toISOString().slice(0,7)){
 const year=a.filters.year,month=a.filters.month,yearValid=/^\d{4}$/.test(year),defaultEnd=yearValid?(month!=="all"?month:year+"-12"):now,defaultStart=yearValid?(month!=="all"?month:year+"-01"):monthShift(now,-11);
 return {from:range.from||defaultStart,to:range.to||defaultEnd};
}
function lineChart(label,points,key,d,suffix="",range,series=null,hiddenSeries=[]){
 const defs=series||[{key,label,color:"primary"}],pointLabel=p=>defs.map(v=>v.label+": "+fmt(p[v.key],d,suffix)).join(" · ");
 const rows=points.filter(p=>p.month>=range.from&&p.month<=range.to&&defs.some(v=>Number.isFinite(p[v.key])));
 if(!rows.length)return '<article class="dashboard-chart"><h3>'+label+'</h3><p>No recorded data in this period.</p></article>';
 const values=rows.flatMap(p=>defs.map(v=>p[v.key]).filter(Number.isFinite)),last=rows.at(-1),min=Math.min(...values),max=Math.max(...values),pad=Math.max((max-min)*.15,key==="csr"?10:.5),isPct=suffix==="%";
 // Keep the percentage scale stable as series are hidden; use labeled bounds for the selected date range.
 const lo=series?Math.max(0,Math.floor((min-5)/10)*10):Math.max(0,min-pad);
 const hi=series?Math.min(100,Math.max(lo+20,Math.ceil((max+5)/10)*10)):Math.min(isPct?100:key==="ppr"?12:Infinity,max+pad);
 const left=series?34:42,right=series?310:300,top=series?16:26,bottom=series?120:90,viewHeight=series?132:112;
 const dateMs=d=>Date.parse(d+"T00:00:00Z"),begin=dateMs(range.from+"-01"),end=dateMs(monthShift(range.to,1)+"-01")-86400000;
 const x=p=>begin===end?(left+right)/2:left+(dateMs(p.date||p.month+"-01")-begin)/(end-begin)*(right-left),y=v=>bottom-(v-lo)/(hi-lo||1)*(bottom-top);
 const date=p=>formatLeagueDate(p.date||p.month+"-01");
 const seriesAttrs=k=>series?' data-chart-series="'+esc(k)+'"'+(hiddenSeries.includes(k)?" hidden":""):"";
 const lines=defs.map(({key,color})=>'<polyline class="chart-series '+color+'"'+seriesAttrs(key)+' points="'+rows.filter(p=>Number.isFinite(p[key])).map(p=>x(p).toFixed(1)+","+y(p[key]).toFixed(1)).join(" ")+'" fill="none" stroke-width="2.5" stroke-linejoin="round"/>'+rows.filter(p=>Number.isFinite(p[key])).map(p=>'<circle class="chart-dot '+color+'"'+seriesAttrs(key)+' cx="'+x(p).toFixed(1)+'" cy="'+y(p[key]).toFixed(1)+'" r="3"/>').join("")).join("");
 const targets=rows.map(p=>'<g class="chart-point" tabindex="0" role="button" data-chart-x="'+x(p).toFixed(1)+'" data-chart-label="'+esc(date(p)+" · "+pointLabel(p))+'"'+(series?' data-chart-date="'+esc(date(p))+'" '+defs.map(v=>'data-value-'+v.key.toLowerCase()+'="'+esc(fmt(p[v.key],d,suffix))+'"').join(" "):"")+' aria-label="'+esc(date(p)+" · "+pointLabel(p))+'"><rect x="'+(x(p)-5).toFixed(1)+'" y="'+(top-5)+'" width="10" height="'+(bottom-top+10)+'" fill="transparent"/></g>').join("");
 const ticks=series?5:3,grid=Array.from({length:ticks},(_,i)=>{const ratio=i/(ticks-1),py=top+ratio*(bottom-top),n=hi-ratio*(hi-lo);return '<path class="chart-grid" d="M'+left+' '+py+'H'+right+'" fill="none"/><text x="1" y="'+(py+3)+'" font-size="9" fill="#536b83">'+fmt(n,series?0:key==="csr"?0:1)+(series?"%":"")+'</text>'}).join("");
 const readout=series?'<div class="chart-readout bag-chart-readout" aria-live="polite"><time class="bag-chart-date">'+esc(date(last))+'</time><div class="bag-chart-values">'+defs.map(v=>'<div class="'+v.color+'" data-bag-readout="'+v.key+'"'+(hiddenSeries.includes(v.key)?' data-series-off="true"':"")+'><span>'+v.label+'</span><strong>'+fmt(last[v.key],d,suffix)+'</strong></div>').join("")+'</div></div>':'<div class="chart-readout" aria-live="polite">'+esc(date(last)+" · "+pointLabel(last))+'</div>';
 return '<article class="dashboard-chart'+(series?' bag-accuracy-chart':'')+'"><div class="dashboard-chart-top"><h3>'+label+'</h3>'+(!series?'<strong>'+fmt(last[key],d,suffix)+'</strong>':"")+'</div>'+(series?'<div class="chart-legend" role="group" aria-label="Bag Accuracy Series">'+defs.map(v=>'<button type="button" class="'+v.color+'" data-bag-series="'+v.key+'" aria-pressed="'+!hiddenSeries.includes(v.key)+'"><i aria-hidden="true"></i>'+v.label+'</button>').join("")+'</div>':"")+'<svg class="interactive-progression" role="group" aria-label="'+esc(label)+' progression over time" viewBox="0 0 320 '+viewHeight+'">'+grid+lines+'<line class="chart-crosshair" x1="'+left+'" x2="'+left+'" y1="'+(top-5)+'" y2="'+(bottom+5)+'" visibility="hidden"/>'+targets+'</svg><div class="dashboard-chart-axis"><span>'+esc(monthLabel(range.from))+'</span><span>'+esc(monthLabel(range.to))+'</span></div>'+readout+'</article>';
}
const statCells=r=>[["PPR",fmt(r.ppr,2)],["O PPR",fmt(r.opponentPpr,2)],["DPR",fmt(r.dpr,2)],["Rounds",r.rounds],["Matches",r.games]];
function table(rows,kind,format="all",tier="all"){
 const opponent=kind==="opponent",partner=kind==="partner",player=opponent||partner;
 if(!rows.length)return '<p class="dashboard-empty">'+(opponent?"No opponents match this search.":"No matching records.")+'</p>';
 if(player)return '<div class="matchup-list">'+rows.map(r=>'<article class="matchup-card"><div class="matchup-head"><button class="dashboard-drill matchup-identity" data-action="statsdrill:'+kind+':'+esc(r.id)+':'+format+':'+tier+'">'+renderPlayerAvatar(r)+'<strong>'+esc(r.name)+'</strong></button><div class="matchup-record"><strong>'+fmt(r.winPct,1,"%")+'</strong><span>'+r.wins+'–'+r.losses+' W–L</span></div></div><div class="matchup-metrics">'+statCells(r).map(([l,v])=>'<div><span>'+l+'</span><strong>'+v+'</strong></div>').join("")+'</div><div class="matchup-actions"><button class="public-link primary matchup-analyze" data-action="statsdrill:'+kind+':'+esc(r.id)+':'+format+':'+tier+'">View Matches</button><button class="public-link text" data-action="statsprofile:'+esc(r.id)+'">View Profile</button></div></article>').join("")+'</div>';
 return '<div class="dashboard-table-scroll"><table class="dashboard-table"><thead><tr><th scope="col">Group</th><th scope="col">Matches</th><th scope="col">W–L</th><th scope="col">Win %</th>'+["PPR","O PPR","DPR","4-Bagger %","Bags In","Bags On","Bags Off","Rounds"].map(x=>'<th scope="col">'+x+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr><th scope="row">'+esc(r.name)+'</th><td>'+r.games+'</td><td>'+r.wins+'–'+r.losses+'</td><td>'+fmt(r.winPct,1,"%")+'</td>'+[fmt(r.ppr,2),fmt(r.opponentPpr,2),fmt(r.dpr,2),fmt(r.fourBagPct,1,"%"),r.bagsIn,r.bagsOn,r.bagsOff,r.rounds].map(x=>'<td>'+x+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
}
const labelFor={year:"Year",month:"Month",venue:"Venue",tournament:"Tournament",tier:"Event Level",opponent:"Opponent"};
const groupsFor=[["month","Month"],["venue","Venue"],["tournament","Tournament"],["tier","Event Level"],["format","Format"]];
const formatOptions=[{id:"all",name:"All Formats"},{id:"singles",name:"Singles"},{id:"doubles",name:"Doubles"}];
const cardSelect=(card,key,label,options,value)=>select("stats"+card.charAt(0).toUpperCase()+card.slice(1)+key.charAt(0).toUpperCase()+key.slice(1),label,options,value).replace("<select ","<select data-card-filter=\""+card+":"+key+"\" ");
export function renderAnalytics(a,{cards={},opponentQuery="",partnerQuery="",groupBy="venue",groupMetric="ppr",groupSort="metric",groupPage=1,trendMetric="ppr",progressionRange={},hiddenBagSeries=[],now=new Date().toISOString().slice(0,7)}={}){
 const card=(key)=>({format:key==="partners"?"doubles":"all",year:"all",tier:"all",...cards[key]});
 const scoped=key=>{const c=card(key);return a.scope?a.scope(c.format,{year:c.year,tier:c.tier}):a};
 const yearOptions=[{id:"all",name:"All Years"},...a.options.year.filter(x=>/^\d{4}$/.test(x.id))],tierOptions=[{id:"all",name:"All Levels"},...tiers.filter(x=>x!=="unknown").map(id=>({id,name:tierLabel(id)}))];
 const controls=(key,keys)=>'<div class="card-filters">'+keys.map(k=>cardSelect(key,k,k==="tier"?"Event Level":k==="format"?"Format":"Year",k==="format"?formatOptions:k==="tier"?tierOptions:key==="monthly"?[{id:"all",name:"Last 12 Months"},...yearOptions.slice(1)]:yearOptions,card(key)[k])).join("")+'</div>';
 const mt=scoped("monthly"),b=scoped("bags"),c=scoped("compare"),p=scoped("progression"),f=scoped("form"),h=scoped("head"),dp=scoped("partners");
 const t=a.totals,bagTotal=b.totalBags,bagMetrics=[["Bags In",b.bagsIn,"in"],["Bags On",b.bagsOn,"on"],["Bags Off",b.bagsOff,"off"]];
 const range=progressionWindow(p,progressionRange,now),dateControls='<div class="progression-controls"><div class="progression-presets">'+[["3","3 Months"],["6","6 Months"],["12","12 Months"],["all","All Time"]].map(([v,l])=>'<button type="button" data-action="statszoom:'+v+'">'+l+'</button>').join("")+'</div><label>From<input type="month" id="statsProgressFrom" value="'+esc(range.from)+'" max="'+esc(range.to)+'"></label><label>To<input type="month" id="statsProgressTo" value="'+esc(range.to)+'" min="'+esc(range.from)+'" max="'+esc(now)+'"></label></div>';
 const compare=[...(c.groups[groupBy]||[])].sort((x,y)=>groupSort==="name"?(groupBy==="month"?x.id.localeCompare(y.id):x.name.localeCompare(y.name)):groupSort==="matches"?y.games-x.games:(y[groupMetric]??-Infinity)-(x[groupMetric]??-Infinity)||y.games-x.games);
 const page=paginateResults(compare,groupPage,5),metricItems=Object.entries(comparisonMetrics).map(([id,d])=>({id,name:d.label}));
 const opp=h.opponents.filter(o=>o.name.toLowerCase().includes(opponentQuery.trim().toLowerCase())).slice(0,5),partners=[...dp.groups.partner].filter(o=>o.name.toLowerCase().includes(partnerQuery.trim().toLowerCase())).sort((x,y)=>y.games-x.games||x.name.localeCompare(y.name)).slice(0,5);
 const monthly=monthlyWindow(mt.groups.month,mt.filters,now);
 const bagCards=bagMetrics.map(([l,n,c])=>'<div class="dashboard-bag"><i class="bag-'+c+'"></i><span>'+l+'</span><strong>'+n.toLocaleString()+'</strong><small>'+fmt(pct(n,bagTotal),1,"%")+'</small></div>').join("");
 const bagBar='<div class="analytics-distribution" role="img" aria-label="Bag distribution">'+bagMetrics.map(([l,n,c])=>'<span class="bag-'+c+'" style="width:'+(pct(n,bagTotal)||0)+'%" title="'+l+'"></span>').join("")+'</div>';
 const career=metric("Singles CSR",fmt(a.careerRatings.singles,0),"Career Rating")+metric("Doubles CSR",fmt(a.careerRatings.doubles,0),"Career Rating");
 const fields=metric("PPR",fmt(t.ppr,2),t.rounds+" Rounds")+metric("Win Percentage",fmt(t.winPct,1,"%"),t.wins+" Wins · "+t.losses+" Losses")+metric("DPR",fmt(t.dpr,2))+metric("Completed Matches",t.games,a.tournaments+" Tournaments");
 const ft=f.totals,recent=metric("Last "+f.recent.games+" Matches",f.recent.wins+"–"+f.recent.losses,fmt(f.recent.ppr,2)+" PPR")+metric("Best Win Streak",f.bestWinStreak+"")+metric("Close Matches",fmt(pct(ft.closeWins,ft.closeGames),1,"%"),ft.closeWins+" of "+ft.closeGames+" Won (≤3 Points)")+metric("Average Match Margin",fmt(ft.averageMargin,1),"Points Per Match");
 const scoreDistribution='<div class="dashboard-round-hist" role="img" aria-label="Recorded round score frequencies">'+ft.distribution.map((n,i)=>'<div><strong>'+n+'</strong><span style="height:'+Math.max(0,n/Math.max(1,...ft.distribution)*70)+'px"></span><small>'+i+'</small></div>').join("")+'</div>';
 const scope=x=>x.totals.games+" Matches · "+x.totals.rounds+" Rounds";
 const breakdown=section("Compare Performance",scope(c),controls("compare",["format","year","tier"])+'<div class="dashboard-compare-controls">'+select("statsGroupBy","Group By",groupsFor.map(([id,name])=>({id,name})),groupBy)+select("statsGroupMetric","Compare By",metricItems,groupMetric)+select("statsGroupSort","Sort By",[{id:"metric",name:"Highest Metric"},{id:"matches",name:"Most Matches"},{id:"name",name:"Name / A–Z"}],groupSort)+'</div>'+barChart(page.rows,groupMetric)+table(page.rows,groupBy)+discoveryPager(page,"statsgrouppage"));
 const bagSeries=[{key:"bagInPct",label:"In",color:"primary"},{key:"bagOnPct",label:"On",color:"secondary"},{key:"bagOffPct",label:"Off",color:"tertiary"}];
 return '<div class="analytics-dashboard"><div class="dashboard-kpis">'+fields+'</div><div class="dashboard-grid"><div class="dashboard-main">'+section("Monthly Performance",monthly.reduce((n,r)=>n+r.games,0)+" Matches · "+monthly.reduce((n,r)=>n+r.rounds,0)+" Rounds",'<div class="card-filters monthly-filters">'+select("statsTrendMetric","Metric",metricItems,trendMetric)+cardSelect("monthly","year","Year",[{id:"all",name:"Last 12 Months"},...yearOptions.slice(1)],card("monthly").year)+cardSelect("monthly","format","Format",formatOptions,card("monthly").format)+'</div>'+monthlyChart(monthly,trendMetric))+'</div><div class="dashboard-side">'+section("Bag Distribution",bagTotal+" Recorded Bags",controls("bags",["format","year"])+'<div class="dashboard-bags">'+bagCards+'</div>'+bagBar+'<div class="dashboard-small-grid">'+metric("Opponent PPR",fmt(b.totals.opponentPpr,2))+metric("Four-Baggers",b.totals.fours)+metric("4-Bagger %",fmt(b.totals.fourBagPct,1,"%"))+metric("Recorded Points",b.totals.points)+'</div>')+'</div></div>'+breakdown+section("Performance Progression","",controls("progression",["format"])+dateControls+'<div class="dashboard-ratings">'+career+'</div><div class="dashboard-dual-chart">'+lineChart("PPR",p.checkpoints,"ppr",2,"",range)+lineChart("Win Percentage",p.checkpoints,"winPct",1,"%",range)+(card("progression").format!=="doubles"?lineChart("Singles CSR Progression",a.careerSeries.singles,"csr",0,"",range):"")+(card("progression").format!=="singles"?lineChart("Doubles CSR Progression",a.careerSeries.doubles,"csr",0,"",range):"")+lineChart("Bag Accuracy",p.checkpoints,"bagInPct",1,"%",range,bagSeries,hiddenBagSeries)+lineChart("4-Bagger %",p.checkpoints,"fourBagPct",1,"%",range)+'</div><p class="dashboard-note">Career averages through each competition day. CSR is reconstructed from results.</p>')+section("Match Form & Consistency",scope(f),controls("form",["format","year","tier"])+'<div class="dashboard-kpis dashboard-form-kpis">'+recent+'</div><div class="dashboard-form-layout"><div><h3>Round Score Distribution</h3>'+scoreDistribution+'</div><div class="dashboard-small-grid">'+metric("Round Win %",fmt(pct(ft.roundWin,ft.rounds),1,"%"))+metric("Round Tie %",fmt(pct(ft.roundTie,ft.rounds),1,"%"))+metric("Round Loss %",fmt(pct(ft.roundLoss,ft.rounds),1,"%"))+metric("PPR Std. Dev.",fmt(ft.consistency,2),"Lower = Less Variation")+'</div></div>')+section("Head-to-Head","",controls("head",["format"])+'<label class="public-search">Search Opponent<input id="statsOpponentSearch" type="search" placeholder="Opponent Name" value="'+esc(opponentQuery)+'"></label>'+table(opp,"opponent",card("head").format))+section("Doubles Partners","",controls("partners",["tier"])+'<label class="public-search">Search Partner<input id="statsPartnerSearch" type="search" placeholder="Partner Name" value="'+esc(partnerQuery)+'"></label>'+table(partners,"partner","doubles",card("partners").tier))+'</div>';
}

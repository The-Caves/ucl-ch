// Public browsing of the explicitly fictional local event fixtures.
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const btn=(text,route,kind="")=>'<button type="button" class="public-link '+kind+'" data-action="'+esc(route)+'">'+esc(text)+'</button>';
const eventOrder=s=>s==="Active"||s==="Live"?0:s==="Upcoming"?1:2;
function card(event){
 const live=eventOrder(event.status)===0;
 const label=live?"Live":event.status==="Completed"?"Completed":"Upcoming";
 const location=[event.venue,event.city].filter(Boolean).join(" · ");
 return '<article class="public-event-card"><div class="public-event-meta"><span class="public-event-status '+(live?"live":label==="Completed"?"final":"upcoming")+'">'+(live?'<span aria-hidden="true" class="live-dot"></span>':"")+label+'</span>'+(event.date?'<span>'+esc(event.date)+'</span>':"")+'</div><h3>'+esc(event.name)+'</h3><p>'+esc(location||"Location to Be Announced")+'</p><div class="public-event-bottom"><span>'+Number(event.count||0)+' '+(event.count===1?"Tournament":"Tournaments")+'</span>'+btn(live?"View Live Scores":"View Event",(live?"eventgroupscores:":"eventgroup:")+event.id,"primary")+'</div></article>';
}
function section(title,items,link,empty){
 return '<section class="public-list-section"><div class="public-section-heading"><h2>'+title+'</h2>'+link+'</div>'+(items.length?'<div class="public-event-grid">'+items.map(card).join("")+'</div>':'<div class="public-empty">'+empty+'</div>')+'</section>';
}
export function spectatorHome(groups){
 const live=groups.filter(g=>eventOrder(g.status)===0).slice(0,3);
 const upcoming=groups.filter(g=>g.status==="Upcoming").sort((a,b)=>String(a.date||"9999").localeCompare(String(b.date||"9999"))).slice(0,3);
 const completed=groups.filter(g=>g.status==="Completed").sort((a,b)=>String(b.date||"").localeCompare(String(a.date||""))).slice(0,3);
 return '<div class="spectator-shell"><header class="spectator-heading"><h1>Spectator Home</h1><p>Find an Event, Watch Scores or Look Up a Player.</p><div class="spectator-shortcuts">'+btn("Browse Tournaments","page:events","primary")+btn("Find Players","page:players")+'</div></header>'+section("Live Events",live,btn("View All","spectatorfilter:live","text"),"No live events in this preview.")+section("Upcoming Events",upcoming,btn("View All","spectatorfilter:upcoming","text"),"No upcoming events in this preview.")+section("Recent Results",completed,btn("View All","spectatorfilter:completed","text"),"No completed events in this preview.")+'</div>';
}
export function filterPublicEvents(groups,status="all",query=""){
 const q=String(query).trim().toLowerCase();
 return groups.filter(g=>(status==="all"||status==="live"&&eventOrder(g.status)===0||status==="upcoming"&&g.status==="Upcoming"||status==="completed"&&g.status==="Completed")&&[g.name,g.venue,g.city,...(g.tournamentNames||[])].filter(Boolean).join(" ").toLowerCase().includes(q)).sort((a,b)=>eventOrder(a.status)-eventOrder(b.status)||(a.status==="Completed"?String(b.date||"").localeCompare(String(a.date||"")):String(a.date||"9999").localeCompare(String(b.date||"9999"))));
}
export function spectatorEvents(groups,{status="all",query=""}={}){
 const rows=filterPublicEvents(groups,status,query);
 return '<div class="spectator-shell"><header class="spectator-heading"><h1>Tournaments</h1><p>Open an event to view its tournaments, brackets and scores.</p></header><section class="public-directory"><label class="public-search" for="spectatorEventSearch">Search Events<input id="spectatorEventSearch" type="search" autocomplete="off" placeholder="Event, tournament, city or venue" value="'+esc(query)+'"></label><div class="public-filters" role="group" aria-label="Event Status">'+[["all","All"],["live","Live"],["upcoming","Upcoming"],["completed","Completed"]].map(([id,label])=>'<button type="button" data-action="spectatorfilter:'+id+'" aria-pressed="'+(status===id)+'" class="'+(status===id?"active":"")+'">'+label+'</button>').join("")+'</div><p class="public-result-count">'+rows.length+' '+(rows.length===1?"Event":"Events")+'</p>'+(rows.length?'<div class="public-event-grid">'+rows.map(card).join("")+'</div>':'<div class="public-empty">No events match your search.</div>')+'</section></div>';
}
export function publicHeaderNav(page,{includeHome=true}={}){
 const links=includeHome?[["spectatorhome","Home"],["events","Tournaments"],["players","Players"]]:[];
 const active=id=>id==="events"?["events","eventgroup","event","match"].includes(page):id==="players"?["players","publicplayer","leaderboard"].includes(page):page===id;
 return links.map(([id,label])=>'<button type="button" class="'+(active(id)?"active":"")+'" data-action="page:'+id+'"'+(active(id)?' aria-current="page"':"")+'>'+label+'</button>').join("")+equipmentMenu(page);
}
export function equipmentMenu(page){
 const active=["equipmentbags","equipmentcompany","equipmentboards"].includes(page);
 return '<details class="equipment-menu'+(active?" current":"")+'"><summary'+(active?' aria-current="page"':"")+'>Equipment <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m5 7 5 5 5-5"/></svg></summary><div class="equipment-menu-items"><button type="button" data-action="page:equipmentbags"'+(["equipmentbags","equipmentcompany"].includes(page)?' class="active"':"")+'>Bags</button><button type="button" data-action="page:equipmentboards"'+(page==="equipmentboards"?' class="active"':"")+'>Boards</button></div></details>';
}

import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import {spectatorHome,spectatorEvents,filterPublicEvents,publicHeaderNav} from "../src/spectator-views.js";
import {APPROVED_BAG_COMPANIES,SAMPLE_BAG_COMPANIES,searchBagCompanies,renderBags,renderCompany,renderBoards} from "../src/equipment-catalog.js";
const groups=[
 {id:"a",name:"Triangle Night",city:"Raleigh",venue:"Venue A",status:"Active",count:3,tournamentNames:["Singles Showcase"]},
 {id:"b",name:"Winter Open",city:"Raleigh",venue:"Venue B",status:"Upcoming",count:1},
 {id:"c",name:"Fall Open",city:"Charlotte",venue:"Venue C",status:"Completed",count:2}
];
test("spectator home prioritizes events with no player-specific registrations or repeated directories",()=>{
 const h=spectatorHome(groups);
 for(const term of ["Spectator Home","Live Events","Upcoming Events","Recent Results","View Live Scores","Find Players"])assert.match(h,new RegExp(term));
 assert.match(h,/eventgroupscores:a/);assert.doesNotMatch(h,/My Tournaments|Register for Tournament|Jordan Matthews/);
 assert.equal((h.match(/Triangle Night/g)||[]).length,1);
});
test("single spectator directory filters by city, status, or child-tournament name",()=>{
 assert.deepEqual(filterPublicEvents(groups,"live","Raleigh").map(x=>x.id),["a"]);
 assert.deepEqual(filterPublicEvents(groups,"all","Singles Showcase").map(x=>x.id),["a"]);
 assert.deepEqual(filterPublicEvents(groups,"completed","Raleigh"),[]);
 const h=spectatorEvents(groups,{status:"live",query:"Raleigh"});
 assert.match(h,/spectatorEventSearch/);assert.match(h,/Triangle Night/);assert.doesNotMatch(h,/Winter Open|Fall Open/);
});
test("equipment navigation orders Bags before Boards, remains accessible in public pages",()=>{
 const h=publicHeaderNav("equipmentboards");
 assert.match(h,/page:spectatorhome/);assert.match(h,/<summary aria-current="page">Equipment/);
 assert.ok(h.indexOf("page:equipmentbags")<h.indexOf("page:equipmentboards"));
});
test("equipment directory never presents fictional concepts as league-approved",()=>{
 assert.deepEqual(APPROVED_BAG_COMPANIES,[]);
 for(const c of SAMPLE_BAG_COMPANIES)for(const b of c.bags)assert.equal(b.approvalStatus,"preview");
 assert.match(renderBags(),/official UCL-approved bag list has not been published/);
 assert.match(renderBoards(),/not official UCL equipment requirements/);
 assert.equal(searchBagCompanies("Ridge Control").length,1);
 assert.equal(searchBagCompanies("unmatched query").length,0);
});
test("brand pages include product photo, both example speed sides, materials and manufacturer theme",()=>{
 const h=renderCompany("ridge-demo");
 assert.match(h,/Ridge Control/);assert.match(h,/Slow Side/);assert.match(h,/Fast Side/);
 assert.match(h,/Sample · Not Approved/);assert.match(h,/Example Speed Ratings/);
 assert.match(h,/--company-accent:#22664f/);assert.match(h,/public\/equipment\/bag-ridge.webp/);
 assert.match(renderCompany("invalid-company"),/<h1>Bags<\/h1>/);
});
test("Pages publishes the authenticated event service, public modules and optimized concept images",()=>{
 const workflow=readFileSync(new URL("../.github/workflows/pages.yml",import.meta.url),"utf8");
 for(const f of ["src/league-event-service.js","src/spectator-views.js","src/equipment-catalog.js","src/public-catalog.css","public/equipment/bag-ridge.webp","public/equipment/bag-summit.webp","public/equipment/board.webp"]){
  assert.ok(workflow.includes(f),f);assert.ok(existsSync(new URL("../"+f,import.meta.url)),f);
 }
});

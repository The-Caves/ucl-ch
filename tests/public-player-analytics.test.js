import test from "node:test";
import assert from "node:assert/strict";
import {playerAnalytics,renderAnalytics} from "../src/public-player-analytics.js";
import {formatLeagueDate,paginateResults} from "../src/public-discovery-utils.js";
const players=[{id:1,name:"Jordan"},{id:2,name:"Alex"},{id:3,name:"Taylor"},{id:4,name:"Morgan"}];
const matches=[{id:"s1",eventId:"e1",a:1,b:2,status:"Final",scoreA:21,scoreB:10},{id:"d1",eventId:"e2",a:[1,3],b:[2,4],status:"Final",scoreA:10,scoreB:21},{id:"live",a:1,b:2,status:"In Progress",scoreA:7,scoreB:0}];
const scorecards=[{matchId:"s1",a:1,b:2,aIn:2,aOn:1,bIn:1,bOn:2},{matchId:"d1",a:[1,3],b:[2,4],throwerA:1,throwerB:2,aIn:1,aOn:2,bIn:3,bOn:0},{matchId:"d1",a:[1,3],b:[2,4],throwerA:3,throwerB:4,aIn:4,aOn:0,bIn:0,bOn:4},{matchId:"live",a:1,b:2,aIn:4,aOn:0,bIn:0,bOn:0}];
test("statistics exclude live matches and partner's rounds; format and opponent metrics are accurate",()=>{
 const base={playerId:1,players,matches,scorecards,eventById:id=>({date:id==="e1"?"2026-01-01":"2026-02-01"})};
 const all=playerAnalytics(base),singles=playerAnalytics({...base,format:"singles"}),doubles=playerAnalytics({...base,format:"doubles"});
 assert.equal(all.totals.games,2);assert.equal(all.totalBags,8);assert.equal(all.bagsIn,3);assert.equal(all.bagsOn,3);assert.equal(all.bagsOff,2);
 assert.equal(singles.totals.wins,1);assert.equal(doubles.totals.losses,1);
 assert.equal(all.opponents.find(o=>o.name==="Alex").games,2);
 assert.equal(all.checkpoints.at(-1).winPct,50);
 const h=renderAnalytics(all,{opponentQuery:"Morgan"});
 assert.match(h,/Throwing Performance/);assert.match(h,/Morgan/);assert.doesNotMatch(h,/Alex/);
 assert.match(h,/Performance Progression/);assert.match(h,/statsformat:singles/);
});
test("date formatting is timezone-independent and paging clamps input",()=>{
 assert.equal(formatLeagueDate("2026-12-16"),"12/16/2026");
 assert.equal(paginateResults([1,2,3],99,2).current,2);
 assert.deepEqual(paginateResults([1,2,3],2,2).rows,[3]);
});

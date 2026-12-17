import test from "node:test";
import assert from "node:assert/strict";
import {readFavorites,toggleFavorite,isFavorite,favoriteButton,renderFavorites,renderPlayerAvatar} from "../src/favorites.js";
const store=()=>{const data=new Map();return {getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}};
test("favorites are typed, account-scoped, persistent and unavailable to guests",()=>{
 const s=store();
 assert.throws(()=>toggleFavorite(s,null,"player","1"));
 assert.throws(()=>toggleFavorite(s,"a","invalid","1"));
 assert.equal(toggleFavorite(s,"a","player",1).saved,true);
 toggleFavorite(s,"a","event","1");toggleFavorite(s,"a","tournament","1");
 assert.equal(readFavorites(s,"a").length,3);
 assert.equal(readFavorites(s,"b").length,0);assert.deepEqual(readFavorites(s,null),[]);
 assert.equal(toggleFavorite(s,"a","player","1").saved,false);
 assert.equal(isFavorite(readFavorites(s,"a"),"event","1"),true);
 toggleFavorite(s,"b","player","1");
 assert.equal(readFavorites(s,"b").length,1);assert.equal(readFavorites(s,"a").length,2);
});
test("favorites hearts are accessible and cards filter by type with safe identity rendering",()=>{
 assert.match(favoriteButton("player","1","Taylor Brooks",true),/aria-pressed="true"/);
 assert.match(favoriteButton("event","1","<Event>"),/Save &lt;Event&gt; to Favorites/);
 const html=renderFavorites([{kind:"player",id:"1",name:"Taylor Brooks",route:"playerdetail:1"},{kind:"event",id:"1",name:"Event One",route:"eventgroup:1"}],"player");
 assert.match(html,/Taylor Brooks/);assert.match(html,/>TB</);assert.doesNotMatch(html,/Event One/);
 assert.match(renderPlayerAvatar({name:"Taylor Brooks",avatar_url:"https://example.invalid/photo.jpg"}),/<img /);
 assert.doesNotMatch(renderPlayerAvatar({name:"Taylor Brooks",avatar_url:"javascript:alert(1)"}),/<img /);
});

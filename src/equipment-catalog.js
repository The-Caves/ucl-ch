// Fictional preview catalog; approval must eventually come from trusted site-admin records.
// Do not add real approvals without a league-approved source and review process.
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const action=(label,id,kind="")=>'<button type="button" class="equipment-action '+kind+'" data-action="'+esc(id)+'">'+esc(label)+'</button>';
export const APPROVED_BAG_COMPANIES=Object.freeze([]);
export const SAMPLE_BAG_COMPANIES=Object.freeze([
 {id:"ridge-demo",name:"Ridge Demo Bags",accent:"#22664f",light:"#eaf4ed",description:"A sample manufacturer profile for exploring control-oriented bags.",bags:[
  {id:"ridge-control",name:"Ridge Control",photo:"public/equipment/bag-ridge.webp",slow:4,fast:7,description:"A fictional two-sided bag profile with a more controlled side and a smoother pushing side.",slowMaterial:"Textured Woven Fabric",fastMaterial:"Smooth Woven Fabric",fill:"Example Resin Fill",shape:"Rounded Square",approvalStatus:"preview"}]},
 {id:"summit-demo",name:"Summit Demo Bags",accent:"#a5273c",light:"#faeef0",description:"A sample manufacturer profile for exploring faster bag options.",bags:[
  {id:"summit-glide",name:"Summit Glide",photo:"public/equipment/bag-summit.webp",slow:5,fast:9,description:"A fictional speed-oriented bag profile intended to demonstrate the catalog layout.",slowMaterial:"Woven Control Fabric",fastMaterial:"Smooth Woven Fabric",fill:"Example Resin Fill",shape:"Rounded Square",approvalStatus:"preview"}]}
]);
export const equipmentCompanies=()=>SAMPLE_BAG_COMPANIES;
export function searchBagCompanies(query="",companies=equipmentCompanies()){
 const q=String(query).trim().toLowerCase();
 return companies.filter(c=>!q||[c.name,...c.bags.flatMap(b=>[b.name,b.description])].join(" ").toLowerCase().includes(q));
}
const previewNote='<p class="equipment-preview-note"><strong>Catalog Preview</strong> · These companies, models and ratings are fictional examples. The official UCL-approved bag list has not been published.</p>';
function imageCard(b,alt){
 return '<figure class="equipment-product-photo"><img src="'+esc(b.photo)+'" alt="'+esc(alt)+'" loading="lazy" width="960" height="640"><figcaption>Front &amp; Reverse · Concept Image</figcaption></figure>';
}
export function renderBags(query=""){
 const companies=searchBagCompanies(query);
 return '<div class="equipment-shell"><header class="equipment-heading"><h1>Bags</h1><p>Explore manufacturers and compare bag models, speeds and materials.</p></header>'+previewNote+'<label class="equipment-search" for="equipmentSearch">Search Companies or Bags<input id="equipmentSearch" type="search" placeholder="Search by company or bag name" autocomplete="off" value="'+esc(query)+'"></label><div class="equipment-company-grid">'+(companies.length?companies.map(c=>'<article class="equipment-company-card" style="--company-accent:'+c.accent+'">'+imageCard(c.bags[0],"Illustrative front and reverse of a "+c.name+" bag")+'<div class="equipment-company-body"><h2>'+esc(c.name)+'</h2><p>'+esc(c.description)+'</p><div class="equipment-company-footer"><span>'+c.bags.length+' Sample '+(c.bags.length===1?"Bag":"Bags")+'</span>'+action("View Bags","equipmentcompany:"+c.id,"primary")+'</div></div></article>').join(""):'<p class="public-empty">No companies or bags match your search.</p>')+'</div></div>';
}
function speed(label,value,side){
 return '<div class="equipment-speed"><div><span>'+label+'</span><strong>'+esc(value)+'<small>/10</small></strong></div><div class="equipment-speed-track" aria-label="'+label+' example rating '+esc(value)+' out of 10"><span class="'+side+'" style="width:'+Math.max(0,Math.min(100,Number(value)*10))+'%"></span></div></div>';
}
function productCard(b){
 return '<article class="equipment-bag-card">'+imageCard(b,"Illustrative front and reverse of "+b.name)+'<div class="equipment-bag-body"><div class="equipment-bag-label">Sample · Not Approved</div><h2>'+esc(b.name)+'</h2><p>'+esc(b.description)+'</p><div class="equipment-speed-panel"><h3>Example Speed Ratings</h3>'+speed("Slow Side",b.slow,"slow")+speed("Fast Side",b.fast,"fast")+'</div><dl class="equipment-specs"><div><dt>Slow Side</dt><dd>'+esc(b.slowMaterial)+'</dd></div><div><dt>Fast Side</dt><dd>'+esc(b.fastMaterial)+'</dd></div><div><dt>Fill</dt><dd>'+esc(b.fill)+'</dd></div><div><dt>Shape</dt><dd>'+esc(b.shape)+'</dd></div></dl></div></article>';
}
export function renderCompany(id){
 const c=equipmentCompanies().find(c=>c.id===id);
 if(!c)return renderBags();
 return '<div class="equipment-shell equipment-brand-page" style="--company-accent:'+c.accent+';--company-light:'+c.light+'">'+action("← Back to All Bags","page:equipmentbags","back")+'<header class="equipment-brand-heading"><h1>'+esc(c.name)+'</h1><p>'+esc(c.description)+'</p></header>'+previewNote+'<div class="equipment-product-grid">'+c.bags.map(productCard).join("")+'</div><p class="equipment-catalog-footnote">Speed numbers are sample manufacturer ratings; actual slide performance can vary with playing conditions. League approval and product details will be verified before publication.</p></div>';
}
export function renderBoards(){
 return '<div class="equipment-shell"><header class="equipment-heading"><h1>Boards</h1><p>Learn about board construction and the specifications that will be used for UCL competition.</p></header><p class="equipment-preview-note"><strong>Board Preview</strong> · The board and dimensions below are illustrative, not official UCL equipment requirements.</p><section class="equipment-board-card"><figure><img src="public/equipment/board.webp" alt="Illustrative natural wood cornhole board with a single hole and rear support legs" width="960" height="640"><figcaption>Concept Image</figcaption></figure><div class="equipment-board-details"><h2>Competition Board Profile</h2><p>An example of how official board specifications will be presented when approved.</p><dl class="equipment-specs board-specs"><div><dt>Playing Surface</dt><dd>24 × 48 in (example)</dd></div><div><dt>Hole Diameter</dt><dd>6 in (example)</dd></div><div><dt>Top Material</dt><dd>Wood (example)</dd></div><div><dt>Construction</dt><dd>Rigid Frame &amp; Rear Legs</dd></div><div><dt>Surface Finish</dt><dd>To Be Confirmed</dd></div><div><dt>Official Approval</dt><dd>Not Yet Published</dd></div></dl></div></section></div>';
}

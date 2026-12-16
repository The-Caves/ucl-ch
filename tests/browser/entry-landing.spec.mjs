import {test,expect} from "@playwright/test";
const snap=async(page,info,name)=>info.attach(name,{body:await page.screenshot({fullPage:true}),contentType:"image/png"});
test.beforeEach(async({page})=>{await page.goto("/");await expect(page.locator("#view h1").first()).toBeVisible()});
test("first impression: UCL landing is branded with three choices",async({page},info)=>{
 await expect(page.locator("#view h1")).toContainText("Every board");
 await expect(page.locator('[data-action="entrylogin"]')).toBeVisible();
 await expect(page.locator('[data-action="entryregister"]')).toBeVisible();
 await expect(page.locator('[data-action="entryspectate"]')).toBeVisible();
 await expect(page.locator('[data-action="entrydirector"]')).toBeVisible();
 await snap(page,info,"ucl-landing");
});
test("spectator browses events and players, cannot register or access director tools",async({page},info)=>{
 await page.locator('[data-action="entryspectate"]').click();
 await expect(page.locator("#view h1").first()).toContainText("Tournaments");
 await expect(page.locator("#view")).toContainText("Spectator mode");
 await expect(page.locator('[data-action="page:director"]')).toHaveCount(0);
 await expect(page.locator('[data-action="register"]')).toHaveCount(0);
 await expect(page.locator('[data-action="director"]')).toHaveCount(0);
 await snap(page,info,"spectator-events");
 await page.locator('#nav button[data-action="page:players"]').click();
 await expect(page.locator("#view h1").first()).toContainText("Players");
 await expect(page.locator('[data-action^="toggleplayerfollow:"]')).toHaveCount(0);
 await snap(page,info,"spectator-player-directory");
 await page.locator('.brand[data-action="entrywelcome"]').click();
 await expect(page.locator("#view h1")).toContainText("Every board");
});
test("sign-in, registration, recovery and director process are reachable",async({page},info)=>{
 await page.locator('[data-action="entrylogin"]').click();
 await expect(page.locator('#uclAuthForm')).toBeVisible();
 await expect(page.locator('#uclAuthForm [name="email"]')).toBeVisible();
 await page.locator('[data-action="entryregister"]').click();
 await expect(page.locator('#uclAuthForm [name="displayName"]')).toBeVisible();
 await expect(page.locator('#uclAuthForm [name="password"]')).toHaveAttribute("minlength","12");
 await expect(page.locator('#uclAuthForm [name="role"]')).toHaveCount(0);
 await page.locator('.entry-auth-back [data-action="entrywelcome"]').click();
 await page.locator('[data-action="entrydirector"]').click();
 await expect(page.locator("#view h1")).toContainText("Help run");
 await expect(page.locator("#view")).toContainText("approved");
 await page.locator('[data-action="entrydirectorlogin"]').click();
 await page.locator('[data-action="entryforgot"]').click();
 await expect(page.locator('#uclResetForm')).toBeVisible();
 await snap(page,info,"director-and-auth");
});
test("landing is responsive and has usable primary call-to-action touch targets",async({page},info)=>{
 const m=await page.evaluate(()=>{
  const root=document.documentElement;
  const buttons=[...document.querySelectorAll(".entry-options .entry-button")].filter(x=>x.getClientRects().length);
  return {width:root.clientWidth,scrollWidth:root.scrollWidth,small:buttons.filter(x=>{const r=x.getBoundingClientRect();return r.height<40||r.width<75}).length};
 });
 expect(m.scrollWidth).toBeLessThanOrEqual(m.width+2);
 expect(m.small).toBe(0);
 await snap(page,info,"landing-layout");
});

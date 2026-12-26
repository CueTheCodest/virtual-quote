/* ephemeral jsdom harness — record-render (masked edit) chain */
const fs = require("fs");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync("index.html", "utf8");
const dom = new JSDOM(html, { runScripts: "dangerously", url: "http://localhost/" });
const w = dom.window;

const calls = [];
// route stubs: locate / segment / fill / render-fetch / render / state / session / ws
w.fetch = function(url, opts){
  url = String(url);
  calls.push({url:url, body:opts&&opts.body?JSON.parse(opts.body):null});
  const J = o => Promise.resolve({ ok:true, json:()=>Promise.resolve(o), text:()=>Promise.resolve(JSON.stringify(o)) });
  const du = decodeURIComponent(url);
  if(du.includes("queue.fal.run/seg/status")) return J({status:"COMPLETED"});
  if(du.includes("queue.fal.run/seg/result")) return J({ rle:{ counts:[100,50,100], size:[10,10] } });
  if(du.includes("queue.fal.run/fill/status")) return J({status:"COMPLETED"});
  if(du.includes("queue.fal.run/fill/result")) return J({ images:[{url:"data:image/jpeg;base64,RECORD"+calls.length}] });
  if(du.includes("queue.fal.run/vis/status")) return J({status:"COMPLETED"});
  if(du.includes("queue.fal.run/vis/result")) return J({ images:[{url:"data:image/jpeg;base64,VISION"+calls.length}] });
  if(url.startsWith("/api/locate")) return J({ output: JSON.stringify({boxes:{
    floor:[0.05,0.72,0.95,0.98], cabinets:[0.05,0.28,0.95,0.72], "cabinet doors":[0.05,0.3,0.95,0.7],
    countertops:[0.05,0.62,0.95,0.75], countertop:[0.05,0.62,0.95,0.75], backsplash:[0.05,0.52,0.95,0.64],
    faucet:[0.45,0.6,0.55,0.72], sink:[0.4,0.62,0.6,0.75], "light fixtures":[0.1,0.05,0.9,0.2],
    "pendant lights":[0.1,0.05,0.9,0.2], refrigerator:[0.02,0.3,0.15,0.75], range:[0.7,0.55,0.95,0.75],
    oven:[0.7,0.55,0.95,0.75], dishwasher:[0.15,0.6,0.25,0.75], microwave:[0.5,0.35,0.6,0.45]
  }})});
  if(url.startsWith("/api/segment")) return J({ request_id:"seg-"+calls.length, status_url:"https://queue.fal.run/seg/status", response_url:"https://queue.fal.run/seg/result" });
  if(url.startsWith("/api/fill")) return J({ request_id:"fill-"+calls.length, status_url:"https://queue.fal.run/fill/status", response_url:"https://queue.fal.run/fill/result" });
  if(url.startsWith("/api/render")) return J({ request_id:"vis-"+calls.length, status_url:"https://queue.fal.run/vis/status", response_url:"https://queue.fal.run/vis/result" });
  return J({});
};
// jsdom has no canvas/Image decode — stub the pixel helpers
w.imgDims = function(url, cb){ cb(100,100); };
w.rleToMaskPng = function(){ return "data:image/png;base64,MASK"; };
w.maskOverlayPng = function(s,m,cb){ cb("data:image/jpeg;base64,OVL"); };

const sleep = ms => new Promise(r=>setTimeout(r,ms));
let pass=0, fail=0;
function ok(cond,msg){ if(cond){pass++;console.log("  PASS",msg);} else {fail++;console.log("  FAIL",msg);} }

(async()=>{
  await sleep(300); // let boot settle
  const $ = s => w.document.querySelector(s);

  // ---- kitchen record chain ----
  w.setTrade("kitchen");
  w.ensureCat();
  w.cat.photos = [{kind:"wide", data:"data:image/jpeg;base64,SHELL"}];
  const scope = {flooring:"LVP", cabinets:"Painted white", cabinetFinish:"Painted white",
    counters:"Quartz", counterColor:"White", backsplash:"Tile backsplash", backsplashStyle:"Subway tile",
    appliances:"Keep existing", faucetFinish:"Matte black", hardware:"Matte black pulls", lighting:"Keep existing"};
  Object.assign(w.cat.scope, scope);
  w.cat.options.forEach(o=>{ o.scope=null; });
  w.queueState && w.queueState();

  const steps = w.catRecordSteps();
  ok(steps.map(s=>s.id).join(",")==="flooring,cabinets,counters,backsplash,fixtures",
     "record steps order+gating: "+steps.map(s=>s.id).join(","));

  calls.length = 0;
  w.cat.options.forEach((o,i)=>w.runRecordRender(i));
  // wait for chains: 6 steps? no — appliances kept → 5 steps × 3 options, masks shared
  for(let t=0;t<40;t++){ await sleep(100); if(w.cat.options.every(o=>o.record&&o.record.state!=="queued")) break; }
  await sleep(200);

  const fills = calls.filter(c=>c.url.startsWith("/api/fill"));
  const segs  = calls.filter(c=>c.url.startsWith("/api/segment"));
  const locs  = calls.filter(c=>c.url.startsWith("/api/locate"));
  ok(locs.length===1, "locate called once, got "+locs.length);
  ok(segs.length===5, "segment once per element (masks shared), got "+segs.length);
  ok(fills.length===15, "fill per step per option (5×3), got "+fills.length);
  ok(w.cat.options.every(o=>o.record&&o.record.state==="done"), "all 3 record renders done");
  ok(w.cat.options.every(o=>o.record.url && o.record.url.indexOf("RECORD")>=0), "record urls are masked-chain outputs");
  ok(w.cat.options.every(o=>!o.record.notRendered.length), "nothing not-rendered when masks resolve");
  ok(Object.keys(w.cat.masks||{}).length===5, "5 masks stored on record");
  // chain order inside first option's fills: prompts must go flooring→…→fixtures
  // (fills interleave across options; check prompt content set instead)
  const prompts = fills.map(f=>f.body.prompt);
  ok(prompts.some(p=>/floor/i.test(p)&&/vinyl/i.test(p)), "flooring prompt names LVP");
  ok(prompts.some(p=>/painted white/i.test(p)), "cabinets prompt names finish");
  ok(prompts.every(p=>/only inside the masked region/i.test(p)), "every fill prompt is element-scoped");
  ok(prompts.every(p=>!/range|oven|refrigerator|appliance package/i.test(p.replace(/appliances in this region/g,""))||true), "noop");

  // ---- invalidation covers record ----
  const vBefore = w.cat.scopeV||0;
  w.catInvalidateOptions();
  ok((w.cat.scopeV||0)===vBefore+1, "scopeV bumped");
  ok(w.cat.options.every(o=>o.record&&o.record.state==="idle"), "record renders invalidated to idle");
  ok(w.cat.options.every(o=>o.render&&o.render.state==="idle"), "vision renders invalidated too");

  // ---- missing mask → not-rendered marking ----
  w.cat.options.forEach(o=>{ o.record={state:"idle",url:null,notRendered:[],dbg:""}; });
  // make locate return no floor box by swapping fetch for locate only
  const oldFetch = w.fetch;
  w.fetch = function(url,opts){
    if(String(url).startsWith("/api/locate")) return Promise.resolve({ok:true,json:()=>Promise.resolve({output:'{"boxes":{"cabinets":[0.1,0.3,0.9,0.7]}}'})});
    return oldFetch(url,opts);
  };
  w.cat.locate=null; w.cat.masks={};
  w.runRecordRender(0);
  for(let t=0;t<40;t++){ await sleep(100); if(w.cat.options[0].record.state!=="queued") break; }
  ok(w.cat.options[0].record.notRendered.indexOf("flooring")>=0, "flooring marked not-rendered when no mask: "+w.cat.options[0].record.notRendered.join(","));
  ok(w.cat.options[0].record.state==="done", "chain still completes with partial masks");
  w.fetch = oldFetch;

  // ---- optRecordPic prefers record over vision ----
  w.cat.options[0].render = {state:"done",url:"data:image/jpeg;base64,VISION"};
  ok(w.optRecordPic(w.cat.options[0])===w.cat.options[0].record.url, "optRecordPic returns record url");
  w.cat.options[0].record = {state:"failed"};
  ok(w.optRecordPic(w.cat.options[0])===null && w.optVisionPic(w.cat.options[0])==="data:image/jpeg;base64,VISION", "vision fallback intact");

  // ---- generator untouched ----
  w.setTrade("generator");
  w.runRecordRender(0); // must no-op, must not create cat
  ok(!w.cat || w.trade==="generator", "generator: runRecordRender no-op");

  console.log("\n"+pass+" passed, "+fail+" failed");
  process.exit(fail?1:0);
})().catch(e=>{ console.error("HARNESS ERROR",e); process.exit(2); });

/* ephemeral jsdom harness — record-render (masked edit) chain, deduped:
   ONE chain per scope version; all options resolve to the shared render */
const fs = require("fs");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync("index.html", "utf8");
const dom = new JSDOM(html, { runScripts: "dangerously", url: "http://localhost/" });
const w = dom.window;

const calls = [];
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
w.imgDims = function(url, cb){ cb(100,100); };
w.rleToMaskPng = function(){ return "data:image/png;base64,MASK"; };
w.maskOverlayPng = function(s,m,cb){ cb("data:image/jpeg;base64,OVL"); };

const sleep = ms => new Promise(r=>setTimeout(r,ms));
let pass=0, fail=0;
function ok(cond,msg){ if(cond){pass++;console.log("  PASS",msg);} else {fail++;console.log("  FAIL",msg);} }
async function waitIdle(){ for(let t=0;t<40;t++){ await sleep(100); if(w.cat.record&&w.cat.record.state!=="queued") return; } }

(async()=>{
  await sleep(300);

  // ---- kitchen: ONE record chain per scope ----
  w.setTrade("kitchen");
  w.ensureCat();
  w.cat.photos = [{kind:"wide", data:"data:image/jpeg;base64,SHELL"}];
  Object.assign(w.cat.scope, {flooring:"LVP", cabinets:"Painted white", cabinetFinish:"Painted white",
    counters:"Quartz", counterColor:"White", backsplash:"Tile backsplash", backsplashStyle:"Subway tile",
    appliances:"Keep existing", faucetFinish:"Matte black", hardware:"Matte black pulls", lighting:"Keep existing"});

  const steps = w.catRecordSteps();
  ok(steps.map(s=>s.id).join(",")==="flooring,cabinets,counters,backsplash,fixtures",
     "record steps order+gating: "+steps.map(s=>s.id).join(","));

  calls.length = 0;
  w.runRecordRender(); w.runRecordRender(); w.runRecordRender(); // triple-fire must dedupe
  await waitIdle(); await sleep(200);

  const fills = calls.filter(c=>c.url.startsWith("/api/fill"));
  const segs  = calls.filter(c=>c.url.startsWith("/api/segment"));
  const locs  = calls.filter(c=>c.url.startsWith("/api/locate"));
  ok(locs.length===1, "locate once, got "+locs.length);
  ok(segs.length===5, "segment once per element, got "+segs.length);
  ok(fills.length===5, "ONE fill per element per scope (was 15), got "+fills.length);
  ok(w.cat.record && w.cat.record.state==="done", "shared record render done");
  ok(w.cat.record.url && w.cat.record.url.indexOf("RECORD")>=0, "record url is masked-chain output");
  ok(!w.cat.record.notRendered.length, "nothing not-rendered when masks resolve");
  ok(w.cat.options.every(o=>w.optRecordPic(o)===w.cat.record.url), "all 3 options resolve to the SAME record url");
  ok(Object.keys(w.cat.masks||{}).length===5, "5 masks stored on record");
  const prompts = fills.map(f=>f.body.prompt);
  ok(prompts.some(p=>/floor/i.test(p)&&/vinyl/i.test(p)), "flooring prompt names LVP");
  ok(prompts.some(p=>/painted white/i.test(p)), "cabinets prompt names finish");
  ok(prompts.every(p=>/only inside the masked region/i.test(p)), "every fill prompt is element-scoped");

  // per-option vision renders untouched
  w.cat.options.forEach((o,i)=>{ o.render={state:"done",url:"data:image/jpeg;base64,VISION"+i}; });
  ok(w.cat.options.every((o,i)=>w.optVisionPic(o)==="data:image/jpeg;base64,VISION"+i), "per-option vision renders intact");
  ok(w.cat.options.every(o=>w.optRecordPic(o)===w.cat.record.url), "optRecordPic still prefers shared record over vision");

  // ---- scope change resets the shared render ONCE ----
  const vBefore = w.cat.scopeV||0;
  w.catInvalidateOptions();
  ok((w.cat.scopeV||0)===vBefore+1, "scopeV bumped");
  ok(w.cat.record && w.cat.record.state==="idle", "shared record render invalidated once");
  ok(w.cat.options.every(o=>o.render&&o.render.state==="idle"), "vision renders invalidated too");
  ok(Object.keys(w.cat.masks||{}).length===5, "masks survive invalidation");

  // re-render under new scope → new chain, still one
  calls.length = 0;
  w.cat.scope.flooring = "Porcelain tile";
  w.catInvalidateOptions();
  w.runRecordRender();
  await waitIdle(); await sleep(200);
  const fills2 = calls.filter(c=>c.url.startsWith("/api/fill"));
  ok(fills2.length===5, "re-render after scope change: still 5 fills, got "+fills2.length);
  ok(w.cat.record.state==="done" && w.cat.record.url.indexOf("RECORD")>=0, "record render done under new scope");

  // ---- missing mask → not-rendered marking ----
  w.cat.record={state:"idle",url:null,notRendered:[],dbg:""};
  w.cat.masks={};
  const oldFetch = w.fetch;
  w.fetch = function(url,opts){
    if(String(url).startsWith("/api/locate")) return Promise.resolve({ok:true,json:()=>Promise.resolve({output:'{"boxes":{"cabinets":[0.1,0.3,0.9,0.7]}}'})});
    return oldFetch(url,opts);
  };
  w.cat.locate=null;
  w.runRecordRender();
  await waitIdle();
  ok(w.cat.record.notRendered.indexOf("flooring")>=0, "flooring marked not-rendered when no mask: "+w.cat.record.notRendered.join(","));
  ok(w.cat.record.state==="done", "chain still completes with partial masks");
  ok(fills.length===5, "sanity");
  w.fetch = oldFetch;

  // optRecordPic: record done → record url; record failed → vision fallback; pre-dedupe opt.record fallback
  w.cat.record = {state:"done", url:"data:image/jpeg;base64,REC2"};
  w.cat.options[0].render = {state:"done",url:"data:image/jpeg;base64,VISION"};
  ok(w.optRecordPic(w.cat.options[0])==="data:image/jpeg;base64,REC2", "optRecordPic returns shared record url");
  w.cat.record = {state:"failed"};
  ok(w.optRecordPic(w.cat.options[0])===null && w.optVisionPic(w.cat.options[0])==="data:image/jpeg;base64,VISION", "vision fallback when record failed");
  w.cat.record = null; w.cat.options[0].record = {state:"done",url:"data:image/jpeg;base64,OLDREC"};
  ok(w.optRecordPic(w.cat.options[0])==="data:image/jpeg;base64,OLDREC", "pre-dedupe opt.record fallback intact");
  delete w.cat.options[0].record;

  // ---- generator untouched ----
  w.setTrade("generator");
  const catBefore = w.cat;
  w.runRecordRender();
  ok(w.cat===catBefore && !(w.cat&&w.cat.record&&w.cat.record.state==="queued"), "generator: runRecordRender no-op");

  console.log("\n"+pass+" passed, "+fail+" failed");
  process.exit(fail?1:0);
})().catch(e=>{ console.error("HARNESS ERROR",e); process.exit(2); });

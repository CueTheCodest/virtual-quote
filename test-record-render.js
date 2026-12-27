/* ephemeral jsdom harness — record-render (masked edit) chain, deduped:
   ONE chain per scope version; mocks corrected to REAL fal response shapes:
   locate boxes on 0-1000 scale, SAM-3 pair-RLE "start length" strings */
const fs = require("fs");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync("index.html", "utf8");
const dom = new JSDOM(html, { runScripts: "dangerously", url: "http://localhost/" });
const w = dom.window;

const calls = [];
// real-shape locate boxes: 0-1000 scale (verified live Dec 25)
const LOCALE_BOXES = {floor:[231,748,998,998], cabinets:[625,305,748,748], "cabinet doors":[625,305,748,748],
  countertops:[231,620,998,700], countertop:[231,620,998,700], backsplash:[231,500,998,620],
  faucet:[450,600,550,700], sink:[400,620,600,720], "light fixtures":[33,33,350,575],
  "pendant lights":[33,33,350,575], refrigerator:[20,300,150,748], range:[700,550,950,748],
  oven:[700,550,950,748], dishwasher:[150,600,250,748], microwave:[500,350,600,450]};
// real-shape SAM-3 rle: flat "start length" pairs (verified live: 324 runs)
const SEG_RLE = "100 50 500 80 2000 120 3000 40 4000 60 5000 30 6000 25 7000 20 8000 15 9000 10";
w.fetch = function(url, opts){
  url = String(url);
  calls.push({url:url, body:opts&&opts.body?JSON.parse(opts.body):null});
  const J = o => Promise.resolve({ ok:true, json:()=>Promise.resolve(o), text:()=>Promise.resolve(JSON.stringify(o)) });
  const du = decodeURIComponent(url);
  if(du.includes("queue.fal.run/seg/status")) return J({status:"COMPLETED"});
  if(du.includes("queue.fal.run/seg/result")) return J({ rle:SEG_RLE, boxes:null, scores:null, metadata:[{index:0}] });
  if(du.includes("queue.fal.run/fill/status")) return J({status:"COMPLETED"});
  if(du.includes("queue.fal.run/fill/result")) return J({ images:[{url:"data:image/jpeg;base64,RECORD"+calls.length, width:100, height:100}] });
  if(du.includes("queue.fal.run/rec/status")) return J({status:"COMPLETED"});
  if(du.includes("queue.fal.run/rec/result")) return J({ images:[{url:"data:image/jpeg;base64,TRANSFORM"+calls.length, width:100, height:100}] });
  if(du.includes("queue.fal.run/vis/status")) return J({status:"COMPLETED"});
  if(du.includes("queue.fal.run/vis/result")) return J({ images:[{url:"data:image/jpeg;base64,VISION"+calls.length}] });
  if(url.startsWith("/api/locate")) return J({ output: JSON.stringify({boxes:LOCALE_BOXES})});
  if(url.startsWith("/api/segment")) return J({ request_id:"seg-"+calls.length, status_url:"https://queue.fal.run/seg/status", response_url:"https://queue.fal.run/seg/result" });
  if(url.startsWith("/api/fill")) return J({ request_id:"fill-"+calls.length, status_url:"https://queue.fal.run/fill/status", response_url:"https://queue.fal.run/fill/result" });
  if(url.startsWith("/api/render")){
    const b = opts&&opts.body?JSON.parse(opts.body):{};
    if(b.record) return J({ request_id:"rec-"+calls.length, status_url:"https://queue.fal.run/rec/status", response_url:"https://queue.fal.run/rec/result" });
    return J({ request_id:"vis-"+calls.length, status_url:"https://queue.fal.run/vis/status", response_url:"https://queue.fal.run/vis/result" });
  }
  return J({});
};
let compN = 0;
w.compositeRecord = function(base,trans,mask,cb){ cb("data:image/jpeg;base64,COMP"+(++compN)); };
w.imgDims = function(url, cb){ cb(100,100); };
w.rleToMaskPng = function(){ return {url:"data:image/png;base64,MASK", pixels:530}; };
w.maskOverlayPng = function(s,m,cb){ cb("data:image/jpeg;base64,OVL"); };

const sleep = ms => new Promise(r=>setTimeout(r,ms));
let pass=0, fail=0;
function ok(cond,msg){ if(cond){pass++;console.log("  PASS",msg);} else {fail++;console.log("  FAIL",msg);} }
async function waitIdle(){ for(let t=0;t<40;t++){ await sleep(100); if(w.cat.record&&w.cat.record.state!=="queued") return; } }
function kitchenScope(){ return {flooring:"LVP", cabinets:"Painted white", cabinetFinish:"Painted white",
  counters:"Quartz", counterColor:"White", backsplash:"Tile backsplash", backsplashStyle:"Subway tile",
  appliances:"Keep existing", fxSinkType:"Undermount single bowl", fxSinkMaterial:"Stainless steel",
  fxFaucetType:"Single-handle pull-down", fxFaucetFinish:"Matte black", fxExtras:["Garbage disposal"],
  hardware:"Matte black pulls", lighting:"Keep existing"}; }

(async()=>{
  await sleep(300);

  // ---- decoder unit tests (pure, no canvas) ----
  let d = w.rleToMaskPixels("10 50 60 30", 10, 10);            // pair-RLE, total=100
  ok(d && d.count===80, "pair-RLE decodes 80 px (50+30)");
  d = w.rleToMaskPixels("90 10", 10, 10);                        // COCO counts fallback
  ok(d && d.count===10, "COCO counts fallback decodes 10 px");
  d = w.rleToMaskPixels("1 2 3", 10, 10);                        // odd garbage
  ok(d===null, "odd-length garbage rejected");
  d = w.rleToMaskPixels("5 0 10 4", 10, 10);                     // zero-length run → not pairs; sum 9≠100
  ok(d===null, "zero-pixel decode rejected as error");
  d = w.rleToMaskPixels("", 10, 10);
  ok(d===null, "empty rle rejected");
  d = w.rleToMaskPixels("200 50", 10, 10);                       // start beyond total
  ok(d===null, "out-of-bounds pair rejected");
  d = w.rleToMaskPixels("50 10 20 10 90 5", 10, 10);             // non-monotonic → not pairs; sum 95≠100
  ok(d===null, "non-monotonic starts rejected cleanly");

  // ---- compositor unit tests: raw pixel arrays, the honesty law ----
  // 4x1 image: px0 outside mask, px1 feather band (a=128), px2-3 inside (a=255)
  const W=4,H=1,N=W*H;
  const base=new Uint8ClampedArray(N*4), trans=new Uint8ClampedArray(N*4), ma=new Uint8Array(N);
  for(let i=0;i<N;i++){ base[i*4]=10;base[i*4+1]=20;base[i*4+2]=30;base[i*4+3]=255;
                        trans[i*4]=200;trans[i*4+1]=100;trans[i*4+2]=50;trans[i*4+3]=255; }
  ma[1]=128; ma[2]=255; ma[3]=255;
  const comp=w.compositePixels(base,trans,ma,W,H);
  // outside mask: EXACT base
  ok(comp[0]===10&&comp[1]===20&&comp[2]===30&&comp[3]===255,"compositor: outside-mask pixel byte-identical to base");
  // deep inside: EXACT transform
  ok(comp[8]===200&&comp[9]===100&&comp[10]===50,"compositor: inside-mask pixel equals transform exactly");
  ok(comp[12]===200&&comp[13]===100&&comp[14]===50,"compositor: second inside pixel equals transform exactly");
  // feather band: a blend, strictly between
  const b1=Math.round((20*127+100*128)/255), g1=Math.round((20*127+100*128)/255);
  ok(comp[4]===Math.round((10*127+200*128)/255)&&comp[5]===b1&&comp[6]===Math.round((30*127+50*128)/255),
     "compositor: feather band blends base+transform");
  ok(comp[4]!==10&&comp[4]!==200,"compositor: feather pixel is neither endpoint (real blend)");
  // invalid state: a compositor that alters one outside pixel must fail —
  // flip one base byte outside the mask and the equality assertion above catches it
  const badBase=base.slice(); badBase[0]=11;
  const compBad=w.compositePixels(badBase,trans,ma,W,H);
  ok(compBad[0]===11,"compositor sanity: outside pixel tracks its own base (test isn't vacuous)");

  // ---- locate normalization: 0-1000 → 0-1 ----
  const nb = w.normalizeLocateBoxes({floor:[231,748,998,998], cabinets:[625,305,748,748]});
  ok(Math.abs(nb.floor[0]-0.231)<0.001 && Math.abs(nb.floor[2]-0.998)<0.001, "0-1000 boxes normalized to 0-1");
  const nb2 = w.normalizeLocateBoxes({a:[0,0,1,1], b:[0.2,0.3,0.8,0.9]});
  ok(nb2.a[2]===1 && nb2.a[3]===1 && nb2.b[0]===0.2, "already-0-1 boxes untouched");

  // ---- kitchen: ONE record chain per scope ----
  w.setTrade("kitchen");
  w.ensureCat();
  w.cat.photos = [{kind:"wide", data:"data:image/jpeg;base64,SHELL"}];
  Object.assign(w.cat.scope, kitchenScope());

  const steps = w.catRecordSteps();
  ok(steps.map(s=>s.id).join(",")==="flooring,cabinets,counters,backsplash,fixtures",
     "record steps order+gating: "+steps.map(s=>s.id).join(","));

  calls.length = 0;
  w.runRecordRender(); w.runRecordRender(); w.runRecordRender(); // triple-fire must dedupe
  await waitIdle(); await sleep(200);

  const transforms = calls.filter(c=>c.url.startsWith("/api/render")&&c.body&&c.body.record);
  const segs  = calls.filter(c=>c.url.startsWith("/api/segment"));
  const locs  = calls.filter(c=>c.url.startsWith("/api/locate"));
  ok(locs.length===1, "locate once, got "+locs.length);
  ok(segs.length===5, "segment once per element, got "+segs.length);
  ok(transforms.length===5, "ONE kontext transform per element per scope (was 15 fills), got "+transforms.length);
  ok(w.cat.record && w.cat.record.state==="done", "shared record render done");
  ok(w.cat.record.url && w.cat.record.url.indexOf("COMP")>=0, "record url is the composited output");
  ok(!w.cat.record.notRendered.length, "nothing not-rendered when masks resolve");
  ok(!w.cat.floorAssist, "healthy floor region: no assist offer, no stamp");
  ok(!w.cat.record.errors || !w.cat.record.errors.length, "no element errors");
  ok(w.cat.options.every(o=>w.optRecordPic(o)===w.cat.record.url), "all 3 options resolve to the SAME record url");
  ok(Object.keys(w.cat.masks||{}).length===5, "5 masks stored on record");
  ok(w.cat.masks.flooring && w.cat.masks.flooring.pixels===530, "mask pixel count stored for rep overlay");
  // fixtures depth: sink+faucet picks render under the fixtures element —
  // no "not rendered: fixtures" line, transform cached under its own key
  ok(!w.cat.record.notRendered.length, "fixtures rendered — nothing not-rendered");
  ok(Object.keys(w.cat.xforms||{}).some(k=>k.indexOf("fixtures||")===0), "fixtures transform cached under its own key");
  ok(w.recStepClauses(w.catRecordSteps().filter(s=>s.id==="fixtures")[0]).join(" ").indexOf("Undermount single bowl")>=0,
     "fixtures clauses carry the catalog picks");
  // segment payloads carried sane pixel boxes (normalized 0-1 → 0-100 px)
  const segBoxes = segs.map(s=>s.body.box);
  ok(segBoxes.every(b=>b.x_min>=0&&b.x_max<=100&&b.y_min>=0&&b.y_max<=100), "segment boxes in pixel bounds after 0-1000 normalization");
  const prompts = transforms.map(f=>f.body.prompt);
  ok(prompts.some(p=>/floor/i.test(p)&&/vinyl/i.test(p)), "flooring prompt names LVP");
  ok(prompts.every(p=>/change only this/i.test(p)), "every transform prompt is element-scoped");
  ok(transforms.every(t=>t.body.image && t.body.prompt && !t.body.mask), "transform payload carries image+prompt, no mask field");

  // per-option vision renders untouched
  w.cat.options.forEach((o,i)=>{ o.render={state:"done",url:"data:image/jpeg;base64,VISION"+i}; });
  ok(w.cat.options.every((o,i)=>w.optVisionPic(o)==="data:image/jpeg;base64,VISION"+i), "per-option vision renders intact");

  // ---- scope change resets the shared render ONCE ----
  const vBefore = w.cat.scopeV||0;
  w.catInvalidateOptions();
  ok((w.cat.scopeV||0)===vBefore+1 && w.cat.record.state==="idle", "scope change resets shared record once");
  ok(Object.keys(w.cat.masks||{}).length===5, "masks survive invalidation");

  // ---- STATE LAW: all elements fail → FAILED, never done ----
  w.cat.record={state:"idle",url:null,notRendered:[],dbg:"",errors:[]};
  w.cat.masks={}; w.cat.locate=null;
  const oldFetch = w.fetch;
  w.fetch = function(url,opts){
    if(String(url).startsWith("/api/locate")) return Promise.resolve({ok:true,json:()=>Promise.resolve({output:'{"boxes":{}}'})});
    return oldFetch(url,opts);
  };
  w.runRecordRender();
  await waitIdle();
  ok(w.cat.record.state==="failed", "all-masks-missing → record FAILED (was silently done)");
  ok(w.cat.record.notRendered.length===5, "all 5 elements not-rendered");
  ok(w.cat.record.errors.length===5 && /locate found no box/.test(w.cat.record.errors[0]), "element errors carry the real reason");
  ok(w.cat.masks.flooring && w.cat.masks.flooring.status==="no-region" && w.cat.masks.flooring.err, "mask entry stores status+error for rep");

  // ---- STATE LAW: must-hold failure → FAILED even with partial success ----
  w.cat.record={state:"idle",url:null,notRendered:[],dbg:"",errors:[]};
  w.cat.masks={}; w.cat.locate=null;
  w.fetch = function(url,opts){
    if(String(url).startsWith("/api/locate")) return Promise.resolve({ok:true,json:()=>Promise.resolve({output:JSON.stringify({boxes:{cabinets:LOCALE_BOXES.cabinets,"cabinet doors":LOCALE_BOXES["cabinet doors"],faucet:LOCALE_BOXES.faucet,sink:LOCALE_BOXES.sink,"light fixtures":LOCALE_BOXES["light fixtures"]}})})});
    return oldFetch(url,opts);
  };
  w.runRecordRender();
  await waitIdle();
  ok(w.cat.record.state==="failed", "must-hold misses (floor/counters/backsplash) → FAILED");
  ok(/must-hold/.test(w.cat.record.dbg), "dbg names the law: "+w.cat.record.dbg);
  ok(w.cat.record.url, "partial chain url kept for rep inspection");

  // ---- non-must-hold failure alone → still done with not-rendered list ----
  ["fxSinkType","fxSinkMaterial","fxFaucetType","fxFaucetFinish","fxExtras"].forEach(function(k){ delete w.cat.scope[k]; });
  w.cat.scope.lighting="Keep existing";
  w.cat.scope.hardware="Keep existing hardware";
  // scope now: flooring/cabinets/counters/backsplash still changed; fixtures step drops out (fx picks + lighting keep)
  w.cat.record={state:"idle",url:null,notRendered:[],dbg:"",errors:[]};
  w.cat.masks={}; w.cat.locate=null;
  w.fetch = function(url,opts){
    if(String(url).startsWith("/api/locate")) return Promise.resolve({ok:true,json:()=>Promise.resolve({output:JSON.stringify({boxes:{floor:LOCALE_BOXES.floor,cabinets:LOCALE_BOXES.cabinets,"cabinet doors":LOCALE_BOXES["cabinet doors"],countertops:LOCALE_BOXES.countertops,backsplash:LOCALE_BOXES.backsplash}})})});
    return oldFetch(url,opts);
  };
  w.runRecordRender();
  await waitIdle();
  ok(w.cat.record.state==="done", "all must-hold rendered → done");
  w.fetch = oldFetch;
  // restore scope for cleanliness
  Object.assign(w.cat.scope, kitchenScope());

  // ---- FILL CONTRACT (dormant path): client payload + worker→fal upstream body ----
  // the record chain no longer calls /api/fill, but the dormant route stays —
  // any fill call that DOES happen must carry `mask`, never `mask_image_url`
  const fillCalls = calls.filter(c=>c.url.startsWith("/api/fill")&&c.body);
  ok(fillCalls.every(c=>c.body.mask && !c.body.mask_image_url),
     "any client fill payloads carry mask, never mask_image_url ("+fillCalls.length+" seen — dormant path)");
  // worker → fal must carry mask_url, never mask_image_url — test the REAL
  // worker source, not a mock of it
  const wsrc = fs.readFileSync("worker.js","utf8")
    .replace('import INDEX_HTML from "./index.html";','const INDEX_HTML="";');
  fs.writeFileSync("worker.contract-test.mjs", wsrc);
  const wmod = await import("./worker.contract-test.mjs");
  let upstream = null;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url,opts)=>{
    if(String(url).includes("queue.fal.run/fal-ai/flux-pro/v1/fill")){
      upstream = JSON.parse(opts.body); return {ok:true,json:async()=>({request_id:"r1",status_url:"https://queue.fal.run/x/status",response_url:"https://queue.fal.run/x/result"})};
    }
    return {ok:true,json:async()=>({})};
  };
  const env = {FAL_KEY:"test-key"};
  const wr = await wmod.default.fetch(new Request("https://x/api/fill",{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({image:"data:image/png;base64,AAA",mask:"data:image/png;base64,BBB",prompt:"p"})}), env);
  const wj = await wr.json();
  globalThis.fetch = realFetch;
  fs.unlinkSync("worker.contract-test.mjs");
  ok(!!upstream, "worker /api/fill reached the fal upstream");
  ok(upstream && upstream.mask_url==="data:image/png;base64,BBB" && !upstream.mask_image_url && upstream.image_url && upstream.prompt,
     "worker→fal body has mask_url (no mask_image_url): "+JSON.stringify(upstream&&Object.keys(upstream)));

  // ---- FLOORING PLANE ASSIST: offered only after the small-box failure ----
  w.setTrade("kitchen"); w.ensureCat();
  w.cat.photos=[{kind:"wide",data:"data:image/jpeg;base64,SHELL2"}];
  Object.assign(w.cat.scope, kitchenScope());
  w.cat.record={state:"idle",url:null,notRendered:[],dbg:"",errors:[]};
  w.cat.masks={}; w.cat.xforms={}; w.cat.locate=null; w.cat.floorAssist=null;
  // thin floor strip on an otherwise healthy photo — wide but ~2px tall
  // on the 100px mock → the honest path fails "box-too-small"
  const THIN = Object.assign({}, LOCALE_BOXES, {floor:[200,850,900,870]});
  const oldFetchA = w.fetch;
  w.fetch = function(url,opts){
    if(String(url).startsWith("/api/locate")) return Promise.resolve({ok:true,json:()=>Promise.resolve({output:JSON.stringify({boxes:THIN})})});
    return oldFetchA(url,opts);
  };
  w.runRecordRender();
  await waitIdle(); await sleep(250);
  ok(w.cat.floorAssist && w.cat.floorAssist.status==="offered", "small-box flooring failure earns the offer");
  ok(w.cat.record.notRendered.indexOf("flooring")>=0, "flooring reported not rendered");
  ok(/too small/.test((w.cat.record.errors||[]).join(" ")), "plain-words reason on the record: "+(w.cat.record.errors||[]).join(" "));
  // the offer is rep-side only — the customer finish card carries nothing
  w.finished=true; w.cur=0; w.LS.role="customer";
  w.renderCatFlow(w.document.getElementById("flowCard"));
  ok(!/plane assist/i.test(w.document.getElementById("flowCard").innerHTML), "customer surface: no offer, no stamp wording");
  w.LS.role="rep";
  w.renderCatFlow(w.document.getElementById("flowCard"));
  ok(/Use plane assist/.test(w.document.getElementById("flowCard").innerHTML), "rep finish card shows the offer after the failure");
  // decline — the record stays exactly as the failure left it
  w.catFloorAssistDecline();
  ok(w.cat.floorAssist.status==="declined", "decline recorded on the record");
  ok(!w.cat.record.assist, "decline stamps nothing");
  ok(w.cat.record.notRendered.indexOf("flooring")>=0, "declined record still reports flooring not rendered");
  w.renderCatFlow(w.document.getElementById("flowCard"));
  ok(!/Use plane assist/.test(w.document.getElementById("flowCard").innerHTML), "declined offer hidden");
  // accept on a fresh failure — assisted mask, flooring renders, stamp rides
  w.cat.floorAssist=null; w.cat.masks={}; w.cat.locate=null;
  w.cat.record={state:"idle",url:null,notRendered:[],dbg:"",errors:[]};
  w.runRecordRender();
  await waitIdle(); await sleep(250);
  ok(w.cat.floorAssist && w.cat.floorAssist.status==="offered", "re-offered on the fresh failure");
  w.catFloorAssistAccept();
  await waitIdle(); await sleep(300);
  ok(w.cat.masks.flooring && w.cat.masks.flooring.assist===true, "assisted flooring mask built");
  ok(w.cat.record.notRendered.indexOf("flooring")<0, "flooring rendered under plane assist");
  ok(w.cat.record.assist && w.cat.record.assist.flooring==="plane", "stamp rides the record permanently");
  ok(w.cat.record.state==="done", "record completes with the assist: "+w.cat.record.dbg);
  w.renderCatFlow(w.document.getElementById("flowCard"));
  ok(/plane assist \(offered after locate failure, accepted by rep\)/.test(w.document.getElementById("flowCard").innerHTML),
     "rep sees the stamp note on the finish card");
  w.LS.role=null; w.finished=false;
  w.fetch = oldFetchA;

  // ---- STORED FAILURE (JF5AX6): assist minted from the stored mask ----
  // the record sits "queued" with no live chain and the stored flooring
  // mask already reads the honest failure — opening the finish card must
  // mint the offer with no fresh render to fail again
  w.setTrade("kitchen"); w.ensureCat();
  w.cat.photos=[{kind:"wide",data:"data:image/jpeg;base64,SHELL3"}];
  Object.assign(w.cat.scope, kitchenScope());
  w.cat.masks={flooring:{status:"box-too-small",err:"located region too small to mask",box:{x_min:0,y_min:0,x_max:4,y_max:4}}};
  w.cat.xforms={}; w.cat.locate=null; w.cat.floorAssist=null;
  w.cat.record={state:"queued",url:null,notRendered:[],dbg:"",errors:[]};   /* no pulse — dead chain */
  w.finished=true; w.cur=0; w.LS.role="rep";
  w.renderCatFlow(w.document.getElementById("flowCard"));
  var fh = w.document.getElementById("flowCard").innerHTML;
  ok(w.cat.floorAssist && w.cat.floorAssist.status==="offered", "stored flooring mask failure mints the offer on open");
  ok(/Use plane assist/.test(fh), "rep finish card shows the offer from the stored failure");
  ok(/stuck/i.test(fh) && /Re-trigger render/.test(fh), "dead queued record surfaces stuck + re-trigger, never silent");
  ok(/no progress since/.test(fh), "stuck wording names what and since when");
  // customer surface: neither offer, stamp, nor rep-side stuck wording
  w.LS.role="customer";
  w.renderCatFlow(w.document.getElementById("flowCard"));
  var ch = w.document.getElementById("flowCard").innerHTML;
  ok(!/plane assist/i.test(ch), "customer surface: no assist offer");
  ok(!/Re-trigger render/.test(ch) && !/Render stuck/.test(ch), "customer surface: no rep-side stuck block");
  w.LS.role="rep";
  // accept — the stuck record re-runs under the assisted mask and stamps
  // exactly as the live-failure path does (thin floor keeps the honest failure)
  const oldFetchB = w.fetch;
  w.fetch = function(url,opts){
    if(String(url).startsWith("/api/locate")) return Promise.resolve({ok:true,json:()=>Promise.resolve({output:JSON.stringify({boxes:THIN})})});
    return oldFetchB(url,opts);
  };
  w.catFloorAssistAccept();
  await waitIdle(); await sleep(300);
  ok(w.cat.masks.flooring && w.cat.masks.flooring.assist===true, "stored-failure accept builds the assisted flooring mask");
  ok(w.cat.record.assist && w.cat.record.assist.flooring==="plane", "stamp rides the record from the stored-failure accept");
  ok(w.cat.record.state==="done", "record completes after accept: "+w.cat.record.state+" "+(w.cat.record.dbg||""));
  w.renderCatFlow(w.document.getElementById("flowCard"));
  ok(/plane assist \(offered after locate failure, accepted by rep\)/.test(w.document.getElementById("flowCard").innerHTML),
     "rep sees the stamp note on the finish card");
  w.LS.role=null; w.finished=false; w.fetch = oldFetchB;

  // ---- WATCHDOG: past the named window the record reads stuck + re-triggers ----
  w.cat.record={state:"queued",url:null,notRendered:[],dbg:"",errors:[],pulse:Date.now()-w.RENDER_STUCK_MS-1000};
  w.finished=true; w.cur=0; w.LS.role="rep";
  w.renderCatFlow(w.document.getElementById("flowCard"));
  var sh = w.document.getElementById("flowCard").innerHTML;
  ok(/stuck/i.test(sh) && /Re-trigger render/.test(sh), "record queued past the window surfaces stuck + re-trigger");
  ok(!/building — masked edits/.test(sh), "stuck record never reads as healthy building");
  w.catRecordRetrigger();
  await waitIdle(); await sleep(200);
  ok(w.cat.record.state!=="queued", "re-trigger clears the stuck queue → "+w.cat.record.state);
  // a fresh queued record inside the window still reads as building
  w.cat.record={state:"queued",url:null,notRendered:[],dbg:"",errors:[],pulse:Date.now()};
  w.renderCatFlow(w.document.getElementById("flowCard"));
  var bh = w.document.getElementById("flowCard").innerHTML;
  ok(/building — masked edits in progress/.test(bh) && !/Re-trigger render/.test(bh), "in-window queued record still reads building, no false stuck");
  w.cat.record={state:"idle",url:null,notRendered:[],dbg:"",errors:[]};
  w.finished=false; w.LS.role=null;

  // ---- PROVIDER ERROR: the reason lands in the record state, never an empty queue ----
  w.cat.record={state:"idle",url:null,notRendered:[],dbg:"",errors:[]};
  w.cat.masks={}; w.cat.xforms={}; w.cat.locate=null; w.cat.floorAssist=null;
  const oldFetchC = w.fetch;
  w.fetch = function(url,opts){
    const b = opts&&opts.body?JSON.parse(opts.body):{};
    if(String(url).startsWith("/api/render") && b.record)
      return Promise.resolve({ok:false,status:502,json:()=>Promise.resolve({error:"the render provider is out of credits"})});
    return oldFetchC(url,opts);
  };
  w.runRecordRender();
  await waitIdle(); await sleep(200);
  ok(w.cat.record.state==="failed", "provider error fails the record — never parks at queued");
  ok(/out of credits/.test((w.cat.record.errors||[]).join(" ")) || /out of credits/.test(w.cat.record.dbg||""),
     "plain-words provider reason on the record: "+(w.cat.record.dbg||""));
  ok(w.cat.record.state!=="queued" && !(w.cat.record.dbg||"").match(/^\s*$/), "no empty dbg, no eternal queue");
  ok(!w.cat.floorAssist, "provider error is not a locate failure — no assist offer");
  w.fetch = oldFetchC;

  // ---- STEP NAVIGATION: build-list tap lands on the step; Back never dead-ends ----
  w.setTrade("kitchen"); w.ensureCat();
  w.cat.photos=[{kind:"wide",data:"data:image/jpeg;base64,SHELL4"}];
  Object.assign(w.cat.scope, kitchenScope());
  w.cat.options=[]; w.cat.custItems=[];
  w.cat.record={state:"idle",url:null,notRendered:[],dbg:"",errors:[]};
  w.cat.masks={}; w.cat.xforms={}; w.cat.locate=null; w.cat.floorAssist=null;
  w.finished=true; w.cur=0; w.LS.role="rep";
  w.renderCatFlow(w.document.getElementById("flowCard"));
  w.renderSummary();
  // the caption's promise: tap the answered "Faucet finish" line → land on its step
  var lis = w.document.querySelectorAll("#incList li.tappable");
  var tapLi = null;
  for(var li=0; li<lis.length; li++){ if(/Faucet finish/.test(lis[li].textContent)){ tapLi=lis[li]; break; } }
  ok(!!tapLi, "build list carries a tappable Faucet finish line");
  tapLi.click();
  var fidx=-1; w.catSteps().forEach(function(s,i){ if(s.id==="scope:fxFaucetFinish") fidx=i; });
  ok(w.finished===false && w.cur===fidx, "build-list tap lands on the Faucet finish step (cur="+w.cur+" want "+fidx+")");
  ok(/faucet finish/i.test(w.document.getElementById("flowCard").innerHTML), "the Faucet finish step itself renders");
  // change the pick on that step — single-pick chips auto-advance, then the
  // build list must show the NEW pick verbatim
  var chip = w.document.querySelector("#flowCard button[data-v='Brushed nickel']");
  ok(!!chip, "Faucet finish step shows its pick chips");
  chip.click();
  await sleep(550);
  w.renderSummary();
  var lis2 = w.document.querySelectorAll("#incList li");
  var frow=null;
  for(var lj=0; lj<lis2.length; lj++){ if(/Faucet finish/.test(lis2[lj].textContent)){ frow=lis2[lj]; break; } }
  ok(!!frow && /Brushed nickel/.test(frow.textContent), "build list shows the new pick after the change: "+(frow&&frow.textContent));
  // mid-walk revisit changed scope → the record render still assembles
  w.runRecordRender(); await waitIdle(); await sleep(200);
  ok(w.cat.record.state==="done", "record render still assembles after a mid-walk revisit: "+w.cat.record.state);
  // Extras (the multi-select step): Back enabled and returns to the previous step
  var eidx=-1; w.catSteps().forEach(function(s,i){ if(s.id==="scope:fxExtras") eidx=i; });
  ok(eidx>0, "Extras step exists in the walk");
  w.cur=eidx; w.finished=false;
  w.renderCatFlow(w.document.getElementById("flowCard"));
  var backBtn = w.document.getElementById("flowCard").querySelector("#qBack");
  ok(!!backBtn && !backBtn.disabled, "Extras step: Back is enabled (was dead-ending)");
  backBtn.click();
  ok(w.cur===eidx-1, "Extras Back returns to the previous step (cur="+w.cur+")");
  // every scope step now offers Back — no step dead-ends backward navigation
  var allBack = true;
  for(var si=2; si<w.catSteps().length; si++){
    w.cur=si; w.finished=false;
    w.renderCatFlow(w.document.getElementById("flowCard"));
    var bb = w.document.getElementById("flowCard").querySelector("#qBack");
    if(!bb || bb.disabled){ allBack=false; break; }
  }
  ok(allBack, "Back enabled at every step past the first");
  // customer view: answers still show, but no tappable lines and a tap can
  // never move shared nav state (finished/cur sync to the whole room)
  w.finished=true; w.cur=0; w.LS.role="customer";
  w.renderSummary();
  ok(w.document.querySelectorAll("#incList li.tappable").length===0, "customer build list: no tappable lines");
  w.catGotoStep("scope:fxFaucetFinish");
  ok(w.finished===true && w.cur===0, "customer tap cannot move shared nav state");
  w.LS.role="rep";
  w.finished=false; w.cur=0; w.LS.role=null;

  // ---- CUSTOMER VIEW: no rep navigation paints; nothing moves shared state ----
  w.setTrade("kitchen"); w.ensureCat();
  w.cat.photos=[{kind:"wide",data:"data:image/jpeg;base64,SHELL5"}];
  Object.assign(w.cat.scope, kitchenScope());
  w.cat.options=[]; w.cat.custItems=[];
  w.finished=false; w.cur=0; w.LS.role="customer";
  var cidx=-1; w.catSteps().forEach(function(s,i){ if(s.id==="scope:fxFaucetFinish") cidx=i; });
  w.cur=cidx;
  w.renderCatFlow(w.document.getElementById("flowCard"));
  var cvhtml = w.document.getElementById("flowCard").innerHTML;
  ok(!/← Back|Finish →|Next →|See the options/.test(cvhtml), "customer scope step: no walk navigation painted");
  var cchip = w.document.querySelector("#flowCard button[data-v='Brushed nickel']");
  ok(!!cchip && cchip.disabled===true, "customer scope chips disabled — honest viewer affordance, no dead tap");
  cchip.click();
  ok(w.cat.scope.fxFaucetFinish==="Matte black", "customer chip tap refused — scope value unmoved");
  var oidx=-1; w.catSteps().forEach(function(s,i){ if(s.id==="options") oidx=i; });
  w.cur=oidx; w.renderCatFlow(w.document.getElementById("flowCard"));
  ok(!/← Back|Finish →/.test(w.document.getElementById("flowCard").innerHTML), "customer options step: no Back/Finish painted");
  w.finished=true; w.cur=0; w.renderCatFlow(w.document.getElementById("flowCard"));
  var fvhtml = w.document.getElementById("flowCard").innerHTML;
  ok(!/Back to options/.test(fvhtml) && /Open the build summary/.test(fvhtml), "customer finish card: no Back, summary stays");
  w.renderSummary();
  var sub = w.document.getElementById("incSub");
  ok(sub && !/tap any answered/i.test(sub.textContent), "customer build list: no tap-to-change caption");
  ok(/Every answered line/.test(sub.textContent), "customer caption is the read-only truth: "+(sub&&sub.textContent));
  /* a customer visit moves nothing — cur, finished, scope byte-identical */
  var st1 = w.sessionState();
  w.catNext(); w.catBack(w.document.getElementById("flowCard")); w.catGotoStep("scope:flooring");
  var st2 = w.sessionState();
  ok(st2.cur===st1.cur && st2.finished===st1.finished, "customer nav handlers refused — cur/finished unmoved");
  ok(JSON.stringify(st2.cat&&st2.cat.scope)===JSON.stringify(st1.cat&&st1.cat.scope), "customer visit leaves scope byte-identical");
  /* rep view of the SAME record: navigation fully intact */
  w.LS.role="rep"; w.finished=false; w.cur=cidx;
  w.renderCatFlow(w.document.getElementById("flowCard")); w.renderSummary();
  var rchip = w.document.querySelector("#flowCard button[data-v='Brushed nickel']");
  ok(!!rchip && rchip.disabled!==true, "rep chips stay live");
  w.finished=true; w.renderCatFlow(w.document.getElementById("flowCard"));
  ok(/← Back to options/.test(w.document.getElementById("flowCard").innerHTML), "rep finish card keeps Back to options");
  ok(/tap any answered line/.test(w.document.getElementById("incSub").textContent), "rep keeps the tap-to-change caption");
  w.finished=false; w.cur=0; w.LS.role=null;

  // ---- generator untouched ----
  w.setTrade("generator");
  const catBefore = w.cat;
  w.runRecordRender();
  ok(w.cat===catBefore, "generator: runRecordRender no-op");

  // ---- Start over mints a NEW session code for a live rep ----
  const sessCallsBefore = calls.filter(c=>c.url==="/api/session").length;
  w.setTrade("kitchen"); w.ensureCat();
  w.LS.code="OLD123"; w.LS.role="rep"; w.LS.ws=null;
  w.resetAll();
  await sleep(300);
  const sessPosts = calls.filter(c=>c.url==="/api/session");
  ok(sessPosts.length>sessCallsBefore, "resetAll on live rep POSTs /api/session for a fresh code");
  ok(w.LS.code!=="OLD123", "old session code released (new code or none, never reused)");
  w.LS.code=null; w.LS.role=null;

  console.log("\n"+pass+" passed, "+fail+" failed");
  process.exit(fail?1:0);
})().catch(e=>{ console.error("HARNESS ERROR",e); process.exit(2); });

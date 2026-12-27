/* ephemeral jsdom harness — solo design link, deposit gate, transform
   cache law, grouped customer prices, program gate, envelope framing */
const fs = require("fs");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync("index.html", "utf8");
const dom = new JSDOM(html, { runScripts: "dangerously", url: "http://localhost/" });
const w = dom.window;

const calls = [];
const LOCALE_BOXES = {floor:[231,748,998,998], cabinets:[625,305,748,748], "cabinet doors":[625,305,748,748],
  countertops:[231,620,998,700], countertop:[231,620,998,700], backsplash:[231,500,998,620],
  faucet:[450,600,550,700], sink:[400,620,600,720], "light fixtures":[33,33,350,575],
  "pendant lights":[33,33,350,575], refrigerator:[20,300,150,748], range:[700,550,950,748],
  oven:[700,550,950,748], dishwasher:[150,600,250,748], microwave:[500,350,600,450]};
const SEG_RLE = "100 50 500 80 2000 120 3000 40 4000 60 5000 30 6000 25 7000 20 8000 15 9000 10";
let renderN = 0;
w.fetch = function(url, opts){
  url = String(url);
  calls.push({url:url, body:opts&&opts.body?JSON.parse(opts.body):null});
  const J = o => Promise.resolve({ ok:true, json:()=>Promise.resolve(o), text:()=>Promise.resolve(JSON.stringify(o)) });
  const du = decodeURIComponent(url);
  if(du.includes("queue.fal.run/seg/status")) return J({status:"COMPLETED"});
  if(du.includes("queue.fal.run/seg/result")) return J({ rle:SEG_RLE, boxes:null, scores:null, metadata:[{index:0}] });
  if(du.includes("queue.fal.run/rec/status")) return J({status:"COMPLETED"});
  if(du.includes("queue.fal.run/rec/result")) return J({ images:[{url:"data:image/jpeg;base64,TRANSFORM"+(++renderN)}] });
  if(du.includes("queue.fal.run/vis/status")) return J({status:"COMPLETED"});
  if(du.includes("queue.fal.run/vis/result")) return J({ images:[{url:"data:image/jpeg;base64,VISION"+calls.length}] });
  if(url.startsWith("/api/locate")) return J({ output: JSON.stringify({boxes:LOCALE_BOXES})});
  if(url.startsWith("/api/segment")) return J({ request_id:"seg-"+calls.length, status_url:"https://queue.fal.run/seg/status", response_url:"https://queue.fal.run/seg/result" });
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
async function waitIdle(){ for(let t=0;t<60;t++){ await sleep(100); if(w.cat.record&&w.cat.record.state!=="queued") return; } }
function kitchenScope(){ return {flooring:"LVP", cabinets:"Painted white", cabinetFinish:"Painted white",
  counters:"Quartz", counterColor:"White", backsplash:"Tile backsplash", backsplashStyle:"Subway tile",
  appliances:"Keep existing", fxSinkType:"Undermount single bowl", fxSinkMaterial:"Stainless steel",
  fxFaucetType:"Single-handle pull-down", fxFaucetFinish:"Matte black", fxExtras:["Garbage disposal"],
  hardware:"Matte black pulls", lighting:"Keep existing"}; }
function setupCat(){
  w.setTrade("kitchen"); w.ensureCat();
  w.cat.photos = [{kind:"wide", data:"data:image/jpeg;base64,SHELL"}];
  Object.assign(w.cat.scope, kitchenScope());
  w.cat.options.forEach(o=>{ o.est={lines:[{label:"Flooring — LVP",amt:900},{label:"Cabinets — Painted white",amt:2100}],total:3000,pending:false}; });
}

(async()=>{
  await sleep(300);

  // ============ PART 0: transform cache — one pick change, one transform ============
  setupCat();
  calls.length = 0; renderN = 0;
  w.runRecordRender();
  await waitIdle(); await sleep(150);
  let recCalls = calls.filter(c=>c.url.startsWith("/api/render")&&c.body&&c.body.record);
  ok(recCalls.length===5, "first assembly: 5 element transforms, got "+recCalls.length);
  ok(w.cat.record.state==="done", "record assembled done");
  const xformsAfterFirst = Object.keys(w.cat.xforms||{}).length;
  ok(xformsAfterFirst===5, "5 transforms cached on cat.xforms");
  // every transform was generated from the SHELL, never a running record
  ok(recCalls.every(c=>c.body.image==="data:image/jpeg;base64,SHELL"), "every transform reads the original shell");

  // solo pick changes ONE item → only that element's transform re-fires
  w.LS.role="customer"; w.LS.solo=true; w.LS.code="TEST01";
  const before = calls.filter(c=>c.url.startsWith("/api/render")&&c.body&&c.body.record).length;
  w.soloPick("flooring","Porcelain tile");
  await waitIdle(); await sleep(150);
  const after = calls.filter(c=>c.url.startsWith("/api/render")&&c.body&&c.body.record);
  ok(after.length-before===1, "single-part change re-ran ONLY that transform (+"+(after.length-before)+")");
  ok(w.cat.scope.flooring==="Porcelain tile", "solo pick wrote scope");
  ok((w.cat.soloChanges||[]).length===1 && w.cat.soloChanges[0].item==="flooring", "change marked customer-made");
  ok(w.cat.record.state==="done" && /assembled/.test(w.cat.record.dbg), "record re-assembled from cache");
  // masks did NOT re-segment
  ok(calls.filter(c=>c.url.startsWith("/api/segment")).length===5, "masks reused — no re-segmentation");
  w.LS.role=null; w.LS.solo=null; w.LS.code=null;

  // ============ PART 1: solo link — token, gate, revoke ============
  w.ensureCat();
  w.cat.solo = {token:"tokABC123", created:Date.now(), revoked:false};
  w.LS.soloToken="tokABC123"; w.LS.role="customer"; w.LS.code="TEST01";
  w.maybeEnterSolo();
  ok(w.LS.solo==="gate", "pre-deposit solo link opens read-only (gate)");
  // gate view: chips disabled
  w.renderCatFlow(w.document.getElementById("flowCard"));
  let chips = w.document.querySelectorAll("[data-solo-item]");
  ok(chips.length>0 && Array.prototype.every.call(chips,b=>b.disabled), "pre-deposit: every pick disabled");
  ok(/unlocks with your deposit/i.test(w.document.getElementById("flowCard").innerHTML), "gate shows plain deposit note");
  // deposit marker unlocks
  w.cat.deposit = {amount:500, date:"2026-12-26", by:"rep", ts:Date.now()};
  w.maybeEnterSolo();
  ok(w.LS.solo===true, "deposit marker unlocks solo assembly");
  w.renderCatFlow(w.document.getElementById("flowCard"));
  chips = w.document.querySelectorAll("[data-solo-item]");
  ok(chips.length>0 && Array.prototype.some.call(chips,b=>!b.disabled), "post-deposit: picks enabled");
  ok(/design studio/i.test(w.document.getElementById("flowCard").innerHTML), "solo studio renders");
  // wrong token → revoked page
  w.LS.soloToken="WRONGTOKEN99";
  w.maybeEnterSolo();
  ok(w.LS.solo==="bad", "wrong token refuses");
  w.renderCatFlow(w.document.getElementById("flowCard"));
  ok(/no longer active/i.test(w.document.getElementById("flowCard").innerHTML), "revoked/bad link shows inactive page");
  // revoked flag → same
  w.LS.soloToken="tokABC123"; w.cat.solo.revoked=true;
  w.maybeEnterSolo();
  ok(w.LS.solo==="bad", "revoked link refuses even with right token");
  w.cat.solo.revoked=false; w.LS.soloToken=null; w.LS.solo=null; w.LS.role=null; w.LS.code=null;

  // ============ PART 2: grouped prices — payload + surfaces ============
  // payload: applyRemote strips per-line amounts for non-rep
  const fakeCat = {trade:"kitchen", photos:[], scope:{}, options:[
    {id:1,tier:1,name:"Option 1",est:{lines:[{label:"Flooring — LVP",amt:900,src:"book"},{label:"Cabinets — Painted white",amt:2100,src:"book"}],total:3000,pending:false}},
    {id:2,tier:2,name:"Option 2",render:{state:"idle"},est:null,finalist:false},
    {id:3,tier:3,name:"Option 3",render:{state:"idle"},est:null,finalist:false}], custItems:[{id:"x",name:"Faucet",price:120}], sends:[], scopeV:0};
  w.LS.role="customer"; w.LS.code="TEST01";
  w.applyRemote({state:{A:{},hard:{},mode:"rehash",cur:0,finished:false,trade:"kitchen",cat:fakeCat,custName:"T"}});
  ok(w.cat.options[0].est.lines.every(l=>l.amt===undefined), "customer payload: no per-line price fields");
  ok(w.cat.options[0].est.total===3000, "option total survives the strip");
  ok(w.cat.options[0].est.lines.length===2, "scope lines survive as plain words");
  // rep payload keeps per-line prices (fresh copy — strip mutates)
  const repCat = JSON.parse(JSON.stringify(fakeCat));
  repCat.options[0].est.lines[0].amt = 900; repCat.options[0].est.lines[1].amt = 2100;
  w.LS.role="rep";
  w.applyRemote({state:{A:{},hard:{},mode:"rehash",cur:0,finished:false,trade:"kitchen",cat:repCat,custName:"T"}});
  ok(w.cat.options[0].est.lines[0].amt===900, "rep payload keeps per-line prices");
  w.LS.role=null; w.LS.code=null;

  // customer options surface: grouped — lines + ONE total, no line prices
  w.setTrade("kitchen"); w.ensureCat();
  w.cat.photos=[{kind:"wide",data:"data:image/jpeg;base64,SHELL"}];
  Object.assign(w.cat.scope, kitchenScope());
  w.cat.options.forEach((o,i)=>{ o.est={lines:[{label:"Flooring — LVP"},{label:"Cabinets — Painted white"}],total:3000+i*100,pending:false}; });
  w.LS.role="customer";
  const optIdx = w.catSteps().findIndex(s=>s.kind==="options");
  w.cur = optIdx; w.finished=false;
  w.renderCatFlow(w.document.getElementById("flowCard"));
  const fhtml = w.document.getElementById("flowCard").innerHTML;
  ok(/\$3000/.test(fhtml) && /\$3100/.test(fhtml), "customer options show per-option totals");
  ok(!/\$900|\$2100/.test(fhtml), "no per-line prices on customer options surface");
  ok((fhtml.match(/class="amt"/g)||[]).length===3, "exactly one price cell per option (the total)");
  w.LS.role=null;

  // ============ PART 3-5: deposit / envelope / program ============
  w.ensureCat();
  // envelope framing both states + fallbacks
  w.cat.envelope={amount:5000};
  ok(/Included in your plan/.test(w.envelopeNoteFor({total:3000,pending:false})), "envelope: inside → included wording");
  ok(/Beyond your plan/.test(w.envelopeNoteFor({total:8000,pending:false})), "envelope: beyond → plain difference wording");
  ok(/confirm the numbers on your call/.test(w.envelopeNoteFor({total:8000,pending:true})), "envelope: pending → confirm-on-call, no figure");
  delete w.cat.envelope;
  ok(/confirm the numbers on your call/.test(w.envelopeNoteFor({total:8000,pending:false})), "envelope: unset → confirm-on-call, no figure");
  // program gate markup: approval disabled before quote exists
  w.cat.sends=[]; w.cat.program={state:"none",history:[]};
  let admin = w.soloAdminHTML(w.cat);
  ok(/id="progApprove" disabled/.test(admin), "approval disabled before quote exists");
  ok(/id="progQuote" disabled/.test(admin), "quote-issued disabled before any send");
  w.cat.sends=[{options:[1],ts:Date.now()}];
  admin = w.soloAdminHTML(w.cat);
  ok(!/id="progQuote" disabled/.test(admin), "quote-issued enabled once a send is on file");
  ok(/id="progApprove" disabled/.test(admin), "approval still gated on state (needs quoted first)");
  w.cat.program={state:"quoted",history:[{to:"quoted",ts:Date.now(),by:"rep"}]};
  admin = w.soloAdminHTML(w.cat);
  ok(!/id="progApprove" disabled/.test(admin), "approval enabled after quote issued");
  ok(/Not started|Quote issued|Approved|Program active/.test(admin), "program state labels render");
  // solo admin link generation shape
  w.LS.code="TEST01"; w.cat.solo={token:"tokXYZ",created:Date.now(),revoked:false};
  admin = w.soloAdminHTML(w.cat);
  ok(/solo=tokXYZ/.test(admin), "solo link carries session code + token");
  ok(!/mask|model|kontext|sam/i.test(admin), "rep admin uses no machinery words customer could see");
  w.LS.code=null;

  // ============ SURFACE TEST: the painted finish card carries the admin block ============
  // (the defect this guards: admin HTML built but appended after paint —
  //  present in source, absent from the DOM. Test the surface, not the string.)
  w.setTrade("kitchen"); w.ensureCat();
  w.cat.photos=[{kind:"wide",data:"data:image/jpeg;base64,SHELL"}];
  Object.assign(w.cat.scope, kitchenScope());
  w.cat.record={state:"done",url:"data:image/jpeg;base64,REC",notRendered:[],dbg:""};
  w.cat.solo={token:"tokUI",created:Date.now(),revoked:false};
  w.finished=true; w.cur=0; w.LS.role="rep"; w.LS.code="TEST01";
  w.renderCatFlow(w.document.getElementById("flowCard"));
  const painted = w.document.getElementById("flowCard").innerHTML;
  ok(/Customer design link/.test(painted), "painted finish card shows design link section");
  ok(/Deposit/.test(painted) && /Plan envelope/.test(painted) && /Program/.test(painted),
     "painted finish card shows deposit + envelope + program sections");
  ok(w.document.getElementById("flowCard").querySelector("#soloGen,#soloLink")!==null || /soloGen|soloLink/.test(painted),
     "admin controls are real painted elements, not dead strings");
  // customer view must NOT carry the admin block
  w.LS.role="customer";
  w.renderCatFlow(w.document.getElementById("flowCard"));
  const custPaint = w.document.getElementById("flowCard").innerHTML;
  ok(!/Customer design link|Plan envelope/.test(custPaint), "customer finish card carries no rep admin");
  w.LS.role=null; w.LS.code=null; w.finished=false;

  // ============ PART 6: fixtures depth — render, cache law, catalog, product submissions ============
  w.setTrade("kitchen"); w.ensureCat();
  w.cat.photos=[{kind:"wide",data:"data:image/jpeg;base64,SHELL"}];
  Object.assign(w.cat.scope, kitchenScope());
  /* fresh record chain — the surface test left a done record with no cache */
  w.cat.record={state:"idle",url:null,notRendered:[],dbg:"",errors:[]};
  w.cat.xforms={}; w.cat.masks={}; w.cat.locate=null;
  calls.length=0; renderN=0;
  w.runRecordRender(); await waitIdle(); await sleep(150);
  ok(w.cat.record.state==="done", "fixtures walk: record render done");
  ok(w.cat.record.notRendered.indexOf("fixtures")<0, "fixtures RENDERED — no 'not rendered: fixtures'");
  const xfKeys = Object.keys(w.cat.xforms||{}).sort();
  ok(xfKeys.some(k=>k.indexOf("fixtures||")===0), "fixtures transform cached under its own key");
  ok(xfKeys.filter(k=>k.indexOf("fixtures||")!==0).length===4, "4 other element transforms cached");
  // a fixture pick change re-runs ONLY the fixtures transform; the rest
  // assemble byte-identical from cache
  w.LS.role="customer"; w.LS.solo=true; w.LS.code="TEST01";
  const recBefore = calls.filter(c=>c.url.startsWith("/api/render")&&c.body&&c.body.record).length;
  w.soloPick("fxFaucetFinish","Chrome");
  await waitIdle(); await sleep(150);
  const recAfter = calls.filter(c=>c.url.startsWith("/api/render")&&c.body&&c.body.record);
  ok(recAfter.length-recBefore===1, "fixture pick change re-ran ONLY the fixtures transform (+"+(recAfter.length-recBefore)+")");
  const newKeys = Object.keys(w.cat.xforms||{}).filter(k=>xfKeys.indexOf(k)<0);
  ok(newKeys.length===1 && newKeys[0].indexOf("fixtures||")===0, "only the fixtures key joined the cache");
  // multi extras toggle — any number, none fine
  w.soloToggleExtra("fxExtras","Instant hot water");
  ok(Array.isArray(w.cat.scope.fxExtras)&&w.cat.scope.fxExtras.indexOf("Instant hot water")>=0, "multi extra toggled on");
  w.soloToggleExtra("fxExtras","Instant hot water");
  ok(w.cat.scope.fxExtras.indexOf("Instant hot water")<0, "multi extra toggled off");
  // catalog editor — rep adds a finish; pickable at once, shared to bathroom
  w.LS.role="rep"; w.LS.solo=null;
  ok(w.catCatalogAdd("kitchen","fxFaucetFinish","Brushed copper"), "catalog add accepted");
  ok(w.catScopeItem("fxFaucetFinish").opts.indexOf("Brushed copper")>=0, "new finish pickable in the rep walk");
  ok(w.fixtureGroupOpts("bathroom", w.FIXTURE_GROUPS.bathroom[4]).indexOf("Brushed copper")>=0,
     "finish additions are shared across trades");
  ok(!w.catCatalogAdd("kitchen","fxSinkType","Undermount single bowl"), "duplicate catalog add refused");
  // customer product photo → proposed pick → confirm/decline
  w.LS.role="customer"; w.LS.solo=true; w.LS.code="TEST01";
  w.soloProductSend("fxFaucetType","data:image/jpeg;base64,PROD1");
  ok((w.cat.propPicks||[]).length===1 && w.cat.propPicks[0].status==="proposed", "product photo lands as a proposed pick");
  const pid = w.cat.propPicks[0].id;
  w.catPropConfirm(pid);
  ok(w.cat.scope.fxFaucetType===w.CUSTOMER_PICK, "confirm makes it the group pick");
  ok(w.cat.pickSrc.fxFaucetType && w.cat.pickSrc.fxFaucetType.photo==="data:image/jpeg;base64,PROD1", "source photo rides on the pick");
  ok(w.cat.propPicks[0].status==="confirmed", "proposal marked confirmed");
  w.soloProductSend("fxSinkType","data:image/jpeg;base64,PROD2");
  w.catPropDecline(w.cat.propPicks[1].id);
  ok(w.cat.propPicks[1].status==="declined", "decline keeps it on the record as declined");
  ok(w.cat.scope.fxSinkType==="Undermount single bowl", "declined never touches scope");
  ok(!(w.cat.custItems||[]).some(function(ci){return ci.photo==="data:image/jpeg;base64,PROD2";}), "declined never enters custItems");
  // payload audit: fixture lines carry no per-line price either
  ok(w.estForSync(w.cat.options[0]).lines.every(function(L){return L.amt===undefined;}),
     "payload audit: no per-line price on fixture lines");
  // deposit date defaults to TODAY
  ok(w.soloAdminHTML(w.cat).indexOf('id="depDate" type="date" value="'+w.localISODate()+'"')>=0,
     "deposit date field defaults to today");
  w.LS.role=null; w.LS.solo=null; w.LS.code=null;

  // ============ PART 7: manual quote — single, range, clear, send log ============
  w.setTrade("kitchen"); w.ensureCat();
  w.cat.photos=[{kind:"wide",data:"data:image/jpeg;base64,SHELL"}];
  Object.assign(w.cat.scope, kitchenScope());
  w.cat.options.forEach(function(o){ o.est=null; o.manual=null; o.finalist=false; });
  w.cat.manualLog=[]; w.cat.sends=[];
  // 1. empty book + no manual → pending, as today
  var e0 = w.estForSync(w.cat.options[0]);
  ok(e0.pending===true, "empty book + no manual → Estimate pending");
  // 2. manual single figure
  w.catManualSet(0, "5000", "");
  var o0 = w.cat.options[0];
  ok(o0.manual && o0.manual.low===5000 && o0.manual.high===5000 && o0.manual.src==="manual" && o0.manual.by==="rep" && !!o0.manual.ts,
     "manual single stamped rep-entered with timestamp");
  ok(w.cat.manualLog.length===1 && w.cat.manualLog[0].action==="set", "set logged on the record");
  var e1 = w.estForSync(o0);
  ok(e1.pending===false && e1.total===5000 && e1.manual, "manual single leads the estimate");
  ok(e1.lines.length>0 && e1.lines.every(function(L){return L.amt===undefined;}),
     "payload audit: scope detail survives, zero per-line prices");
  // customer + solo surfaces: grouped — lines + ONE figure
  w.LS.role="customer"; w.LS.solo=true; w.LS.code="T1";
  var custEst = w.estForView(o0);
  ok(custEst.total===5000 && custEst.manual && custEst.manual.low===5000, "customer est carries the figure once");
  ok(/\$5000/.test(w.estLinesCustomer(custEst)), "solo view shows the single figure as the total");
  w.LS.role="rep"; w.LS.solo=null;
  // manual is pricing only — the record render is untouched
  w.cat.record={state:"done",url:"data:image/jpeg;base64,REC",notRendered:[],dbg:""};
  var sv = w.cat.scopeV||0;
  w.catManualSet(2, "9000", "");
  ok(w.cat.record.state==="done" && (w.cat.scopeV||0)===sv, "manual quote never touches the record render");
  // 3. manual range — customer sees "$X – $Y", total models from the HIGH end
  w.catManualSet(1, "4000", "6500");
  var e2 = w.estForSync(w.cat.options[1]);
  ok(e2.manual.low===4000 && e2.manual.high===6500 && e2.total===6500, "range total models from the high end");
  ok(/\$4000 – \$6500/.test(w.estLinesCustomer(e2)), "customer surface shows the range as a range");
  ok(e2.manual.src==="manual" && !!e2.manual.ts, "range carries the rep-entered stamp");
  // rep card shows both ends + stamp (est object the rep renderer consumes)
  ok(w.estFor(w.cat.options[1]).manual.low===4000 && w.estFor(w.cat.options[1]).manual.high===6500,
     "rep est carries both range ends");
  // precedence: a later book load never silently overwrites the rep's number
  var e3 = w.estForSync(w.cat.options[1]);
  ok(e3.total===6500 && e3.manual, "manual stands on re-render — book cannot overwrite");
  // 4. clear → back to pending (book empty), clear logged
  w.catManualClear(0);
  ok(w.cat.options[0].manual===null, "clear removes the manual entry");
  ok(w.cat.manualLog.some(function(l){return l.action==="cleared"&&l.opt===1;}), "clear logged on the record");
  ok(w.estForSync(w.cat.options[0]).pending===true, "clear returns to pending with empty book");
  // 5. send log — a sent finalist carries the manual figure + stamp
  w.catManualSet(0, "7000", "");
  w.cat.options[0].finalist = true;
  const optIdx7 = w.catSteps().findIndex(s=>s.kind==="options");
  w.cur = optIdx7; w.finished = false;
  w.LS.role="rep";
  w.renderCatFlow(w.document.getElementById("flowCard"));
  const sf = w.document.getElementById("sendFin");
  ok(sf && !sf.disabled, "send finalists enabled with a finalist marked");
  sf.click();
  const lastSend = w.cat.sends[w.cat.sends.length-1];
  ok(lastSend && lastSend.manual && lastSend.manual["1"] && lastSend.manual["1"].low===7000 &&
     lastSend.manual["1"].high===7000 && lastSend.manual["1"].src==="manual" && !!lastSend.manual["1"].ts,
     "send log carries the manual figure + stamp");
  w.LS.role=null;

  // ============ generator untouched ============
  w.setTrade("generator");
  const catBefore = w.cat;
  w.runRecordRender();
  ok(w.cat===catBefore, "generator: runRecordRender no-op");

  console.log("\n"+pass+" passed, "+fail+" failed");
  process.exit(fail?1:0);
})().catch(e=>{ console.error("HARNESS ERROR",e); process.exit(2); });

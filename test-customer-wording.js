/* customer-view wording scrub — "rehash", "POTP", and "ServiceTitan" never
   render on any customer surface; host labels stay byte-identical.
   Drives the exact render functions the screens paint from. */
const fs = require("fs");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync("index.html", "utf8");
const dom = new JSDOM(html, {
  runScripts: "dangerously",
  url: "http://localhost/session/ZXZN28",   /* a real customer join URL — role=customer from first paint */
  beforeParse(window){
    window.WebSocket = class { constructor(){ this.readyState = 0; } send(){} close(){} };
    window.fetch = function(){ return Promise.resolve({ ok:true, json:()=>Promise.resolve({exists:false}), text:()=>Promise.resolve("{}") }); };
  }
});
const w = dom.window;
/* a second DOM booted as the rep — the role gate removes rep furniture from
   the customer DOM at load, so host-side markup assertions need this view */
const rdom = new JSDOM(html, {
  runScripts: "dangerously",
  url: "http://localhost/",
  beforeParse(window){
    window.WebSocket = class { constructor(){ this.readyState = 0; } send(){} close(){} };
    window.fetch = function(){ return Promise.resolve({ ok:true, json:()=>Promise.resolve({exists:false}), text:()=>Promise.resolve("{}") }); };
  }
});
const rw = rdom.window;

let pass = 0, fail = 0;
function ok(cond, msg){ if(cond){ pass++; console.log("  PASS", msg); } else { fail++; console.log("  FAIL", msg); } }
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* every customer-painted surface, concatenated — the sweep the founder's
   law is asserted against */
function customerSurfaceHTML(){
  var d = w.document;
  var parts = [];
  ["modeNote","heroSub","footText","modeRehash","modePotp","compareBox","gapCard","incList","sheetDoc","flowCard","liveBar","sessCard"].forEach(function(id){
    var el = d.getElementById(id); if(el) parts.push(el.innerHTML || "");
  });
  /* the spec textarea content is part of the painted surface */
  var sb = d.getElementById("specBox"); if(sb) parts.push(sb.value || "");
  return parts.join("\n");
}
function sweep(tag){
  var h = customerSurfaceHTML();
  ok(!/rehash/i.test(h), tag+": no 'rehash' anywhere on the customer surface");
  ok(!/potp/i.test(h), tag+": no 'potp' anywhere on the customer surface");
  ok(!/servicetitan/i.test(h), tag+": no 'servicetitan' anywhere on the customer surface");
}
function paintAll(){
  w.paintName(); w.paintMode(); w.renderFlow(); w.renderSummary();
}

(async()=>{
  await sleep(300);

  /* ============ REP / HOST — byte-identical labels ============ */
  rw.LS.role = "rep"; rw.LS.code = "ZXZN28";
  ok(rw.modeNoteHTML("rehash").indexOf("<b>Rehash build-out.</b>") === 0 || rw.modeNoteHTML("rehash").indexOf("Rehash build-out.") >= 0,
     "host rehash note keeps 'Rehash build-out.' lead");
  ok(/The full ServiceTitan questionnaire/.test(rw.modeNoteHTML("rehash")), "host rehash note keeps ServiceTitan wording");
  ok(rw.modeNoteHTML("potp").indexOf("Price over the phone.") >= 0, "host potp note unchanged");

  rw.mode = "rehash"; rw.cameFromPotp = false; rw.finished = false;
  ok(rw.buildSpec().indexOf("Mode: Rehash build-out / virtual appointment") >= 0, "host spec: rehash mode line byte-identical");
  rw.mode = "potp";
  ok(rw.buildSpec().indexOf("Mode: Price over the phone (stopped at the information wall)") >= 0, "host spec: potp mode line byte-identical");
  rw.mode = "rehash"; rw.cameFromPotp = true;
  ok(rw.buildSpec().indexOf("Mode: Virtual appointment (continued from POTP call)") >= 0, "host spec: cameFromPotp keeps 'POTP call'");
  rw.cameFromPotp = false;

  rw.paintName();
  ok(/Rehash build-out/.test(rw.document.getElementById("modeRehash").innerHTML), "host modebar keeps 'Rehash build-out'");
  ok(/ServiceTitan/.test(rw.document.getElementById("heroSub").innerHTML), "host hero keeps ServiceTitan wording");
  ok(/ServiceTitan job intake/.test(rw.document.getElementById("footText").innerHTML), "host footer keeps ServiceTitan wording");

  /* ============ CUSTOMER — rehash mode ============
     role gate: the mode furniture is ABSENT from customer markup, not hidden —
     the customer never sees a mode switch at all */
  w.LS.role = "customer"; w.LS.code = "ZXZN28";
  w.mode = "rehash"; w.finished = false; w.cur = 0;
  paintAll();
  ok(w.document.querySelector(".modebar") === null, "customer: modebar absent from markup");
  ok(w.document.getElementById("modeNote") === null, "customer: modeNote absent from markup");
  ok(w.document.getElementById("modeRehash") === null, "customer: mode switch absent from markup");
  ok(!/ServiceTitan/.test(w.document.getElementById("heroSub").innerHTML), "customer hero: no ServiceTitan");
  ok(!/ServiceTitan/.test(w.document.getElementById("footText").innerHTML), "customer footer: no ServiceTitan");
  ok(/^Mode: Virtual appointment$/m.test(w.buildSpec()), "customer spec mode line is plain 'Virtual appointment'");
  sweep("customer/rehash/questions");

  /* finished — the spec box paints customer-side */
  w.finished = true; w.cur = 0; paintAll();
  var spec = w.buildSpec();
  ok(spec.indexOf("Mode: Virtual appointment") >= 0 && spec.indexOf("Rehash") < 0 && spec.indexOf("POTP") < 0,
     "customer finished spec: plain mode line, no mode names");
  sweep("customer/rehash/finished");
  w.finished = false;

  /* ============ CUSTOMER — potp mode ============ */
  w.mode = "potp"; w.finished = false; w.cur = 0; paintAll();
  ok(w.document.getElementById("modeNote") === null, "customer potp: modeNote still absent");
  sweep("customer/potp/questions");
  w.finished = true; w.cur = 0; paintAll();   /* potp finish card — no spec box */
  sweep("customer/potp/finished");
  w.mode = "rehash"; w.finished = false;

  /* ============ CUSTOMER — cameFromPotp record ============ */
  w.cameFromPotp = true; w.mode = "rehash"; w.finished = true; w.cur = 0; paintAll();
  var specC = w.buildSpec();
  ok(specC.indexOf("Mode: Virtual appointment (continued from your call)") >= 0,
     "customer cameFromPotp spec: '(continued from your call)'");
  ok(specC.indexOf("POTP") < 0, "customer cameFromPotp spec: no 'POTP'");
  sweep("customer/cameFromPotp/finished");
  w.cameFromPotp = false; w.finished = false;

  /* ============ static first-paint markup carries customer-safe copy ======
     (script strings legitimately hold the rep wording — check markup only) */
  var markup = html.split("<script")[0];
  ok(!/rehash build-out|servicetitan/i.test(markup), "static first-paint markup: no 'Rehash build-out' or 'ServiceTitan'");

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})();

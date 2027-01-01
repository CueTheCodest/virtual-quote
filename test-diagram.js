/* diagram law — BONE-DRY START and ONE FIGURE ONE SOURCE.
   The system picture may only contain pieces whose questions are answered,
   derived from the same answered state the build list reads. No authored
   defaults, no placeholder equipment — and the word "PowerBoost" may only
   exist on the battery piece, only after the battery answer picks it.
   Drives the exact renderDiagram the screens paint from. */
const fs = require("fs");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync("index.html", "utf8");
const dom = new JSDOM(html, { runScripts: "dangerously", url: "http://localhost/" });
const w = dom.window;
const d = w.document;

let pass = 0, fail = 0;
function ok(cond, msg){ if(cond){ pass++; console.log("  PASS", msg); } else { fail++; console.log("  FAIL", msg); } }
function disp(id){ var el = d.getElementById(id); return el ? el.style.display : "missing"; }
function svgText(id){ var el = d.getElementById(id); return el ? el.textContent : ""; }
/* a node counts as painted only when no ancestor (or itself) is display:none —
   hidden authored text in the DOM is not a rendered word */
function visibleText(){
  var out = [];
  d.querySelectorAll("#stage svg text").forEach(function(t){
    for(var e = t; e; e = e.parentElement){
      if(e.style && e.style.display === "none") return;
    }
    out.push(t.textContent);
  });
  return out.join(" · ");
}
function stageHas(str){ return visibleText().toUpperCase().indexOf(str.toUpperCase()) >= 0; }

/* ---- 1. authored markup audit (raw HTML — the pieces must be born dark) ---- */
const pieceTags = html.match(/<g class="(?:piece|needtag)[^>]*>/g) || [];
ok(pieceTags.length > 25, "audit: found the piece groups (" + pieceTags.length + ")");
ok(pieceTags.every(t => /display:\s*none/.test(t)),
  "audit: every piece/needtag group is authored display:none — none can paint before answers");
const genOpen = html.indexOf('id="svg-generator"'), genClose = html.indexOf('id="svg-monitoring"');
const genBlock = html.slice(genOpen, genClose);
ok(!/POWERBOOST/i.test(genBlock), "audit: the generator group carries no authored PowerBoost text");
const battOpen = html.indexOf('id="svg-battery"'), battClose = html.indexOf('id="svg-ac"');
ok(html.slice(battOpen, battClose).indexOf('id="boostBadge"') > -1,
  "audit: the PowerBoost badge lives inside the battery piece");
ok(!/>\s*24\s*kW\s*</.test(genBlock) && !/>\s*500\s*gal\s*LP\s*</.test(html),
  "audit: no authored kW/gallon figures baked into piece labels");
ok(!/Kohler feature/i.test(html), "audit: no copy asserts PowerBoost is a Kohler feature");
/* markup law: an unanswered piece carries NO label text at all — every
   <text> inside a piece/needtag group is authored empty */
const auditDom = new JSDOM(html);   // no scripts — authored markup only
const labeled = [];
auditDom.window.document.querySelectorAll(".piece text, .needtag text").forEach(function(t){
  if(t.textContent.trim()) labeled.push((t.closest("g").id||"?")+": "+t.textContent.trim().slice(0,40));
});
ok(labeled.length === 0, "audit: every piece/needtag <text> is authored EMPTY — labels render on answer only"
   + (labeled.length ? " | offenders: "+labeled.slice(0,3).join(" ;; ") : ""));

/* ---- 2. bone-dry start (fresh state — rep view boots like this too) ---- */
ok(!stageHas("POWERBOOST"), "fresh: no PowerBoost anywhere on the stage");
["svg-generator","svg-fuel-tank","svg-fuel-buried","svg-fuel-ng","svg-pad","svg-ats","svg-panel",
 "svg-battery","svg-inverter","svg-loadshed","svg-surge","svg-monitoring","svg-cold","svg-permit",
 "svg-ac","tag-lra","tag-nec","tag-gas","tag-panel","tag-site"].forEach(function(id){
  ok(disp(id) === "none", "fresh: #" + id + " is absent from the picture");
});
ok(d.getElementById("genLabel").textContent === "", "fresh: generator label carries no authored figure");
ok(d.getElementById("tankLabel").textContent === "", "fresh: tank label carries no authored figure");
/* DOM-search law: not one label word exists anywhere in the diagram DOM
   before its answer — textContent, not just the painted layer */
let domLeak = [];
d.querySelectorAll(".piece,.needtag").forEach(function(g){
  const t = (g.textContent||"").replace(/\s+/g,"");
  if(t) domLeak.push(g.id+":"+t.slice(0,30));
});
ok(domLeak.length === 0, "fresh: text/DOM search finds NO piece label — "+domLeak.length+" leaks"
   + (domLeak.length ? " | "+domLeak.slice(0,4).join(" ;; ") : ""));
ok(d.getElementById("statusText").textContent.indexOf("Nothing built yet") === 0,
  "fresh: caption says the picture fills in as we answer");
ok(d.querySelectorAll(".piece.shown").length === 0, "fresh: no piece carries shown");

/* ---- 3. answered brand + size only: exactly that generator ---- */
w.A = { brands: ["Generac"], genKw: "18", fuel: "ng" };
w.renderDiagram();
ok(disp("svg-generator") === "", "answered: generator piece appears");
ok(svgText("svg-generator").indexOf("GENERAC") > -1, "answered: generator label carries the answered brand");
ok(svgText("svg-generator").indexOf("18 kW AIR-COOLED") > -1, "answered: generator label carries the answered size");
ok(disp("svg-fuel-ng") === "", "answered: natural gas meter appears for the ng answer");
ok(disp("svg-fuel-tank") === "none" && disp("svg-fuel-buried") === "none",
  "answered: no LP tank renders for a natural-gas answer");
ok(disp("svg-battery") === "none" && disp("svg-inverter") === "none",
  "answered: no battery piece before the battery answer");
ok(!svgText("svg-generator").match(/powerboost/i), "answered: generator never carries the PowerBoost name");

/* ---- 4. the PowerBoost law: the word exists only on the battery piece ---- */
w.A.battType = "boost";
w.renderDiagram();
ok(disp("svg-battery") === "", "boost: the battery piece appears for the PowerBoost answer");
ok(svgText("svg-battery").indexOf("POWERBOOST") > -1, "boost: the battery piece carries the name");
ok(d.getElementById("boostTag") && d.getElementById("boostTag").textContent.indexOf("POWERBOOST") > -1,
  "boost: badge text injected into DOM on answer");
ok(disp("boostBadge") === "", "boost: the badge paints on the battery piece");
ok(!svgText("svg-generator").match(/powerboost/i), "boost: the generator still carries no PowerBoost");
ok(disp("svg-inverter") === "none", "boost: no standalone inverter piece for the boost pick");
ok(d.getElementById("battLabel").textContent === "POWERBOOST", "boost: battery caption is the product name");

/* ---- 5. battery bank answer: modules + inverter, no PowerBoost ---- */
w.A.battType = "bank"; w.A.batt = 2;
w.renderDiagram();
ok(disp("svg-battery") === "" && disp("svg-inverter") === "", "bank: battery + inverter pieces appear");
ok(!svgText("svg-battery").match(/powerboost/i), "bank: no PowerBoost string in the battery DOM either");
ok(!stageHas("POWERBOOST"), "bank: no PowerBoost painted on the bank build");
ok(disp("boostBadge") === "none", "bank: badge stays hidden");
ok(d.getElementById("battLabel").textContent === "BATTERY BANK", "bank: caption is the generic name");
ok(svgText("svg-battery").indexOf("5 kWh") > -1, "bank: module labels draw");

/* ---- 6. LP buried variant: the answered tank, nothing else ---- */
w.A = { fuel: "lp", tank: "500", tankLoc: "Buried" };
w.renderDiagram();
ok(disp("svg-fuel-buried") === "", "lp/buried: buried tank variant appears");
ok(disp("svg-fuel-tank") === "none" && disp("svg-fuel-ng") === "none",
  "lp/buried: no above-ground tank and no gas meter");
ok(d.getElementById("tankLabelB").textContent.indexOf("500 gal LP") === 0,
  "lp/buried: tank label derives from the answered size");

/* ---- 7. diagram ⟷ build list can never disagree ---- */
w.A = { battType: "none" }; w.renderDiagram();
ok(disp("svg-battery") === "none", "no-battery answer: no battery piece");
const PIECE_STEPS = { ac: "acCount", generator: "genKw", pad: null, fuel: "fuel", ats: "ats",
  panel: "service", loadshed: "loadshed", surge: "surge", monitoring: "monitoring", cold: "cold", permit: "permit" };
w.A = { acCount: "1", genKw: "24", fuel: "ng", ats: "200A whole-home", serviceAmps: "200A", panelWork: "none",
  loadshed: "4 loads managed", surge: "yes", monitoring: "yes", cold: "yes", permit: "yes" };
w.renderDiagram();
Object.keys(PIECE_STEPS).forEach(function(p){
  if (!PIECE_STEPS[p]) return;
  var answeredIt = w.answered(PIECE_STEPS[p]);
  var visible = p === "fuel"
    ? (disp("svg-fuel-tank") === "" || disp("svg-fuel-buried") === "" || disp("svg-fuel-ng") === "")
    : disp("svg-" + p) === "";
  ok(visible === (answeredIt && (p === "loadshed" ? w.A.loadshed !== "none" : true)),
    "agreement: " + p + " piece ⟺ " + PIECE_STEPS[p] + " answered");
});
/* pad needs BOTH pad + sit */
w.A = {}; w.renderDiagram();
ok(disp("svg-pad") === "none", "pad: absent until siting + foundation both answered");
w.A = { pad: "concrete" }; w.renderDiagram();
ok(disp("svg-pad") === "none", "pad: still absent with only the foundation half answered");
w.A = { pad: "concrete", sit: "away" }; w.renderDiagram();
ok(disp("svg-pad") === "", "pad: appears once siting + foundation are answered");

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);

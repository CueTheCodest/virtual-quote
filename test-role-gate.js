/* role-gate law — a joined customer view never carries rep machinery in its
   markup (removed, not CSS-hidden); the rep view keeps every control. */
const fs = require("fs");
const { JSDOM } = require("jsdom");
const html = fs.readFileSync("index.html", "utf8");

let pass = 0, fail = 0;
function ok(c, m){ if(c){ pass++; console.log("  PASS", m); } else { fail++; console.log("  FAIL", m); } }

function boot(url) {
  return new JSDOM(html, {
    runScripts: "dangerously",
    url,
    beforeParse(window) {
      window.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      window.WebSocket = class {
        constructor() { this.readyState = 0; }
        send() {} close() { this.readyState = 3; }
        set onopen(f){} set onmessage(f){} set onclose(f){}
      };
    },
  });
}

const REP_ONLY = ["tradeBar","sessCard","pbCard","liveBtn","resetBtn",
  "liveLabel","liveCode","liveLink","liveCopy","liveRejoin","liveNewSess","newSessBox","liveNote",
  "waitBar","mediaPanel"];
const CUST_KEEP = ["outageBtn","liveName","liveLeave","liveBar","stage","flowCard"];

/* ---------- customer view (/session/ link) ---------- */
const cd = boot("http://localhost/session/ZZZ999").window.document;
REP_ONLY.forEach(id => ok(cd.getElementById(id) === null, "customer: #"+id+" absent from markup"));
ok(cd.querySelector(".modebar") === null, "customer: .modebar (mode switches) absent");
ok(cd.querySelector("#liveBar .live-dot") === null, "customer: live-dot furniture absent");
CUST_KEEP.forEach(id => ok(cd.getElementById(id) !== null, "customer: #"+id+" kept"));
ok(cd.getElementById("outageBtn").textContent.indexOf("Simulate an outage") > -1,
  "customer: Simulate an outage stays (ruling Jan 1)");

/* ---------- rep view ---------- */
const rd = boot("http://localhost/").window.document;
REP_ONLY.concat(["outageBtn"]).forEach(id =>
  ok(rd.getElementById(id) !== null, "rep: #"+id+" present"));
ok(rd.querySelector(".modebar") !== null, "rep: .modebar present");

/* ---------- customer view functional: liveBar still works for name+leave ---------- */
ok(cd.getElementById("liveName") !== null, "customer: name-gate button kept");
ok(cd.getElementById("mediaCard") !== null, "customer: #mediaCard kept (their lead surface while waiting)");

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);

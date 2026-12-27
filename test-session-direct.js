/* direct /session/:code resume law: the customer link also joins with
   sync-only first — local state never races ahead of the stored record. */
const fs = require("fs");
const { JSDOM } = require("jsdom");

const serverState = {
  A: { zip: "33602", acCount: "1", acTon: "2.5" },
  hard: {}, mode: "rehash", cur: 5, finished: false,
  outage: false, cameFromPotp: false, carriedGaps: [], skipped: {}, inHome: false,
  photos: { site: ["data:image/jpeg;base64,BBB"] }, meas: null,
  custName: "Direct Customer", trade: "generator", cat: null, ts: 1,
};
const sockets = [];
const calls = [];

const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), {
  runScripts: "dangerously",
  url: "http://localhost/session/ABC123",
  beforeParse(window) {
    window.fetch = function (url) {
      url = String(url);
      calls.push(url);
      const J = (o) => Promise.resolve({ ok: true, json: () => Promise.resolve(o) });
      if (url === "/api/state?code=ABC123") return J({ exists: true, state: serverState });
      return J({});
    };
    window.WebSocket = class {
      constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this); }
      send(data) { this.sent.push(JSON.parse(data)); }
      close() { this.readyState = 3; }
    };
  },
});
const w = dom.window;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log("  PASS", msg); }
  else { fail++; console.log("  FAIL", msg); }
}

(async () => {
  await sleep(250);
  ok(calls.includes("/api/state?code=ABC123"), "direct open prefetches stored state");
  ok(sockets.length === 1, "direct open opens one session socket");
  const ws = sockets[0];
  ws.readyState = 1;
  ws.onopen();
  const writes = () => ws.sent.filter((m) => m.type === "state");
  ok(writes().length === 0, "direct open sends no local state before snapshot");
  ws.onmessage({ data: JSON.stringify({ type: "hello", state: serverState, exists: true }) });
  ok(w.A.zip === "33602" && w.cur === 5, "direct open loads the server record");
  ok(writes().length === 0, "direct snapshot application writes nothing");
  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("HARNESS ERROR", e); process.exit(2); });

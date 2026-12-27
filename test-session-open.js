/* home-page resume law: opening a stored session loads the server record
   first and must not push the device's empty local state over it. */
const fs = require("fs");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync("index.html", "utf8");
const dom = new JSDOM(html, { runScripts: "dangerously", url: "http://localhost/" });
const w = dom.window;

const serverState = {
  A: { zip: "77018", acCount: "1", acTon: "3", genKw: "22" },
  hard: { nec: "yes" }, mode: "rehash", cur: 3, finished: true,
  outage: false, cameFromPotp: false, carriedGaps: [], skipped: {}, inHome: false,
  photos: { site: ["data:image/jpeg;base64,AAA"] }, meas: null,
  custName: "Acceptance Customer", trade: "generator", cat: null, ts: 1,
};
const calls = [];
w.fetch = function (url, opts) {
  url = String(url);
  calls.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : null });
  const J = (o) => Promise.resolve({ ok: true, json: () => Promise.resolve(o) });
  if (url === "/api/state?code=ABC123") return J({ exists: true, state: serverState });
  return J({});
};

const sockets = [];
w.WebSocket = class {
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this); }
  send(data) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = 3; }
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log("  PASS", msg); }
  else { fail++; console.log("  FAIL", msg); }
}

(async () => {
  await sleep(250);
  await w.openSession("ABC123", "rep");
  await sleep(50);

  ok(calls.some((c) => c.url === "/api/state?code=ABC123"), "home open fetches stored state before joining");
  ok(sockets.length === 1, "home open opens one session socket");
  const ws = sockets[0];
  ws.readyState = 1;
  ws.onopen();

  const stateWrites = () => ws.sent.filter((m) => m.type === "state");
  ok(stateWrites().length === 0, "open sends sync only — no local state write");
  ok(ws.sent.some((m) => m.type === "sync"), "open asks for the room snapshot");

  ws.onmessage({ data: JSON.stringify({ type: "hello", state: serverState, exists: true }) });
  ok(w.finished === true && w.A.zip === "77018" && w.custName === "Acceptance Customer", "server record loads into the device");
  ok(stateWrites().length === 0, "snapshot application still writes nothing");

  w.A.fuel = "ng";
  w.queueState();
  await sleep(140);
  const writes = stateWrites();
  ok(writes.length === 1, "a real in-session edit still saves");
  ok(writes[0] && writes[0].state.A.fuel === "ng" && writes[0].state.finished === true, "edit preserves the loaded record");
  ok(!writes[0] || writes[0].allowRegression !== true, "ordinary progress carries no regression override");

  w.markSessionEdit();
  w.finished = false; w.cur = 2;
  w.queueState();
  await sleep(140);
  const backWrite = stateWrites()[1];
  ok(backWrite && backWrite.allowRegression === true && backWrite.state.finished === false && backWrite.state.cur === 2,
     "deliberate back-navigation carries the regression override");

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("HARNESS ERROR", e); process.exit(2); });

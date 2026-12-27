/* worker-side invalid-state law: a stored session record may advance, but
   an empty/earlier write must be refused unless explicitly deliberate. */
const fs = require("fs");

const src = fs.readFileSync("worker.js", "utf8")
  .replace('import INDEX_HTML from "./index.html";', 'const INDEX_HTML="";');
fs.writeFileSync("worker.guard-test.mjs", src);

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log("  PASS", msg); }
  else { fail++; console.log("  FAIL", msg); }
}
const msg = (state, extra) => JSON.stringify(Object.assign({ type: "state", clientId: "tester", state }, extra || {}));

(async () => {
  const mod = await import("./worker.guard-test.mjs");
  const store = {};
  const sent = [];
  const ws = { send: (m) => sent.push(JSON.parse(m)) };
  const ctx = {
    storage: {
      get: async (k) => store[k],
      put: async (k, v) => { store[k] = v; },
    },
    getWebSockets: () => [ws],
    acceptWebSocket: () => {},
  };
  const sess = new mod.BuildSession(ctx, {});

  const finished = {
    A: { zip: "77018", acCount: "1", acTon: "3", genKw: "22" },
    hard: { nec: "yes" }, mode: "rehash", cur: 16, finished: true,
    outage: false, cameFromPotp: false, carriedGaps: [], skipped: {}, inHome: false,
    photos: { site: ["data:image/jpeg;base64,AAA"] }, meas: null,
    custName: "Customer", trade: "generator", cat: null, ts: 1,
  };
  await sess.webSocketMessage(ws, msg(finished));
  ok(store.state && store.state.finished === true && store.state.cur === 16, "finished record stores");

  const wipe = {
    A: {}, hard: {}, mode: "rehash", cur: 0, finished: false,
    outage: false, cameFromPotp: false, carriedGaps: [], skipped: {}, inHome: false,
    photos: {}, meas: null, custName: "", trade: "generator", cat: null, ts: 2,
  };
  sent.length = 0;
  await sess.webSocketMessage(ws, msg(wipe));
  ok(store.state === finished || (store.state.finished === true && store.state.cur === 16), "empty write cannot erase finished record");
  ok(sent.some((m) => m.type === "hello" && m.rejected === true && m.state && m.state.finished === true), "reject resyncs sender to stored record");

  const earlier = Object.assign({}, finished, {
    A: { zip: "77018" }, hard: {}, cur: 4, finished: false, photos: {}, ts: 3,
  });
  sent.length = 0;
  await sess.webSocketMessage(ws, msg(earlier));
  ok(store.state.cur === 16 && store.state.finished === true, "earlier partial write is refused");

  const deliberateBack = Object.assign({}, finished, { finished: false, cur: 10, ts: 4 });
  sent.length = 0;
  await sess.webSocketMessage(ws, msg(deliberateBack, { allowRegression: true }));
  ok(store.state.finished === false && store.state.cur === 10, "deliberate in-session regression is allowed");

  const advanced = Object.assign({}, deliberateBack, {
    cur: 12, A: Object.assign({}, deliberateBack.A, { fuel: "ng" }), ts: 5,
  });
  await sess.webSocketMessage(ws, msg(advanced));
  ok(store.state.cur === 12 && store.state.A.fuel === "ng", "normal in-session progress still saves");

  fs.unlinkSync("worker.guard-test.mjs");
  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("HARNESS ERROR", e); process.exit(2); });

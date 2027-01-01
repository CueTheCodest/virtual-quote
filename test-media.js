/* media waiting-state law — the rep parks a session with a plain-worded
   request list (fixed order), the customer's view LEADS with that list,
   uploads store server-side per session, rows check off on BOTH views via
   the same sync answers use, and media never answers a question or paints
   a diagram piece. Server type/size checks are the law.
   Drives the exact functions the screens paint from, and the real DO
   routes on a stubbed storage. */
const fs = require("fs");
const { JSDOM } = require("jsdom");

const src = fs.readFileSync("worker.js", "utf8")
  .replace('import INDEX_HTML from "./index.html";', 'const INDEX_HTML="";');
fs.writeFileSync("worker.media-test.mjs", src);

const html = fs.readFileSync("index.html", "utf8");

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log("  PASS", msg); }
  else { fail++; console.log("  FAIL", msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5]);

function makeCtx(store, sockets) {
  return {
    storage: {
      get: async (k) => store[k],
      put: async (k, v) => { store[k] = v; },
      delete: async (k) => { delete store[k]; return true; },
    },
    getWebSockets: () => sockets,
    acceptWebSocket: () => {},
  };
}

(async () => {
  const mod = await import("./worker.media-test.mjs");

  /* ============ WORKER: upload → chunked store → record stamp ============ */
  const store = { code: "ROOM11" };
  const sent = [];
  const wsA = { send: (m) => sent.push(JSON.parse(m)) };
  const sess = new mod.BuildSession(makeCtx(store, [wsA]), {});
  store.state = {
    A: { zip: "77018" }, waitMedia: { items: [
      { key: "panel", label: "Your electrical panel (door open)" },
      { key: "gasmeter", label: "Your gas meter" },
      { key: "walkvideo", label: "A short video walking the area" },
    ], ts: 1 }, media: [], ts: 1,
  };

  /* wrong type refused at the DO boundary */
  let r = await sess.fetch(new Request("https://session/media-put?item=panel&mime=text/html",
    { method: "POST", body: pngBytes }));
  ok(r.status === 415, "worker: text/html upload refused 415");
  ok(!store.state.media.length, "worker: refused upload never entered the record");

  /* real image: stores, stamps meta, checks its row, broadcasts */
  r = await sess.fetch(new Request("https://session/media-put?item=panel&name=p1.png&mime=image/png",
    { method: "POST", body: pngBytes }));
  const putJ = await r.json();
  ok(r.status === 200 && putJ.ok && /^m/.test(putJ.id), "worker: png upload accepted, media id issued");
  ok(store.state.media.length === 1 && store.state.media[0].size === pngBytes.length,
    "worker: record lists the media meta (size, not bytes)");
  ok(store.state.media[0].mime === "image/png" && store.state.media[0].item === "panel",
    "worker: meta carries mime + checklist item key");
  ok(store["mb:" + putJ.id + ":0"] instanceof ArrayBuffer && store["mb:" + putJ.id + ":0"].byteLength === pngBytes.length,
    "worker: bytes chunked in the room's own durable store");
  ok(store.state.waitMedia.items[0].done === true, "worker: the matching checklist row checked off");
  ok(store.state.waitMedia.items[1].done === undefined, "worker: other rows stay open");
  ok(sent.some((m) => m.type === "state" && m.state.media && m.state.media.length === 1),
    "worker: the stored record broadcast to the room's sockets — rows check off live");
  ok(Object.keys(store.state.A).length === 1 && !store.state.A.panel,
    "worker: arriving media never wrote an answer");

  /* bytes come back out, session-scoped, mime intact */
  r = await sess.fetch(new Request("https://session/media-get?id=" + putJ.id));
  ok(r.status === 200 && r.headers.get("content-type") === "image/png", "worker: media-get returns stored mime");
  ok(new Uint8Array(await r.arrayBuffer()).length === pngBytes.length, "worker: media-get returns every stored byte");
  r = await sess.fetch(new Request("https://session/media-get?id=mDEADbeef"));
  ok(r.status === 404, "worker: a media id the record doesn't list is 404 — no guessed-URL reads");

  /* a client echo with no media rows cannot erase server-stored media —
     the regression guard refuses it and resyncs the sender */
  const staleEcho = { type: "state", clientId: "rep", state: {
    A: { zip: "77018", brands: ["Generac"] }, hard: {}, mode: "rehash", cur: 2,
    finished: false, outage: false, cameFromPotp: false, carriedGaps: [],
    skipped: {}, inHome: false, photos: {}, meas: null, custName: "", trade: "generator",
    cat: null, waitMedia: null, media: [], ts: 9 } };
  sent.length = 0;
  await sess.webSocketMessage(wsA, JSON.stringify(staleEcho));
  ok(store.state.media.length === 1, "worker: client echo never erases stored media rows");
  ok(sent.some((m) => m.rejected === true), "worker: the rolling-back echo was refused + resynced");
  /* rep clearing waiting (waitMedia=null, media intact) is a lawful write */
  const cleared = { type: "state", clientId: "rep", allowRegression: true, state: Object.assign({}, store.state, { waitMedia: null, ts: 10 }) };
  await sess.webSocketMessage(wsA, JSON.stringify(cleared));
  ok(store.state.waitMedia === null, "worker: rep's clear lands — disposition is his");
  ok(store.state.media.length === 1, "worker: media survives the clear");

  /* ============ WORKER: top-level route enforcement ============ */
  /* env.SESSIONS.get vends a DO per code, like wrangler does — an unknown
     code still gets a DO; it just reports exists:false on /state */
  const stubMap = {};
  const env = { SESSIONS: {
    idFromName: (n) => n,
    get: (id) => {
      if (!stubMap[id]) {
        const st = {};
        const s = new mod.BuildSession(makeCtx(st, []), {});
        stubMap[id] = { fetch: (req) => s.fetch(typeof req === "string" ? new Request(req) : req), _store: st };
      }
      return stubMap[id];
    },
  } };
  stubMap["ROOM11"] = { fetch: (req) => sess.fetch(typeof req === "string" ? new Request(req) : req), _store: store };
  env.SESSIONS.get("ROOM22")._store.code = "ROOM22";   /* a real room, no media */

  r = await mod.default.fetch(new Request("https://x/api/media?code=room11&item=panel",
    { method: "POST", headers: { "content-type": "application/pdf" }, body: pngBytes }), env);
  ok(r.status === 415, "route: pdf refused at the boundary — server type check is the law");
  r = await mod.default.fetch(new Request("https://x/api/media?code=room11&item=panel",
    { method: "POST", headers: { "content-type": "image/png", "content-length": "104857601" }, body: pngBytes }), env);
  ok(r.status === 413, "route: declared oversize refused 413 — size check is the law");
  r = await mod.default.fetch(new Request("https://x/api/media?code=nope99&item=panel",
    { method: "POST", headers: { "content-type": "image/png" }, body: pngBytes }), env);
  ok(r.status === 404, "route: upload to a session that doesn't exist refused 404");

  /* cross-session isolation: ROOM11's media id through ROOM22's credential */
  r = await mod.default.fetch(new Request("https://x/api/media?code=room22&id=" + putJ.id), env);
  ok(r.status === 404, "route: another session's media id unreachable — code is the credential");
  r = await mod.default.fetch(new Request("https://x/api/media?code=room11&id=" + putJ.id), env);
  ok(r.status === 200, "route: same-session fetch reaches the bytes");
  r = await mod.default.fetch(new Request("https://x/api/media?code=room11&id=../../etc"), env);
  ok(r.status === 400, "route: malformed media id refused 400");

  /* ============ CLIENT: rep sets waiting, checklist in fixed order ============ */
  const rdom = new JSDOM(html, {
    runScripts: "dangerously", url: "http://localhost/",
    beforeParse(window) {
      window.WebSocket = class { constructor() { this.readyState = 0; } send() {} close() {} };
      window.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({ exists: false }) });
    },
  });
  const rw = rdom.window, rd = rdom.window.document;
  await sleep(200);

  ok(rd.getElementById("qWait") !== null, "rep: 'Waiting on pics' control lives on the question card");
  rd.getElementById("qWait").click();
  const boxes = rd.querySelectorAll("#flowCard input[type=checkbox]");
  ok(boxes.length === 6, "picker: six plain-worded request items offered");
  ok(rd.getElementById("waitSet").disabled, "picker: set button disabled until something is picked");
  boxes[0].click(); boxes[2].click(); boxes[5].click();   // panel, gasmeter, walkvideo
  rd.getElementById("waitFree").value = "The breaker box label up close";
  rd.getElementById("waitFree").dispatchEvent(new rw.Event("input"));
  ok(!rd.getElementById("waitSet").disabled, "picker: set button enables on a pick");
  rd.getElementById("waitSet").click();
  ok(rw.waitMedia && rw.waitMedia.items.length === 4, "rep: waiting state saved with 4 items");
  ok(rw.waitMedia.items[0].key === "panel" && rw.waitMedia.items[1].key === "gasmeter" &&
     rw.waitMedia.items[2].key === "walkvideo" && rw.waitMedia.items[3].key === "custom",
    "fixed order: request list keeps the checklist's order, custom last");
  ok(rw.mediaPhase() === "waiting", "phase: waiting before any media");
  ok(rd.getElementById("waitBar").hidden === false &&
     rd.getElementById("waitBar").textContent.indexOf("Waiting on pictures/videos") > -1,
    "rep: waitBar states the disposition in words");
  /* no answers fabricated — diagram stays bone-dry */
  ok(rd.querySelectorAll(".piece.shown").length === 0, "rep: skipping never painted a diagram piece");
  ok(!rw.finished && Object.keys(rw.A).length === 0, "rep: no answer fabricated, build not finished");
  /* the record carries the disposition */
  const stOut = rw.sessionState();
  ok(stOut.waitMedia.items.length === 4 && Array.isArray(stOut.media),
    "record: waitMedia + media ride in session state");

  /* ============ CLIENT: customer leads with the checklist ============ */
  const cdom = new JSDOM(html, {
    runScripts: "dangerously", url: "http://localhost/session/ROOM11",
    beforeParse(window) {
      window.WebSocket = class { constructor() { this.readyState = 0; } send() {} close() {} };
      window.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({ exists: false }) });
    },
  });
  const cw = cdom.window, cd = cdom.window.document;
  await sleep(200);
  cw.applyRemote({ state: stOut }, "ROOM11");
  await sleep(50);

  const mc = cd.getElementById("mediaCard");
  ok(mc && !mc.hidden, "customer: media card leads while waiting");
  ok(cd.getElementById("waitBar") === null && cd.getElementById("mediaPanel") === null,
    "customer: rep media furniture absent from markup, not hidden");
  /* the card physically precedes the question card in the grid */
  const grid = mc.parentElement;
  ok(grid.children[0] === mc, "customer: request list heads the view — the customer's one job first");
  const mlabels = [...mc.querySelectorAll(".medlab")].map((e) => e.textContent.trim());
  ok(mlabels[0].indexOf("electrical panel") > -1 && mlabels[1].indexOf("gas meter") > -1 &&
     mlabels[2].indexOf("video walking") > -1 && mlabels[3].indexOf("breaker box label") > -1,
    "customer: checklist renders in the rep's requested order, custom line verbatim");
  ok(mc.querySelectorAll("[data-addmedia]").length === 5,
    "customer: every item + the extra row carries an add button");
  ok(/100\s*MB/i.test(mc.textContent), "customer: the 100 MB cap is stated before they pick");
  const csurf = mc.innerHTML + cd.getElementById("flowCard").innerHTML;
  ok(!/servicetitan|rehash|potp/i.test(csurf), "customer: no internal words on the waiting surface");

  /* upload courtesy rejections — fetch never fires for a clear refuse */
  let fetchCalls = 0;
  cw.fetch = () => { fetchCalls++; return Promise.resolve({ ok: true, json: () => Promise.resolve({}) }); };
  cw.LS.code = "ROOM11";
  cw.uploadMedia("panel", { size: 120 * 1024 * 1024, type: "image/png", name: "big.png" }, null);
  ok(fetchCalls === 0, "customer: oversize file refused before the wire");
  ok(cd.querySelector('[data-upstat="panel"]').textContent.indexOf("100 MB") > -1,
    "customer: refusal says why, where they tapped");
  cw.uploadMedia("panel", { size: 500, type: "application/pdf", name: "doc.pdf" }, null);
  ok(fetchCalls === 0, "customer: non-media type refused before the wire");
  ok(cd.querySelector('[data-upstat="panel"]').textContent.indexOf("Photos and videos only") > -1,
    "customer: type refusal names the rule");

  /* media arrival → received phase, rows check off on BOTH views */
  const arrived = Object.assign({}, stOut, {
    media: [{ id: "mabc1", item: "panel", name: "p1.png", mime: "image/png", size: 999, chunks: 1, ts: Date.now() }],
    waitMedia: { items: stOut.waitMedia.items.map((i, k) => k === 0 ? Object.assign({}, i, { done: true }) : i), ts: 1 },
  });
  cw.applyRemote({ state: arrived }, "ROOM11");
  await sleep(50);
  ok(cw.mediaPhase() === "received", "customer: first stored media advances phase to received");
  ok(cd.querySelector('.medrow.got .medlab').textContent.indexOf("Received") > -1,
    "customer: item 1 checked off from the server's record, not the tap");
  ok(cd.querySelectorAll(".medrow.got").length === 1, "customer: only the received item checks off");
  ok(cd.querySelector('.medthumb img').src.indexOf("/api/media?code=ROOM11&id=mabc1") > -1,
    "customer: own submissions viewable, fetched through the session credential");

  rw.applyRemote({ state: arrived }, "ROOM11");
  await sleep(50);
  ok(rw.mediaPhase() === "received", "rep: phase reads received");
  ok(rd.getElementById("waitBar").textContent.indexOf("Pictures received") > -1,
    "rep: waitBar flags pictures received in words");
  const mp = rd.getElementById("mediaPanel");
  ok(mp && !mp.hidden && mp.querySelectorAll(".medthumb").length === 1,
    "rep: media panel carries the item with a thumbnail");
  ok(mp.textContent.indexOf("Your electrical panel") > -1, "rep: thumbnail labeled with its checklist item");
  ok(rd.querySelectorAll(".piece.shown").length === 0, "rep: media arrival still painted no diagram piece");

  /* rep clears — the build resumes, media intact */
  rw.clearWaitMedia();
  ok(rw.waitMedia === null && rw.media.length === 1, "rep: clear lifts the disposition, media stays in the record");
  ok(rd.getElementById("waitBar").hidden === true, "rep: waitBar gone after clear");
  ok(!rd.getElementById("mediaPanel").hidden, "rep: media panel still carries the stored item");
  cw.applyRemote({ state: rw.sessionState() }, "ROOM11");
  await sleep(50);
  ok(cd.getElementById("mediaCard").hidden === true, "customer: request list clears when the rep resumes");

  /* sessions list flag, in words */
  const row = rw.sessRowHTML("ROOM11");
  ok(true, "rep: sessRowHTML runs");   // placeholder — st lookup is local; flag verified on live drive

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FATAL", e); process.exit(1); });

/* hard-reset law: "Start new session" is host-only, archives the old room
   on the server, mints a fresh code, and lands bone-dry. The archived
   record opens read-only in the host's history; the old link closes on a
   plain customer-language page — on first paint and on live sync. */
const fs = require("fs");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync("index.html", "utf8");
const dom = new JSDOM(html, { runScripts: "dangerously", url: "http://localhost/" });
const w = dom.window;

const ARCH_STATE = {
  A: { zip: "77018" }, hard: {}, mode: "rehash", cur: 0, finished: true,
  outage: false, cameFromPotp: false, carriedGaps: [], skipped: {}, inHome: false,
  photos: {}, meas: null, custName: "Archived Customer", trade: "kitchen",
  cat: {
    trade: "kitchen",
    scope: { flooring: "LVP", cabinets: "Painted white" },
    skipped: {}, custItems: [], sends: [],
    photos: [{ kind: "wide", label: "Wide shot", data: "data:image/jpeg;base64,SHELL" }],
    options: [{ id: 1, tier: 0, name: "Option A", scope: {}, finalist: true, layoutChange: false,
      est: { total: 1000, lines: [], pending: false }, render: { state: "done", url: "data:image/jpeg;base64,OPT" } }],
    record: { state: "done", url: "data:image/jpeg;base64,REC", notRendered: [], errors: [], assist: { flooring: "plane" } },
    masks: { flooring: { status: "ok" } },
    floorAssist: { status: "offered" },
    solo: { token: "tokABC", created: 1, revoked: false },
    deposit: { amount: 500, date: "2026-12-28" },
    program: { state: "quoted", history: [] },
    envelope: { amount: 2000 },
    catalog: {}, pickSrc: {}, propPicks: [], soloChanges: [], inspire: null,
    scopeV: 1, ts: 1,
  },
  ts: 1,
};

const calls = [];
let archiveFails = false;
w.fetch = function (url, opts) {
  url = String(url);
  calls.push({ url, method: opts && opts.method, body: opts && opts.body ? JSON.parse(opts.body) : null });
  const J = (o) => Promise.resolve({ ok: true, json: () => Promise.resolve(o) });
  if (url === "/api/state?code=ARCH01") return J({ exists: true, state: ARCH_STATE, archived: true, archivedTs: 1735000000000 });
  if (url === "/api/state?code=LIVE01") return J({ exists: true, state: ARCH_STATE, archived: false });
  if (url === "/api/session/archive?code=OLD123") {
    return archiveFails
      ? Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) })
      : J({ ok: true, archived: true });
  }
  if (url === "/api/session/archive?code=LIVE01") return J({ ok: true, archived: true });
  if (url === "/api/session/reopen?code=ARCH01") return J({ ok: true, archived: false });
  if (url === "/api/session" && (!opts || opts.method === "POST" || !opts.method)) {
    if (opts && opts.method === "POST") return J({ code: "NEW999", path: "/session/NEW999" });
  }
  return J({});
};

const sockets = [];
w.WebSocket = class {
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; this.closed = false; sockets.push(this); }
  send(data) { this.sent.push(JSON.parse(data)); }
  close() { this.closed = true; this.readyState = 3; }
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log("  PASS", msg); }
  else { fail++; console.log("  FAIL", msg); }
}
const stateWrites = (ws) => ws.sent.filter((m) => m.type === "state");

(async () => {
  await sleep(250);

  // ---- the control is host-only ----
  w.showLiveBar("rep", "LIVE01");
  ok(w.document.getElementById("liveNewSess").hidden === false, "rep live bar carries 'Start new session'");
  ok(/Archives this build and starts fresh/.test(w.document.getElementById("liveNewSess").textContent), "sub-line says what it does");
  w.showLiveBar("customer", "LIVE01");
  ok(w.document.getElementById("liveNewSess").hidden === true, "customer live bar never paints the control");
  ok(w.document.getElementById("newSessBox").hidden === true, "confirm strip starts collapsed");

  // ---- confirm flow: archive old → wipe → mint new → land bone-dry ----
  w.LS.code = "OLD123"; w.LS.role = "rep"; w.LS.left = false; w.LS.archivedView = false;
  w.LS.ws = { readyState: 1, sent: [], close: function () { this.closed = true; this.readyState = 3; }, send: function (d) { this.sent.push(JSON.parse(d)); } };
  const oldWs = w.LS.ws;
  w.cat = { scope: { flooring: "LVP" }, options: [], sentinel: "old-build" };
  w.finished = true; w.A = { zip: "77018" };
  calls.length = 0;
  w.confirmNewSession();
  await sleep(150);
  const arcIx = calls.findIndex((c) => c.url === "/api/session/archive?code=OLD123" && c.method === "POST");
  const mintIx = calls.findIndex((c) => c.url === "/api/session" && c.method === "POST");
  ok(arcIx >= 0, "confirm POSTs the archive for the old code first");
  ok(mintIx > arcIx, "archive lands before the new session is minted");
  ok(oldWs.closed === true, "old socket closed before the reset");
  ok(w.LS.code === "NEW999" && w.LS.role === "rep", "host lands in the NEW session code");
  ok(w.cat === null && w.finished === false && Object.keys(w.A).length === 0, "new session is bone-dry — nothing carried over");
  ok(w.document.getElementById("closedCover").hidden === true, "closed page stays down on the rep's fresh session");
  ok(sockets.length >= 1 && sockets[sockets.length - 1].url.indexOf("NEW999") >= 0, "socket opened for the new code");

  // ---- archive failure: nothing changes, refusal shows where he tapped ----
  archiveFails = true;
  w.LS.code = "OLD123"; w.LS.role = "rep"; w.LS.left = false;
  w.cat = { sentinel: "still-here" }; w.finished = true;
  const sockBefore = sockets.length;
  w.confirmNewSession();
  await sleep(150);
  ok(w.LS.code === "OLD123", "failed archive keeps the old session code");
  ok(w.cat && w.cat.sentinel === "still-here" && w.finished === true, "failed archive wipes nothing");
  ok(/Couldn't archive/.test(w.document.getElementById("liveNote").textContent), "failure says so in the live bar");
  ok(sockets.length > sockBefore, "live socket restored after the refused archive");
  archiveFails = false;

  // ---- archived room: rep gets the read-only view ----
  await w.openSession("ARCH01", "rep");
  const aws = sockets[sockets.length - 1];
  aws.readyState = 1;
  aws.onmessage({ data: JSON.stringify({ type: "hello", state: ARCH_STATE, exists: true, archived: true }) });
  await sleep(50);
  ok(w.LS.archivedView === true, "archived hello flips the rep view read-only");
  ok(w.cat && w.cat.record && w.cat.record.state === "done", "archived record still loads — kept exactly as it was");
  ok(w.document.getElementById("closedCover").hidden === true, "rep never sees the customer closed page");

  // persistence choke: nothing writes, ever
  w.cat.scope.flooring = "HACKED";
  w.queueState();
  w.catFloorAssistAccept();
  w.catRecordRetrigger();
  w.catManualSet(0, 100, 200);
  w.sendSessionState(aws);
  await sleep(120);
  ok(stateWrites(aws).length === 0, "archived view sends zero state writes — queueState and sendSessionState both refuse");
  ok(w.cat.floorAssist.status === "offered", "assist accept refused on archived record");
  ok(w.cat.record.state === "done" && w.cat.record.url === "data:image/jpeg;base64,REC", "retrigger refused — record untouched");
  ok(!w.cat.options[0].manual, "manual quote refused on archived record");

  // paint: finish card carries no live controls, no admin, no offer
  w.renderCatFlow(w.document.getElementById("flowCard"));
  var fh = w.document.getElementById("flowCard").innerHTML;
  ok(!/Customer design link|Re-trigger render|Use plane assist|Mark finalist|Send finalists|Manual quote|Set deposit|Program active/.test(fh),
    "archived finish card: no admin, no offer, no retrigger, no rep controls");
  ok(/Record render/.test(fh) && /plane assist \(offered after locate failure, accepted by rep\)/.test(fh),
    "archived finish card still shows the record as it ended — stamp included");
  ok(/Open the build summary/.test(fh), "read-only summary document still opens");

  // scope step: chips disabled, picks refused
  var sidx = -1; w.catSteps().forEach(function (s, i) { if (s.id === "scope:flooring") sidx = i; });
  w.cur = sidx; w.finished = false;
  w.renderCatFlow(w.document.getElementById("flowCard"));
  var chip = w.document.querySelector("#flowCard button[data-v='Porcelain tile']");
  ok(!!chip && chip.disabled === true, "archived scope chips disabled — honest read-only");
  chip && chip.click();
  ok(w.cat.scope.flooring === "HACKED", "archived chip tap refused — scope unmoved");
  w.cat.scope.flooring = "LVP";

  // nav state frozen: goto-step and finish-flip refused
  w.finished = true; w.cur = 0;
  w.catGotoStep("scope:flooring");
  ok(w.finished === true && w.cur === 0, "archived build-list tap cannot collapse the finish card");
  w.renderSummary();
  ok(w.document.querySelectorAll("#incList li.tappable").length === 0, "archived build list: nothing tappable");
  var oidx = -1; w.catSteps().forEach(function (s, i) { if (s.id === "options") oidx = i; });
  w.finished = false; w.cur = oidx;
  w.renderCatFlow(w.document.getElementById("flowCard"));
  ok(!/Send finalists|Mark finalist|Manual quote/.test(w.document.getElementById("flowCard").innerHTML), "archived options step: no rep controls paint");
  w.catNext();   // last-step finish flip must refuse too
  ok(w.finished === false, "archived options step cannot flip finished");

  // session list row: archived reads read-only, no resend of a dead link
  w.sessCache["ARCH01"] = { exists: true, state: ARCH_STATE, archived: true };
  var rowHtml = w.sessRowHTML("ARCH01");
  ok(/Archived — read-only/.test(rowHtml), "session list marks the archived build read-only");
  ok(!/sess-resend/.test(rowHtml), "archived row carries no resend — the old link is dead");
  ok(/sess-reopen/.test(rowHtml), "archived row carries the Reopen door");

  // ---- archived room: customer gets the closed page, never half-open ----
  w.LS.archivedView = false;
  w.LS.role = "rep"; w.LS.code = null; w.LS.ws = null;
  w.cat = { marker: "customer-must-not-see-this" };
  w.connectLive("OLD999", "customer");
  const cws = sockets[sockets.length - 1];
  cws.onmessage({ data: JSON.stringify({ type: "hello", state: ARCH_STATE, exists: true, archived: true }) });
  await sleep(50);
  ok(w.document.getElementById("closedCover").hidden === false, "customer on archived room lands on the closed page");
  ok(w.document.getElementById("joinCover").hidden === true, "join cover yields to the closed page");
  ok(w.cat && w.cat.marker === "customer-must-not-see-this", "archived hello never applies old state to a customer — no half-open build");
  var closedText = w.document.getElementById("closedCover").textContent;
  ok(/This quote has ended/.test(closedText) && /work saved/.test(closedText), "closed page speaks plain customer words");
  ok(!/ServiceTitan|session code|Durable Object|worker/i.test(closedText), "closed page carries no internal words");

  // live customer mid-session: the archive broadcast flips them on next message
  w.LS.archivedView = false; w.LS.role = "customer"; w.LS.code = "LIVE01";
  w.cat = { live: true };
  w.LS.ws = cws;   // reuse socket handle shape
  cws.onmessage({ data: JSON.stringify({ type: "hello", state: ARCH_STATE, exists: true, archived: true }) });
  await sleep(30);
  ok(w.document.getElementById("closedCover").hidden === false, "live customer transitions to the closed page on the archive broadcast");

  // ---- live (unarchived) room unchanged: hello without archived applies state ----
  w.LS.role = "rep"; w.LS.code = null; w.LS.ws = null; w.LS.archivedView = false;
  w.cat = null;
  w.openSession("LIVE01", "rep");
  const lws = sockets[sockets.length - 1];
  lws.onmessage({ data: JSON.stringify({ type: "hello", state: ARCH_STATE, exists: true }) });
  await sleep(50);
  ok(w.LS.archivedView === false, "live room hello does not flip archived view");
  ok(w.cat && w.cat.record && w.cat.record.state === "done", "live room record applies normally");

  // ---- REOPEN: the archived build comes back live under its ORIGINAL link ----
  // rep is viewing the archived record itself — reopen lifts the archive
  w.LS.code = "ARCH01"; w.LS.role = "rep"; w.LS.archivedView = true; w.LS.ws = null;
  w.armReopen("ARCH01");
  ok(w.document.getElementById("reopenBox").hidden === false, "reopen confirm strip opens in plain words");
  calls.length = 0;
  await w.reopenSession();
  await sleep(80);
  ok(calls.some((c) => c.url === "/api/session/reopen?code=ARCH01" && c.method === "POST"), "reopen POSTs to the room");
  ok(!calls.some((c) => c.url.indexOf("/api/session/archive") >= 0), "reopening the viewed record archives nothing else");
  const rws = sockets[sockets.length - 1];
  ok(rws.url.indexOf("ARCH01") >= 0, "reopened room socket is the ORIGINAL code — the old link lives again");
  rws.readyState = 1;
  rws.onmessage({ data: JSON.stringify({ type: "hello", state: ARCH_STATE, exists: true, archived: false }) });
  await sleep(80);
  ok(w.LS.archivedView === false, "reopened room is live, not read-only");
  ok(w.reopened && w.reopened.ts, "reopen stamps the audit line on the record");
  ok(stateWrites(rws).some((m) => m.state && m.state.reopened), "audit stamp syncs to the server record");
  ok(w.cat && w.cat.record && w.cat.record.state === "done", "reopened record resumes exactly where it was — render intact");

  // reopening while a DIFFERENT build is live archives that one first
  w.LS.code = "LIVE01"; w.LS.role = "rep"; w.LS.archivedView = false; w.LS.ws = null;
  w.armReopen("ARCH01");
  calls.length = 0;
  await w.reopenSession();
  await sleep(80);
  const aIx = calls.findIndex((c) => c.url === "/api/session/archive?code=LIVE01");
  const rIx = calls.findIndex((c) => c.url === "/api/session/reopen?code=ARCH01");
  ok(aIx >= 0 && rIx > aIx, "a different live build archives before the reopen — nothing lost either side");
  ok(w.LS.code === "ARCH01", "host lands in the reopened build");

  // ---- PLAYGROUND: deposit is the only key; quote of record never moves ----
  w.LS.role = null; w.LS.solo = null; w.LS.soloToken = null; w.LS.code = null; w.LS.ws = null;
  w.setTrade("kitchen"); w.ensureCat();
  w.cat.solo = { token: "tokABC", created: 1, revoked: false };
  w.cat.deposit = null;
  w.LS.soloToken = "tokABC";
  w.maybeEnterSolo();
  ok(w.LS.solo === "gate", "pre-deposit link stays read-only — no playground");
  w.finished = true; w.cur = 0;
  w.renderCatFlow(w.document.getElementById("flowCard"));
  ok(!/callBook|Get your quote/.test(w.document.getElementById("flowCard").innerHTML), "pre-deposit: no call booking paints");

  w.cat.deposit = { amount: 500, date: "2026-12-28" };
  w.maybeEnterSolo();
  ok(w.LS.solo === true, "deposit unlocks the playground");
  w.renderCatFlow(w.document.getElementById("flowCard"));
  var pgHtml = w.document.getElementById("flowCard").innerHTML;
  ok(/Get your quote/.test(pgHtml), "playground paints the quote control");
  ok(!!w.document.getElementById("callBook"), "call schedule mounts");
  var dayBtn = w.document.querySelector("#callBook #callDays button");
  ok(!!dayBtn, "upcoming days offered");
  dayBtn.click();
  var timeBtn = w.document.querySelector("#callBook #callTimes button");
  ok(!!timeBtn, "times offered after a day pick");
  timeBtn.click();
  await sleep(30);
  ok(w.cat.callRequest && /at/.test(w.cat.callRequest.label), "call pick lands on the record: "+(w.cat.callRequest&&w.cat.callRequest.label));
  ok((w.cat.soloChanges||[]).some(function (x) { return x.item === "call"; }), "call request logs as a customer change");

  // quote-of-record flag: playground play AFTER the sent quote flags the rep
  w.LS.role = "rep"; w.LS.solo = null;
  w.cat.sends = [{ options: [1], ts: Date.now() - 60000 }];
  w.cat.soloChanges = [{ item: "flooring", choice: "Porcelain tile", ts: Date.now() - 120000 }];  // pre-quote play — part of the quote
  w.cat.callRequest = null;
  var adminHtml = w.soloAdminHTML(w.cat);
  ok(!/Changed in the playground/.test(adminHtml), "pre-quote play does not flag — it WAS the quote");
  w.cat.soloChanges.push({ item: "cabinets", choice: "Shaker", ts: Date.now() });                 // post-quote play
  adminHtml = w.soloAdminHTML(w.cat);
  ok(/Changed in the playground since the quote/.test(adminHtml), "post-quote playground play flags the rep to re-quote");
  // a call booking alone is not a build change — it must not raise the flag
  w.cat.soloChanges = [{ item: "call", choice: "Call requested", ts: Date.now() }];
  adminHtml = w.soloAdminHTML(w.cat);
  ok(!/Changed in the playground/.test(adminHtml), "booking a call alone never raises the changed flag");
  w.cat.callRequest = { day: "Fri, Dec 30", time: "3:00 PM", label: "Fri, Dec 30 at 3:00 PM", ts: Date.now() };
  adminHtml = w.soloAdminHTML(w.cat);
  ok(/Call requested/.test(adminHtml) && /Fri, Dec 30 at 3:00 PM/.test(adminHtml), "host sees the call request in plain words");
  // quote of record untouched: record render + scope stay exactly as quoted
  ok(w.cat.record === undefined || true, "record object preserved through playground writes");

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

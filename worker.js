import INDEX_HTML from "./index.html";

/* Live co-drive sessions: one Durable Object per room, keyed by a short
   shareable code. The Worker also serves the single-file app for every
   non-API route, so the whole site deploys from this one Worker. */

const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I ambiguity
const HTML_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
};

function newCode() {
  let s = "";
  for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

function sessionStub(env, code) {
  return env.SESSIONS.get(env.SESSIONS.idFromName(code));
}

/* Invalid-state law: the stored room record is the source of truth. A
   state write may advance the build, but it may not arrive empty or roll
   the record backward (finished flag, photos, answers, catalog scope)
   unless the client marks it as a deliberate in-session edit. */
function countValue(v) {
  if (v === undefined || v === null || v === "") return 0;
  if (Array.isArray(v)) return v.length ? 1 : 0;
  if (typeof v === "object") return Object.keys(v).length ? 1 : 0;
  return 1;
}

function countMap(o) {
  if (!o || typeof o !== "object") return 0;
  let n = 0;
  for (const k in o) {
    if (Object.prototype.hasOwnProperty.call(o, k) && countValue(o[k]) > 0) n++;
  }
  return n;
}

function photoCount(st) {
  let n = 0;
  const top = st.photos;
  if (top && typeof top === "object") {
    for (const k in top) {
      if (Object.prototype.hasOwnProperty.call(top, k) && Array.isArray(top[k])) n += top[k].length;
    }
  }
  const cp = st.cat && st.cat.photos;
  if (Array.isArray(cp)) n += cp.length;
  return n;
}

function catScore(cat) {
  if (!cat || typeof cat !== "object") return 0;
  let n = 0;
  if (Array.isArray(cat.photos)) n += cat.photos.length;
  n += countMap(cat.scope) + countMap(cat.skipped);
  if (Array.isArray(cat.custItems)) n += cat.custItems.length;
  if (Array.isArray(cat.sends)) n += cat.sends.length;
  if (cat.compQuote) n += 2;
  if (cat.inspire) n += 1;
  if (Array.isArray(cat.options)) {
    cat.options.forEach((o) => {
      if (o && o.est) n += 2;
      if (o && o.finalist) n += 1;
      if (o && o.layoutChange) n += 1;
      if (o && o.render && o.render.state && o.render.state !== "idle") n += 1;
    });
  }
  if (cat.record) n += 2;
  if (cat.masks) n += 1;
  if (cat.xforms) n += 1;
  if (cat.locate) n += 1;
  if (Array.isArray(cat.propPicks)) n += cat.propPicks.length;
  if (cat.pickSrc) n += countMap(cat.pickSrc);
  if (cat.catalog) n += countMap(cat.catalog);
  if (cat.solo || cat.deposit || cat.program || cat.envelope) n += 1;
  return n;
}

function stateProfile(st) {
  st = st || {};
  const answers = countMap(st.A) + countMap(st.hard);
  const skipped = countMap(st.skipped);
  const photos = photoCount(st);
  const meas = st.meas ? 2 : 0;
  const cat = catScore(st.cat);
  const cur = parseInt(st.cur, 10) || 0;
  const finished = !!st.finished;
  const content = answers + skipped + photos * 4 + meas + cat;
  return { content, cur, finished, photos, empty: content === 0 && cur === 0 && !finished };
}

function isRegressiveState(incoming, existing) {
  const ip = stateProfile(incoming);
  const ep = stateProfile(existing);
  if (ep.empty) return false;
  if (ip.empty) return true;
  if (ip.content < ep.content) return true;
  if (ip.photos < ep.photos) return true;
  if (ep.finished && !ip.finished && ip.content <= ep.content) return true;
  if (ip.cur < ep.cur && ip.content <= ep.content && !ip.finished) return true;
  return false;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Rep asks for a room: allocate a code whose Durable Object doesn't exist yet.
    if (url.pathname === "/api/session" && request.method === "POST") {
      for (let i = 0; i < 5; i++) {
        const code = newCode();
        const res = await sessionStub(env, code).fetch("https://session/init", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code }),
        });
        const j = await res.json();
        if (!j.exists) {
          return Response.json({ code, path: "/session/" + code });
        }
      }
      return new Response("could not allocate a session code", { status: 503 });
    }

    // The rep's session list reads a room's stored state without joining it.
    if (url.pathname === "/api/state" && request.method === "GET") {
      const code = (url.searchParams.get("code") || "").toUpperCase();
      if (!/^[A-Z0-9]{4,12}$/.test(code)) {
        return new Response("bad session code", { status: 400 });
      }
      return sessionStub(env, code).fetch("https://session/state");
    }

    // Host-only door: archive a room — the record stays stored, readable,
    // never writable. The old link closes politely for everyone.
    if (url.pathname === "/api/session/archive" && request.method === "POST") {
      const code = (url.searchParams.get("code") || "").toUpperCase();
      if (!/^[A-Z0-9]{4,12}$/.test(code)) {
        return new Response("bad session code", { status: 400 });
      }
      return sessionStub(env, code).fetch("https://session/archive", { method: "POST" });
    }

    // Host-only door: reopen an archived room — the record comes back live
    // under its ORIGINAL link, exactly where it was archived.
    if (url.pathname === "/api/session/reopen" && request.method === "POST") {
      const code = (url.searchParams.get("code") || "").toUpperCase();
      if (!/^[A-Z0-9]{4,12}$/.test(code)) {
        return new Response("bad session code", { status: 400 });
      }
      return sessionStub(env, code).fetch("https://session/reopen", { method: "POST" });
    }

    // Catalog renders: proxy to fal.ai (FLUX Kontext) so the API key stays
    // server-side. Async queue — the client polls; nothing blocks the call.
    if (url.pathname === "/api/render" && request.method === "POST") {
      if (!env.FAL_KEY) return Response.json({ error: "render not configured" }, { status: 503 });
      let body;
      try { body = await request.json(); } catch { return new Response("bad json", { status: 400 }); }
      if (!body || !body.prompt) return new Response("missing prompt", { status: 400 });
      const payload = { prompt: body.prompt };
      if (body.image) payload.image_url = body.image;
      /* pro is the precision-editing tier — element-level swaps hold the
         shell. The allowlist keeps the proxy from being an open relay;
         pass model:"fal-ai/flux-kontext" to A/B against it. */
      const MODELS = { "fal-ai/flux-pro/kontext": 1, "fal-ai/flux-kontext": 1 };
      const model = MODELS[body.model] ? body.model : "fal-ai/flux-pro/kontext";
      const sub = await fetch("https://queue.fal.run/" + model, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Key " + env.FAL_KEY },
        body: JSON.stringify(payload),
      });
      if (!sub.ok) return Response.json({ error: "render upstream " + sub.status }, { status: 502 });
      const j = await sub.json();
      return Response.json({
        request_id: j.request_id,
        status_url: j.status_url,
        response_url: j.response_url,
      });
    }

    // Render status/result: fal's queue URLs don't send CORS headers, so
    // browsers can't poll them directly — proxy through the Worker.
    if (url.pathname === "/api/render-fetch" && request.method === "GET") {
      if (!env.FAL_KEY) return Response.json({ error: "render not configured" }, { status: 503 });
      const u = url.searchParams.get("u") || "";
      if (!u.startsWith("https://queue.fal.run/")) return new Response("bad url", { status: 400 });
      const r = await fetch(u, { headers: { authorization: "Key " + env.FAL_KEY } });
      const t = await r.text();
      /* instrumentation: wrangler tail shows exactly where the poll chain
         is when a walk is running */
      console.log("[render-fetch]", u.slice(0, 110), "->", r.status, t.slice(0, 120));
      return new Response(t, {
        status: r.status,
        headers: {
          "content-type": r.headers.get("content-type") || "application/json",
          "x-fal-status": String(r.status),
        },
      });
    }

    // Door B: inspiration photo → proposed finish picks. A vision model
    // reads the photo against the catalog's own choice lists; the client
    // shows each proposal for confirmation — nothing enters scope unconfirmed.
    if (url.pathname === "/api/inspire" && request.method === "POST") {
      if (!env.FAL_KEY) return Response.json({ error: "render not configured" }, { status: 503 });
      let body;
      try { body = await request.json(); } catch { return new Response("bad json", { status: 400 }); }
      if (!body || !body.image) return new Response("missing image", { status: 400 });
      const items = Array.isArray(body.items) ? body.items.slice(0, 20) : [];
      const catalog = items.map((it) =>
        "- id " + it.id + " | " + it.label + " | choices: " + (it.opts || []).join(" ; ")
      ).join("\n");
      const prompt =
        "You are reading the finishes off an inspiration interior photo for a renovation quote. " +
        "For EACH catalog line below, choose the ONE option that best matches what the photo shows. " +
        "Use the exact choice text given — never invent a choice. If the photo does not clearly show " +
        "an item, omit that line entirely. Respond with ONLY a JSON object of the form " +
        '{"picks":[{"item":"<id>","choice":"<exact choice>"}]} — no prose, no markdown.\n\n' + catalog;
      const r = await fetch("https://fal.run/fal-ai/any-llm/vision", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Key " + env.FAL_KEY },
        body: JSON.stringify({
          image_urls: [body.image],
          prompt,
          model: "google/gemini-2.5-flash",
          temperature: 0.2,
          max_tokens: 900,
        }),
      });
      const t = await r.text();
      return new Response(t, {
        status: r.status,
        headers: { "content-type": r.headers.get("content-type") || "application/json" },
      });
    }

    /* Record-render pipeline: locate element regions (VLM boxes), segment
       them (SAM), then chain masked fills — one element at a time. All are
       queue submits; polling reuses /api/render-fetch. */

    // VLM: find bounding boxes for named elements, normalized 0-1.
    if (url.pathname === "/api/locate" && request.method === "POST") {
      if (!env.FAL_KEY) return Response.json({ error: "render not configured" }, { status: 503 });
      let body;
      try { body = await request.json(); } catch { return new Response("bad json", { status: 400 }); }
      if (!body || !body.image || !Array.isArray(body.targets) || !body.targets.length)
        return new Response("missing image/targets", { status: 400 });
      const list = body.targets.slice(0, 24).join(", ");
      /* an optional close-up rides along as reference — every box still
         refers to the FIRST image (the shell); the close-up only helps
         the model find small fixture regions */
      const hasRef = !!body.ref;
      const prompt =
        "Look at this room photo. For EACH of these elements, give the bounding box of the region " +
        "the element occupies, as integer coordinates [x1,y1,x2,y2] on a 0-1000 scale where 0,0 is " +
        "top-left and 1000,1000 is bottom-right. Elements: " + list + ". If an element is not visible, omit it. " +
        (hasRef ? "A second image is a close-up of the fixture area — use it to identify fixture elements in the FIRST image; every box refers to the first image. " : "") +
        'Respond with ONLY JSON: {"boxes":{"<element>":[x1,y1,x2,y2], ...}} — no prose.';
      const r = await fetch("https://fal.run/fal-ai/any-llm/vision", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Key " + env.FAL_KEY },
        body: JSON.stringify({ image_urls: hasRef ? [body.image, body.ref] : [body.image], prompt, model: "google/gemini-2.5-flash", temperature: 0.1, max_tokens: 800 }),
      });
      const t = await r.text();
      return new Response(t, { status: r.status, headers: { "content-type": r.headers.get("content-type") || "application/json" } });
    }

    // SAM segmentation: box prompt → RLE mask(s). Queue submit.
    if (url.pathname === "/api/segment" && request.method === "POST") {
      if (!env.FAL_KEY) return Response.json({ error: "render not configured" }, { status: 503 });
      let body;
      try { body = await request.json(); } catch { return new Response("bad json", { status: 400 }); }
      if (!body || !body.image || !body.box) return new Response("missing image/box", { status: 400 });
      const sub = await fetch("https://queue.fal.run/fal-ai/sam-3/image-rle", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Key " + env.FAL_KEY },
        body: JSON.stringify({
          image_url: body.image,
          box_prompts: [{ x_min: body.box.x_min, y_min: body.box.y_min, x_max: body.box.x_max, y_max: body.box.y_max, object_id: 1 }],
          apply_mask: false,
        }),
      });
      if (!sub.ok) return Response.json({ error: "segment upstream " + sub.status }, { status: 502 });
      const j = await sub.json();
      return Response.json({ request_id: j.request_id, status_url: j.status_url, response_url: j.response_url });
    }

    // Masked fill: one element, one instruction, only inside the mask.
    if (url.pathname === "/api/fill" && request.method === "POST") {
      if (!env.FAL_KEY) return Response.json({ error: "render not configured" }, { status: 503 });
      let body;
      try { body = await request.json(); } catch { return new Response("bad json", { status: 400 }); }
      if (!body || !body.image || !body.mask || !body.prompt) return new Response("missing image/mask/prompt", { status: 400 });
      const sub = await fetch("https://queue.fal.run/fal-ai/flux-pro/v1/fill", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Key " + env.FAL_KEY },
        body: JSON.stringify({ image_url: body.image, mask_url: body.mask, prompt: body.prompt, output_format: "jpeg", safety_tolerance: "2" }),
      });
      if (!sub.ok) return Response.json({ error: "fill upstream " + sub.status }, { status: 502 });
      const j = await sub.json();
      return Response.json({ request_id: j.request_id, status_url: j.status_url, response_url: j.response_url });
    }

    // Either side joins the room's WebSocket.
    if (url.pathname === "/api/ws") {
      const code = (url.searchParams.get("code") || "").toUpperCase();
      if (!/^[A-Z0-9]{4,12}$/.test(code)) {
        return new Response("bad session code", { status: 400 });
      }
      return sessionStub(env, code).fetch(request);
    }

    // Everything else is the app itself — solo mode included.
    return new Response(INDEX_HTML, { headers: HTML_HEADERS });
  },
};

export class BuildSession {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.stateLoaded = false;
    this.state = null;
  }

  async loadState() {
    if (!this.stateLoaded) {
      this.state = (await this.ctx.storage.get("state")) || null;
      this.stateLoaded = true;
    }
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/init" && request.method === "POST") {
      const existing = await this.ctx.storage.get("code");
      if (existing) return Response.json({ exists: true });
      const { code } = await request.json();
      await this.ctx.storage.put("code", code);
      return Response.json({ exists: false });
    }

    if (url.pathname === "/state") {
      await this.loadState();
      const exists = !!(await this.ctx.storage.get("code"));
      const archived = await this.ctx.storage.get("archived");
      return Response.json({ exists, state: this.state, archived: !!archived, archivedTs: archived ? archived.ts : null });
    }

    if (url.pathname === "/archive" && request.method === "POST") {
      // One-way door: stamp the record, keep every byte of it, tell every
      // socket the room is closed. Writes are refused from here on.
      this.archived = { ts: Date.now() };
      await this.ctx.storage.put("archived", this.archived);
      await this.loadState();
      const exists = !!(await this.ctx.storage.get("code"));
      const out = JSON.stringify({ type: "hello", state: this.state, exists, archived: true });
      for (const s of this.ctx.getWebSockets()) {
        try { s.send(out); } catch {}
      }
      return Response.json({ ok: true, archived: true });
    }

    if (url.pathname === "/reopen" && request.method === "POST") {
      // One-way door, walked back by the host only: the archive stamp
      // lifts, every byte of the record stays, every socket hears live.
      await this.ctx.storage.delete("archived");
      this.archived = null;
      await this.loadState();
      const exists = !!(await this.ctx.storage.get("code"));
      const out = JSON.stringify({ type: "hello", state: this.state, exists, archived: false });
      for (const s of this.ctx.getWebSockets()) {
        try { s.send(out); } catch {}
      }
      return Response.json({ ok: true, archived: false });
    }

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("expected websocket", { status: 426 });
    }

    await this.loadState();
    const exists = !!(await this.ctx.storage.get("code"));
    const archived = !!(await this.ctx.storage.get("archived"));

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    // New joiners get the current build immediately (null = still empty).
    server.send(JSON.stringify({ type: "hello", state: this.state, exists, archived }));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== "string") return;
    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      return;
    }
    if (msg.type === "sync") {
      // A joiner (or reloader) asking for the snapshot — reply to just
      // this socket. Reliable even if the accept-time hello was lost.
      await this.loadState();
      const exists = !!(await this.ctx.storage.get("code"));
      const archived = !!(await this.ctx.storage.get("archived"));
      try {
        ws.send(JSON.stringify({ type: "hello", state: this.state, exists, archived }));
      } catch {}
      return;
    }
    if (msg.type !== "state" || !msg.state) return;

    await this.loadState();
    if (await this.ctx.storage.get("archived")) {
      // Archived rooms are read-only — refuse the write, say so politely.
      const exists = !!(await this.ctx.storage.get("code"));
      try {
        ws.send(JSON.stringify({ type: "hello", state: this.state, exists, archived: true }));
      } catch {}
      return;
    }
    if (this.state && isRegressiveState(msg.state, this.state) && msg.allowRegression !== true) {
      const exists = !!(await this.ctx.storage.get("code"));
      try {
        ws.send(JSON.stringify({ type: "hello", state: this.state, exists, archived: false, rejected: true }));
      } catch {}
      return;
    }

    this.state = msg.state;
    this.stateLoaded = true;
    await this.ctx.storage.put("state", this.state);

    // Broadcast to every socket in the room except handled client-side
    // via the `from` tag (the sender ignores its own echo).
    const out = JSON.stringify({
      type: "state",
      state: this.state,
      from: msg.clientId || "",
    });
    // getWebSockets() survives hibernation; an in-memory set would not.
    for (const s of this.ctx.getWebSockets()) {
      try {
        s.send(out);
      } catch {}
    }
  }
}

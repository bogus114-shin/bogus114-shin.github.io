// 위험지점 찾기 상시 제안 — 받는 곳 (Cloudflare Worker, 이름 safemap-api)
//
// 시연 사이트(정적 파일)와 따로 있는 작은 서버입니다. 근로자가 suggest.html 에서 보낸 사진·글을 받아
// Cloudflare KV 저장소에 넣고, 중대재해팀이 admin.html 에서 비밀번호로 목록을 봅니다.
//
// Cloudflare 화면에서 한 번 해 둘 것 (자세한 순서는 worker/설치 안내.md):
//   1) KV 저장소 만들기 → 이 Worker 의 Bindings 에 변수 이름 SUGGEST 로 연결
//   2) Variables and Secrets 에 Secret 으로 ADMIN_KEY(관리 페이지 비밀번호) 넣기
//   3) 이 파일 내용을 Worker 「Edit code」에 그대로 붙여 넣고 Deploy
//
// 저장 모양 (KV)
//   s:<id>      제안 한 건 (JSON 글자). metadata 에 목록용 요약
//   p:<id>:<n>  사진 n번째 (JPEG 그대로)

// 이 주소에서 온 요청만 받음 (시연 사이트 · 내 컴퓨터 확인용)
const ORIGINS = [
  "https://safemap-3d.donghuisin69.workers.dev",
  "https://bogus114-shin.github.io",
  "http://localhost:8000",
];

const MAX_PHOTOS = 4;
const MAX_PHOTO_BYTES = 2_000_000; // 한 장 2MB (화면에서 1600px 로 줄여 보내므로 보통 0.3~0.6MB)
const LIMIT = { place: 120, risk: 1000, proposal: 1000, team: 40 };
const STATUS = ["received", "reviewing", "registered", "rejected"]; // 접수 · 검토 중 · 지도 등록 · 반려

export default {
  async fetch(req, env) {
    const cors = corsHeaders(req);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const url = new URL(req.url);
    try {
      if (!env.SUGGEST) return json({ error: "저장소(SUGGEST)가 연결되지 않았어요" }, 500, cors);
      if (url.pathname === "/api/suggest" && req.method === "POST") return await submit(req, env, cors);

      // ↓ 여기부터는 관리 페이지(비밀번호 필요)
      if (!env.ADMIN_KEY || req.headers.get("X-Admin-Key") !== env.ADMIN_KEY) return json({ error: "비밀번호가 맞지 않아요" }, 401, cors);
      if (url.pathname === "/api/list" && req.method === "GET") return await list(env, cors);
      if (url.pathname === "/api/item" && req.method === "GET") return await item(url, env, cors);
      if (url.pathname === "/api/photo" && req.method === "GET") return await photo(url, env, cors);
      if (url.pathname === "/api/status" && req.method === "POST") return await setStatus(req, env, cors);
      if (url.pathname === "/api/delete" && req.method === "POST") return await remove(req, env, cors);
      return json({ error: "없는 주소예요" }, 404, cors);
    } catch (e) {
      return json({ error: "처리 중 오류: " + (e && e.message || e) }, 500, cors);
    }
  },
};

function corsHeaders(req) {
  const o = req.headers.get("Origin");
  const h = { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, X-Admin-Key", "Access-Control-Max-Age": "86400", Vary: "Origin" };
  if (o && ORIGINS.includes(o)) h["Access-Control-Allow-Origin"] = o;
  return h;
}
function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
const clip = (v, n) => String(v || "").replace(/\r\n?/g, "\n").trim().slice(0, n);

// 한국 시각 「2026-12-15 14:03」
function kst(d = new Date()) {
  const k = new Date(d.getTime() + 9 * 3600e3).toISOString();
  return k.slice(0, 10) + " " + k.slice(11, 16);
}

// ── 제안 받기 (누구나) ──
async function submit(req, env, cors) {
  const o = req.headers.get("Origin");
  if (!o || !ORIGINS.includes(o)) return json({ error: "허용되지 않은 곳에서 보낸 요청이에요" }, 403, cors);
  const fd = await req.formData();
  if (clip(fd.get("website"), 10)) return json({ ok: true, id: "-" }, 200, cors); // 자동 등록 프로그램 거르기(사람 눈엔 안 보이는 칸)

  const s = {
    at: kst(),
    team: clip(fd.get("team"), LIMIT.team),
    b: Number(fd.get("b")) || null,
    f: clip(fd.get("f"), 10) || null,
    place: clip(fd.get("place"), LIMIT.place),
    risk: clip(fd.get("risk"), LIMIT.risk),
    proposal: clip(fd.get("proposal"), LIMIT.proposal),
    status: "received",
    memo: "",
    photos: 0,
  };
  if (!s.risk) return json({ error: "위험 내용을 적어 주세요" }, 400, cors);
  if (!s.place && !s.b) return json({ error: "위치를 골라 주세요" }, 400, cors);

  const files = fd.getAll("photo").filter((f) => f && typeof f === "object" && f.size > 0).slice(0, MAX_PHOTOS);
  for (const f of files) {
    if (f.size > MAX_PHOTO_BYTES) return json({ error: "사진 한 장이 너무 커요" }, 413, cors);
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return json({ error: "사진 파일만 올릴 수 있어요" }, 415, cors);
  }

  // 접수번호: 날짜 + 시각(초까지) + 임의 3글자 (예: 20261215-140312-k7q) — 글자 순서 = 받은 순서
  const t = new Date(Date.now() + 9 * 3600e3).toISOString().replace(/[-:]/g, "").slice(0, 15).replace("T", "-");
  const id = t + "-" + Math.random().toString(36).slice(2, 5);
  for (let i = 0; i < files.length; i++) {
    await env.SUGGEST.put(`p:${id}:${i}`, await files[i].arrayBuffer(), { metadata: { type: files[i].type } });
  }
  s.photos = files.length;
  await env.SUGGEST.put("s:" + id, JSON.stringify(s), { metadata: summary(s) });
  return json({ ok: true, id }, 200, cors);
}

// 목록에 보일 요약 (KV metadata 는 1KB 까지라 짧게)
function summary(s) {
  return { at: s.at, st: s.status, team: s.team.slice(0, 20), b: s.b, f: s.f, place: s.place.slice(0, 40), risk: s.risk.slice(0, 80), n: s.photos };
}

// ── 관리 ──
async function list(env, cors) {
  const out = [];
  let cursor;
  do {
    const r = await env.SUGGEST.list({ prefix: "s:", cursor });
    for (const k of r.keys) out.push({ id: k.name.slice(2), ...(k.metadata || {}) });
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  out.sort((a, b) => (a.id < b.id ? 1 : -1)); // 새 것 먼저
  return json({ items: out }, 200, cors);
}

async function item(url, env, cors) {
  const id = url.searchParams.get("id") || "";
  const v = await env.SUGGEST.get("s:" + id);
  if (!v) return json({ error: "없는 제안이에요" }, 404, cors);
  return json({ id, ...JSON.parse(v) }, 200, cors);
}

async function photo(url, env, cors) {
  const id = url.searchParams.get("id") || "";
  const n = Number(url.searchParams.get("n")) || 0;
  const r = await env.SUGGEST.getWithMetadata(`p:${id}:${n}`, { type: "arrayBuffer" });
  if (!r || !r.value) return json({ error: "사진이 없어요" }, 404, cors);
  return new Response(r.value, { headers: { ...cors, "Content-Type": (r.metadata && r.metadata.type) || "image/jpeg", "Cache-Control": "no-store" } });
}

async function setStatus(req, env, cors) {
  const b = await req.json();
  const v = await env.SUGGEST.get("s:" + b.id);
  if (!v) return json({ error: "없는 제안이에요" }, 404, cors);
  const s = JSON.parse(v);
  if (b.status !== undefined) {
    if (!STATUS.includes(b.status)) return json({ error: "처리 단계가 맞지 않아요" }, 400, cors);
    s.status = b.status;
  }
  if (b.memo !== undefined) s.memo = clip(b.memo, 1000);
  await env.SUGGEST.put("s:" + b.id, JSON.stringify(s), { metadata: summary(s) });
  return json({ ok: true }, 200, cors);
}

async function remove(req, env, cors) {
  const b = await req.json();
  const v = await env.SUGGEST.get("s:" + b.id);
  if (!v) return json({ ok: true }, 200, cors);
  const s = JSON.parse(v);
  for (let i = 0; i < (s.photos || 0); i++) await env.SUGGEST.delete(`p:${b.id}:${i}`);
  await env.SUGGEST.delete("s:" + b.id);
  return json({ ok: true }, 200, cors);
}

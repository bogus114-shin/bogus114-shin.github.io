// 상시 제안 접수 목록 (admin.html) — 중대재해팀용
// 비밀번호는 이 창을 닫으면 잊음(sessionStorage). 사진은 비밀번호를 붙여 받아 화면에만 보여 줌
import { CONFIG } from "./config.js";

const API = (CONFIG.suggestApi || "").replace(/\/$/, "");
const KEY = "safemap-admin-key";
const ST = { received: "접수", reviewing: "검토 중", registered: "지도 등록", rejected: "반려" };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let key = sessionStorage.getItem(KEY) || "";
let items = [];
let filter = "all";
const urls = [];

async function api(path, opt = {}) {
  const r = await fetch(API + path, { ...opt, headers: { ...(opt.headers || {}), "X-Admin-Key": key } });
  if (r.status === 401) { logout(); throw new Error("비밀번호가 맞지 않아요"); }
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))).error) || "불러오지 못했어요");
  return r;
}

// ── 들어가기 ──
$("login").addEventListener("submit", async (e) => {
  e.preventDefault();
  key = $("key").value;
  $("login-err").hidden = true;
  try {
    await load();
    sessionStorage.setItem(KEY, key);
  } catch (err) {
    $("login-err").textContent = err.message;
    $("login-err").hidden = false;
  }
});
function logout() {
  key = "";
  sessionStorage.removeItem(KEY);
  $("login").hidden = false;
  $("board").hidden = $("detail").hidden = $("logout").hidden = true;
}
$("logout").addEventListener("click", logout);
$("reload").addEventListener("click", () => load().catch((e) => alert(e.message)));

async function load() {
  const r = await api("/api/list");
  items = (await r.json()).items || [];
  $("login").hidden = true;
  $("board").hidden = $("logout").hidden = false;
  $("detail").hidden = true;
  drawList();
}

// ── 목록 ──
function drawList() {
  const tabs = $("tabs");
  tabs.innerHTML = "";
  const n = (k) => (k === "all" ? items.length : items.filter((x) => x.st === k).length);
  for (const k of ["all", ...Object.keys(ST)]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tab" + (filter === k ? " on" : "");
    b.textContent = `${k === "all" ? "전체" : ST[k]} ${n(k)}`;
    b.onclick = () => { filter = k; drawList(); };
    tabs.append(b);
  }
  const list = items.filter((x) => filter === "all" || x.st === filter);
  $("count").textContent = `${list.length}건`;
  const box = $("items");
  box.innerHTML = list.length ? "" : `<p class="empty">아직 들어온 제안이 없어요</p>`;
  for (const x of list) {
    const d = document.createElement("div");
    d.className = "it";
    d.innerHTML = `<div class="top"><span class="st ${esc(x.st)}">${esc(ST[x.st] || x.st)}</span><span>${esc(x.at)}</span><span>${esc(x.place)}</span>${x.team ? `<span>· ${esc(x.team)}</span>` : ""}${x.n ? `<span>· 📷 ${x.n}</span>` : ""}</div><div class="risk">${esc(x.risk)}</div>`;
    d.onclick = () => openItem(x.id).catch((e) => alert(e.message));
    box.append(d);
  }
}

// ── 한 건 보기 ──
async function openItem(id) {
  const s = await (await api("/api/item?id=" + encodeURIComponent(id))).json();
  urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
  const el = $("detail");
  el.innerHTML = `
    <div class="tools"><button type="button" class="small-btn" id="d-back">← 목록</button><span class="grow"></span><span class="st ${esc(s.status)}">${esc(ST[s.status])}</span></div>
    <h2 style="margin-top:10px">접수번호 ${esc(s.id)}</h2>
    <div class="photos" id="d-photos">${s.photos ? "" : `<p class="empty" style="grid-column:1/-1;padding:10px 0">사진 없음</p>`}</div>
    <dl>
      <dt>받은 때</dt><dd>${esc(s.at)}</dd>
      <dt>위치</dt><dd>${esc(s.place) || "—"}${s.b ? ` <small>(건물 ${esc(s.b)}${s.f ? " · " + esc(s.f) : ""})</small>` : ""}</dd>
      <dt>위험 내용</dt><dd>${esc(s.risk)}</dd>
      <dt>개선 제안</dt><dd>${esc(s.proposal) || "—"}</dd>
      <dt>소속 팀</dt><dd>${esc(s.team) || "—"}</dd>
    </dl>
    <label>처리 메모 <small>(중대재해팀만 봄)</small><textarea id="d-memo" rows="3">${esc(s.memo)}</textarea></label>
    <div class="acts">${Object.keys(ST).map((k) => `<button type="button" class="tab${k === s.status ? " on" : ""}" data-st="${k}">${ST[k]}</button>`).join("")}</div>
    <div class="acts"><button type="button" class="small-btn" id="d-save">메모 저장</button><span class="grow" style="flex:1"></span><button type="button" class="small-btn danger" id="d-del">삭제</button></div>
    <p class="note" style="text-align:left">지도에 올릴 때: 사진의 얼굴·이름표를 가린 뒤 도면 지도의 「위험지점 등록」으로 옮겨 적고, 여기는 「지도 등록」으로 바꿔 두세요.</p>`;
  $("board").hidden = true;
  el.hidden = false;
  scrollTo(0, 0);

  for (let i = 0; i < (s.photos || 0); i++) {
    const blob = await (await api(`/api/photo?id=${encodeURIComponent(id)}&n=${i}`)).blob();
    const u = URL.createObjectURL(blob);
    urls.push(u);
    const a = document.createElement("a");
    a.href = u;
    a.download = `${id}-${i + 1}.jpg`;
    a.title = "누르면 사진을 내려받아요";
    a.innerHTML = `<img alt="사진 ${i + 1}">`;
    a.querySelector("img").src = u;
    $("d-photos").append(a);
  }

  $("d-back").onclick = () => load().catch((e) => alert(e.message));
  const save = async (body) => {
    await api("/api/status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, ...body }) });
  };
  el.querySelectorAll("[data-st]").forEach((b) => (b.onclick = async () => {
    try { await save({ status: b.dataset.st, memo: $("d-memo").value }); await openItem(id); } catch (e) { alert(e.message); }
  }));
  $("d-save").onclick = async () => {
    try { await save({ memo: $("d-memo").value }); $("d-save").textContent = "저장했어요 ✓"; } catch (e) { alert(e.message); }
  };
  $("d-del").onclick = async () => {
    if (!confirm("이 제안과 사진을 지울까요? 되돌릴 수 없어요.")) return;
    try { await api("/api/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }); await load(); } catch (e) { alert(e.message); }
  };
}

if (key) load().catch(() => logout());

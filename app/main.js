// 광교차량기지 3D 지도 · 위험지점 찾기 — 시연 사이트 (PC 화면 전용)
// 보여 주는 것: 배치도(부지·도로) · 건물 15동 · 전차선 · 층별 평면(벽·문·계단·방 이름) · 위험지점(보고서 14건)
// 자료는 data/ 폴더의 JSON 을 읽음 (좌표: 배치도 기준 dm, x=동쪽 y=북쪽 → 3D 는 m, x=동쪽 · y=위 · z=남쪽)
// 움직일 때만 다시 그림
import * as THREE from "three";
import { OrbitControls } from "./vendor/OrbitControls.js";
import { CONFIG } from "./config.js";

const M = 0.1; // dm → m
const WALL_H = 1.3; // 층 평면에서 세우는 벽 높이(m) — 안이 들여다보이게 가슴 높이쯤
const KIND_COLOR = { office: "#93c5fd", shop: "#fdba74", parking: "#cbd5e1", utility: "#86efac", station: "#c4b5fd" };
const KIND_LABEL = { office: "사무·관리", shop: "정비·차량", parking: "주차장", utility: "설비·창고", station: "정거장" };
const SELECT_COLOR = "#ef4444";
const SEV = {
  high: { t: "🟥 즉시개선", short: "즉시개선", c: "#dc2626", bg: "#fee2e2" },
  mid: { t: "🟨 주의관리", short: "주의관리", c: "#f59e0b", bg: "#fef3c7" },
  low: { t: "🟦 환경개선", short: "환경개선", c: "#2563eb", bg: "#dbeafe" },
};
const ST = { received: "접수", reviewing: "현장확인·검토", planned: "조치 계획", done: "조치 완료", rejected: "반려" };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ── 1) 비밀번호 ──
const KEY = "safemap-ok";
async function sha256(t) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function passed() {
  try {
    return sessionStorage.getItem(KEY) === CONFIG.passwordSha256;
  } catch {
    return false;
  }
}
if (!CONFIG.passwordSha256) {
  // 비밀번호를 안 쓰면(config.js 에서 null) 바로 지도 · 「나가기」 단추도 숨김
  $("btn-out").hidden = true;
  start();
} else if (passed()) start();
else {
  $("gate").hidden = false;
  $("pw").focus();
  $("gate-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const h = await sha256($("pw").value);
    if (h !== CONFIG.passwordSha256) {
      $("gate-err").hidden = false;
      return;
    }
    try {
      sessionStorage.setItem(KEY, h);
    } catch {}
    $("gate").hidden = true;
    start();
  });
}
$("btn-out").addEventListener("click", () => {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
  location.reload();
});

// ── 2) 지도 ──
async function start() {
  $("app").hidden = false;
  $("t-title").textContent = CONFIG.title;
  $("t-sub").textContent = CONFIG.subtitle;
  const get = (p) => fetch(p).then((r) => (r.ok ? r.json() : Promise.reject(new Error(p))));
  const [site, blds, cat, hazards] = await Promise.all([
    get("data/site.json"),
    get("data/buildings.json"),
    get("data/catenary.json"),
    get("data/hazards.json").catch(() => []),
  ]);
  const floorCache = {};
  const loadFloor = (b, f) => (floorCache[`${b}-${f}`] ??= get(`data/floors/${b}-${f}.json`));
  const infoOf = (no) => blds.find((x) => x.no === no);

  // 화면 준비
  const box = $("map");
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  box.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#e2e8f0");
  scene.add(new THREE.HemisphereLight("#ffffff", "#8a94a3", 2.0));
  const sun = new THREE.DirectionalLight("#ffffff", 1.4);
  sun.position.set(-200, 400, 300);
  scene.add(sun);
  const cam = new THREE.PerspectiveCamera(40, 1, 1, 6000);
  const ctl = new OrbitControls(cam, renderer.domElement);
  ctl.screenSpacePanning = false; // 끌면 땅을 따라 움직임
  ctl.maxPolarAngle = Math.PI * 0.48; // 땅 밑으로는 안 내려감
  ctl.minDistance = 8;
  ctl.maxDistance = 2500;

  // 그리기 도구
  const shapeOf = (pts) => new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0] * M, p[1] * M)));
  const flatOnGround = (geo, y) => {
    geo.rotateX(-Math.PI / 2); // (x, y) 평면 → 땅 (x, -z)
    geo.translate(0, y, 0);
    return geo;
  };
  const lineGeo = (flat, y) => {
    const a = new Float32Array(Math.floor(flat.length / 4) * 6);
    for (let i = 0, j = 0; i + 3 < flat.length; i += 4) {
      a[j++] = flat[i] * M; a[j++] = y; a[j++] = -flat[i + 1] * M;
      a[j++] = flat[i + 2] * M; a[j++] = y; a[j++] = -flat[i + 3] * M;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(a, 3));
    return g;
  };
  const segs = (flat, y, color, opacity = 1) => new THREE.LineSegments(lineGeo(flat, y), new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
  // 선을 띠로 (전차선)
  const ribbon = (flat, y, w) => {
    const pos = [];
    for (let i = 0; i + 3 < flat.length; i += 4) {
      const ax = flat[i] * M, az = -flat[i + 1] * M, bx = flat[i + 2] * M, bz = -flat[i + 3] * M;
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const nx = (-(bz - az) / l) * (w / 2), nz = ((bx - ax) / l) * (w / 2);
      pos.push(ax + nx, y, az + nz, ax - nx, y, az - nz, bx + nx, y, bz + nz, bx + nx, y, bz + nz, ax - nx, y, az - nz, bx - nx, y, bz - nz);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    return g;
  };
  // 선을 세운 벽으로 (층 평면)
  const walls = (flat, h, t) => {
    const pos = [];
    const quad = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i + 3 < flat.length; i += 4) {
      const ax = flat[i] * M, az = -flat[i + 1] * M, bx = flat[i + 2] * M, bz = -flat[i + 3] * M;
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.05) continue;
      const nx = (-(bz - az) / l) * (t / 2), nz = ((bx - ax) / l) * (t / 2);
      const p = [[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]];
      const lo = (k) => [p[k][0], 0, p[k][1]], hi = (k) => [p[k][0], h, p[k][1]];
      quad(lo(0), lo(1), hi(1), hi(0));
      quad(lo(2), lo(3), hi(3), hi(2));
      quad(lo(1), lo(2), hi(2), hi(1));
      quad(lo(3), lo(0), hi(0), hi(3));
      quad(hi(0), hi(1), hi(2), hi(3));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  };
  const rectMesh = (r, y, color) => {
    const g = flatOnGround(new THREE.PlaneGeometry(Math.abs(r[2] - r[0]) * M, Math.abs(r[3] - r[1]) * M), y);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    m.position.set(((r[0] + r[2]) / 2) * M, 0, (-(r[1] + r[3]) / 2) * M);
    return m;
  };

  // 바닥: 부지 · 도로 · 부지 경계
  const bxs = site.border.map((p) => p[0]), bys = site.border.map((p) => p[1]);
  const siteC = new THREE.Vector3(((Math.min(...bxs) + Math.max(...bxs)) / 2) * M, 0, (-(Math.min(...bys) + Math.max(...bys)) / 2) * M);
  const siteW = (Math.max(...bxs) - Math.min(...bxs)) * M;
  const base = new THREE.Mesh(flatOnGround(new THREE.PlaneGeometry(siteW * 3, siteW * 2), -0.05), new THREE.MeshBasicMaterial({ color: "#e2e8f0" }));
  base.position.set(siteC.x, 0, siteC.z);
  scene.add(base);
  scene.add(new THREE.Mesh(flatOnGround(new THREE.ShapeGeometry(shapeOf(site.border)), 0), new THREE.MeshBasicMaterial({ color: "#f8fafc" })));
  scene.add(segs(site.road, 0.02, "#7aa686"));
  scene.add(segs(site.etc, 0.02, "#94a3b8"));
  const borderFlat = [];
  site.border.forEach((p, i) => {
    const q = site.border[(i + 1) % site.border.length];
    borderFlat.push(p[0], p[1], q[0], q[1]);
  });
  scene.add(segs(borderFlat, 0.05, "#2563eb"));

  // 건물 15동
  const B = [];
  for (const b of site.buildings) {
    const info = infoOf(b.no);
    if (!info) continue;
    const g = new THREE.ExtrudeGeometry(shapeOf(b.pts), { depth: info.height, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({ color: KIND_COLOR[info.kind] || "#cbd5e1" });
    const mesh = new THREE.Mesh(g, mat);
    mesh.userData.no = b.no;
    const grp = new THREE.Group();
    grp.add(mesh, new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), new THREE.LineBasicMaterial({ color: "#475569", transparent: true, opacity: 0.35 })));
    scene.add(grp);
    const cx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length, cy = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length;
    const xs = b.pts.map((p) => p[0]), ys = b.pts.map((p) => p[1]);
    B.push({ no: b.no, info, grp, mesh, mat, base: new THREE.Color(KIND_COLOR[info.kind] || "#cbd5e1"), h: info.height, center: new THREE.Vector3(cx * M, 0, -cy * M), size: Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * M });
  }
  const bOf = (no) => B.find((x) => x.no === no);

  // 전차선 (선로 37개)
  const catGroup = new THREE.Group();
  for (const s of cat.sections) catGroup.add(new THREE.Mesh(ribbon(s.w, 0.06, 0.7), new THREE.MeshBasicMaterial({ color: s.c, side: THREE.DoubleSide })));
  scene.add(catGroup);

  // ── 상태 ──
  // form: 위험지점 등록 양식에 적는 중인 내용(없으면 null) · picking: 지도를 눌러 등록 자리를 찍는 중
  const S = { sel: null, floor: null, floorGroup: null, haz: true, cat: true, hazSel: null, tab: "haz", filter: "all", sev: null, form: null, picking: false };
  let dirty = true;
  let anim = null;

  // 카메라 이동 (부드럽게)
  function flyTo(target, dist, dur = 600) {
    const off = cam.position.clone().sub(ctl.target);
    if (dist) off.setLength(dist);
    anim = { fromT: ctl.target.clone(), fromP: cam.position.clone(), toT: target.clone(), toP: target.clone().add(off), t0: performance.now(), dur };
    dirty = true;
  }
  function viewAll(kind = "all", dur = 600) {
    // 건물 외곽 전체가 화면에 들어오는 거리 (화면 비율·시야각으로 계산)
    const pts = site.buildings.flatMap((b) => b.pts);
    const xs = pts.map((p) => p[0] * M), zs = pts.map((p) => -p[1] * M);
    const c = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...zs) + Math.max(...zs)) / 2);
    const wide = Math.max(...xs) - Math.min(...xs), deep = Math.max(...zs) - Math.min(...zs);
    const vf = (cam.fov * Math.PI) / 360, hf = Math.atan(Math.tan(vf) * cam.aspect);
    // 휴대폰 세로 화면: 동서로 긴 기지를 세로로 돌려 크게 (서쪽에서 동쪽을 바라봄)
    const tall = cam.aspect < 0.8;
    const d = (tall ? Math.max(deep / 2 / Math.tan(hf), (wide / 2 / Math.tan(vf)) * 0.8) : Math.max(wide / 2 / Math.tan(hf), deep / 2 / Math.tan(vf))) * 1.12;
    const toP =
      kind === "top"
        ? c.clone().add(tall ? new THREE.Vector3(-0.01, d, 0) : new THREE.Vector3(0, d, 0.01))
        : c.clone().add(tall ? new THREE.Vector3(-d * 0.7, d * 0.72, 0) : new THREE.Vector3(0, d * 0.72, d * 0.7));
    if (!dur) {
      ctl.target.copy(c);
      cam.position.copy(toP);
      ctl.update();
      dirty = true;
      return;
    }
    anim = { fromT: ctl.target.clone(), fromP: cam.position.clone(), toT: c, toP, t0: performance.now(), dur };
    dirty = true;
  }

  // 건물 고르기 · 층 보기
  function paint() {
    for (const b of B) b.mat.color.copy(b.no === S.sel ? new THREE.Color(SELECT_COLOR) : b.base);
  }
  function clearFloor() {
    if (S.floorGroup) {
      scene.remove(S.floorGroup);
      S.floorGroup.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose?.();
      });
    }
    S.floorGroup = null;
    S.floor = null;
    for (const b of B) b.grp.visible = true;
  }
  function selectBuilding(no, fly = true) {
    clearFloor();
    S.sel = no;
    paint();
    const b = bOf(no);
    if (b && fly) flyTo(new THREE.Vector3(b.center.x, b.h / 2, b.center.z), Math.max(60, b.size * 1.6));
    renderFloorbar();
    rebuildLabels();
  }
  function clearSelection() {
    clearFloor();
    S.sel = null;
    paint();
    renderFloorbar();
    rebuildLabels();
  }
  async function showFloor(no, f, fly = true) {
    const d = await loadFloor(no, f);
    clearFloor();
    S.sel = no;
    S.floor = f;
    paint();
    const g = new THREE.Group();
    if (d.slab?.length) g.add(new THREE.Mesh(flatOnGround(new THREE.ShapeGeometry(shapeOf(d.slab)), 0.03), new THREE.MeshBasicMaterial({ color: "#ffffff" })));
    for (const r of d.stairs || []) g.add(rectMesh(r, 0.04, "#fed7aa"));
    for (const r of d.elev || []) g.add(rectMesh(r, 0.04, "#ddd6fe"));
    if (d.floor?.length) g.add(segs(d.floor, 0.05, "#cbd5e1", 0.55));
    if (d.door?.length) g.add(segs(d.door, 0.06, "#64748b"));
    if (d.pits?.length) g.add(segs(d.pits, 0.07, "#475569"));
    if (d.wall?.length) g.add(new THREE.Mesh(walls(d.wall, WALL_H, 0.18), new THREE.MeshLambertMaterial({ color: "#cbd5e1" })));
    g.userData.rooms = d.rooms || [];
    scene.add(g);
    S.floorGroup = g;
    const b = bOf(no);
    if (b) b.grp.visible = false;
    if (fly && b) flyTo(new THREE.Vector3(b.center.x, 0, b.center.z), Math.max(50, b.size * 1.25));
    renderFloorbar();
    rebuildLabels();
  }
  function renderFloorbar() {
    const bar = $("floorbar");
    const info = S.sel != null ? infoOf(S.sel) : null;
    const fl = info?.planFloors || [];
    if (!fl.length) {
      bar.hidden = true;
      return;
    }
    const label = (code) => info.floors.find((x) => x.code === code)?.label || (code === "PIT" ? "PIT" : code);
    bar.innerHTML = [...fl].reverse().map((c) => `<button type="button" data-f="${c}" class="${S.floor === c ? "on" : ""}">${esc(label(c))}</button>`).join("") + `<button type="button" data-f="" class="${S.floor ? "" : "on"}">건물</button>`;
    bar.hidden = false;
    bar.querySelectorAll("button").forEach((btn) =>
      btn.addEventListener("click", () => (btn.dataset.f ? showFloor(S.sel, btn.dataset.f) : selectBuilding(S.sel)))
    );
  }

  // ── 이름표 · 위험지점 핀 (HTML 을 3D 자리에 붙임) ──
  const labelsBox = $("labels");
  let L = [];
  function hazPos(h) {
    const p = h.place;
    if (!p || !p.pin) return null;
    const x = p.pin[0] * M, z = -p.pin[1] * M;
    if (S.floor) return p.b === S.sel && p.f === S.floor ? new THREE.Vector3(x, 1.6, z) : null;
    const b = p.b != null ? bOf(p.b) : null;
    return new THREE.Vector3(x, b ? b.h + 1.2 : 1.2, z);
  }
  function rebuildLabels() {
    labelsBox.innerHTML = "";
    L = [];
    const add = (el, pos, kind, force = false) => {
      labelsBox.appendChild(el);
      L.push({ el, pos, kind, force });
    };
    // 위험지점 핀
    if (S.haz)
      for (const h of hazards) {
        const pos = hazPos(h);
        if (!pos) continue;
        const sv = SEV[h.severity] || SEV.mid;
        const done = h.status === "done", rej = h.status === "rejected";
        const el = document.createElement("button");
        el.type = "button";
        el.className = "pin" + (S.hazSel === h.no ? " sel" : "");
        el.style.background = rej ? "#e5e7eb" : done ? "#fff" : sv.c;
        el.style.borderColor = rej ? "#9ca3af" : sv.c;
        el.style.color = rej ? "#6b7280" : done ? sv.c : "#fff";
        el.textContent = done ? "✓" : rej ? "–" : "!";
        el.title = h.risk;
        el.dataset.haz = h.no;
        el.addEventListener("click", () => pickHaz(h.no));
        add(el, pos, "pin", true);
      }
    // 등록 중인 자리 (점선 핀)
    if (S.form?.pin) {
      const fb = S.form.b ? bOf(S.form.b) : null;
      const y = S.floor ? 1.6 : fb ? fb.h + 1.2 : 1.2;
      const el = document.createElement("span");
      el.className = "pin draft";
      el.textContent = "＋";
      el.title = "등록할 자리";
      add(el, new THREE.Vector3(S.form.pin[0] * M, y, -S.form.pin[1] * M), "pin", true);
    }
    // 건물 이름
    for (const b of B) {
      if (S.floor && b.no === S.sel) continue;
      const el = document.createElement("button");
      el.type = "button";
      el.className = "lbl bld" + (b.no === S.sel ? " sel" : "");
      el.textContent = b.info.short || b.info.name;
      el.addEventListener("click", () => onBuilding(b.no));
      add(el, new THREE.Vector3(b.center.x, b.h + 0.5, b.center.z), "bld", b.no === S.sel);
    }
    // 방 이름 (층 보기)
    if (S.floorGroup)
      for (const r of S.floorGroup.userData.rooms) {
        const el = document.createElement("span");
        el.className = "lbl room";
        el.textContent = r.t;
        add(el, new THREE.Vector3(r.p[0] * M, 0.4, -r.p[1] * M), "room");
      }
    // 선로 이름 (가까이 볼 때만)
    if (S.cat && !S.floor)
      for (const s of cat.sections) {
        const el = document.createElement("span");
        el.className = "lbl track";
        el.style.background = s.c;
        el.textContent = s.name;
        add(el, new THREE.Vector3(s.p[0] * M, 0.2, -s.p[1] * M), "track");
      }
    dirty = true;
  }
  const v = new THREE.Vector3();
  function placeLabels() {
    const w = box.clientWidth, h = box.clientHeight;
    const near = cam.position.distanceTo(ctl.target) < 320; // 선로 이름은 가까이 볼 때만
    const taken = [];
    const order = { pin: 0, bld: 1, room: 2, track: 3 };
    const list = [...L].sort((a, b) => Number(b.force) - Number(a.force) || order[a.kind] - order[b.kind]);
    for (const it of list) {
      if (it.kind === "track" && !near) {
        it.el.style.visibility = "hidden";
        continue;
      }
      v.copy(it.pos).project(cam);
      const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
      const tw = it.el.offsetWidth, th = it.el.offsetHeight;
      const x0 = x - tw / 2, y0 = y - th / 2;
      const off = v.z > 1 || x < -20 || x > w + 20 || y < -20 || y > h + 20;
      const hit = !it.force && taken.some((k) => x0 < k[2] + 2 && x0 + tw > k[0] - 2 && y0 < k[3] + 1 && y0 + th > k[1] - 1);
      if (off || hit) {
        it.el.style.visibility = "hidden";
        continue;
      }
      taken.push([x0, y0, x0 + tw, y0 + th]);
      it.el.style.visibility = "visible";
      it.el.style.transform = `translate(${Math.round(x0)}px, ${Math.round(y0)}px)`;
    }
  }

  // ── 누르기 (건물) ──
  const ray = new THREE.Raycaster();
  let down = null;
  renderer.domElement.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY, t: performance.now() }));
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || performance.now() - down.t > 400) return (down = null);
    down = null;
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
    const hit = ray.intersectObjects(B.filter((b) => b.grp.visible).map((b) => b.mesh), false)[0];
    if (S.picking) return pickPlace(hit);
    if (hit) onBuilding(hit.object.userData.no);
  });
  // 등록 자리 찍기: 건물을 누르면 그 지붕 자리, 아니면 땅(층 평면) 자리 → dm 좌표
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function pickPlace(hit) {
    const p = hit ? hit.point : ray.ray.intersectPlane(ground, new THREE.Vector3());
    if (!p) return;
    S.form.pin = [Math.round(p.x / M), Math.round(-p.z / M)];
    if (hit && !S.form.b) setFormBuilding(hit.object.userData.no);
    setPicking(false);
    rebuildLabels();
    renderPanel();
  }
  function setPicking(on) {
    S.picking = on;
    box.classList.toggle("picking", on);
  }
  function onBuilding(no) {
    S.tab = "bld";
    S.hazSel = null;
    selectBuilding(no);
    renderPanel();
  }

  // ── 위험지점 고르기 ──
  async function pickHaz(no) {
    const h = hazards.find((x) => x.no === no);
    if (!h) return;
    setSheet(true); // 휴대폰: 지도 아래에 상세창을 엶
    S.form = null;
    setPicking(false);
    S.hazSel = no;
    S.tab = "haz";
    const p = h.place || {};
    const info = p.b != null ? infoOf(p.b) : null;
    if (info && p.f && info.planFloors.includes(p.f) && p.pin) {
      if (S.sel !== p.b || S.floor !== p.f) await showFloor(p.b, p.f, false);
      flyTo(new THREE.Vector3(p.pin[0] * M, 0, -p.pin[1] * M), 45);
    } else if (p.pin) {
      if (S.floor || (p.b != null && S.sel !== p.b)) p.b != null ? selectBuilding(p.b, false) : clearSelection();
      flyTo(new THREE.Vector3(p.pin[0] * M, 0, -p.pin[1] * M), 110);
    } else if (info) selectBuilding(p.b);
    rebuildLabels();
    renderPanel();
  }

  // ── 상세창 ──
  const body = $("panel-body");
  const isOpen = (h) => !["done", "rejected"].includes(h.status);
  const placeText = (h) => {
    const where = [h.zone, h.subzone].filter(Boolean).join(" ");
    const loc = (h.location || "").trim();
    const rest = where && loc.startsWith(where) ? loc.slice(where.length).trim() : loc;
    return [where, rest].filter(Boolean).join(" · ") || "위치 미지정";
  };
  const evLabel = (e) => {
    if (e.kind === "note") return "📢 진행 상황";
    if ((e.note || "").startsWith("📌 배정")) return "📌 배정";
    return { reviewing: "🔍 현장확인", planned: "🛠️ 조치 계획", done: "✅ 조치 완료", rejected: "⛔ 반려", received: "접수" }[e.status] || e.status;
  };
  function renderPanel() {
    $("tab-haz").classList.toggle("on", S.tab === "haz");
    $("tab-bld").classList.toggle("on", S.tab === "bld");
    if (S.tab === "haz") (S.form ? (S.form.out ? renderHazOut() : renderHazForm()) : S.hazSel ? renderHazDetail() : renderHazList());
    else renderBuildings();
    body.scrollTop = 0;
  }
  function renderHazList() {
    const live = hazards.filter((h) => h.status !== "rejected");
    const list = hazards.filter((h) => (S.filter === "all" || (S.filter === "open" ? isOpen(h) : h.status === "done")) && (!S.sev || h.severity === S.sev));
    body.innerHTML = `
      <h2>🦺 위험지점 찾기</h2>
      <p class="muted">근로자 의견(위험지점 찾기 Board)과 합동점검으로 찾은 위험 요인 ${hazards.length}건 · 핀을 누르거나 목록을 누르면 그 자리로 가요</p>
      <button type="button" class="btn dark" id="new-haz">＋ 위험지점 등록</button>
      <div class="summary">${Object.entries(SEV)
        .map(([k, m]) => {
          const n = live.filter((h) => h.severity === k).length, o = live.filter((h) => h.severity === k && isOpen(h)).length;
          return `<button type="button" data-sev="${k}" class="${S.sev === k ? "on" : ""}" style="background:${m.bg};color:${m.c}">${m.t}<b>${o}<small style="font-size:11px"> / ${n}</small></b></button>`;
        })
        .join("")}</div>
      <p class="muted">처리 중 / 전체 (반려 빼고)</p>
      <div class="filters">${[["all", "전체"], ["open", "처리 중"], ["done", "조치 완료"]].map(([k, t]) => `<button type="button" data-filter="${k}" class="${S.filter === k ? "on" : ""}">${t}</button>`).join("")}</div>
      ${list
        .map((h) => {
          const sv = SEV[h.severity] || SEV.mid;
          const img = h.photos[0] || h.afterPhotos[0];
          return `<button type="button" class="item" data-no="${h.no}" style="border-left-color:${sv.c}">
            ${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<span class="noimg">📍</span>`}
            <span style="display:grid;gap:4px;min-width:0">
              <span class="badges"><span class="badge" style="background:${sv.bg};color:${sv.c}">${sv.short}</span><span class="badge">${ST[h.status] || h.status}</span>${h.place?.pin ? "" : `<span class="badge">자리 미지정</span>`}${h._draft ? `<span class="badge draft">미리 보기 · 아직 안 올림</span>` : ""}</span>
              <span class="t">${esc(h.risk)}</span>
              <span class="muted">${esc(placeText(h))}</span>
            </span></button>`;
        })
        .join("")}`;
    body.querySelectorAll("[data-sev]").forEach((b) => b.addEventListener("click", () => ((S.sev = S.sev === b.dataset.sev ? null : b.dataset.sev), renderPanel())));
    body.querySelectorAll("[data-filter]").forEach((b) => b.addEventListener("click", () => ((S.filter = b.dataset.filter), renderPanel())));
    body.querySelectorAll("[data-no]").forEach((b) => b.addEventListener("click", () => pickHaz(Number(b.dataset.no))));
    $("new-haz").addEventListener("click", openForm);
  }
  function renderHazDetail() {
    const h = hazards.find((x) => x.no === S.hazSel);
    const sv = SEV[h.severity] || SEV.mid;
    const cur = { received: 0, reviewing: 1, planned: 2, done: 3, rejected: 3 }[h.status] ?? 0;
    const steps = h.status === "rejected" ? ["접수", "현장확인", "조치 계획", "반려"] : ["접수", "현장확인", "조치 계획", "조치 완료"];
    const photoBlock = (title, list) => (list.length ? `<p class="muted"><b>${title}</b></p><div class="photos">${list.map((u) => `<figure><a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="${title}"></a></figure>`).join("")}</div>` : "");
    body.innerHTML = `
      <button type="button" class="back" id="back">← 위험지점 목록</button>
      <div class="card">
        <div class="badges"><span class="badge" style="background:${sv.bg};color:${sv.c}">${sv.t}</span><span class="badge">${ST[h.status] || h.status}</span>${h.source === "joint" ? `<span class="badge">합동점검 발굴</span>` : ""}${(h.depts || []).map((d) => `<span class="badge">👷 ${esc(d)}</span>`).join("")}</div>
        <h2>${esc(h.risk)}</h2>
        <p class="muted">📍 ${esc(placeText(h))} · 접수 ${esc(h.createdAt)}${h.status === "done" && h.doneAt ? ` · 조치완료일 ${esc(h.doneAt)}` : h.due ? ` · 예정일 ${esc(h.due)}` : ""}</p>
        <div class="steps">${steps.map((t, i) => `<span class="${i < cur ? "done" : i === cur ? "cur" : ""}">${i + 1}. ${t}</span>`).join("")}</div>
        ${h.proposal ? `<p style="background:#fffbeb;border-radius:8px;padding:8px;font-size:13px;white-space:pre-line"><b>💡 조치 계획·제안</b><br>${esc(h.proposal)}</p>` : ""}
        ${h.status === "done" && h.action ? `<p style="background:#f0fdf4;border-radius:8px;padding:8px;font-size:13px"><b>✅ 조치 내용</b><br>${esc(h.action)}</p>` : ""}
        ${photoBlock("📷 현황 사진", h.photos)}
        ${photoBlock("💡 개선 예시·계획", h.planPhotos)}
        ${photoBlock("✅ 조치 완료 사진", h.afterPhotos)}
        ${h.place?.pin ? `<button type="button" class="btn dark" id="goto">🗺️ 지도에서 이 자리 보기</button>` : ""}
      </div>
      <div class="card">
        <p><b>📜 처리 이력</b></p>
        <div class="history">
          <div><div class="when">${esc(h.createdAt)}</div><b>📝 접수</b> ${h.source === "joint" ? "합동점검 추가 발굴" : "근로자 의견 (위험지점 찾기 Board)"}</div>
          ${h.history
            .map((e) => `<div><div class="when">${esc(e.at)}</div><b>${evLabel(e)}</b> ${esc([e.team, e.person].filter(Boolean).join(" · "))}${e.doneAt ? ` · 조치완료일 ${esc(e.doneAt)}` : e.due ? ` · 예정일 ${esc(e.due)}` : ""}${e.note ? `<div>${esc(e.note.replace(/^📌 배정: /, "→ "))}</div>` : ""}</div>`)
            .join("")}
        </div>
      </div>`;
    $("back").addEventListener("click", () => ((S.hazSel = null), rebuildLabels(), renderPanel()));
    $("goto")?.addEventListener("click", () => pickHaz(h.no));
  }
  // ── 위험지점 등록 ──
  // 정적 사이트라 여기서 바로 저장하지는 못함: 양식에 적고 → hazards.json 을 새로 만들어 받고 → 담당자가 GitHub 에 올리면 반영
  // 만든 건은 이 화면에 「미리 보기」로만 더해짐(_draft, 새로고침하면 사라짐)
  const HAZ_KINDS = ["떨어짐", "넘어짐", "부딪힘", "끼임", "무너짐", "베임·찔림", "감전", "화재·폭발", "중독·흡입", "그 밖"];
  const TEAMS = [...new Set(hazards.flatMap((h) => h.depts || []))].sort();
  const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const floorLabel = (info, code) => info?.floors.find((x) => x.code === code)?.label || code || "";
  const nextNo = () => Math.max(0, ...hazards.filter((h) => !(S.form && h._draft && h.no === S.form.no)).map((h) => h.no)) + 1;
  function openForm() {
    S.hazSel = null;
    S.form = { risk: "", severity: "mid", b: S.sel, f: null, subzone: "", location: "", proposal: "", depts: [], deptEtc: "", hazards: [], source: "board", createdAt: today(), photos: "", pin: null, out: false, no: null };
    setFormBuilding(S.sel);
    if (S.floor) S.form.f = S.floor;
    renderPanel();
  }
  function setFormBuilding(no) {
    const info = no != null ? infoOf(no) : null;
    S.form.b = info ? info.no : null;
    S.form.f = info ? (info.floors.some((x) => x.code === "1F") ? "1F" : info.floors[0]?.code ?? null) : null;
  }
  // 양식 → hazards.json 한 건
  function formItem() {
    const F = S.form;
    const info = F.b != null ? infoOf(F.b) : null;
    const zone = info ? info.name : "옥외·선로망";
    const subzone = info ? floorLabel(info, F.f) : F.subzone.trim();
    const list = (t) => t.split(/[,，\n]/).map((x) => x.trim()).filter(Boolean);
    return {
      no: F.no, risk: F.risk.trim(), zone, subzone,
      location: F.location.trim() || [zone, subzone].filter(Boolean).join(" "),
      place: { b: info ? info.no : null, f: info ? F.f : null, pin: F.pin, zone: null },
      severity: F.severity, status: "received", due: null,
      proposal: F.proposal.trim() || null, action: null, reply: null,
      depts: [...F.depts, ...list(F.deptEtc)], hazards: F.hazards,
      source: F.source, createdAt: F.createdAt || today(),
      photos: list(F.photos).map((n) => (n.startsWith("data/") ? n : `data/photos/${n}`)), planPhotos: [], afterPhotos: [],
      history: [],
    };
  }
  const forFile = (v) => JSON.stringify(v, (k, x) => (k.startsWith("_") ? undefined : x)); // 미리 보기 표시(_draft)는 빼고
  function renderHazForm() {
    const F = S.form;
    const info = F.b != null ? infoOf(F.b) : null;
    const opt = (v, t, on) => `<option value="${esc(v)}"${on ? " selected" : ""}>${esc(t)}</option>`;
    const checks = (key, items) => items.map((t) => `<label class="check"><input type="checkbox" data-arr="${key}" value="${esc(t)}"${F[key].includes(t) ? " checked" : ""}> ${esc(t)}</label>`).join("");
    body.innerHTML = `
      <button type="button" class="back" id="back">← 위험지점 목록</button>
      <h2>＋ 위험지점 등록</h2>
      <p class="warn">⚠ 신고자 이름·연락처는 쓰지 마세요. 시연 사이트는 비밀번호만 알면 누구나 봅니다.</p>
      <div class="form">
        <label>위험 내용 <b class="req">*</b><textarea data-k="risk" rows="2" placeholder="예: 계단 끝 미끄럼방지 없음">${esc(F.risk)}</textarea></label>
        <label>위험 등급<select data-k="severity">${Object.entries(SEV).map(([k, m]) => opt(k, m.t, F.severity === k)).join("")}</select></label>
        <div class="row2">
          <label>건물<select data-k="b">${opt("", "옥외·선로망 (건물 밖)", !info)}${blds.map((b) => opt(b.no, `${b.no}. ${b.name}`, info?.no === b.no)).join("")}</select></label>
          ${
            info
              ? `<label>층<select data-k="f">${[...info.floors].reverse().map((x) => opt(x.code, x.label + (info.planFloors.includes(x.code) ? " · 평면" : ""), F.f === x.code)).join("")}</select></label>`
              : `<label>구역<input data-k="subzone" value="${esc(F.subzone)}" placeholder="예: 모터카선"></label>`
          }
        </div>
        <label>세부 위치<input data-k="location" value="${esc(F.location)}" placeholder="예: 정비창 차륜 선반 하단"></label>
        <div class="pickbox">
          <b>📍 지도 자리</b>
          <span class="muted">${F.pin ? `찍음 (${F.pin[0]}, ${F.pin[1]})` : "아직 안 찍음 — 몰라도 등록할 수 있어요"}</span>
          <button type="button" class="btn ${S.picking ? "dark" : ""}" id="pick">${S.picking ? "지도를 눌러 주세요… (그만두기)" : F.pin ? "다시 찍기" : "🗺️ 지도에서 자리 찍기"}</button>
          ${F.pin ? `<button type="button" class="btn" id="unpin">자리 지우기</button>` : ""}
        </div>
        <label>개선 제안<textarea data-k="proposal" rows="2" placeholder="어떻게 고치면 좋을지">${esc(F.proposal)}</textarea></label>
        <div><p class="lab">위험 유형</p><div class="checks">${checks("hazards", HAZ_KINDS)}</div></div>
        <div><p class="lab">담당 팀</p><div class="checks">${checks("depts", TEAMS)}</div>
          <input data-k="deptEtc" value="${esc(F.deptEtc)}" placeholder="그 밖의 팀 (쉼표로 여러 개)" style="margin-top:6px"></div>
        <div class="row2">
          <label>찾은 경로<select data-k="source">${opt("board", "근로자 의견 (Board)", F.source === "board")}${opt("joint", "합동점검 발굴", F.source === "joint")}</select></label>
          <label>접수일<input type="date" data-k="createdAt" value="${esc(F.createdAt)}"></label>
        </div>
        <label>사진 파일 이름 <span class="muted">(있으면 · 쉼표로 여러 개)</span><input data-k="photos" value="${esc(F.photos)}" placeholder="예: 15-before-1.jpg"></label>
        <p id="form-err" class="warn" hidden>위험 내용을 적어 주세요.</p>
        <button type="button" class="btn dark" id="make">등록 내용 만들기</button>
      </div>`;
    body.querySelectorAll("[data-k]").forEach((el) =>
      el.addEventListener(el.tagName === "SELECT" ? "change" : "input", () => {
        const k = el.dataset.k;
        if (k === "b") {
          setFormBuilding(el.value ? Number(el.value) : null);
          renderPanel();
        } else F[k] = el.value;
      })
    );
    body.querySelectorAll("[data-arr]").forEach((el) =>
      el.addEventListener("change", () => {
        const a = F[el.dataset.arr];
        if (el.checked) a.push(el.value);
        else a.splice(a.indexOf(el.value), 1);
      })
    );
    $("back").addEventListener("click", () => ((S.form = null), setPicking(false), rebuildLabels(), renderPanel()));
    $("pick").addEventListener("click", async () => {
      if (S.picking) return setPicking(false), renderPanel();
      // 층 평면이 있는 층이면 그 층을 열고, 아니면 그 건물로 가서 찍기
      if (info && info.planFloors.includes(F.f)) await showFloor(info.no, F.f);
      else if (info) selectBuilding(info.no);
      setPicking(true);
      renderPanel();
    });
    $("unpin")?.addEventListener("click", () => ((F.pin = null), rebuildLabels(), renderPanel()));
    $("make").addEventListener("click", () => {
      if (!F.risk.trim()) {
        $("form-err").hidden = false;
        return;
      }
      setPicking(false);
      const old = hazards.findIndex((h) => h._draft && h.no === F.no);
      if (old >= 0) hazards.splice(old, 1);
      F.no = nextNo();
      hazards.push({ ...formItem(), _draft: true });
      F.out = true;
      rebuildLabels();
      renderPanel();
    });
  }
  function renderHazOut() {
    const item = formItem();
    const drafts = hazards.filter((h) => h._draft).length;
    body.innerHTML = `
      <h2>✅ ${item.no}번 등록 내용을 만들었어요</h2>
      <p class="muted">지금은 이 화면에만 「미리 보기」로 보여요(새로고침하면 사라짐). 사이트에 반영하려면 아래처럼 GitHub 에 올려 주세요.</p>
      <div class="card">
        <button type="button" class="btn dark" id="dl">⬇ hazards.json 받기${drafts > 1 ? ` (새 건 ${drafts}개 포함)` : ""}</button>
        <ol class="howto">
          <li>위 단추로 <b>hazards.json</b> 을 받아요. (지금까지 ${hazards.length - drafts}건 + 새 건)</li>
          <li>GitHub 저장소 → <b>data</b> 폴더 → <b>Add file → Upload files</b> 에 받은 파일을 끌어다 놓아요. 같은 이름이라 원래 파일이 바뀌어요.</li>
          ${item.photos.length ? `<li>사진(${item.photos.map((p) => esc(p.split("/").pop())).join(", ")})은 <b>data/photos</b> 폴더에 같이 올려요. 가로 1600px 이하 JPG.</li>` : ""}
          <li><b>Commit changes</b> → main 에 올리면 1~2분 뒤 시연 사이트에 보여요.</li>
        </ol>
      </div>
      <details class="card"><summary class="muted">한 건만 손으로 붙일 때 (JSON)</summary>
        <textarea id="one" rows="8" readonly>${esc(JSON.stringify(item, null, 2))}</textarea>
        <button type="button" class="btn" id="copy">복사</button>
        <p class="muted">data/hazards.json 맨 끝 <code>]</code> 바로 앞에 쉼표(,)를 찍고 붙여 넣어요. 쉼표·따옴표가 하나라도 틀리면 지도 전체가 안 떠요.</p>
      </details>
      <div class="row2">
        <button type="button" class="btn" id="edit">← 고치기</button>
        <button type="button" class="btn" id="more">＋ 하나 더 등록</button>
      </div>
      ${item.place.pin ? `<button type="button" class="btn" id="see">🗺️ 지도에서 보기</button>` : ""}
      <button type="button" class="back" id="back">← 위험지점 목록</button>`;
    $("dl").addEventListener("click", () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([forFile(hazards)], { type: "application/json" }));
      a.download = "hazards.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    $("copy").addEventListener("click", async () => {
      const t = $("one");
      try {
        await navigator.clipboard.writeText(t.value);
      } catch {
        t.select();
        document.execCommand("copy");
      }
      $("copy").textContent = "복사했어요";
    });
    $("edit").addEventListener("click", () => ((S.form.out = false), renderPanel()));
    $("more").addEventListener("click", openForm);
    $("see")?.addEventListener("click", () => pickHaz(item.no));
    $("back").addEventListener("click", () => ((S.form = null), rebuildLabels(), renderPanel()));
  }

  function renderBuildings() {
    const info = S.sel != null ? infoOf(S.sel) : null;
    if (!info) {
      body.innerHTML = `<h2>🏢 건물 ${blds.length}동</h2><p class="muted">건물을 누르면 그 건물로 가요. 층 평면이 있는 건물은 층을 골라 안을 볼 수 있어요.</p>
        ${blds
          .map((b) => `<button type="button" class="item" data-b="${b.no}" style="border-left-color:${KIND_COLOR[b.kind]};grid-template-columns:1fr"><span style="display:grid;gap:2px"><span class="t">${b.no}. ${esc(b.name)}</span><span class="muted">${KIND_LABEL[b.kind] || ""} · 지상 ${b.above}층${b.below ? ` · 지하 ${b.below}층` : ""}${b.planFloors.length ? ` · 층 평면 ${b.planFloors.length}개` : ""}</span></span></button>`)
          .join("")}`;
      body.querySelectorAll("[data-b]").forEach((x) => x.addEventListener("click", () => onBuilding(Number(x.dataset.b))));
      return;
    }
    const inside = hazards.filter((h) => h.place?.b === info.no);
    const label = (code) => info.floors.find((x) => x.code === code)?.label || code;
    body.innerHTML = `
      <button type="button" class="back" id="back">← 건물 목록</button>
      <div class="card">
        <p class="muted">${info.no}번 · ${KIND_LABEL[info.kind] || ""}</p>
        <h2>${esc(info.name)}</h2>
        <p class="muted">지상 ${info.above}층${info.below ? ` · 지하 ${info.below}층` : ""} · 높이 ${info.height}m${info.gross ? ` · 연면적 ${info.gross.toLocaleString()}㎡` : ""}</p>
        ${info.note ? `<p class="muted">${esc(info.note)}</p>` : ""}
        ${
          info.planFloors.length
            ? `<p><b>층 평면 보기</b></p><div class="floors">${[...info.planFloors].reverse().map((c) => `<button type="button" class="btn ${S.floor === c ? "dark" : ""}" data-f="${c}">${esc(label(c))}</button>`).join("")}</div>`
            : `<p class="muted">이 건물은 층 평면이 아직 없어요.</p>`
        }
      </div>
      <div class="card"><p><b>🦺 이 건물 위험지점 ${inside.length}건</b></p>
        ${inside.length ? inside.map((h) => `<button type="button" class="item" data-no="${h.no}" style="border-left-color:${(SEV[h.severity] || SEV.mid).c};grid-template-columns:1fr"><span style="display:grid;gap:2px"><span class="t">${esc(h.risk)}</span><span class="muted">${(SEV[h.severity] || SEV.mid).short} · ${ST[h.status] || h.status}</span></span></button>`).join("") : `<p class="muted">없어요.</p>`}
      </div>`;
    $("back").addEventListener("click", () => (clearSelection(), renderPanel()));
    body.querySelectorAll("[data-f]").forEach((x) => x.addEventListener("click", () => showFloor(info.no, x.dataset.f).then(renderPanel)));
    body.querySelectorAll("[data-no]").forEach((x) => x.addEventListener("click", () => pickHaz(Number(x.dataset.no))));
  }
  $("tab-haz").addEventListener("click", () => ((S.tab = "haz"), renderPanel()));
  $("tab-bld").addEventListener("click", () => ((S.tab = "bld"), renderPanel()));

  // ── 휴대폰: 처음엔 지도만, 핀을 누르면 지도 · 상세창 분할 ──
  // (PC 화면에서는 class 만 바뀌고 모양은 그대로)
  function setSheet(on) {
    document.body.classList.toggle("sheet", on);
  }
  $("sheet-close").addEventListener("click", () => setSheet(false));
  $("btn-list").addEventListener("click", () => {
    S.tab = "haz";
    S.hazSel = null;
    setSheet(true);
    rebuildLabels();
    renderPanel();
  });

  // ── 위 단추 ──
  const toggle = (id, key, after) =>
    $(id).addEventListener("click", () => {
      S[key] = !S[key];
      $(id).classList.toggle("on", S[key]);
      $(id).setAttribute("aria-pressed", String(S[key]));
      after?.();
      rebuildLabels();
    });
  toggle("chip-haz", "haz");
  toggle("chip-cat", "cat", () => (catGroup.visible = S.cat));
  $("btn-all").addEventListener("click", () => (clearSelection(), viewAll("all"), renderPanel()));
  $("btn-top").addEventListener("click", () => viewAll("top"));

  // ── 크기 · 그리기 ──
  function size() {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    dirty = true;
  }
  new ResizeObserver(size).observe(box);
  size();
  ctl.addEventListener("change", () => (dirty = true));
  viewAll("all", 0);
  rebuildLabels();
  renderPanel();
  (function loop() {
    requestAnimationFrame(loop);
    if (anim) {
      const k = Math.min(1, (performance.now() - anim.t0) / anim.dur), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      ctl.target.lerpVectors(anim.fromT, anim.toT, e);
      cam.position.lerpVectors(anim.fromP, anim.toP, e);
      ctl.update();
      if (k >= 1) anim = null;
      dirty = true;
    }
    if (!dirty) return;
    dirty = false;
    renderer.render(scene, cam);
    placeLabels();
  })();
  $("loading").hidden = true;
  window.__safemap = { S, pickHaz, showFloor, selectBuilding }; // 화면 검사용
  // 현장에 붙인 QR (주소 끝 ?h=번호) 로 들어오면 그 위험지점을 바로 엶
  const q = new URLSearchParams(location.search);
  const qNo = Number(q.get("h"));
  if (qNo && hazards.some((h) => h.no === qNo)) pickHaz(qNo);
  else if (q.has("list")) {
    // 실사 3D 화면의 「📋 목록」·등급 안내 → 휴대폰에서 목록을 바로 엶 (sev=등급, filter=done 이면 걸러서)
    if (SEV[q.get("sev")]) S.sev = q.get("sev");
    if (["all", "open", "done"].includes(q.get("filter"))) S.filter = q.get("filter");
    setSheet(true);
    renderPanel();
  }
}

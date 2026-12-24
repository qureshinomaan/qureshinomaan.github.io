// SPDX-License-Identifier: GPL-3.0-only
/* The page's visual. A flat pane shows what the video gives: outlines of the hand, the object and its support.
 * Sight lines run from the video camera through the outlines to the shapes recovered on the table, and a robot
 * arm repeats the motion. The solver (skills-from-video.js) can run live in a worker.
 *
 * Agents: see window.skillsFromVideo, or https://qureshinomaan.github.io/skills-from-video/llms.txt */
import * as THREE from "three";
import { intrinsics, gripperPath, toCSV, cite as bibtex } from "./skills-from-video.js";
import { Arm, plan, limbs } from "./arm.js";

const root = document.getElementById("sfv"), HERE = new URL("./", import.meta.url), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const add = (p, ...k) => { p.append(...k); return p; }, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const button = (text, cls, act) => { const b = el("button", cls, text); b.type = "button"; b.addEventListener("click", act); return b; };
const INK = { object: "#f6b25c", hand: "#a9d18e", support: "#86b3d9", line: "#f4ecd8" }, V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const ACTIONS = { pull_left_to_right: "Pull left to right", pull_right_to_left: "Pull right to left", push_left_to_right: "Push left to right", push_right_to_left: "Push right to left", pick_up: "Pick up", put_next_to: "Put next to", put_in_front_of: "Put in front of", put_behind: "Put behind", put_onto: "Put onto" };
const SPELL = { tecup: "teacup", cockies: "cookies", laddle: "ladle", deodarant: "deodorant", "allumunium ingot": "aluminium ingot", "usb modem": "USB modem", "tv remote": "TV remote", specs: "glasses", "sun glasses": "sunglasses", "wrist watch": "wristwatch" };
const word = (s) => SPELL[s] || s, titleOf = (c) => ACTIONS[c.action] ? `${ACTIONS[c.action]}: ${word(c.names.object)}${c.names.static ? ", " + word(c.names.static) : ""}` : c.title || "Your clip";

/* ---------- data ---------- */
const DB = { clips: [], by: new Map() };
const three = (a, k = 1000) => { const o = []; for (let i = 0; i < a.length; i += 3) o.push([a[i] / k, a[i + 1] / k, a[i + 2] / k]); return o; };
const four = (a) => { const o = []; for (let i = 0; i < a.length; i += 4) { const q = [a[i], a[i + 1], a[i + 2], a[i + 3]], l = Math.hypot(...q) || 1; o.push(q.map((v) => v / l)); } return o; };
const side = (s) => ({ camera: { tilt: s.cam[0], height: s.cam[1] }, object: { size: s.size.map((v) => v / 1000), position: three(s.op), quaternion: four(s.oq) }, hand: { position: three(s.hp), quaternion: four(s.hq) }, support: s.sup ? { position: s.sup.slice(0, 3).map((v) => v / 1000), yaw: s.sup[3] / 1000, size: s.sup.slice(4).map((v) => v / 1000) } : null });
async function data() {
  if (DB.ready) return DB.ready;
  return DB.ready = (async () => {
    const [a, b] = await Promise.all(["clips.json", "motions.json"].map((f) => fetch(new URL(f, HERE)).then((r) => { if (!r.ok) throw new Error(f + " did not load"); return r.json(); })));
    for (const c of a.clips) {
      const n = c.box.length, clip = { id: c.id, action: c.action, names: { object: c.object, static: c.support }, fps: a.fps, width: c.w, height: c.h, frames: Array.from({ length: n }, (_, i) => ({ hand: c.hand[i] || null, object: c.box[i] || null, static: c.rest ? c.rest[i] || null : null, contact: i >= c.contact[0] && i <= c.contact[1] })) };
      const m = b.motions.find((x) => x.id === c.id), held = [...m.held].map((v) => v === "1");
      const on = clip.frames.map((f, i) => !!f.hand || held[i]); DB.by.set(c.id, { clip, ok: { frames: !!m.ok[0], physics: !!m.ok[1] }, motion: { ...side(m.physics), fps: a.fps, held, seen: [on.indexOf(true), on.lastIndexOf(true)], events: m.ev.map(([t, h]) => ({ t, held: !!h })), loss: m.loss, image: { width: c.w, height: c.h, ...intrinsics(clip) }, plain: { ...side(m.frames), held: clip.frames.map((f) => f.contact) } } }); DB.clips.push(c.id);
    }
    return DB;
  })();
}

/* ---------- geometry shared by the drawing code ---------- */
const matQ = ([w, x, y, z]) => [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
const corners = (p, q, s) => { const R = matQ(q), o = []; for (let i = 0; i < 8; i++) { const u = [i & 1 ? .5 : -.5, i & 2 ? .5 : -.5, i & 4 ? .5 : -.5]; o.push([0, 1, 2].map((k) => p[k] + R[3 * k] * u[0] * s[0] + R[3 * k + 1] * u[1] * s[1] + R[3 * k + 2] * u[2] * s[2])); } return o; };
const FACES = [[0, 2, 4, 6], [1, 3, 5, 7], [0, 1, 4, 5], [2, 3, 6, 7], [0, 1, 2, 3], [4, 5, 6, 7]];
const under = (m, i) => { const c = corners(m.object.position[i], m.object.quaternion[i], m.object.size); let best = null; for (const f of FACES) { const z = f.map((k) => c[k][2]), s = z.reduce((a, b) => a + b, 0); if (!best || s < best.s) best = { s, lo: Math.min(...z), hi: Math.max(...z) }; } return best; }, bottom = (m, i) => under(m, i).lo;
function surface(m, i) {                                 // what is under the object, and how far below its lowest point
  const p = m.object.position[i], b = bottom(m, i), s = m.support; if (s) { const c = Math.cos(s.yaw), n = Math.sin(s.yaw), dx = p[0] - s.position[0], dy = p[1] - s.position[1]; if (Math.abs(c * dx + n * dy) < s.size[0] * .6 && Math.abs(-n * dx + c * dy) < s.size[1] * .6 && b > s.size[2] - .05) return { on: "support", gap: b - s.size[2] }; }
  return { on: "table", gap: b };
}
const project = (cam, K, p) => { const s = Math.sin(cam.tilt), c = Math.cos(cam.tilt), z = p[2] - cam.height, d = p[1] * c - z * s; return d < .03 ? null : [K.cx + K.fx * p[0] / d, K.cy - K.fy * (p[1] * s + z * c) / d]; };
function hull(P) { P = P.filter(Boolean).sort((a, b) => a[0] - b[0] || a[1] - b[1]); const t = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), h = (l) => { const r = []; for (const p of l) { while (r.length > 1 && t(r[r.length - 2], r[r.length - 1], p) <= 0) r.pop(); r.push(p); } r.pop(); return r; }; return P.length < 3 ? P : [...h(P), ...h([...P].reverse())]; }
const armPoints = (p, q) => { const R = matQ(q), o = []; for (const z of [0, .1, .2, .3, .4]) for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, x = .04 * Math.cos(a), y = .04 * Math.sin(a); o.push([0, 1, 2].map((k) => p[k] + R[3 * k] * x + R[3 * k + 1] * y + R[3 * k + 2] * z)); } return o; };

/* ---------- page elements ---------- */
const ui = {}, S = { id: null, mode: "physics", who: "robot", eye: 0, eyeTo: 0, t: 0, playing: !calm, az: 0, el: .5, hold: 0, busy: null, own: null };
function build() {
  root.textContent = ""; const stage = ui.stage = el("div", "sfv-stage"); ui.gl = el("canvas"); ui.gl.setAttribute("role", "img"); ui.gl.setAttribute("aria-label", "A video camera's view as a flat pane, the 3D shapes recovered from it on a table, and a robot arm repeating the motion");
  ui.status = el("p", "sfv-status"); ui.title = el("b"); ui.now = el("span"); add(ui.status, ui.title, ui.now); ui.inset = el("canvas"); ui.paneTag = el("figcaption", null, "The video, as outlines"); ui.fig = add(el("figure", "sfv-inset"), ui.inset, ui.paneTag); ui.inset.setAttribute("role", "img"); ui.inset.setAttribute("aria-label", "The video as the solver sees it: boxes for the hand, the object and its support, with the recovered shapes dashed over them"); ui.gapTag = el("span", "sfv-tag sfv-gap");
  ui.gate = el("div", "sfv-gate"); ui.gate.style.setProperty("--poster", `url("${root.dataset.poster}")`); ui.note = el("span", null, "Loading the table and the robot, about 0.5 MB"); add(ui.gate, ui.note); add(stage, ui.gl, ui.gapTag, ui.status, ui.fig, ui.gate);
  const bar = el("div", "sfv-bar"); ui.play = button("Pause", "sfv-main", () => play(!S.playing)); ui.time = el("input"); Object.assign(ui.time, { type: "range", min: 0, max: 1000, value: 0 }); ui.time.setAttribute("aria-label", "Time in the clip"); ui.time.addEventListener("input", () => { play(false); S.t = ui.time.value / 1000 * length(); wake(); });
  ui.clock = el("output", "sfv-clock"); add(bar, ui.play, ui.time, ui.clock);
  const seg = (name, opts, pick) => { const g = el("div", "sfv-seg"); g.setAttribute("role", "group"); g.setAttribute("aria-label", name); const bs = opts.map(([v, t]) => { const b = button(t, null, () => pick(v)); b.dataset.v = v; return b; }); add(g, ...bs); g.show = (v) => bs.forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === v)); return g; };
  const row = el("div", "sfv-row"); ui.mode = seg("Physics", [["physics", "With physics"], ["frames", "Without"]], (v) => setMode(v)); ui.who = seg("Who moves the object", [["robot", "Robot"], ["hand", "Hand"]], (v) => { S.who = v; sync(); }); ui.eye = button("Through the video camera", null, () => { S.eyeTo = S.eyeTo ? 0 : 1; sync(); });
  ui.solve = button("Solve it live", null, () => { if (S.busy) S.busy.stop(); else solveLive().catch(() => {}); }); ui.json = button("Gripper path, JSON", null, () => save("json")); ui.csv = button("CSV", null, () => save("csv")); add(row, ui.mode, ui.who, ui.eye, ui.solve, add(el("div", "sfv-seg"), ui.json, ui.csv));
  ui.work = el("p", "sfv-work"); ui.work.setAttribute("aria-live", "polite"); ui.wall = el("div", "sfv-wall"); ui.sum = el("p", "sfv-sum"); ui.own = el("div", "sfv-own"); add(root, stage, bar, row, ui.work, ui.sum, ui.wall, ui.own); import("./own.js").then((o) => { S.ownKit = o; ui.ownUi = o.mount(ui.own); }).catch(() => {});
  sync();
}
function wall() {                                        // 54 small charts: the object's height above the table through each clip
  ui.cells = new Map(); for (const [a, label] of Object.entries(ACTIONS)) {
    const row = el("div", "sfv-act"); add(row, el("h3", null, label)); const g = el("div", "sfv-cells");
    for (const id of DB.clips.filter((k) => DB.by.get(k).clip.action === a)) { const c = DB.by.get(id).clip, b = button("", "sfv-cell", () => { load(id); ui.stage.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" }); }), cv = el("canvas"); cv.width = 200; cv.height = 92; add(b, cv, el("span", null, word(c.names.object))); g.append(b); ui.cells.set(id, b); } add(row, g); ui.wall.append(row);
  }
  paintWall(1);
}
const heights = (id, mode) => { const r = DB.by.get(id), k = "_h" + mode; if (!r[k]) { const m = mode === "physics" ? r.motion : r.motion.plain; r[k] = m.object.position.map((_, i) => { const u = under(m, i); return [u.lo, u.hi]; }); } return r[k]; };
let wallAt = 1, wallTo = 1, wallRaf = 0;
function paintWall(u) {
  for (const [id, b] of ui.cells) {
    const r = DB.by.get(id), A = heights(id, "frames"), B = heights(id, "physics"), n = A.length, cv = b.firstChild, g = cv.getContext("2d"), W = cv.width, H = cv.height, T = H * .74, y = (h) => T - clamp(h, -.07, .2) / .27 * H * .96, x = (i) => 4 + i / (n - 1) * (W - 8), good = r.ok[u > .5 ? "physics" : "frames"], at = (i, k) => mix(A[i][k], B[i][k], u);
    g.clearRect(0, 0, W, H); g.fillStyle = "#ffffff10"; g.fillRect(0, T, W, H - T);
    const F = r.clip.frames, e0 = F.findIndex((f) => f.contact), e1 = n - 1 - [...F].reverse().findIndex((f) => f.contact), hot = good ? INK.object : "#ff8f7a"; g.lineJoin = "round"; g.lineWidth = 3.5;
    for (const [a, z, col] of [[0, e0, "#b9cbc9"], [e0, e1, hot], [e1, n - 1, "#b9cbc9"]]) { if (z <= a) continue; g.fillStyle = g.strokeStyle = col; g.beginPath(); for (let i = a; i <= z; i++) g[i === a ? "moveTo" : "lineTo"](x(i), y(at(i, 0))); for (let i = z; i >= a; i--) g.lineTo(x(i), y(at(i, 1))); g.closePath(); g.globalAlpha = .42; g.fill(); g.globalAlpha = 1; g.stroke(); }
    g.fillStyle = "#ffffff70"; g.fillRect(0, T - 1, W, 2);
    b.classList.toggle("bad", !good); b.setAttribute("aria-label", `${titleOf(r.clip)}. ${good ? "Passes" : "Does not pass"} the paper's check ${u > .5 ? "with" : "without"} physics.`); b.setAttribute("aria-pressed", id === S.id);
  }
  const k = DB.clips.filter((id) => DB.by.get(id).ok[u > .5 ? "physics" : "frames"]).length; ui.sum.textContent = ""; add(ui.sum, el("b", null, `${k} of ${DB.clips.length} clips pass the paper\u2019s check ${u > .5 ? "with" : "without"} physics.`), " Each strip is the underside of the object through one clip, seen from the side, coloured while the hand holds it. A thin strip on the line lies flat on the table. Pick any clip to watch it.");
}
function morphWall() { cancelAnimationFrame(wallRaf); if (!ui.cells) return; const from = wallAt, t0 = performance.now(), f = (t) => { const u = calm ? 1 : ease((t - t0) / 700); wallAt = mix(from, wallTo, u); paintWall(wallAt); if (u < 1) wallRaf = requestAnimationFrame(f); }; wallRaf = requestAnimationFrame(f); }

/* ---------- the scene ---------- */
const G = {};
function table() {                                       // a dark top with a 10 cm grid
  const c = el("canvas"); c.width = c.height = 1024; const g = c.getContext("2d"); g.fillStyle = "#1c4a5c"; g.fillRect(0, 0, 1024, 1024); const px = 1024 / 2.4;
  for (let i = -12; i <= 12; i++) { const a = 512 + i * .1 * px; g.fillStyle = i % 5 ? "#ffffff10" : "#ffffff26"; g.fillRect(a - .75, 0, 1.5, 1024); g.fillRect(0, a - .75, 1024, 1.5); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function light(r) {                                      // a small studio to reflect
  const s = new THREE.Scene(), b = (w, h, x, y, z, c, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  s.background = new THREE.Color("#0c2a33"); b(5, 3, 0, -5, 4, "#ffe2ac", 5); b(3, 5, -6, 1, 3, "#a9d3e6", 2.4); b(6, 6, 0, 0, 7, "#fff3dc", 1.8); b(4, 2, 6, 3, 2, "#6fb4c9", 1.6); const p = new THREE.PMREMGenerator(r), e = p.fromScene(s, .04).texture; p.dispose(); return e;
}
function scene() {
  const r = G.r = new THREE.WebGLRenderer({ canvas: ui.gl, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: false }); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1;
  const s = G.s = new THREE.Scene(); s.background = new THREE.Color("#0a222a"); s.fog = new THREE.Fog("#0a222a", 1.9, 4.2); s.environment = light(r); s.environmentIntensity = .75; G.cam = new THREE.PerspectiveCamera(40, 1, .02, 20); G.cam.up.set(0, 0, 1);
  const key = G.key = new THREE.SpotLight("#ffefd9", 20, 0, .62, .8, 1.7); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -.0004; key.shadow.normalBias = .006; key.shadow.radius = 5; key.shadow.camera.near = .8; key.shadow.camera.far = 5; s.add(key, key.target); const rim = G.rim = new THREE.DirectionalLight("#9fd0e6", .9); s.add(rim, rim.target);
  G.top = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, .045, 96), [new THREE.MeshStandardMaterial({ color: "#16373f", roughness: .7 }), new THREE.MeshStandardMaterial({ map: table(), roughness: .78 }), new THREE.MeshStandardMaterial({ color: "#16373f" })]); G.top.rotation.x = Math.PI / 2; G.top.position.z = -.0225; G.top.receiveShadow = true; s.add(G.top);
  const solid = (c, o = 1) => new THREE.MeshStandardMaterial({ color: c, roughness: .5, transparent: o < 1, opacity: o, depthWrite: o > .5 }), edge = (c, o = 1) => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: o }), cube = new THREE.BoxGeometry(1, 1, 1), wire = new THREE.EdgesGeometry(cube);
  const crate = (c, e, o) => { const g = new THREE.Group(), m = new THREE.Mesh(cube, solid(c, o)); m.castShadow = m.receiveShadow = true; g.add(m, new THREE.LineSegments(wire, edge(e))); s.add(g); return g; };
  G.obj = crate(INK.object, "#ffe6bd", .86); G.sup = crate("#5b8bb3", "#c7def2", .92); const cyl = new THREE.CylinderGeometry(.04, .04, .4, 40, 1); cyl.rotateX(Math.PI / 2); cyl.translate(0, 0, .2); G.hand = new THREE.Group(); const hm = new THREE.Mesh(cyl, solid(INK.hand, .82)); hm.castShadow = true; G.hand.add(hm); const tip = new THREE.Mesh(new THREE.SphereGeometry(.008, 16, 12), new THREE.MeshBasicMaterial({ color: "#f2ffe6" })); G.hand.add(tip); s.add(G.hand);
  G.arm = new Arm(); G.stand = new THREE.Group(); G.stand.add(G.arm.root); const plinth = new THREE.Mesh(new THREE.CylinderGeometry(.13, .14, .012, 48), new THREE.MeshStandardMaterial({ color: "#1b2226", roughness: .6 })); plinth.rotation.x = Math.PI / 2; plinth.position.set(-.04, 0, .006); plinth.receiveShadow = true; G.stand.add(plinth); s.add(G.stand);
  /* the video camera, its pane and the sight lines */
  G.eye = new THREE.Group(); const dark = new THREE.MeshStandardMaterial({ color: "#39484e", roughness: .45, metalness: .2 }), body = new THREE.Mesh(new THREE.BoxGeometry(.062, .042, .034), dark), lens = new THREE.Mesh(new THREE.CylinderGeometry(.013, .015, .026, 28), dark), glass = new THREE.Mesh(new THREE.CircleGeometry(.0105, 24), new THREE.MeshStandardMaterial({ color: "#5ea7c9", roughness: .1, metalness: .6 })); body.position.z = .03; lens.rotation.x = Math.PI / 2; glass.position.z = -.0135; glass.rotation.y = Math.PI; G.eye.add(body, lens, glass, new THREE.LineSegments(new THREE.EdgesGeometry(body.geometry).translate(0, 0, .03), edge("#dfe9e6", .5))); s.add(G.eye);
  G.sheet = el("canvas"); G.sheetTex = new THREE.CanvasTexture(G.sheet); G.sheetTex.colorSpace = THREE.SRGBColorSpace; G.sheetTex.generateMipmaps = true; G.sheetTex.minFilter = THREE.LinearMipmapLinearFilter; G.sheetTex.anisotropy = 8; G.pane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: G.sheetTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, fog: false })); G.pane.renderOrder = 5; G.eye.add(G.pane);
  const lines = (n, c, o) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 6), 3)); const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, fog: false })); l.frustumCulled = false; l.renderOrder = 4; s.add(l); return l; };
  G.sight = lines(4, INK.object, .5); G.sightHand = lines(1, INK.hand, .55); G.frustum = lines(4, "#dfe9e6", .16); G.drop = lines(1, "#ff8f7a", .95);
  G.trail = new THREE.Group(); s.add(G.trail); G.ghosts = new THREE.Group(); s.add(G.ghosts); for (let i = 0; i < 9; i++) { const g = new THREE.LineSegments(wire, edge(INK.object, .28)); G.ghosts.add(g); } G.ghosts.visible = false;
}
const setQ = (o, q) => o.quaternion.set(q[1], q[2], q[3], q[0]);
function ribbon(m, tips) {                               // the path of the fingertips, bright while something is held
  G.trail.clear(); const n = tips.length, held = m.held; if (n < 3) return; const pts = tips.map((p) => (p.isVector3 ? p.clone() : V3(...p))); let a = 0;
  for (let i = 1; i <= n; i++) if (i === n || held[i] !== held[a]) { const seg = pts.slice(Math.max(0, a - 1), i); if (seg.length > 1) { const c = new THREE.CatmullRomCurve3(seg, false, "centripetal"), g = new THREE.TubeGeometry(c, seg.length * 5, held[a] ? .0032 : .0018, 8), t = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: held[a] ? "#ffd08a" : "#cfe0dc", transparent: true, opacity: held[a] ? .95 : .45 })); G.trail.add(t); } a = i; }
}
const cur = () => (S.id === "own" ? S.own : DB.by.get(S.id)), motion = () => { const r = cur(); return S.live || (S.mode === "physics" ? r.motion : r.motion.plain); }, frames = () => cur().clip.frames.length, length = () => (frames() - 1) / cur().clip.fps;
function set() {                                         // rebuild what depends on the clip or the mode
  if (!G.r) return; const m = motion(), c = cur().clip, K = cur().motion.image; G.obj.scale.set(...m.object.size); G.sup.visible = !!m.support; if (m.support) { G.sup.scale.set(...m.support.size); G.sup.position.set(...m.support.position); G.sup.rotation.set(0, 0, m.support.yaw); }
  const cam = m.camera, q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V3(1, 0, 0), V3(0, Math.sin(cam.tilt), Math.cos(cam.tilt)), V3(0, -Math.cos(cam.tilt), Math.sin(cam.tilt)))); G.eye.position.set(0, 0, cam.height); G.eye.quaternion.copy(q); const fwd = V3(0, 0, -1).applyQuaternion(q), room = Math.min(...m.object.position.flatMap((p, i) => (i % 3 ? [] : corners(p, m.object.quaternion[i], m.object.size))).concat(m.support ? corners(m.support.position, [1, 0, 0, 0], m.support.size) : []).map((c) => V3(...c).sub(G.eye.position).dot(fwd))), d = G.depth = clamp(room * .72, .07, .3); G.pane.position.set(0, 0, -d); G.pane.scale.set(d * c.width / K.fx, d * c.height / K.fy, 1);
  G.sheet.width = 854; G.sheet.height = Math.round(854 * c.height / c.width); ui.inset.style.aspectRatio = `${c.width} / ${c.height}`; ui.fig.classList.toggle("tall", c.height > c.width); G.sheetTex.dispose(); G.sheetI = -1; const P = (u, v, z) => V3((u - K.cx) / K.fx * z, -(v - K.cy) / K.fy * z, -z).applyQuaternion(q).add(G.eye.position), fr = G.frustum.geometry.attributes.position; [[0, 0], [c.width, 0], [c.width, c.height], [0, c.height]].forEach(([u, v], i) => { const b = P(u, v, d); fr.setXYZ(2 * i, 0, 0, cam.height); fr.setXYZ(2 * i + 1, b.x, b.y, b.z); }); fr.needsUpdate = true; G.toPane = P;
  G.plan = S.live ? G.plan : plan({ ...m, held: m.held }, m.held); G.stand.position.copy(G.plan.base); G.stand.rotation.z = G.plan.yaw; paths();
  /* what has to stay in the picture */
  const o = m.object.position.filter((_, i) => i % 3 === 0).map((p) => V3(...p)), solids = m.object.position.flatMap((p, i) => (i % 4 ? [] : corners(p, m.object.quaternion[i], m.object.size))).concat(m.support ? corners(m.support.position, [Math.cos(m.support.yaw / 2), 0, 0, Math.sin(m.support.yaw / 2)], m.support.size) : []).map((p) => V3(...p)), pane = [[0, 0], [c.width, 0], [c.width, c.height], [0, c.height]].map(([u, v]) => P(u, v, d)), B = G.plan.base; G.fitHand = [V3(-.05, 0, cam.height + .05), V3(.05, -.05, cam.height + .05), ...pane, ...solids, ...m.hand.position.filter((_, i) => c.frames[i].hand && i % 3 === 0).map((p) => V3(...p))]; const L = limbs(G.plan), pad = (p, r, z = r) => [V3(r, 0, 0), V3(-r, 0, 0), V3(0, r, 0), V3(0, -r, 0), V3(0, 0, z)].map((v) => v.add(p)); G.fitRobot = [...G.fitHand, ...pad(B, .14, 0), ...L.flatMap((l) => l.line.slice(1).flatMap((p) => pad(p, .075)))];
  if (!S.live) { S.homeTo = viewpoint(m, L, P, fwd, c); if (S.home == null || S.cut || calm) S.home = S.homeTo; S.cut = false;
    const R = V3(-Math.sin(S.homeTo), Math.cos(S.homeTo), 0), xs = G.fitRobot.map((p) => p.dot(R)); ui.stage.classList.toggle("flip", B.dot(R) > (Math.min(...xs) + Math.max(...xs)) / 2); }      // the inset goes where the arm is not
  const mid = new THREE.Box3().setFromPoints(G.fitRobot).getCenter(V3(0, 0, 0)); const lamp = (o, back, right, z) => { const a = S.homeTo; o.position.set(mid.x + back * Math.cos(a) - right * Math.sin(a), mid.y + back * Math.sin(a) + right * Math.cos(a), z); }; if (!S.live) { lamp(G.key, .8, -1.15, 2.1); lamp(G.rim, -1.5, 1.2, 1.1); } G.key.target.position.set(mid.x, mid.y, 0); G.top.position.x = mid.x; G.top.position.y = mid.y; wake();
}
function viewpoint(m, arm, P, fwd, c) {                 // look from where the pane, the object and the arm hide each other least
  const wide = clamp((ui.gl.clientWidth || 16) / (ui.gl.clientHeight || 9), .8, 2.2), grid = [.1, .37, .63, .9], quad = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => P(u * c.width, v * c.height, G.depth)), pane = grid.flatMap((u) => grid.map((v) => P(u * c.width, v * c.height, G.depth))), r = Math.hypot(...m.object.size) / 2.6;
  const links = (l) => l.slice(1).flatMap((p, k) => [.33, .66, 1].map((u) => l[k].clone().lerp(p, u))).slice(0, -3), body = arm.map(({ i }) => [m.object.position[i], ...corners(m.object.position[i], m.object.quaternion[i], m.object.size)].map((p) => V3(...p)).concat(G.plan.tip[i], G.plan.tip[i].clone().add(V3(0, 0, .1))));
  let best = 0, top = -1e9; for (let k = 0; k < 48; k++) {
    const a = k * Math.PI / 24, back = V3(Math.cos(.5) * Math.cos(a), Math.cos(.5) * Math.sin(a), Math.sin(.5)), right = V3(-Math.sin(a), Math.cos(a), 0), up = back.clone().cross(right), flat = (p) => [p.dot(right), p.dot(up), p.dot(back)], far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]), Q = pane.map(flat), E = quad.map(flat), all = G.fitRobot.map(flat), depth = E.reduce((s, e) => s + e[2] / 4, 0);
    const inside = (p) => { let s = 0; for (let j = 0; j < 4; j++) { const e = E[j], f = E[(j + 1) % 4]; s += Math.sign((f[0] - e[0]) * (p[1] - e[1]) - (f[1] - e[1]) * (p[0] - e[0])); } return Math.abs(s) === 4; };
    let hidden = 0, covered = 0, blocked = 0; arm.forEach(({ line }, j) => { const T = body[j].map(flat), o = T[0], B = links(line).map(flat); hidden += Math.max(0, ...B.map((b) => (b[2] > o[2] ? 1 - far(b, o) / (r + .1) : 0))); covered += T.filter((t) => t[2] < depth && inside(t)).length / T.length; blocked += Q.filter((q) => (o[2] > q[2] && far(q, o) < r) || B.some((b) => b[2] > q[2] && far(b, q) < .075)).length / Q.length; });
    const n = arm.length, span = (j) => Math.max(...all.map((p) => p[j])) - Math.min(...all.map((p) => p[j])), size = Math.max(span(0) / wide, span(1)), face = -fwd.dot(back), sup = m.support ? flat(V3(...m.support.position)) : null, end = sup && flat(V3(...m.object.position[m.object.position.length - 1]));
    const v = .3 * clamp(face, -.3, .6) + .45 * Math.min(.5, Math.abs(face)) - 1.1 * hidden / n - .85 * covered / n - .8 * blocked / n - .8 * size - (sup && sup[2] > end[2] ? .1 : 0); if (v > top) { top = v; best = a; }
  }
  return best;
}
function paths() { const m = motion(); ribbon(m, S.who === "robot" && !S.live ? G.plan.tip : m.hand.position); }
function draw(g, W, H, i, t) {                          // frame i of the video: what the solver was given, and dashed over it the shapes it found
  const r = cur(), c = r.clip, m = motion(), f = c.frames[i], k = W / c.width, K = r.motion.image; g.clearRect(0, 0, W, H); g.setLineDash([]);
  if (r.shots) g.drawImage(r.shots[i], 0, 0, W, H); else { g.fillStyle = "#0b2a33e6"; g.fillRect(0, 0, W, H); }
  const rect = (b, ink, a) => { if (!b) return; g.globalAlpha = a; g.fillStyle = ink; g.fillRect(b[0] * k, b[1] * k, (b[2] - b[0]) * k, (b[3] - b[1]) * k); g.globalAlpha = 1; g.lineWidth = 5 * t; g.strokeStyle = ink; g.strokeRect(b[0] * k + 2 * t, b[1] * k + 2 * t, (b[2] - b[0]) * k - 4 * t, (b[3] - b[1]) * k - 4 * t); };
  const a = r.shots ? .14 : .42; rect(f.static, INK.support, a); rect(f.object, INK.object, a); rect(f.hand, INK.hand, a * .85);
  const path = (P) => { const h = hull(P); if (h.length < 3) return; g.beginPath(); h.forEach((p, j) => g[j ? "lineTo" : "moveTo"](p[0] * k, p[1] * k)); g.closePath(); g.stroke(); }; g.lineWidth = 3 * t; g.strokeStyle = "#fffaf0"; g.setLineDash([10 * t, 8 * t]);
  if (m.support) path(corners(m.support.position, [Math.cos(m.support.yaw / 2), 0, 0, Math.sin(m.support.yaw / 2)], m.support.size).map((p) => project(m.camera, K, p))); path(corners(m.object.position[i], m.object.quaternion[i], m.object.size).map((p) => project(m.camera, K, p))); path(armPoints(m.hand.position[i], m.hand.quaternion[i]).map((p) => project(m.camera, K, p))); g.setLineDash([]);
}
function sheet(i) {                                      // the same picture twice: on the pane in the scene, and flat in the corner
  const d = Math.min(devicePixelRatio || 1, 2), w = Math.round(ui.inset.clientWidth * d); if (G.sheetI === i && G.insetW === w && !S.live) return; G.sheetI = i; const g = G.sheet.getContext("2d"), W = G.sheet.width, H = G.sheet.height; draw(g, W, H, i, 1); g.lineWidth = 4; g.strokeStyle = "#dfe9e6cc"; g.strokeRect(2, 2, W - 4, H - 4); G.sheetTex.needsUpdate = true;
  if (w) { G.insetW = w; const h = Math.round(w * H / W); if (ui.inset.width !== w || ui.inset.height !== h) { ui.inset.width = w; ui.inset.height = h; } draw(ui.inset.getContext("2d"), w, h, i, w / 854 * Math.max(1, 1.9 * 854 * d / 5 / w)); }
}
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), tmp = V3(0, 0, 0);
function pose() {
  const m = motion(), n = frames(), f = clamp(S.t * cur().clip.fps, 0, n - 1), i = Math.min(n - 2, Math.floor(f)), u = f - i, near = Math.round(f), at = (l) => [0, 1, 2].map((k) => mix(l[i][k], l[i + 1][k], u)), turn = (l, o) => { qa.set(l[i][1], l[i][2], l[i][3], l[i][0]); qb.set(l[i + 1][1], l[i + 1][2], l[i + 1][3], l[i + 1][0]); o.quaternion.copy(qa.slerp(qb, u)); };
  const p = at(m.object.position); G.obj.position.set(...p); turn(m.object.quaternion, G.obj); const h = at(m.hand.position); G.hand.position.set(...h); turn(m.hand.quaternion, G.hand); const robot = S.who === "robot" && !S.live; G.hand.visible = !robot; G.stand.visible = robot; if (robot) { const a = G.plan.joints[i], b = G.plan.joints[i + 1]; G.arm.set(a.map((v, k) => mix(v, b[k], u)), mix(G.plan.gap[i], G.plan.gap[i + 1], u)); }
  sheet(near); const s = surface(m, near), held = m.held[near], cm = Math.abs(s.gap * 100), C = corners(p, m.object.quaternion[near], m.object.size), what = s.on === "table" ? "the table" : "the " + (word(cur().clip.names?.static) || "other object");
  const un = under(m, near), lean = un.hi - un.lo > .03 && un.hi - un.lo > .22 * Math.max(...m.object.size), off = Math.abs(s.gap) > .009, words = held ? (s.gap > .012 ? `Lifted, ${cm.toFixed(0)} cm up` : s.gap < -.012 ? `Held, ${cm.toFixed(0)} cm inside ${what}` : "Held, sliding on " + what) : !off ? (lean ? "Balanced on one edge" : "Resting on " + what) : s.gap > 0 ? (S.mode === "physics" ? "Let go, landing" : `Floating ${cm.toFixed(0)} cm above ${what}`) : `${Math.max(1, cm).toFixed(0)} cm inside ${what}`; if (ui.now.textContent !== words) ui.now.textContent = words; ui.now.classList.toggle("bad", (off || lean) && !held && S.mode !== "physics" || s.gap < -.012);
  /* sight lines through the outline's corners to the object */
  const b = cur().clip.frames[near].object, l = G.sight.geometry.attributes.position, H = m.camera.height, scr = C.map((c) => project(m.camera, cur().motion.image, c)); G.sight.visible = !!b; if (b) { const want = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]; want.forEach((w, k) => { let j = 0, d = 1e9; scr.forEach((q, e) => { if (!q) return; const v = Math.hypot(q[0] - w[0], q[1] - w[1]); if (v < d) { d = v; j = e; } }); l.setXYZ(2 * k, 0, 0, H); l.setXYZ(2 * k + 1, ...C[j]); }); l.needsUpdate = true; }
  const hb = cur().clip.frames[near].hand, l2 = G.sightHand.geometry.attributes.position; G.sightHand.visible = !!hb; l2.setXYZ(0, 0, 0, H); l2.setXYZ(1, ...h); l2.needsUpdate = true;
  const low = C.reduce((a, c) => (c[2] < a[2] ? c : a)), base = low[2] - s.gap, dl = G.drop.geometry.attributes.position; G.drop.visible = off && (!held || s.gap < 0) && S.mode !== "physics"; dl.setXYZ(0, low[0], low[1], base); dl.setXYZ(1, low[0], low[1], low[2]); dl.needsUpdate = true; G.gapAt = G.drop.visible ? V3(low[0], low[1], (base + low[2]) / 2) : null; ui.gapTag.textContent = G.drop.visible ? `${cm.toFixed(0)} cm` : "";
  G.ghosts.visible = !!S.live; if (S.live) G.ghosts.children.forEach((g, k) => { const j = Math.round(k / 8 * (n - 1)); g.position.set(...m.object.position[j]); setQ(g, m.object.quaternion[j]); g.scale.set(...m.object.size); });
  ui.time.value = Math.round(f / (n - 1) * 1000); ui.clock.textContent = `${(f / cur().clip.fps).toFixed(1)} s`; ui.time.style.setProperty("--at", f / (n - 1));
}
function look() {
  const w = ui.gl.clientWidth || 1, h = ui.gl.clientHeight || 1, dpr = Math.min(devicePixelRatio || 1, w > 1400 ? 1.5 : 2); if (G.w !== w || G.h !== h) { G.w = w; G.h = h; G.r.setPixelRatio(dpr); G.r.setSize(w, h, false); }
  const e = ease(S.eye), K = cur().motion.image, c = cur().clip, fpx = h / 2 / Math.tan(17 * Math.PI / 180), az = S.home + S.az, el = S.el, back = V3(Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)), right = V3(-Math.sin(az), Math.cos(az), 0), up = back.clone().cross(right), sc = Math.min(w / c.width, h / c.height) * .94;
  /* smallest distance that keeps every point inside the margins */
  const solve = (pts) => { const L = -w / 2 + (w < 700 ? 14 : 34), R = -L, T = h / 2 - (w < 700 ? 56 : 30), Bm = -h / 2 + (w < 700 ? 18 : 26), q = pts.map((p) => [p.dot(right), p.dot(up), p.dot(back)]); let D = 1, x = 0, y = 0; const fit = (k, lo, hi, D) => { let a = -1e9, b = 1e9; for (const p of q) { const z = (D - p[2]) / fpx; a = Math.max(a, p[k] - hi * z); b = Math.min(b, p[k] - lo * z); } return [a, b]; }; let lo = .2, hi = 9; for (let i = 0; i < 26; i++) { D = (lo + hi) / 2; const X = fit(0, L, R, D), Y = fit(1, Bm, T, D); if (q.every((p) => D - p[2] > .05) && X[0] <= X[1] && Y[0] <= Y[1]) { hi = D; x = (X[0] + X[1]) / 2; y = (Y[0] + Y[1]) / 2; } else lo = D; } return right.clone().multiplyScalar(x).addScaledVector(up, y).addScaledVector(back, hi); };
  const near = S.who === "robot" || S.live ? 1 : 0; G.mixFit = G.mixFit == null || calm ? near : G.mixFit + clamp(near - G.mixFit, -.05, .05); if (Math.abs(G.mixFit - near) > 1e-3) wake(); const mf = ease(G.mixFit), A = mf <= 0 ? solve(G.fitHand) : mf >= 1 ? solve(G.fitRobot) : solve(G.fitHand).lerp(solve(G.fitRobot), mf), q0 = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, back));
  G.cam.position.copy(A).lerp(G.eye.position, e); G.cam.quaternion.copy(q0).slerp(G.eye.quaternion, e); const fx = mix(fpx, K.fx * sc, e), fy = mix(fpx, K.fy * sc, e), n = .02, F = 20, P = G.cam.projectionMatrix; P.set(2 * fx / w, 0, 0, 0, 0, 2 * fy / h, 0, 0, 0, 0, -(F + n) / (F - n), -2 * F * n / (F - n), 0, 0, -1, 0); G.cam.projectionMatrixInverse.copy(P).invert(); G.cam.updateMatrixWorld();
  G.eye.children.forEach((o) => { if (o !== G.pane) o.visible = e < .6; }); G.pane.material.opacity = cur().shots ? mix(1, .5, e) : mix(1, .62, e); for (const l of [G.sight, G.sightHand, G.frustum]) l.material.opacity = (l === G.frustum ? .16 : .5) * (1 - e); if (e > .97) G.sight.visible = G.sightHand.visible = false; G.trail.visible = e < .5;
  const tag = (t, p, dx, dy, on) => { if (!on || !p) { t.style.opacity = 0; return; } tmp.copy(p).project(G.cam); t.style.opacity = tmp.z < 1 ? 1 : 0; t.style.transform = `translate(${clamp((tmp.x + 1) / 2 * w + dx, 8, w - (t.offsetWidth || 0) - 8).toFixed(1)}px, ${((1 - tmp.y) / 2 * h + dy).toFixed(1)}px)`; }; ui.fig.style.opacity = 1 - e; tag(ui.gapTag, G.gapAt, 8, -10, e < .5);
}
let raf = 0, last = 0, seen = true; const wake = () => { if (!raf && G.r && S.id) raf = requestAnimationFrame(tick); };
function tick(t) {
  raf = 0; const dt = Math.min(.06, (t - last) / 1000 || 0); last = t; if (!seen || document.hidden || S.rest) return; let more = false;
  if (S.playing && !S.live) { S.hold = Math.max(0, S.hold - dt); if (!S.hold) { S.t += dt * .8; if (S.t > length()) { if (S.t > length() + .9) { S.t = 0; S.hold = .5; } } } more = true; } if (S.eye !== S.eyeTo) { S.eye = calm ? S.eyeTo : S.eye + clamp(S.eyeTo - S.eye, -dt / .9, dt / .9); more = true; } const turn = Math.atan2(Math.sin(S.homeTo - S.home), Math.cos(S.homeTo - S.home)); if (Math.abs(turn) > 1e-3) { S.home += turn * (1 - Math.exp(-dt * 3.5)); more = true; } if (S.drift && S.playing && !calm) { S.az = .07 * Math.sin(t / 5200); }
  pose(); look(); G.r.render(G.s, G.cam); if (more || S.live) wake();
}
function sync() { ui.mode.show(S.mode); ui.who.show(S.who); ui.eye.setAttribute("aria-pressed", !!S.eyeTo); ui.play.textContent = S.playing ? "Pause" : "Play"; ui.solve.textContent = S.busy ? "Stop" : "Solve it live"; if (S.id) { const r = cur(); ui.title.textContent = titleOf(r.clip); const c = r.clip.frames, a = c.findIndex((f) => f.contact), z = c.length - 1 - [...c].reverse().findIndex((f) => f.contact); ui.time.style.setProperty("--a", a / (c.length - 1)); ui.time.style.setProperty("--b", z / (c.length - 1)); ui.paneTag.textContent = r.shots ? "Your video" : "The video, as outlines"; if (G.r) paths(); wake(); } if (ui.cells) for (const [id, b] of ui.cells) b.setAttribute("aria-pressed", id === S.id); }
function play(on) { S.playing = on; if (on && S.t >= length() - .01) S.t = 0; sync(); wake(); }
function setMode(v) { S.mode = v; wallTo = v === "physics" ? 1 : 0; morphWall(); if (S.id && G.r) { set(); } sync(); }
function load(id) { if (id !== "own" && !DB.by.has(id)) throw new Error("No clip " + id); if (S.busy) S.busy.stop(); S.id = id; S.live = null; S.t = 0; S.hold = .3; S.cut = true; ui.work.textContent = ""; if (G.r) set(); sync(); return state(); }

/* ---------- the solver, live ---------- */
function runSolver(clip, options, onProgress) {
  let w, stop; const p = new Promise((ok, no) => { w = new Worker(new URL("skills-from-video.js", HERE), { type: "module" }); stop = () => { w.terminate(); no(new Error("stopped")); }; w.onmessage = ({ data }) => { if (data.progress) onProgress && onProgress(data.progress); else { w.terminate(); data.error ? no(new Error(data.error)) : ok(data.motion); } }; w.onerror = (e) => { w.terminate(); no(new Error(e.message || "the solver did not start")); }; w.postMessage({ clip, options }); }); return { promise: p, stop };
}
async function solveLive() {
  if (S.busy) return; const r = cur(), t0 = performance.now(); ui.work.textContent = "Fitting each frame on its own"; const job = S.busy = runSolver(r.clip, { report: 4 }, (p) => { if (p.motion) { S.live = { ...p.motion, held: p.motion.held }; ui.work.textContent = `Step ${p.iteration} of up to ${p.of}. Misfit ${p.loss.toFixed(2)}`; set(); } }); sync();
  try { const m = await job.promise; r.motion = { ...m, image: r.motion.image }; if (r.ok) delete r._hphysics; S.live = null; S.busy = null; S.mode = "physics"; S.t = 0; set(); play(true); ui.work.textContent = `Solved in ${((performance.now() - t0) / 1000).toFixed(1)} s on this device, ${m.iterations} steps.`; return m; }
  catch (e) { S.live = null; S.busy = null; set(); ui.work.textContent = e.message === "stopped" ? "" : "The solver could not run here: " + e.message; throw e; } finally { sync(); }
}

/* ---------- output, agents ---------- */
const pathOf = (rate = 0) => ({ clip: titleOf(cur().clip), source: "https://qureshinomaan.github.io/papers/skills-from-video-differentiable-physics/", ...gripperPath(cur().motion, { rate }) });
function save(kind) { const g = pathOf(), t = kind === "csv" ? toCSV(g) : JSON.stringify(g, null, 1), a = el("a"); a.href = URL.createObjectURL(new Blob([t], { type: kind === "csv" ? "text/csv" : "application/json" })); a.download = `gripper-path-${S.id}.${kind}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
const cite = (f = "bibtex") => f === "text" ? "Vladimir Petrik, Mohammad Nomaan Qureshi, Josef Sivic and Makarand Tapaswi. \u201CLearning Object Manipulation Skills from Video via Approximate Differentiable Physics.\u201D 2022 IEEE/RSJ International Conference on Intelligent Robots and Systems (IROS), pp. 7375\u20137382. doi:10.1109/IROS47612.2022.9982084" : f === "json" ? { title: "Learning Object Manipulation Skills from Video via Approximate Differentiable Physics", authors: ["Vladimir Petrik", "Mohammad Nomaan Qureshi", "Josef Sivic", "Makarand Tapaswi"], venue: "IROS 2022", doi: "10.1109/IROS47612.2022.9982084", arxiv: "2208.01960" } : bibtex();
function state() { if (!S.id) return { ready: false }; const r = cur(), m = S.mode === "physics" ? r.motion : r.motion.plain, i = clamp(Math.round(S.t * r.clip.fps), 0, frames() - 1), s = surface(m, i), r3 = (v) => v.map((x) => +x.toFixed(3)); return { ready: true, clip: S.id, title: titleOf(r.clip), mode: S.mode, time: +S.t.toFixed(2), seconds: +length().toFixed(2), playing: S.playing, held: !!m.held[i], hand: r3(m.hand.position[i]), object: { position: r3(m.object.position[i]), size: r3(m.object.size), above: s.on, gap: +s.gap.toFixed(3) }, support: m.support ? { position: r3(m.support.position), size: r3(m.support.size) } : null, passesPaperCheck: r.ok || null }; }
export { root, ui, S, G, DB, load, set, sync, play, setMode, runSolver, solveLive, state, pathOf, cite, start, titleOf, wake, el, add, button, data, paintWall, api };

/* window.skillsFromVideo: the same controls for scripts and agents, also offered as WebMCP tools */
const ready = () => start(), brief = (m) => ({ misfit: +m.loss.toFixed(2), steps: m.iterations, seconds: +m.seconds.toFixed(1) });
const api = {
  start, state, cite, clips: async () => { await data(); return DB.clips.map((id) => { const r = DB.by.get(id); return { id, title: titleOf(r.clip), action: r.clip.action, passesPaperCheck: r.ok }; }); },
  load: async (id) => { await ready(); return load(String(id)); }, setPhysics: async (on) => { await ready(); setMode(on ? "physics" : "frames"); return state(); }, show: async (who) => { await ready(); S.who = who === "hand" ? "hand" : "robot"; sync(); return state(); },
  play: () => { play(true); return state(); }, pause: () => { play(false); return state(); }, seek: (t) => { play(false); S.t = clamp(+t || 0, 0, length()); wake(); return state(); },
  solve: async () => { await ready(); return { ...brief(await solveLive()), state: state() }; },
  path: async ({ rate = 0, format = "json" } = {}) => { await ready(); const g = pathOf(rate); return format === "csv" ? toCSV(g) : g; },
  solveBoxes: async (clip) => { await ready(); const c = { fps: 12, title: "Clip from boxes", action: null, ...clip, names: { object: "object", static: clip.frames.some((f) => f.static) ? "other object" : undefined } }, m = await runSolver(c, {}).promise; S.own = { clip: c, motion: m }; S.mode = "physics"; load("own"); return { ...brief(m), state: state() }; },
  solveVideo: async (src, options) => { await ready(); const o = await import("./own.js"), r = await o.solveVideo(src, options); return { ...r, state: state() }; },
  image: async (what = "stage") => { await ready(); if (!G.r) throw new Error("No picture: this browser has no WebGL 2."); G.sheetI = -1; pose(); if (what === "pane") return G.sheet.toDataURL("image/jpeg", .85); look(); G.r.render(G.s, G.cam); return ui.gl.toDataURL("image/jpeg", .85); }
};
function offer() {
  if (typeof window === "undefined") return; window.skillsFromVideo = api; const obj = (properties = {}, required = []) => ({ type: "object", properties, required, additionalProperties: false }), num = (description) => ({ type: "number", description }), str = (description) => ({ type: "string", description }), box = (description) => ({ type: "array", items: { type: "number" }, minItems: 4, maxItems: 4, description });
  const T = [
    ["skills_from_video_state", "What the page shows now: the clip, whether physics is on, the time, where the hand and object are (metres, z up), and whether the object is held or floating.", obj(), async () => { await ready(); return state(); }, true],
    ["skills_from_video_clips", "The 54 benchmark clips of the paper with their actions and whether this page's solver passes the paper's check on each, with and without physics.", obj(), () => api.clips(), true],
    ["skills_from_video_load", "Show one clip. Set physics to false to see each frame fitted on its own.", obj({ id: str("Clip id from skills_from_video_clips"), physics: { type: "boolean" } }, ["id"]), async (a) => { await api.load(a.id); return a.physics == null ? state() : api.setPhysics(a.physics); }],
    ["skills_from_video_solve", "Run the solver again on the clip being shown, live in this browser. Takes a few seconds.", obj(), () => api.solve()],
    ["skills_from_video_path", "The recovered gripper path of the clip being shown: time, position in metres, quaternion (w, x, y, z) and open or closed.", obj({ rate: num("Samples per second. 0 keeps the video's frame rate"), format: { type: "string", enum: ["json", "csv"] } }), (a) => api.path(a), true],
    ["skills_from_video_solve_boxes", "Work out a 3D motion from your own per-frame boxes. frames: [{ hand, object, static, contact }], boxes [x1, y1, x2, y2] in pixels or null, contact true while the hand holds the object. About 12 frames a second.", obj({ width: num("Picture width in pixels"), height: num("Picture height in pixels"), fps: num("Frames per second, about 12"), frames: { type: "array", items: { type: "object" } } }, ["width", "height", "frames"]), (a) => api.solveBoxes(a)],
    ["skills_from_video_solve_video", "Beta. Load a short video from an address that allows cross-site reading, follow the object marked by a box, and work out the 3D motion.", obj({ url: str("Address of an MP4 or WebM video"), object: box("The object at the start of the clip: [left, top, right, bottom] as fractions of the picture, 0 to 1"), support: box("Optional: the thing it ends up on or beside"), at: num("Second at which the clip starts"), seconds: num("Length to use, 5 at most") }, ["url", "object"]), ({ url, ...o }) => api.solveVideo(url, o)],
    ["skills_from_video_cite", "Citation for the paper (IROS 2022) as BibTeX, text or JSON.", obj({ format: { type: "string", enum: ["bibtex", "text", "json"] } }), (a) => cite(a.format), true]
  ], ctx = document.modelContext || navigator.modelContext; api.tools = T.map(([name, description, inputSchema]) => ({ name, description, inputSchema }));
  if (ctx?.registerTool) for (const [name, description, inputSchema, run, ro] of T) try { Promise.resolve(ctx.registerTool({ name, description, inputSchema, annotations: { readOnlyHint: !!ro }, execute: async (a) => { const r = await run(a || {}); return typeof r === "string" ? r : JSON.stringify(r); } })).catch(() => {}); } catch { /* an older or stricter browser: window.skillsFromVideo still works */ }
}

let starting;
function start() {                                       // without WebGL the clips, the solver and the files still work, only the picture is missing
  return starting ||= (async () => {
    try { await data(); wall(); } catch (e) { starting = null; ui.note.textContent = "The clips could not load. Check the connection and reload the page."; throw e; }
    try { scene(); S.drift = true; } catch (e) { console.warn(e); ui.note.textContent = "The 3D view needs WebGL 2, which is off in this browser. The clips, the solver and the files below still work."; for (const b of [ui.play, ui.time, ui.eye, ...ui.who.children]) b.disabled = true; S.playing = false; }
    load(S.id || "3074"); if (G.r) ui.gate.classList.add("gone"); return state();
  })();
}
if (root) {
  offer(); build(); let drag = null; ui.stage.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) return; drag = { x: e.clientX, y: e.clientY, az: S.az, el: S.el, touch: e.pointerType === "touch" }; S.drift = false; ui.stage.setPointerCapture(e.pointerId); }); ui.stage.addEventListener("pointermove", (e) => { if (!drag) return; S.az = drag.az - (e.clientX - drag.x) * .006; if (!drag.touch) S.el = clamp(drag.el + (e.clientY - drag.y) * .004, .08, 1.35); wake(); }); for (const k of ["pointerup", "pointercancel"]) ui.stage.addEventListener(k, () => { drag = null; });
  new IntersectionObserver((l) => { seen = l[0].isIntersecting; if (seen) { start().catch(() => {}); wake(); } }, { rootMargin: "300px" }).observe(ui.stage); new ResizeObserver(() => wake()).observe(ui.stage); document.addEventListener("visibilitychange", wake);
}

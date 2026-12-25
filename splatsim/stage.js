/* SplatSim in the browser: five robots as Gaussian splats. Every splat rides on one link of its robot, so moving the
 * joints moves the photo-like robot. The pick-and-place motions were recorded in MuJoCo with real contact and friction.
 * Agents: see window.splatsim, or https://qureshinomaan.github.io/splatsim/llms.txt */
import * as THREE from "three";

const root = document.getElementById("splatsim-stage"), DATA = new URL("./robots/", import.meta.url);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (x, a, b) => Math.min(b, Math.max(a, x)), DEG = Math.PI / 180;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, small = Math.min(innerWidth, screen.width || 9999) < 760;
const NAMES = ["ur5", "franka", "yam", "aloha", "so101"], LABEL = { ur5: "UR5", franka: "Franka", yam: "YAM \u00d7 2", aloha: "ALOHA 2", so101: "SO-101" };
const CAMS = { front: "Front", top: "Top", wrist: "Wrist", left_wrist: "Left wrist", right_wrist: "Right wrist", low: "Low", view: "View" };
const INK = [[0.98, 0.42, 0.36], [0.98, 0.70, 0.28], [0.90, 0.87, 0.36], [0.45, 0.82, 0.48], [0.30, 0.78, 0.78], [0.36, 0.62, 0.98], [0.66, 0.52, 0.98], [0.95, 0.50, 0.80]];

let Spark, renderer, spark, scene, world, camera, visible = true, raf = 0, last = 0, starting = null;
const S = { mode: "all", cam: "orbit", links: false, time: 0, demo: null, hold: 0, job: null, busy: false };
const json = async (f) => { const r = await fetch(new URL(f, DATA)); if (!r.ok) throw new Error("Could not load " + f); return r.json(); };
const bytes = {}, grab = (f) => (bytes[f] ||= fetch(new URL(f, DATA)).then((r) => { if (!r.ok) throw new Error("Could not load " + f); return r.arrayBuffer(); }));
async function splats(f, opt = {}) { const m = new Spark.SplatMesh({ fileBytes: new Uint8Array(await grab(f)).slice(), fileType: "spz", ...opt }); await m.initialized; return m; }

/** Recorded motion: 16-bit numbers in base64. */
function unpack(p) { const b = atob(p.data), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); const a = new Int16Array(u.buffer), k = p.top / 32767; return { frames: p.frames, at(t, out) { const f = clamp(t, 0, p.frames - 1), i = Math.min(Math.floor(f), p.frames - 2 < 0 ? 0 : p.frames - 2), w = f - i, n = p.width; for (let j = 0; j < n; j++) out[j] = (a[i * n + j] * (1 - w) + a[Math.min(i + 1, p.frames - 1) * n + j] * w) * k; return out; }, width: p.width }; }

/* ---------- a robot ---------- */
class Robot {
  constructor(spec, mesh, links) {
    this.spec = spec; this.mesh = mesh; this.q = new Float64Array(spec.joints.length); this.grip = spec.arms.map(() => 1);
    this.P = spec.bodies.map(() => V()); this.Q = spec.bodies.map(() => new THREE.Quaternion());
    this.B = spec.bodies.map((b) => ({ p: V(...b.pos), q: quat(b.quat), j: [] }));
    spec.joints.forEach((j, i) => this.B[j.body].j.push({ i, slide: j.slide, axis: V(...j.axis), pos: V(...j.pos) }));
    this.axis = spec.joints.map(() => V()); this.anchor = spec.joints.map(() => V());
    // each splat gets one bone: the body its link belongs to
    const bones = this.skin = new Spark.SplatSkinning({ mesh, numBones: spec.bodies.length }), one = new THREE.Vector4(1, 0, 0, 0), b = new THREE.Vector4();
    this.link = new Uint8Array(mesh.numSplats); let n = 0;
    links.forEach(([body, count], k) => { b.set(body, 0, 0, 0); for (let i = 0; i < count && n < mesh.numSplats; i++, n++) { bones.setSplatBones(n, b, one); this.link[n] = k; } });
    bones.skinTexture.needsUpdate = true; this.links = links;
    // a few points per link, for shadows
    this.dots = []; const every = Math.max(1, Math.floor(mesh.numSplats / 900));
    mesh.forEachSplat((i, c) => { if (i % every === 0) this.dots.push({ b: links[this.link[i]][0], p: c.clone() }); });
    mesh.skinning = bones; mesh.updateGenerator(); this.home();
  }
  home() { this.spec.arms.forEach((a, k) => { const n = a.joints.length, off = this.spec.arms.slice(0, k).reduce((s, x) => s + x.joints.length, 0); a.joints.forEach((j, i) => { this.q[j] = this.spec.home[off + i] * DEG; }); this.setGrip(1, k); void n; }); this.fk(); }
  setGrip(v, k) { this.grip[k] = v; for (const [j, t] of this.spec.arms[k].grip) { const u = clamp(v, 0, 1) * (t.length - 1), i = Math.min(Math.floor(u), t.length - 2); this.q[j] = t[i] + (t[i + 1] - t[i]) * (u - i); } }
  readGrip(k) { for (const [j, t] of this.spec.arms[k].grip) { const d = t[t.length - 1] - t[0]; if (Math.abs(d) > 1e-3) return clamp((this.q[j] - t[0]) / d, 0, 1); } return 1; }
  fk(show = true) {
    const { P, Q, B } = this, r = new THREE.Quaternion(), a = V();
    this.spec.bodies.forEach((b, i) => {
      if (b.parent < 0) { P[i].copy(B[i].p); Q[i].copy(B[i].q); } else { P[i].copy(B[i].p).applyQuaternion(Q[b.parent]).add(P[b.parent]); Q[i].copy(Q[b.parent]).multiply(B[i].q); }
      for (const j of B[i].j) {
        this.axis[j.i].copy(j.axis).applyQuaternion(Q[i]); this.anchor[j.i].copy(j.pos).applyQuaternion(Q[i]).add(P[i]);
        if (j.slide) P[i].addScaledVector(this.axis[j.i], this.q[j.i]);
        else { Q[i].multiply(r.setFromAxisAngle(j.axis, this.q[j.i])); P[i].copy(this.anchor[j.i]).sub(a.copy(j.pos).applyQuaternion(Q[i])); }
      }
    });
    if (show) { for (let i = 0; i < P.length; i++) this.skin.setBoneQuatPos(i, Q[i], P[i]); this.skin.updateBones(); }
  }
  tip(k = 0) { const t = this.spec.arms[k].tcp; return { p: V(...t.pos).applyQuaternion(this.Q[t.body]).add(this.P[t.body]), q: this.Q[t.body].clone().multiply(quat(t.quat)) }; }
  /** Move the fingertips of arm k towards p (metres), keeping the gripper's direction q if given. Returns the distance left. */
  reach(p, q, k = 0, steps = 40) {
    const J = this.spec.arms[k].joints, n = J.length, w = q ? 0.25 : 0, keep = Float64Array.from(this.q), rest = J.map((j) => keep[j]); let e = 9;
    for (let s = 0; s < steps; s++) {
      const t = this.tip(k), d = p.clone().sub(t.p); e = d.length(); if (d.length() > 0.06) d.setLength(0.06);
      const r = V(); if (q) { const x = q.clone().multiply(t.q.clone().invert()); if (x.w < 0) x.set(-x.x, -x.y, -x.z, -x.w); r.set(x.x, x.y, x.z).multiplyScalar(2); if (r.length() > 0.4) r.setLength(0.4); }
      if (e < 8e-4 && r.length() < 0.02) break;
      const C = J.map((j) => { const a = this.axis[j], l = t.p.clone().sub(this.anchor[j]).cross(a).negate(); return [l.x, l.y, l.z, a.x * w, a.y * w, a.z * w]; }), y = [d.x, d.y, d.z, r.x * w, r.y * w, r.z * w];
      const A = [0, 1, 2, 3, 4, 5].map((i) => [0, 1, 2, 3, 4, 5].map((m) => C.reduce((u, c) => u + c[i] * c[m], i === m ? 6e-4 : 0))), z = solve(A, y);
      J.forEach((j, i) => { const g = C[i].reduce((u, c, m) => u + c * z[m], 0), [lo, hi] = this.spec.joints[j].range; this.q[j] = clamp(this.q[j] + clamp(g, -0.3, 0.3) + 0.004 * (rest[i] - this.q[j]), lo, hi); });
      this.fk(false);
    }
    this.fk(); return e;
  }
  paint(on) {
    if (!on) { this.mesh.splatRgba = null; this.mesh.updateGenerator(); return; }
    if (!this.rgba) { const a = new Uint8Array(this.mesh.numSplats * 4), order = this.links.map((l) => l[0]), seen = [...new Set(order)]; this.mesh.forEachSplat((i, c, s, q, o, col) => { const k = INK[(seen.indexOf(order[this.link[i]]) * 3) % INK.length], y = 0.5 + 0.75 * (0.3 * col.r + 0.59 * col.g + 0.11 * col.b); for (let m = 0; m < 3; m++) a[i * 4 + m] = 255 * clamp(k[m] * y, 0, 1); a[i * 4 + 3] = 255 * o; }); this.rgba = new Spark.RgbaArray({ array: a }); }
    this.mesh.splatRgba = this.rgba; this.mesh.updateGenerator();
  }
}
const quat = (q) => new THREE.Quaternion(q[1], q[2], q[3], q[0]).normalize();
function solve(A, b) { const n = b.length, M = A.map((r, i) => [...r, b[i]]); for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]]; for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / (M[c][c] || 1e-12); for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } } return M.map((r, i) => r[n] / (r[i] || 1e-12)); }

/* ---------- soft shadows: a sheet of dark, flat splats just above the table, or a picture where the table is one ---------- */
class Shadow {
  constructor(parent, x, y, cell, flat = false) {
    this.x = x[0]; this.y = y[0]; this.c = cell; this.nx = Math.round((x[1] - x[0]) / cell); this.ny = Math.round((y[1] - y[0]) / cell); const n = this.nx * this.ny, q = new THREE.Quaternion(), s = V(cell * 0.72, cell * 0.72, 0.0006), ink = new THREE.Color(0.10, 0.075, 0.05);
    this.a = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { this.a[i * 4] = 25; this.a[i * 4 + 1] = 19; this.a[i * 4 + 2] = 13; }
    if (flat) { const t = this.map = new THREE.DataTexture(this.a, this.nx, this.ny); t.magFilter = t.minFilter = THREE.LinearFilter; this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(this.nx * cell, this.ny * cell), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false })); this.mesh.position.set(this.x + this.nx * cell / 2, this.y + this.ny * cell / 2, 0.002); this.mesh.renderOrder = -1; }
    else this.mesh = new Spark.SplatMesh({ constructSplats: (p) => { for (let i = 0; i < n; i++) p.pushSplat(V(this.x + (i % this.nx + 0.5) * cell, this.y + (Math.floor(i / this.nx) + 0.5) * cell, 0.0035), s, q, 0.01, ink); } });
    parent.add(this.mesh);
    this.bands = [[0, 0.035, 1, 0.52], [0.035, 0.13, 1, 0.34], [0.13, 0.36, 3, 0.24], [0.36, 1, 5, 0.14]].map((b) => ({ lo: b[0], hi: b[1], r: Math.max(1, Math.round(b[2] * 0.02 / cell)), k: b[3], g: new Float32Array(n), t: new Float32Array(n) }));
    this.ready = flat ? null : this.mesh.initialized.then(() => { this.rgba = new Spark.RgbaArray({ array: this.a }); this.mesh.splatRgba = this.rgba; this.mesh.updateGenerator(); });
  }
  clear() { for (const b of this.bands) b.g.fill(0); }
  dot(x, y, z) { if (z < 0) return; for (const b of this.bands) if (z >= b.lo && z < b.hi) { const i = Math.floor((x - 0.1 * z - this.x) / this.c), j = Math.floor((y - 0.1 * z - this.y) / this.c); if (i >= 0 && j >= 0 && i < this.nx && j < this.ny) b.g[j * this.nx + i] = 1; return; } }
  draw() {
    if (!this.rgba && !this.map) return; const { nx, ny } = this;
    for (const b of this.bands) for (let pass = 0; pass < 2; pass++) { blur(b.g, b.t, nx, ny, b.r, 1, nx); blur(b.t, b.g, ny, nx, b.r, nx, 1); }
    for (let i = 0; i < nx * ny; i++) { let l = 1; for (const b of this.bands) l *= 1 - b.k * Math.min(1, b.g[i] * 1.5); this.a[i * 4 + 3] = 255 * (1 - l); }
    if (this.map) this.map.needsUpdate = true; else { this.rgba.needsUpdate = true; this.mesh.needsUpdate = true; }
  }
}
function blur(a, o, n, m, r, step, row) { const w = 1 / (2 * r + 1); for (let j = 0; j < m; j++) { let s = 0; const at = j * row; for (let i = -r; i <= r; i++) s += i >= 0 && i < n ? a[at + i * step] : 0; for (let i = 0; i < n; i++) { o[at + i * step] = s * w; s += (i + r + 1 < n ? a[at + (i + r + 1) * step] : 0) - (i - r >= 0 ? a[at + (i - r) * step] : 0); } } }

/* ---------- things on the table ---------- */
async function thing(parent, name, scale, lite = false) { const m = await splats(name + (lite && /plate|block/.test(name) ? ".lite" : "") + ".spz"); m.scale.setScalar(scale); parent.add(m); const pts = []; const every = Math.max(1, Math.floor(m.numSplats / 160)); m.forEachSplat((i, c) => { if (i % every === 0) pts.push(c.clone().multiplyScalar(scale)); }); return { name, mesh: m, pts }; }
function put(o, a, i) { o.mesh.position.set(a[i], a[i + 1], a[i + 2]); o.mesh.quaternion.set(a[i + 4], a[i + 5], a[i + 6], a[i + 3]).normalize(); }

/* ---------- all five, each in its own cube ---------- */
const EYE = 12.4, HIGH = 0.42, MID = 0.354, all = { group: null, cast: [], u: 0, wide: true, pitch: 1.33, k: 0, wait: 0, sway: 0, own: 0, a: 0, e: HIGH, glide: null, hot: null };
const ease = (x) => x * x * x * (x * (6 * x - 15) + 10), picturePart = (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
/** A flat board with a picture, so that things on it never sink in. Picture right is +y, picture down is +x. */
async function board(file, [x0, x1], [y0, y1], z = 0) { const t = picturePart(await new THREE.TextureLoader().loadAsync(new URL(file, DATA).href)), m = new THREE.Mesh(new THREE.PlaneGeometry(y1 - y0, x1 - x0), new THREE.MeshBasicMaterial({ map: t, toneMapped: false })); m.rotation.z = Math.PI / 2; m.position.set((x0 + x1) / 2, (y0 + y1) / 2, z); return m; }
/** Walls, floor, table and name of a cube. Per face: four corners, their places on the cube's one picture, and a colour. */
async function shell(c) {
  const t = picturePart(await new THREE.TextureLoader().loadAsync(new URL(`cubes/${c.name}.webp`, DATA).href)), n = c.faces.length / 21, pos = [], uv = [], rgb = [], idx = [], ink = new THREE.Color(); t.flipY = false;
  for (let i = 0; i < n; i++) { const f = c.faces.slice(i * 21, i * 21 + 21); pos.push(...f.slice(0, 12).map((v) => v / 1e4)); uv.push(...f.slice(12, 20).map((v) => v / 1e4)); ink.setHex(f[20]); for (let j = 0; j < 4; j++) rgb.push(ink.r, ink.g, ink.b); idx.push(4 * i, 4 * i + 1, 4 * i + 2, 4 * i, 4 * i + 2, 4 * i + 3); }
  const g = new THREE.BufferGeometry(); for (const [k, a, w] of [["position", pos, 3], ["uv", uv, 2], ["color", rgb, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, w)); g.setIndex(idx); const m = new THREE.MeshBasicMaterial({ map: t, vertexColors: true, toneMapped: false });
  m.onBeforeCompile = (x) => { x.vertexShader = x.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n  gl_Position.z += 0.0011 * gl_Position.w;"); };   // a hair further away, or it would cut into flat splats that lie on it
  return new THREE.Mesh(g, m);
}
async function loadAll() {
  const [C, L] = await Promise.all([json("cubes.json"), json("lineup.json")]), g = all.group = new THREE.Group(); world.add(g);
  await Promise.all(C.cubes.map(async (c, n) => {
    const m = L.cast.find((x) => x.name === c.name), cube = new THREE.Group(), seat = new THREE.Group(), [x0, x1, y0, y1] = c.table;
    cube.rotation.z = Math.PI / 4; seat.position.set(...c.at); seat.rotation.z = c.turn * DEG; seat.scale.setScalar(c.scale); cube.add(seat); g.add(cube);
    const [walls, stuff, spec, mesh, ...objects] = await Promise.all([shell(c), c.stuff ? splats(`cubes/${c.name}.spz`) : null, json(c.name + ".json"), splats(c.name + ".lite.spz"), ...m.objects.map((o) => thing(seat, o, m.scale, true))]);
    cube.add(walls); if (stuff) cube.add(stuff); const bot = new Robot(spec, mesh, spec.lite); seat.add(mesh);
    all.cast[n] = { ...m, cube, walls, bot, objects, up: 0, shadow: new Shadow(seat, [x0, x1], [y0, y1], 0.016 / c.scale, true), Q: unpack(m.joints), O: unpack(m.poses), q: bot.q, o: new Float64Array(m.objects.length * 7) };
  }));
  all.longest = Math.max(...all.cast.map((c) => c.Q.frames)); lineUp(); stepAll(0);
}
/** Wide screens show a zigzag row. Narrow ones show one cube at a time, in a row that goes round for ever. */
function lineUp() {
  const P = all.pitch, y = orbit.at.y - MID;
  all.cast.forEach((c, i) => { const at = (i - 2) * P; c.cube.position.set(all.wide && i % 2 ? -0.62 : 0, all.wide ? at : at + 5 * P * Math.round((y - at) / (5 * P)), c.up); c.cube.visible = all.wide || Math.abs(c.cube.position.y - y) < P * 1.35; });
}
function stepAll(dt) {
  if (!calm) all.u = (all.u + dt / (all.longest / 12 * 1.02)) % 2; else if (!all.u) all.u = 0.42;
  const v = all.u <= 1 ? all.u : 2 - all.u;
  for (const c of all.cast) { if (!c.cube.visible) continue; const f = v * (all.longest + 10) - 5 + (c.Q.frames - all.longest) / 2; c.Q.at(f, c.q); c.bot.fk(); c.O.at(f, c.o); c.objects.forEach((o, i) => put(o, c.o, i * 7)); c.shadow.clear(); shade(c.shadow, c.bot, c.objects, 0, 0); c.shadow.draw(); }
}
/** Bring cube k (counted from the middle one) to the front on a narrow screen. */
function glideTo(k, seconds, soft = true) { all.k = k; all.glide = { from: goal.at.y, to: MID + k * all.pitch, t: 0, seconds, soft }; }
function moveAll(dt) {
  const s = all.glide; for (const c of all.cast) c.up += ((c === all.hot ? 0.05 : 0) - c.up) * 0.16;
  if (s) { s.t = Math.min(1, s.t + dt / s.seconds); goal.at.y = orbit.at.y = s.from + (s.to - s.from) * (s.soft ? ease(s.t) : 1 - (1 - s.t) ** 3); if (s.t >= 1) all.glide = null; }
  if (!drag && !calm) {
    all.sway += dt; if (all.wait > 0) all.wait -= dt; else all.own = Math.max(0, all.own - dt / 3);
    const w = ease(all.own); goal.a = all.a * w + 0.05 * Math.sin(all.sway * Math.PI / 8) * (1 - w); goal.e = all.e * w + HIGH * (1 - w);
    if (!all.wide && !s && all.wait <= 0) { glideTo(all.k + 1, 1.5); all.wait = 5; }
  }
  lineUp();
}
const ray = new THREE.Raycaster();
function cubeAt(e) { const r = ui.stage.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), camera); const hit = ray.intersectObjects(all.cast.filter((c) => c.cube.visible).map((c) => c.walls))[0]; return hit ? all.cast.find((c) => c.walls === hit.object) : null; }
const tmp = V();
function shade(sh, bot, objects, x, y) { for (const d of bot.dots) { tmp.copy(d.p).applyQuaternion(bot.Q[d.b]).add(bot.P[d.b]); sh.dot(tmp.x + x, tmp.y + y, tmp.z); } for (const o of objects) for (const p of o.pts) { tmp.copy(p).applyQuaternion(o.mesh.quaternion).add(o.mesh.position); sh.dot(tmp.x + x, tmp.y + y, tmp.z); } }

/* ---------- one robot in the real lab ---------- */
const station = { group: null, rooms: {}, bots: {}, things: {} };
async function loadStation(name) {
  if (!station.group) { station.group = new THREE.Group(); station.group.visible = false; world.add(station.group); }
  const spec = await json(name + ".json"), key = spec.room === "ur5" ? "room.ur5.spz" : "room.spz";
  const [room, mesh] = await Promise.all([station.rooms[key] || splats(key), station.bots[name]?.mesh || splats(name + ".spz")]);
  if (!station.rooms[key]) { station.rooms[key] = room; room.visible = false; station.group.add(room); const n = key.replace(".spz", ""), box = (station.info ||= await json("rooms.json"))[n]; room.add(await board(n + ".jpg", box.x, box.y, -0.001)); }
  if (!station.bots[name]) { station.bots[name] = new Robot(spec, mesh, spec.links); mesh.visible = false; station.group.add(mesh); }
  for (const o of ["apple", "banana", "block", "plate"]) if (!station.things[o]) { station.things[o] = await thing(station.group, o, 1); station.things[o].raw = station.things[o].pts; station.things[o].mesh.visible = false; }
  return { spec, key };
}
async function open(name) {
  busy(true, name === "all" ? "" : "Loading " + LABEL[name] + "\u2026");
  try {
    if (name === "all") { all.k = Math.max(0, all.cast.findIndex((c) => c.name === S.mode)) - 2; S.mode = "all"; S.demo = null; all.group.visible = true; if (station.group) station.group.visible = false; fit(); scene.background = backdrop(); S.cam = "orbit"; frameAll(); }
    else {
      const { spec, key } = await loadStation(name), n = spec.turned; S.mode = name; S.demo = null; S.bot = station.bots[name]; all.group.visible = false; station.group.visible = true; fit(); scene.background = new THREE.Color().setRGB(0.77, 0.755, 0.725, THREE.SRGBColorSpace);
      for (const [k, r] of Object.entries(station.rooms)) { r.visible = k === key; if (k === key) { r.rotation.z = n == null ? 0 : Math.PI; r.position.x = n == null ? 0 : n; } }
      for (const [k, b] of Object.entries(station.bots)) b.mesh.visible = k === name;
      for (const o of Object.values(station.things)) { o.mesh.scale.setScalar(spec.object_scale); o.pts = o.raw.map((p) => p.clone().multiplyScalar(spec.object_scale)); }
      const tx = n == null ? [-0.1, 0.8] : [n - 0.8, n + 0.1], ty = n == null ? [-0.76, 0.77] : [-0.77, 0.76];
      if (station.shadow) { station.group.remove(station.shadow.mesh); station.shadow.mesh.dispose(); } station.shadow = new Shadow(station.group, tx, ty, small ? 0.022 : 0.016); await station.shadow.ready;
      S.bot.home(); layout(spec.demos[0]); S.bot.paint(S.links); S.cam = "orbit"; frameStation(); shadeStation();
    }
    ui.sync();
  } finally { busy(false); }
  wake();
}
function layout(d) { const a = new Float64Array(d.objects.length * 7); (d.o ||= unpack(d.poses)).at(0, a); for (const o of Object.values(station.things)) o.mesh.visible = false; d.objects.forEach((n, i) => { station.things[n].mesh.visible = true; put(station.things[n], a, i * 7); }); S.scene = d; }
function shadeStation() { station.shadow.clear(); shade(station.shadow, S.bot, Object.values(station.things).filter((o) => o.mesh.visible), 0, 0); station.shadow.draw(); }
function stepDemo(dt) {
  const d = S.demo, t = d.t += dt * d.rec.fps; d.q.at(t, S.bot.q); S.bot.fk(); d.o.at(t, d.buf); d.rec.objects.forEach((n, i) => put(station.things[n], d.buf, i * 7)); S.bot.spec.arms.forEach((a, k) => { S.bot.grip[k] = S.bot.readGrip(k); }); shadeStation();
  if (t >= d.q.frames - 1) { S.demo = null; d.done({ success: true, message: d.rec.message, seconds: +(d.q.frames / d.rec.fps).toFixed(1) }); ui.sync(); }
}

/* ---------- cameras ---------- */
const orbit = { a: 0, e: 0.3, r: 3, at: V(), fov: 40 }, goal = { a: 0, e: 0.3, r: 3, at: V(), fov: 40 };
function frameAll(film = false) {
  // film: start where the film's camera stands, then move to the middle of the picture
  const asp = camera.aspect, wide = all.wide = asp > 1.45, set = (o, z, half) => { o.at.set(wide ? 0.05 : 0, wide ? MID : MID + all.k * all.pitch, z); o.fov = 2 * Math.atan(half / EYE) / DEG; Object.assign(o, { a: 0, e: HIGH, r: EYE }); };
  all.pitch = wide ? 1.33 : 1.52; all.glide = null; all.own = 0; all.wait = 4; if (wide) all.k = 0;
  set(goal, wide ? 0.39 : 0.28, wide ? Math.max(3.68 / asp, 1.04) : Math.max(0.84 / asp, 0.89)); if (film) set(orbit, wide ? 0.11 : 0.10, wide ? 3.673 / asp : 0.9215 / asp); else { Object.assign(orbit, { a: goal.a, e: goal.e, r: goal.r, fov: goal.fov }); orbit.at.copy(goal.at); } lineUp();
  ui.hint.textContent = wide ? (matchMedia("(pointer: coarse)").matches ? "Tap" : "Click") + " a cube to drive its robot" : "Swipe for the next robot, tap to drive it";
}
function frameStation() {
  // look from where the robot's own camera looks, and move until the robot and its workspace fill the picture
  const spec = S.bot.spec, c = spec.cameras[spec.default_camera], q = quat(c.quat), eye = V(...c.pos), dir = V(0, 0, 1).applyQuaternion(q), w = spec.workspace, pts = [];
  for (const d of S.bot.dots) if (d.b) pts.push(d.p.clone().applyQuaternion(S.bot.Q[d.b]).add(S.bot.P[d.b])); for (const x of w.x) for (const y of w.y) pts.push(V(x, y, 0));
  const right = V().crossVectors(dir, V(0, 0, 1)).normalize(), up = V().crossVectors(right, dir), box = [1e9, -1e9, 1e9, -1e9], flat = (p) => { const l = p.clone().sub(eye), z = l.dot(dir); return [l.dot(right) / z, l.dot(up) / z]; };
  for (const p of pts) { const [u, v] = flat(p); box[0] = Math.min(box[0], u); box[1] = Math.max(box[1], u); box[2] = Math.min(box[2], v); box[3] = Math.max(box[3], v); }
  const mid = V((w.x[0] + w.x[1]) / 2, 0, 0.1).sub(eye).dot(dir), look = dir.clone().addScaledVector(right, (box[0] + box[1]) / 2).addScaledVector(up, (box[2] + box[3]) / 2), at = eye.clone().addScaledVector(look, mid), d = eye.clone().sub(at), n = look.length();
  goal.r = d.length(); goal.a = Math.atan2(d.y, d.x); goal.e = Math.asin(d.z / goal.r); goal.at.copy(at); goal.fov = clamp(2 * Math.atan(Math.max((box[3] - box[2]) / 2 * 1.24, (box[1] - box[0]) / 2 * 1.16 / camera.aspect) / n) / DEG, 18, 78); Object.assign(orbit, { a: goal.a, e: goal.e, r: goal.r, fov: goal.fov }); orbit.at.copy(at);
}
const contain = (fov) => { const a = camera.aspect, k = Math.max(1, 16 / 9 / a); return 2 * Math.atan(Math.tan(fov * DEG / 2) * k) / DEG; };   // the whole 16:9 picture fits
const Z2Y = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -Math.PI / 2), FLIP = new THREE.Quaternion(1, 0, 0, 0);
function aim(name, fit = true) {
  if (name === "orbit") {
    const p = V(Math.cos(orbit.a) * Math.cos(orbit.e), Math.sin(orbit.a) * Math.cos(orbit.e), Math.sin(orbit.e)).multiplyScalar(orbit.r).add(orbit.at); camera.up.set(0, 1, 0); camera.position.copy(p).applyQuaternion(Z2Y); camera.lookAt(orbit.at.clone().applyQuaternion(Z2Y)); camera.fov = orbit.fov;
  } else {
    const c = S.bot.spec.cameras[name], b = c.body; camera.position.set(...c.pos).applyQuaternion(S.bot.Q[b]).add(S.bot.P[b]).applyQuaternion(Z2Y); camera.quaternion.copy(Z2Y).multiply(S.bot.Q[b]).multiply(quat(c.quat)).multiply(FLIP); camera.fov = fit ? contain(c.fov) : c.fov;
  }
  camera.near = S.mode === "all" ? 3 : 0.02;
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
}
function backdrop() {
  const W = 192, H = 96, c = el("canvas"); c.width = W; c.height = H; const g = c.getContext("2d"), im = g.createImageData(W, H), a = camera.aspect, k = 0.62 * Math.max(1, 1 / a);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) { const w = Math.exp(-((((x + 0.5) / W - 0.5) / k) ** 2) - (((y + 0.5) / H - 0.46) / 0.7) ** 2), d = Math.random() - 0.5; im.data[i] = 4 + 19 * w + d; im.data[i + 1] = 18 + 47 * w + d; im.data[i + 2] = 26 + 48 * w + d; im.data[i + 3] = 255; }
  g.putImageData(im, 0, 0); return picturePart(new THREE.CanvasTexture(c));
}

/* ---------- the loop ---------- */
function paint() { if (S.cam === "orbit") { for (const k of ["a", "e", "r", "fov"]) orbit[k] += (goal[k] - orbit[k]) * 0.18; orbit.at.lerp(goal.at, 0.18); } aim(S.job ? S.job.camera : S.cam, !S.job || S.job.fit); renderer.render(scene, camera); }
function tick(now) {
  raf = 0; if (!S.ready || (!visible && !S.job)) return; const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
  if (S.job) { /* everything holds still for a picture, so that the splats can settle into order */ }
  else if (S.mode === "all") { moveAll(dt); stepAll(dt); }
  else if (S.demo) stepDemo(dt);
  paint(); ui.pin(); if (S.job && --S.job.n <= 0 && !spark.sorting) { const j = S.job; S.job = null; j.done(shot(j)); } wake();
}
const wake = () => { if (!raf && (visible || S.job)) { if (document.hidden && S.job) { raf = 1; setTimeout(() => tick(performance.now()), 30); } else raf = requestAnimationFrame(tick); } };
function shot(j) { const c = renderer.domElement, o = el("canvas"); o.width = j.width; o.height = Math.round(j.width * 9 / 16); const a = c.width / c.height, W = a > 16 / 9 ? c.height * 16 / 9 : c.width, H = W * 9 / 16; renderer.render(scene, camera); o.getContext("2d").drawImage(c, (c.width - W) / 2, (c.height - H) / 2, W, H, 0, 0, o.width, o.height); return o.toDataURL("image/png"); }
function picture(name, width = 640) { return new Promise((done) => { S.job = { camera: name, fit: true, n: 14, width, done }; wake(); }); }

/* ---------- the page around it ---------- */
const ui = { pins: {} }; let drag = null;
function busy(on, text) { S.busy = on; if (ui.note) { ui.note.textContent = on ? text : ""; ui.note.hidden = !on || !text; } if (ui.bar) ui.bar.inert = on; }
function build() {
  const stage = ui.stage = root.querySelector(".lab-stage"), gate = ui.gate = root.querySelector(".lab-gate"), go = ui.go = gate.querySelector("button"); const canvas = ui.gl = el("canvas", "ss-gl"); canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", "Robots made of Gaussian splats at work"); stage.prepend(canvas);
  ui.note = el("p", "ss-note"); ui.note.hidden = true; ui.note.setAttribute("role", "status"); ui.over = el("div", "ss-over"); ui.hint = el("p", "ss-hint"); ui.hint.hidden = true; stage.append(ui.over, ui.hint, ui.note);
  const btn = (t, f, cls) => { const b = el("button", cls, t); b.type = "button"; b.addEventListener("click", f); return b; }, guard = (p) => p.catch((e) => { ui.note.hidden = false; ui.note.textContent = e.message; });
  const seg = (label, items, pick) => { const g = el("div", "lab-seg"); g.setAttribute("role", "group"); g.setAttribute("aria-label", label); g.fill = (list, now) => { g.textContent = ""; for (const [t, v] of list) { const b = btn(t, () => pick(v)); b.setAttribute("aria-pressed", v === now); g.append(b); } g.hidden = !list.length; }; g.fill(items, null); return g; };
  ui.bar = root.querySelector(".lab-bar"); ui.who = seg("Robot", [["All five", "all"], ...NAMES.map((n) => [LABEL[n], n])], (v) => guard(api.load(v))); ui.cams = seg("Camera", [], (v) => { S.cam = v; ui.sync(); wake(); });
  ui.tasks = el("div", "ss-tasks"); ui.links = btn("Colour by link", () => { S.links = !S.links; S.bot?.paint(S.links); ui.sync(); wake(); }); ui.jb = btn("Joints", () => { ui.joints.hidden = !ui.joints.hidden; ui.sync(); }); ui.more = el("div", "ss-row"); ui.more.append(ui.links, ui.jb);
  ui.joints = el("div", "ss-joints"); ui.joints.hidden = true; ui.cmd = el("div", "ss-cmd"); ui.code = el("code"); ui.copy = btn("Copy", async () => { try { await navigator.clipboard.writeText(ui.code.textContent); ui.copy.textContent = "Copied"; } catch { ui.copy.textContent = "Select it"; } setTimeout(() => { ui.copy.textContent = "Copy"; }, 1500); }); ui.cmd.append(ui.code, ui.copy);
  ui.bar.append(ui.who, ui.tasks, ui.cams, ui.more, ui.joints, ui.cmd); ui.bar.hidden = true;
  ui.play = (t) => guard(api.play(t));
  ui.sync = () => {
    const one = S.mode !== "all", spec = one ? S.bot.spec : null; ui.who.fill([["All five", "all"], ...NAMES.map((n) => [LABEL[n], n])], S.mode); ui.cams.fill(one ? [["Orbit", "orbit"], ...Object.keys(spec.cameras).filter((c) => c !== spec.default_camera).map((c) => [CAMS[c] || c, c])] : [], S.cam);
    ui.tasks.textContent = ""; ui.tasks.hidden = !one; if (one) for (const d of spec.demos) { const t = d.task.replace(/put the (\w+) on the plate, then put the (\w+) on the plate/, "Both: $1, then $2").replace(/put the (\w+) on the plate/, "$1 on plate"), b = btn(t[0].toUpperCase() + t.slice(1), () => ui.play(d.task), "lab-main"); b.setAttribute("aria-pressed", S.demo?.rec === d); ui.tasks.append(b); }
    ui.more.hidden = !one; ui.links.setAttribute("aria-pressed", S.links); ui.jb.setAttribute("aria-pressed", !ui.joints.hidden); if (!one) ui.joints.hidden = true; ui.cmd.hidden = !one; if (one) { ui.code.textContent = api.command(); if (!ui.joints.hidden) sliders(); } pins();
  };
  go.addEventListener("click", () => { start().catch(() => {}); });
  /* look around: drag to turn, swipe from cube to cube on a narrow screen, tap a cube to open its robot, wheel with the pointer pressed or pinch to come closer */
  stage.addEventListener("pointerdown", (e) => { if (!S.ready || e.target.closest("button")) return; drag = { x: e.clientX, y: e.clientY, a: goal.a, e: goal.e, t: orbit.at.y, k: all.k, now: performance.now(), id: e.pointerId, moved: 0 }; if (S.mode === "all") all.glide = null; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener("pointermove", (e) => {
    if (!drag) { if (S.ready && S.mode === "all" && e.pointerType === "mouse") { all.hot = e.target.closest("button") ? null : cubeAt(e); stage.style.cursor = all.hot ? "pointer" : ""; wake(); } return; } if (e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved = Math.max(drag.moved, Math.hypot(dx, dy)); if (S.cam !== "orbit" && drag.moved > 6) { S.cam = "orbit"; ui.sync(); }
    if (S.mode !== "all") { goal.a = drag.a - dx * 0.006; if (e.pointerType !== "touch") goal.e = clamp(drag.e + dy * 0.005, 0.03, 1.45); }
    else if (all.wide) { goal.a = all.a = clamp(drag.a - dx * 0.0022, -0.5, 0.5); if (e.pointerType !== "touch") goal.e = all.e = clamp(drag.e + dy * 0.003, 0.14, 1.0); else all.e = goal.e; }
    else goal.at.y = orbit.at.y = drag.t - dx * 2 * EYE * Math.tan(orbit.fov * DEG / 2) / stage.clientHeight; wake();
  });
  stage.addEventListener("pointerleave", () => { all.hot = null; });
  for (const n of ["pointerup", "pointercancel"]) stage.addEventListener(n, (e) => {
    const d = drag; drag = null; if (!d || S.mode !== "all") return; const tap = n === "pointerup" && d.moved < 8, c = tap ? cubeAt(e) : null, dx = e.clientX - d.x;
    if (all.wide) { if (!tap) { all.own = 1; all.wait = 5; } if (c) guard(api.load(c.name)); return; }
    const went = (orbit.at.y - d.t) / all.pitch, go = Math.abs(went) > 0.17 || (Math.abs(dx) > 24 && performance.now() - d.now < 350) ? -Math.sign(dx) * Math.max(1, Math.round(Math.abs(went))) : 0; all.wait = 9;
    if (c && Math.abs(c.cube.position.y - orbit.at.y + MID) < 0.3) guard(api.load(c.name)); else glideTo(c ? Math.round(c.cube.position.y / all.pitch) : d.k + go, c ? 0.8 : 0.45, !!c);
  });
  stage.addEventListener("wheel", (e) => { if (!S.ready || !(e.ctrlKey || e.metaKey)) return; e.preventDefault(); if (S.mode === "all") goal.fov = clamp(goal.fov * Math.exp(e.deltaY * 0.004), 5, 24); else goal.r = clamp(goal.r * Math.exp(e.deltaY * 0.004), 0.5, 7); wake(); }, { passive: false });
}
/** A handle on each gripper. */
function pins() {
  ui.over.textContent = ""; ui.pins = {}; ui.hint.hidden = S.mode !== "all"; if (S.mode !== "all") { all.hot = null; ui.stage.style.cursor = ""; }
  if (S.mode !== "all") S.bot.spec.arms.forEach((a, k) => {
    const b = el("button", "ss-grab"); b.type = "button"; b.setAttribute("aria-label", "Drag the " + (S.bot.spec.arms.length > 1 ? a.name + " " : "") + "gripper. Arrow keys move it, space opens and closes it."); let h = null;
    const move = (p) => { S.demo = null; S.bot.reach(p, h?.q, k, 24); shadeStation(); ui.code.textContent = api.command(); wake(); };
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); const t = S.bot.tip(k); if (S.demo) stopDemo(); h = { q: t.q, p: t.p.clone(), x: e.clientX, y: e.clientY, moved: 0 }; b.setPointerCapture(e.pointerId); b.classList.add("on"); });
    b.addEventListener("pointermove", (e) => { if (!h) return; const n = h.p.clone().applyQuaternion(Z2Y).project(camera), r = ui.stage.getBoundingClientRect(); h.moved = Math.max(h.moved, Math.hypot(e.clientX - h.x, e.clientY - h.y)); n.x += (e.clientX - h.x) / r.width * 2; n.y -= (e.clientY - h.y) / r.height * 2; const w = n.unproject(camera).applyQuaternion(Z2Y.clone().invert()); w.z = Math.max(0.012, w.z); move(w); });
    for (const n of ["pointerup", "pointercancel"]) b.addEventListener(n, () => { if (h && h.moved < 5) { S.bot.setGrip(S.bot.grip[k] > 0.5 ? 0 : 1, k); S.bot.fk(); shadeStation(); } h = null; b.classList.remove("on"); ui.sync(); });
    b.addEventListener("keydown", (e) => { const d = { ArrowUp: V(0, 0, 0.02), ArrowDown: V(0, 0, -0.02), ArrowLeft: V(0, 0.02, 0), ArrowRight: V(0, -0.02, 0) }[e.key]; if (d) { e.preventDefault(); const t = S.bot.tip(k); h = { q: t.q }; move(t.p.add(d)); h = null; } else if (e.key === " ") { e.preventDefault(); S.bot.setGrip(S.bot.grip[k] > 0.5 ? 0 : 1, k); S.bot.fk(); shadeStation(); wake(); } });
    ui.over.append(b); ui.pins[a.name] = { b, p: () => S.bot.tip(k).p, grab: true };
  });
}
ui.pin = () => { const r = ui.stage.getBoundingClientRect(); for (const k in ui.pins) { const { b, p, grab } = ui.pins[k], n = p().applyQuaternion(Z2Y).project(camera), off = n.z > 1 || Math.abs(n.x) > 0.98 || Math.abs(n.y) > 0.97 || (grab && (S.cam !== "orbit" || S.demo)); b.hidden = off; if (!off) b.style.transform = `translate(${((n.x + 1) / 2 * r.width).toFixed(1)}px, ${((1 - n.y) / 2 * r.height).toFixed(1)}px) translate(-50%, -50%)`; } };
function sliders() {
  ui.joints.textContent = ""; const spec = S.bot.spec, row = (label, min, max, step, val, f) => { const l = el("label"), i = el("input"), o = el("output", null, String(val)); i.type = "range"; Object.assign(i, { min, max, step, value: val }); i.addEventListener("input", () => { S.demo = null; o.textContent = i.value; f(+i.value); S.bot.fk(); shadeStation(); ui.code.textContent = api.command(); wake(); }); l.append(el("span", null, label), i, o); ui.joints.append(l); };
  spec.arms.forEach((a, k) => { for (const j of a.joints) { const J = spec.joints[j]; row(J.name.replaceAll("_", " ").replace("/", " "), Math.round(J.range[0] / DEG), Math.round(J.range[1] / DEG), 1, Math.round(S.bot.q[j] / DEG), (v) => { S.bot.q[j] = v * DEG; }); } row((spec.arms.length > 1 ? a.name + " " : "") + "gripper", 0, 1, 0.01, +S.bot.grip[k].toFixed(2), (v) => S.bot.setGrip(v, k)); });
}
function fit() { const r = ui.stage.getBoundingClientRect(); if (!renderer || !r.width) return; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, !small ? 1.5 : S.mode === "all" ? 2 : 1.6)); renderer.setSize(r.width, r.height, false); const was = camera.aspect; camera.aspect = r.width / r.height; if (Math.abs(was - camera.aspect) > 0.02) { if (S.mode === "all" && all.cast.length) { frameAll(); scene.background = backdrop(); } else if (S.bot) frameStation(); } wake(); }

function start() {
  return starting ||= (async () => {
    ui.go.disabled = true; ui.go.textContent = "Loading\u2026";
    try {
      Spark = await import("@sparkjsdev/spark"); renderer = new THREE.WebGLRenderer({ canvas: ui.gl, antialias: !small, powerPreference: "high-performance", preserveDrawingBuffer: false }); renderer.toneMapping = THREE.NoToneMapping; 
      scene = new THREE.Scene(); world = new THREE.Group(); world.rotation.x = -Math.PI / 2; scene.add(world); camera = new THREE.PerspectiveCamera(40, 2, 0.02, 40); spark = new Spark.SparkRenderer({ renderer, maxStdDev: small ? 2.2 : Math.sqrt(8), accumExtSplats: true /* full precision, or thin layers such as the plate come out in stripes */ }); scene.add(spark); fit();
      await loadAll(); scene.background = backdrop(); frameAll(true); new ResizeObserver(fit).observe(ui.stage); new IntersectionObserver((en) => { visible = en.some((x) => x.isIntersecting); wake(); }).observe(root); ui.bar.hidden = false; S.ready = true; ui.sync(); wake(); setTimeout(() => { ui.gate.classList.add("gone"); setTimeout(() => ui.gate.remove(), 900); }, 350);
    } catch (e) { console.error(e); starting = null; ui.go.disabled = false; ui.go.textContent = "Try again"; const n = ui.gate.querySelector("span"); if (n) n.textContent = /WebGL/i.test(String(e)) ? "The live version needs WebGL 2, which this browser did not provide. The film shows the same scene." : "Could not load the live version: " + e.message; throw e; }
  })();
}
function stopDemo() { const d = S.demo; S.demo = null; d?.done({ success: false, message: "Stopped.", seconds: 0 }); }

/* ---------- for agents ---------- */
const one = () => { if (S.mode === "all") throw new Error('Load a robot first: await splatsim.load("franka"). Robots: ' + NAMES.join(", ") + "."); return S.bot; };
const armOf = (bot, arm) => { if (arm == null) return 0; const k = bot.spec.arms.findIndex((a) => a.name === arm); if (k < 0) throw new Error("Unknown arm. This robot has: " + bot.spec.arms.map((a) => a.name).join(", ") + "."); return k; };
const BIB = `@inproceedings{qureshi2025splatsim,
  title         = {SplatSim: Zero-Shot Sim2Real Transfer of RGB Manipulation Policies Using Gaussian Splatting},
  author        = {Mohammad Nomaan Qureshi and Sparsh Garg and Francisco Yandun and David Held and George Kantor and Abhisesh Silwal},
  booktitle     = {2025 IEEE International Conference on Robotics and Automation (ICRA)},
  year          = {2025},
  pages         = {6502-6509},
  doi           = {10.1109/ICRA55743.2025.11128339},
  eprint        = {2409.10161},
  archivePrefix = {arXiv},
  primaryClass  = {cs.RO},
  url           = {https://arxiv.org/abs/2409.10161}
}`;
const api = {
  help: "https://qureshinomaan.github.io/splatsim/llms.txt",
  robots: () => NAMES.slice(),
  /** Open the live view. */
  async start() { await start(); return api.state(); },
  /** Show one robot in the lab: "ur5", "franka", "yam", "aloha", "so101", or "all". */
  async load(name) { await start(); if (name !== "all" && !NAMES.includes(name)) throw new Error(`Unknown robot "${name}". Use one of: ${NAMES.join(", ")}, all.`); if (S.demo) stopDemo(); if (S.mode !== name) await open(name); return api.state(); },
  /** Set the joints of the robot. Angles in the order of state().joints. grip: 0 closed to 1 open, or one per arm. */
  async setJoints({ deg, rad, grip, arm } = {}) {
    await start(); const bot = one(); if (S.demo) stopDemo(); const arms = arm == null ? bot.spec.arms : [bot.spec.arms[armOf(bot, arm)]], J = arms.flatMap((a) => a.joints), a = deg || rad;
    if (a) { if (!Array.isArray(a) && !ArrayBuffer.isView(a) || a.length !== J.length || [...a].some((v) => !Number.isFinite(+v))) throw new Error(`${S.mode} needs ${J.length} angles: ${J.map((j) => bot.spec.joints[j].name).join(", ")}.`); J.forEach((j, i) => { const v = deg ? a[i] * DEG : +a[i], [lo, hi] = bot.spec.joints[j].range; if (v < lo - 1e-3 || v > hi + 1e-3) throw new Error(`${bot.spec.joints[j].name} = ${(v / DEG).toFixed(1)} deg is outside its range, ${Math.round(lo / DEG)} to ${Math.round(hi / DEG)} deg.`); }); J.forEach((j, i) => { bot.q[j] = deg ? a[i] * DEG : +a[i]; }); }
    if (grip != null) arms.forEach((x, i) => { const v = Array.isArray(grip) ? grip[i] : grip; if (!(v >= 0 && v <= 1)) throw new Error("grip goes from 0 (closed) to 1 (open)."); bot.setGrip(+v, bot.spec.arms.indexOf(x)); });
    bot.fk(); shadeStation(); ui.sync(); wake(); return api.state();
  },
  /** Move the fingertips to a point (metres: x forward from the robot, y to its left, z up). */
  async reach({ x, y, z, arm } = {}) { await start(); const bot = one(), k = arm == null && bot.spec.arms.length > 1 ? (y >= 0 ? 0 : 1) : armOf(bot, arm); if (S.demo) stopDemo(); const keep = Float64Array.from(bot.q), left = bot.reach(V(+x, +y, +z), bot.tip(k).q, k, 200); if (left > 0.01) { bot.q.set(keep); bot.fk(); throw new Error(`Out of reach: the closest is ${(left * 100).toFixed(1)} cm away. Workspace: x ${bot.spec.workspace.x}, y ${bot.spec.workspace.y}.`); } shadeStation(); ui.sync(); wake(); return api.state(); },
  /** Play a recorded physics demonstration, for example play("put the apple on the plate"). Resolves when it ends. */
  async play(task) {
    await start(); const bot = one(), want = String(task).toLowerCase(), all_ = bot.spec.demos, d = all_.find((x) => x.task === want) || all_.find((x) => ["apple", "banana", "block"].every((o) => want.includes(o) === x.task.includes(o)) && /apple|banana|block/.test(want)); if (!d) throw new Error(`No recording of that on ${S.mode}. Recorded: ${all_.map((x) => `"${x.task}"`).join(", ")}. The Python tool can do more.`);
    if (S.demo) stopDemo(); layout(d); d.q ||= unpack(d.joints); d.o ||= unpack(d.poses); const p = new Promise((done) => { S.demo = { rec: d, q: d.q, o: d.o, t: 0, buf: new Float64Array(d.objects.length * 7), done }; }); ui.sync(); wake(); if (!visible) { S.demo.t = d.q.frames; stepDemo(0); } return p;
  },
  /** A 640 x 360 picture from one of the robot's cameras, as a PNG data URL. */
  async image(name, width = 640) { await start(); if (S.mode !== "all") { const c = Object.keys(S.bot.spec.cameras); name ??= "orbit"; if (name !== "orbit" && !c.includes(name)) throw new Error(`Unknown camera "${name}". Use one of: ${c.join(", ")}, orbit.`); } else name = "orbit"; return picture(name, clamp(width, 64, 1920)); },
  links(on = true) { S.links = !!on; S.bot?.paint(S.links); ui.sync(); wake(); return S.links; },
  /** The same pose on the command line. */
  command() { const bot = one(), J = bot.spec.arms.flatMap((a) => a.joints), g = bot.grip.map((v) => +v.toFixed(2)); return `splatsim image --robot ${S.mode} --deg "${J.map((j) => +(bot.q[j] / DEG).toFixed(1)).join(" ")}" --grip "${g.join(" ")}" --out ${S.mode}.png`; },
  state() {
    if (!S.ready) return { ready: false, robots: NAMES.slice(), hint: 'call await splatsim.load("franka") first' }; if (S.mode === "all") return { ready: true, robot: "all", robots: NAMES.slice() }; const b = S.bot, s = b.spec, r3 = (v) => v.toArray().map((x) => +x.toFixed(4));
    return { ready: true, robot: S.mode, title: s.title, joints: Object.fromEntries(s.arms.flatMap((a) => a.joints).map((j) => [s.joints[j].name, +(b.q[j] / DEG).toFixed(2)])), grip: Object.fromEntries(s.arms.map((a, k) => [a.name, +b.grip[k].toFixed(3)])), fingertips: Object.fromEntries(s.arms.map((a, k) => [a.name, r3(b.tip(k).p)])), objects: Object.fromEntries(S.scene.objects.map((n) => [n, r3(station.things[n].mesh.position)])), cameras: Object.keys(s.cameras), tasks: s.demos.map((d) => d.task), playing: !!S.demo, command: api.command() };
  },
  cite: () => BIB
};
window.splatsim = api;
{
  const obj = (properties = {}, required = []) => ({ type: "object", properties, required }), name = { type: "string", enum: NAMES }, T = [
    ["splatsim_state", "Read the SplatSim scene: which robot is shown, its joint angles, gripper, object positions, cameras and recorded tasks.", obj(), () => api.state(), true],
    ["splatsim_load", "Show a robot in the real lab: ur5, franka, yam (two arms), aloha (two arms) or so101.", obj({ robot: name }, ["robot"]), (a) => api.load(a.robot)],
    ["splatsim_pose", "Set the robot's joint angles in degrees, in the order given by splatsim_state, and optionally the gripper (0 closed, 1 open).", obj({ deg: { type: "array", items: { type: "number" } }, grip: { type: "number" } }), (a) => api.setJoints(a)],
    ["splatsim_reach", "Move the fingertips to a point in metres: x forward, y left, z up.", obj({ x: { type: "number" }, y: { type: "number" }, z: { type: "number" }, arm: { type: "string", enum: ["left", "right"] } }, ["x", "y", "z"]), (a) => api.reach(a)],
    ["splatsim_play", 'Play a recorded physics demonstration, for example "put the apple on the plate".', obj({ task: { type: "string" } }, ["task"]), (a) => api.play(a.task)],
    ["splatsim_image", "Picture from one of the robot's cameras, as a PNG data URL.", obj({ camera: { type: "string" } }), (a) => api.image(a.camera), true],
    ["splatsim_cite", "BibTeX for the SplatSim paper (ICRA 2025).", obj(), () => api.cite(), true]
  ], ctx = document.modelContext || navigator.modelContext;
  api.tools = T.map(([n, description, inputSchema]) => ({ name: n, description, inputSchema }));
  if (ctx?.registerTool) for (const [n, description, inputSchema, run, ro] of T) try { Promise.resolve(ctx.registerTool({ name: n, description, inputSchema, annotations: { readOnlyHint: !!ro }, execute: async (a) => { const r = await run(a || {}); return typeof r === "string" ? r : JSON.stringify(r); } })).catch(() => {}); } catch { /* window.splatsim still works */ }
}
if (root) build();
export { api, S, all, station, paint, camera, world };

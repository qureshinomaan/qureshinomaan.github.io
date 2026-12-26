/* SplatSim in the browser: five robots as Gaussian splats. Every splat rides on one link of its robot, so moving the
 * joints moves the photo-like robot. The pick-and-place motions were recorded in MuJoCo with real contact and friction.
 * Agents: see window.splatsim, or https://qureshinomaan.github.io/splatsim/llms.txt */
import { Vec, Turn, Place, Camera, Painter, open, image, motion, unpack, points } from "./splats.js";

const root = document.getElementById("splatsim-stage"), DATA = new URL("./live/", import.meta.url);
const V = (x = 0, y = 0, z = 0) => new Vec(x, y, z), clamp = (x, a, b) => Math.min(b, Math.max(a, x)), DEG = Math.PI / 180, UP = V(0, 0, 1);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, small = Math.min(innerWidth, screen.width || 9999) < 760;
const NAMES = ["ur5", "franka", "yam", "aloha", "so101"], LABEL = { ur5: "UR5", franka: "Franka", yam: "YAM \u00d7 2", aloha: "ALOHA 2", so101: "SO-101" };
const CAMS = { front: "Front", top: "Top", wrist: "Wrist", left_wrist: "Left wrist", right_wrist: "Right wrist", low: "Low", view: "View" };
const INK = [[0.98, 0.42, 0.36], [0.98, 0.70, 0.28], [0.90, 0.87, 0.36], [0.45, 0.82, 0.48], [0.30, 0.78, 0.78], [0.36, 0.62, 0.98], [0.66, 0.52, 0.98], [0.95, 0.50, 0.80]];

let painter, visible = true, raf = 0, last = 0, starting = null; const cam = new Camera();
const S = { mode: "all", cam: "orbit", links: false, demo: null, busy: false, sharp: 1, slow: 0.016, seen: 0 };

/* ---------- files: each is fetched once, and unpacked once ---------- */
const got = {}, once = (k, f) => got[k] ||= f().catch((e) => { delete got[k]; throw e; });
const file = (f, priority) => once(f, () => open(new URL(f + ".bin", DATA), priority)), photo = (f, priority) => once(f + "#", () => image(new URL(f + ".webp", DATA).href, priority));
const part = (h, k) => (h.made ||= {})[k] ||= unpack(h.parts[k], (c) => h.col(k + "." + c));

/* ---------- a robot ---------- */
class Robot {
  constructor(spec, dots) {
    this.spec = spec; this.dots = dots; this.q = new Float64Array(spec.joints.length); this.grip = spec.arms.map(() => 1);   // dots: a few points per link, for shadows
    this.P = spec.bodies.map(() => V()); this.Q = spec.bodies.map(() => new Turn());
    this.B = spec.bodies.map((b) => ({ p: V(...b.pos), q: Turn.of(b.quat), j: [] }));
    spec.joints.forEach((j, i) => this.B[j.body].j.push({ i, slide: j.slide, axis: V(...j.axis), pos: V(...j.pos) }));
    this.axis = spec.joints.map(() => V()); this.anchor = spec.joints.map(() => V()); this.home();
  }
  home() { let at = 0; this.spec.arms.forEach((a, k) => { for (const j of a.joints) this.q[j] = this.spec.home[at++] * DEG; this.setGrip(1, k); }); this.fk(); }
  setGrip(v, k) { this.grip[k] = v; for (const [j, t] of this.spec.arms[k].grip) { const u = clamp(v, 0, 1) * (t.length - 1), i = Math.min(Math.floor(u), t.length - 2); this.q[j] = t[i] + (t[i + 1] - t[i]) * (u - i); } }
  readGrip(k) { for (const [j, t] of this.spec.arms[k].grip) { const d = t[t.length - 1] - t[0]; if (Math.abs(d) > 1e-3) return clamp((this.q[j] - t[0]) / d, 0, 1); } return 1; }
  fk() {
    const { P, Q, B } = this, r = new Turn(), a = V();
    this.spec.bodies.forEach((b, i) => {
      if (b.parent < 0) { P[i].copy(B[i].p); Q[i].copy(B[i].q); } else { P[i].copy(B[i].p).turn(Q[b.parent]).add(P[b.parent]); Q[i].copy(Q[b.parent]).times(B[i].q); }
      for (const j of B[i].j) {
        this.axis[j.i].copy(j.axis).turn(Q[i]); this.anchor[j.i].copy(j.pos).turn(Q[i]).add(P[i]);
        if (j.slide) P[i].add(this.axis[j.i], this.q[j.i]);
        else { Q[i].times(r.about(j.axis, this.q[j.i])); P[i].copy(this.anchor[j.i]).sub(a.copy(j.pos).turn(Q[i])); }
      }
    });
  }
  /** Where every link is, seen from the place the robot stands in. */
  places(on) { return this.P.map((p, i) => { const l = new Place(p, this.Q[i]); return on ? l.on(on) : l; }); }
  tip(k = 0) { const t = this.spec.arms[k].tcp; return { p: V(...t.pos).turn(this.Q[t.body]).add(this.P[t.body]), q: this.Q[t.body].clone().times(Turn.of(t.quat)) }; }
  /** Move the fingertips of arm k towards p (metres), keeping the gripper's direction q if given. Returns the distance left. */
  reach(p, q, k = 0, steps = 40) {
    const J = this.spec.arms[k].joints, w = q ? 0.25 : 0, rest = J.map((j) => this.q[j]); let e = 9;
    for (let s = 0; s < steps; s++) {
      const t = this.tip(k), d = p.clone().sub(t.p); e = d.length(); if (e > 0.06) d.setLength(0.06);
      const r = V(); if (q) { const x = q.clone().times(t.q.clone().back()), f = x.w < 0 ? -2 : 2; r.set(x.x * f, x.y * f, x.z * f); if (r.length() > 0.4) r.setLength(0.4); }
      if (e < 8e-4 && r.length() < 0.02) break;
      const C = J.map((j) => { const a = this.axis[j], l = a.clone().cross(t.p.clone().sub(this.anchor[j])); return [l.x, l.y, l.z, a.x * w, a.y * w, a.z * w]; }), y = [d.x, d.y, d.z, r.x * w, r.y * w, r.z * w];
      const A = [0, 1, 2, 3, 4, 5].map((i) => [0, 1, 2, 3, 4, 5].map((m) => C.reduce((u, c) => u + c[i] * c[m], i === m ? 6e-4 : 0))), z = solve(A, y);
      J.forEach((j, i) => { const g = C[i].reduce((u, c, m) => u + c * z[m], 0), [lo, hi] = this.spec.joints[j].range; this.q[j] = clamp(this.q[j] + clamp(g, -0.3, 0.3) + 0.004 * (rest[i] - this.q[j]), lo, hi); });
      this.fk();
    }
    return e;
  }
}
function solve(A, b) { const n = b.length, M = A.map((r, i) => [...r, b[i]]); for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]]; for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / (M[c][c] || 1e-12); for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } } return M.map((r, i) => r[n] / (r[i] || 1e-12)); }

/* ---------- soft shadows on a table: how dark every cell of a grid is ---------- */
class Shadow {
  constructor(x, y, cell) {
    this.x = x[0]; this.y = y[0]; this.c = cell; this.nx = Math.round((x[1] - x[0]) / cell); this.ny = Math.round((y[1] - y[0]) / cell); const n = this.nx * this.ny;
    this.bands = [[0, 0.035, 1, 0.52], [0.035, 0.13, 1, 0.34], [0.13, 0.36, 3, 0.24], [0.36, 1, 5, 0.14]].map((b) => ({ lo: b[0], hi: b[1], r: Math.max(1, Math.round(b[2] * 0.02 / cell)), k: b[3], g: new Float32Array(n), t: new Float32Array(n) }));
  }
  dot(x, y, z) { if (z < 0) return; for (const b of this.bands) if (z >= b.lo && z < b.hi) { const i = Math.floor((x - 0.1 * z - this.x) / this.c), j = Math.floor((y - 0.1 * z - this.y) / this.c); if (i >= 0 && j >= 0 && i < this.nx && j < this.ny) b.g[j * this.nx + i] = 1; return; } }
  /** The shadow of a robot and some things. */
  cast(bot, things) {
    const { nx, ny } = this; for (const b of this.bands) b.g.fill(0);
    for (const d of bot.dots) { tmp.copy(d.p).turn(bot.Q[d.b]).add(bot.P[d.b]); this.dot(tmp.x, tmp.y, tmp.z); } for (const o of things) for (const d of o.dots) { tmp.copy(d.p).times(o.at.s).turn(o.at.q).add(o.at.p); this.dot(tmp.x, tmp.y, tmp.z); }
    for (const b of this.bands) for (let pass = 0; pass < 2; pass++) { blur(b.g, b.t, nx, ny, b.r, 1, nx); blur(b.t, b.g, ny, nx, b.r, nx, 1); }
    for (let i = 0; i < nx * ny; i++) { let l = 1; for (const b of this.bands) l *= 1 - b.k * Math.min(1, b.g[i] * 1.5); this.a[i] = 255 * (1 - l); }
  }
}
const tmp = V(), sheet = (s, high, ink) => { const o = painter.shade(s.nx, s.ny, [s.x, s.y, s.nx * s.c, s.ny * s.c], high, ink); s.a = o.a; return o; };
function blur(a, o, n, m, r, step, row) { const w = 1 / (2 * r + 1); for (let j = 0; j < m; j++) { let s = 0; const at = j * row; for (let i = -r; i <= r; i++) s += i >= 0 && i < n ? a[at + i * step] : 0; for (let i = 0; i < n; i++) { o[at + i * step] = s * w; s += (i + r + 1 < n ? a[at + (i + r + 1) * step] : 0) - (i - r >= 0 ? a[at + (i - r) * step] : 0); } } }
const put = (o, a, i) => { o.at.p.set(a[i], a[i + 1], a[i + 2]); o.at.q.copy(Turn.of([a[i + 3], a[i + 4], a[i + 5], a[i + 6]])); };

/* ---------- all five, each in its own cube ---------- */
const EYE = 12.4, HIGH = 0.42, MID = 0.354, all = { cast: ["aloha", "franka", "yam", "ur5", "so101"].map((name, i) => ({ name, i, up: 0, place: new Place(V(), Turn.about(UP, Math.PI / 4)) })), u: 0, wide: true, pitch: 1.33, k: 0, wait: 0, sway: 0, own: 0, a: 0, e: HIGH, glide: null, hot: null, longest: 235 };
const ease = (x) => x * x * x * (x * (6 * x - 15) + 10), light = (v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const fetchCube = (c, priority) => Promise.all([file(c.name + ".cube", priority), photo(c.name, priority)]);
const brush = () => painter ||= new Painter(ui.gl, { smooth: !small, cut: small ? 2.2 : Math.sqrt(8), lost: () => { for (const s of [...all.cast, lab]) s.shade?.update(); wake(); } });
/** Everything of one cube, on the graphics card. */
async function cube(c, priority) {
  const [h, pic] = await fetchCube(c, priority); if (c.ready) return c; brush(); const { show: m, faces: f, parts } = h, n = f.length / 21, w = { pos: [], uv: [], ink: [], index: [] };
  for (let i = 0; i < n; i++) { const o = 21 * i, k = f[o + 20], ink = [k >> 16, k >> 8 & 255, k & 255].map((v) => light(v / 255)); for (let j = 0; j < 12; j++) w.pos.push(f[o + j] / 1e4); for (let j = 12; j < 20; j++) w.uv.push(f[o + j] / 1e4); for (let j = 0; j < 4; j++) w.ink.push(...ink); w.index.push(4 * i, 4 * i + 1, 4 * i + 2, 4 * i, 4 * i + 2, 4 * i + 3); }
  const made = Object.fromEntries(Object.keys(parts).map((k) => [k, part(h, k)])), [x0, x1, y0, y1] = h.table;
  c.seat = new Place(V(...h.seat), Turn.about(UP, h.turn * DEG), h.scale); c.bot = new Robot(h.spec, points(made.robot, 900)); c.things = m.objects.map((o) => ({ name: o, at: new Place(V(), new Turn(), m.scale), dots: points(made[o], 160) }));
  c.walls = painter.board(w, pic, 0.0011);                                  // a hair further away, or they would cut into flat splats that lie on them
  c.layer = painter.layer(made); c.shadow = new Shadow([x0, x1], [y0, y1], 0.016 / h.scale); const s = c.shadow; c.shade = sheet(s, 0.002, [0.346, 0.303, 0.25]);
  c.Q = motion(m.q, h.col("show.q")); c.O = motion(m.o, h.col("show.o")); c.o = new Float64Array(7 * m.objects.length); all.longest = m.longest; c.ready = true; lineUp(); pose(c); wake(); return c;
}
/** Wide screens show a zigzag row. Narrow ones show one cube at a time, in a row that goes round for ever. */
function lineUp() {
  const P = all.pitch, y = orbit.at.y - MID;
  for (const c of all.cast) { const at = (c.i - 2) * P; c.place.p.set(all.wide && c.i % 2 ? -0.62 : 0, all.wide ? at : at + 5 * P * Math.round((y - at) / (5 * P)), c.up); c.seen = !!c.ready && (all.wide || Math.abs(c.place.p.y - y) < P * 1.35); }
}
/** Robot, things and shadow of one cube as they are at this moment of the motion. */
function pose(c) {
  const v = all.u <= 1 ? all.u : 2 - all.u, f = v * (all.longest + 10) - 5 + (c.Q.frames - all.longest) / 2, seat = c.at = c.seat.on(c.place);
  c.Q.at(f, c.bot.q); c.bot.fk(); c.O.at(f, c.o); c.layer.put("robot", c.bot.places(seat)); c.things.forEach((o, i) => { put(o, c.o, 7 * i); c.layer.put(o.name, o.at.on(seat)); }); c.layer.put("stuff", c.place); c.shadow.cast(c.bot, c.things); c.shade.update();
}
function stepAll(dt) { if (!calm) all.u = (all.u + dt / (all.longest / 12 * 1.02)) % 2; else if (!all.u) all.u = 0.42; for (const c of all.cast) if (c.seen) pose(c); }
/** Bring cube k (counted from the middle one) to the front on a narrow screen. */
function glideTo(k, seconds, soft = true) { all.k = k; all.glide = { from: goal.at.y, to: MID + k * all.pitch, t: 0, seconds, soft }; }
const cubeOf = (k) => all.cast[((k + 2) % 5 + 5) % 5];
function moveAll(dt) {
  const s = all.glide; for (const c of all.cast) c.up += ((c === all.hot ? 0.05 : 0) - c.up) * 0.16;
  if (s) { s.t = Math.min(1, s.t + dt / s.seconds); goal.at.y = orbit.at.y = s.from + (s.to - s.from) * (s.soft ? ease(s.t) : 1 - (1 - s.t) ** 3); if (s.t >= 1) all.glide = null; }
  if (!drag && !calm) {
    all.sway += dt; if (all.wait > 0) all.wait -= dt; else all.own = Math.max(0, all.own - dt / 3);
    const w = ease(all.own); goal.a = all.a * w + 0.05 * Math.sin(all.sway * Math.PI / 8) * (1 - w); goal.e = all.e * w + HIGH * (1 - w);
    if (!all.wide && !s && all.wait <= 0 && cubeOf(all.k + 1).ready) { glideTo(all.k + 1, 1.5); all.wait = 5; }
  }
  if (!all.wide && !S.busy) note(cubeOf(all.k).ready ? "" : "Loading " + LABEL[cubeOf(all.k).name] + "\u2026"); lineUp();
}
/** The cube under the pointer. */
function cubeAt(e) {
  const r = ui.stage.getBoundingClientRect(), way = cam.through((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2, 1).sub(cam.eye); let best = null, near = Infinity;
  for (const c of all.cast) if (c.seen) { const q = c.place.q.clone().back(), o = cam.eye.clone().sub(c.place.p).turn(q).toArray(), d = way.clone().turn(q).toArray(); let a = 0, b = Infinity; [[-0.035, 1], [-0.5, 0.535], [-0.1, 1]].forEach(([lo, hi], i) => { const u = (lo - o[i]) / d[i], v = (hi - o[i]) / d[i]; a = Math.max(a, Math.min(u, v)); b = Math.min(b, Math.max(u, v)); }); if (a < b && a < near) { near = a; best = c; } }
  return best;
}

/* ---------- one robot in the real lab: a quick version first, the fine one as soon as it is here ---------- */
const lab = { bots: {}, sharp: {}, layer: null, shadow: null, things: null, fine: null };
const roomOf = (name) => name === "ur5" ? "lab.ur5" : "lab", quick = (name, priority) => Promise.all([file(roomOf(name) + ".quick", priority), photo(roomOf(name), priority), file("things", priority)]);
const best = (name) => Promise.all([file(name), file(roomOf(name))]);
async function enter(name) {
  busy(true);
  const slow = setTimeout(() => busy(true, name === "all" ? "" : "Loading " + LABEL[name] + "\u2026"), 180);   // only if it takes a moment
  try {
    if (name === "all") { all.k = Math.max(0, all.cast.findIndex((c) => c.name === S.mode)) - 2; await cube(cubeOf(all.k)); S.mode = "all"; S.demo = null; fit(); S.cam = "orbit"; frameAll(); }
    else {
      const [[h], [q, pic, t]] = await Promise.all([fetchCube(all.cast.find((c) => c.name === name)), quick(name)]), spec = h.spec, n = spec.turned; lab.head = t;
      lab.bots[name] ||= new Robot(spec, points(part(h, "robot"), 900)); lab.things ||= Object.fromEntries(["apple", "banana", "block", "plate"].map((o) => [o, { name: o, at: new Place(), on: false, dots: points(part(t, o), 160) }]));
      S.mode = name; S.demo = null; S.bot = lab.bots[name]; for (const o of Object.values(lab.things)) o.at.s = spec.object_scale;
      lab.place = n == null ? new Place() : new Place(V(n, 0, 0), Turn.about(UP, Math.PI)); lab.shadow = new Shadow(n == null ? [-0.1, 0.8] : [n - 0.8, n + 0.1], n == null ? [-0.76, 0.77] : [-0.77, 0.76], 0.016);
      const { x, y } = q.board; lab.shade?.free(); lab.shade = sheet(lab.shadow, 0.001, [0.098, 0.075, 0.051]); lab.top?.free(); lab.top = painter.board({ pos: [x[0], y[0], -0.001, x[0], y[1], -0.001, x[1], y[1], -0.001, x[1], y[0], -0.001], uv: [0, 0, 1, 0, 1, 1, 0, 1], index: [0, 1, 2, 0, 2, 3] }, pic);
      furnish(...(lab.sharp[name] || [part(q, "room"), part(h, "robot")])); fit(); S.bot.home(); layout(spec.tasks[0]); S.cam = "orbit"; frameLab(); refresh();
      lab.fine = lab.sharp[name] ? null : best(name).then(([r, room]) => { lab.sharp[name] = [part(room, "room"), part(r, "robot")]; if (S.mode === name) { furnish(...lab.sharp[name]); refresh(); wake(); } }).catch(() => {});
    }
    ui.sync();
  } finally { clearTimeout(slow); busy(false); }
  wake();
}
/** The splats of the lab: they are sorted together, so that each can stand in front of any other. */
function furnish(room, robot) { lab.layer?.free(); lab.layer = painter.layer({ room, robot, ...Object.fromEntries(Object.keys(lab.things).map((o) => [o, part(lab.head, o)])) }); lab.layer.put("room", lab.place); }
/** After something moved: links, things and shadow. */
function refresh() {
  const l = lab.layer, on = Object.values(lab.things).filter((o) => o.on), seen = [...new Set(S.bot.dots.map((d) => d.b))]; l.put("robot", S.bot.places()); for (const o of Object.values(lab.things)) { l.show(o.name, o.on); if (o.on) l.put(o.name, o.at); }
  l.tint("robot", S.links ? (b) => INK[Math.max(0, seen.indexOf(b)) * 3 % INK.length] : null); lab.shadow.cast(S.bot, on); lab.shade.update();
}
function layout(d) { for (const o of Object.values(lab.things)) o.on = false; d.objects.forEach((n, i) => { lab.things[n].on = true; put(lab.things[n], d.first, 7 * i); }); S.scene = d; }
function stepDemo(dt) {
  const d = S.demo, t = d.t += dt * d.rec.fps; d.q.at(t, S.bot.q); S.bot.fk(); d.o.at(t, d.buf); d.rec.objects.forEach((n, i) => put(lab.things[n], d.buf, i * 7)); S.bot.spec.arms.forEach((a, k) => { S.bot.grip[k] = S.bot.readGrip(k); }); refresh();
  if (t >= d.q.frames - 1) { S.demo = null; d.done({ success: true, message: d.rec.message, seconds: +(d.q.frames / d.rec.fps).toFixed(1) }); ui.sync(); }
}

/* ---------- cameras ---------- */
const orbit = { a: 0, e: 0.3, r: 3, at: V(), fov: 40 }, goal = { a: 0, e: 0.3, r: 3, at: V(), fov: 40 }, snap = () => { Object.assign(orbit, { a: goal.a, e: goal.e, r: goal.r, fov: goal.fov }); orbit.at.copy(goal.at); };
function frameAll(film = false) {
  // film: start where the film's camera stands, then move to the middle of the picture
  const asp = cam.aspect, wide = all.wide = asp > 1.45, set = (o, z, half) => { o.at.set(wide ? 0.05 : 0, wide ? MID : MID + all.k * all.pitch, z); o.fov = 2 * Math.atan(half / EYE) / DEG; Object.assign(o, { a: 0, e: HIGH, r: EYE }); };
  all.pitch = wide ? 1.33 : 1.52; all.glide = null; all.own = 0; all.wait = 4; if (wide) all.k = 0;
  set(goal, wide ? 0.39 : 0.28, wide ? Math.max(3.68 / asp, 1.04) : Math.max(0.84 / asp, 0.89)); if (film) set(orbit, wide ? 0.11 : 0.10, wide ? 3.673 / asp : 0.9215 / asp); else snap(); lineUp();
  ui.hint.textContent = wide ? (matchMedia("(pointer: coarse)").matches ? "Tap" : "Click") + " a cube to drive its robot" : "Swipe for the next robot, tap to drive it";
}
function frameLab() {
  // look from where the robot's own camera looks, and move until the robot and its workspace fill the picture
  const spec = S.bot.spec, c = spec.cameras[spec.default_camera], eye = V(...c.pos), dir = V(0, 0, 1).turn(Turn.of(c.quat)), w = spec.workspace, pts = [];
  for (const d of S.bot.dots) if (d.b) pts.push(d.p.clone().turn(S.bot.Q[d.b]).add(S.bot.P[d.b])); for (const x of w.x) for (const y of w.y) pts.push(V(x, y, 0));
  const right = dir.clone().cross(UP).setLength(1), up = right.clone().cross(dir), box = [1e9, -1e9, 1e9, -1e9];
  for (const p of pts) { const l = p.clone().sub(eye), z = l.dot(dir), u = l.dot(right) / z, v = l.dot(up) / z; box[0] = Math.min(box[0], u); box[1] = Math.max(box[1], u); box[2] = Math.min(box[2], v); box[3] = Math.max(box[3], v); }
  const mid = V((w.x[0] + w.x[1]) / 2, 0, 0.1).sub(eye).dot(dir), look = dir.clone().add(right, (box[0] + box[1]) / 2).add(up, (box[2] + box[3]) / 2), at = eye.clone().add(look, mid), d = eye.clone().sub(at), n = look.length();
  goal.r = d.length(); goal.a = Math.atan2(d.y, d.x); goal.e = Math.asin(d.z / goal.r); goal.at.copy(at); goal.fov = clamp(2 * Math.atan(Math.max((box[3] - box[2]) / 2 * 1.24, (box[1] - box[0]) / 2 * 1.16 / cam.aspect) / n) / DEG, 18, 78); snap();
}
const wideAs = (fov, k) => 2 * Math.atan(Math.tan(fov * DEG / 2) * k) / DEG;
function aim(name) {
  if (name === "orbit") { cam.look(V(Math.cos(orbit.a) * Math.cos(orbit.e), Math.sin(orbit.a) * Math.cos(orbit.e), Math.sin(orbit.e)).times(orbit.r).add(orbit.at), orbit.at); cam.fov = orbit.fov; }
  else { const c = S.bot.spec.cameras[name], b = c.body; cam.from(V(...c.pos).turn(S.bot.Q[b]).add(S.bot.P[b]), S.bot.Q[b].clone().times(Turn.of(c.quat))); cam.fov = wideAs(c.fov, Math.max(1, 16 / 9 / cam.aspect)); }   // the whole 16:9 picture fits
  cam.near = S.mode === "all" ? 3 : 0.02;
}
/** What there is to draw. */
function scene() {
  if (S.mode !== "all") return { back: [0.77, 0.755, 0.725], boards: [[lab.top, lab.place]], shades: [[lab.shade]], layers: [lab.layer] };
  const c = all.cast.filter((x) => x.seen).sort((a, b) => cam.back.dot(a.place.p) - cam.back.dot(b.place.p)); return { back: "sky", boards: c.map((x) => [x.walls, x.place]), shades: c.map((x) => [x.shade, x.at]), layers: c.map((x) => x.layer) };
}

/* ---------- the loop ---------- */
/** Draws one picture. Says whether the camera is still on its way. */
function paint() {
  let way = 0; if (S.cam === "orbit") { for (const k of ["a", "e", "r", "fov"]) { const d = (goal[k] - orbit[k]) * 0.18; orbit[k] += d; way = Math.max(way, Math.abs(d)); } way = Math.max(way, goal.at.clone().sub(orbit.at).length()); orbit.at.lerp(goal.at, 0.18); }
  aim(S.cam); painter.draw(cam, scene()); return way > 1e-4;
}
function tick(now) {
  raf = 0; if (!S.ready || !visible) { last = 0; return; } const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now; let go = !!drag;
  if (S.mode === "all") { moveAll(dt); stepAll(dt); go ||= !calm || all.glide || all.cast.some((c) => Math.abs(c.up - (c === all.hot ? 0.05 : 0)) > 1e-3); } else if (S.demo) { stepDemo(dt); go = true; }
  if (paint()) go = true; ui.pin(); if (go) { keepUp(dt); wake(); } else last = 0;                        // nothing moves any more: rest until something does
}
const dots = () => Math.min(devicePixelRatio || 1, !small ? 1.5 : S.mode === "all" ? 2 : 1.6);
/** Fewer pixels on devices that cannot keep up (under 26 pictures a second; phones that save power stay at 30). */
function keepUp(dt) { S.slow += (dt - S.slow) * 0.06; if (++S.seen > 50 && S.slow > 0.038 && dots() * S.sharp > 0.9) { S.sharp *= 0.82; S.seen = 0; S.slow = 0.016; fit(true); } }
const wake = () => { if (!raf && visible) raf = requestAnimationFrame(tick); };
/** A 16:9 picture from one of the cameras, in any size. */
function picture(name, width) {
  const keep = cam.aspect, was = keep; cam.aspect = 16 / 9; aim(name);
  if (name === "orbit") { if (S.mode === "all") { cam.look(V(Math.cos(orbit.a) * Math.cos(orbit.e), Math.sin(orbit.a) * Math.cos(orbit.e), Math.sin(orbit.e)).times(EYE).add(V(all.wide ? 0.05 : 0, orbit.at.y, 0.354)), V(all.wide ? 0.05 : 0, orbit.at.y, 0.354)); cam.fov = 2 * Math.atan((all.wide ? 2.07 : 0.93) / EYE) / DEG; } else cam.fov = wideAs(orbit.fov, Math.min(1, was * 9 / 16)); }
  const o = painter.picture(cam, scene(), Math.round(width), Math.round(width * 9 / 16)); cam.aspect = keep; aim(S.cam); wake(); return o.toDataURL("image/png");
}

/* ---------- the page around it ---------- */
const ui = { pins: {} }; let drag = null;
function note(text) { if (ui.note.textContent !== text) { ui.note.textContent = text; ui.note.hidden = !text; } }
function busy(on, text = "") { S.busy = on; note(text); ui.bar.inert = on; }
function build() {
  const stage = ui.stage = root.querySelector(".lab-stage"), gate = ui.gate = root.querySelector(".lab-gate"), go = ui.go = gate.querySelector("button"); const canvas = ui.gl = el("canvas", "ss-gl"); canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", "Robots made of Gaussian splats at work"); stage.prepend(canvas);
  ui.note = el("p", "ss-note"); ui.note.hidden = true; ui.note.setAttribute("role", "status"); ui.over = el("div", "ss-over"); ui.hint = el("p", "ss-hint"); ui.hint.hidden = true; stage.append(ui.over, ui.hint, ui.note);
  const btn = (t, f, cls) => { const b = el("button", cls, t); b.type = "button"; b.addEventListener("click", f); return b; }, guard = (p) => p.catch((e) => { S.busy = false; note(e.message); setTimeout(() => ui.note.textContent === e.message && note(""), 6000); });
  const seg = (label, items, pick) => { const g = el("div", "lab-seg"); g.setAttribute("role", "group"); g.setAttribute("aria-label", label); g.fill = (list, now) => { g.textContent = ""; for (const [t, v] of list) { const b = btn(t, () => pick(v)); b.setAttribute("aria-pressed", v === now); g.append(b); } g.hidden = !list.length; }; g.fill(items, null); return g; };
  ui.bar = root.querySelector(".lab-bar"); ui.who = seg("Robot", [["All five", "all"], ...NAMES.map((n) => [LABEL[n], n])], (v) => guard(api.load(v))); ui.cams = seg("Camera", [], (v) => { S.cam = v; ui.sync(); wake(); });
  ui.tasks = el("div", "ss-tasks"); ui.links = btn("Colour by link", () => api.links(!S.links)); ui.jb = btn("Joints", () => { ui.joints.hidden = !ui.joints.hidden; ui.sync(); }); ui.more = el("div", "ss-row"); ui.more.append(ui.links, ui.jb);
  ui.joints = el("div", "ss-joints"); ui.joints.hidden = true; ui.cmd = el("div", "ss-cmd"); ui.code = el("code"); ui.copy = btn("Copy", async () => { try { await navigator.clipboard.writeText(ui.code.textContent); ui.copy.textContent = "Copied"; } catch { ui.copy.textContent = "Select it"; } setTimeout(() => { ui.copy.textContent = "Copy"; }, 1500); }); ui.cmd.append(ui.code, ui.copy);
  ui.bar.append(ui.who, ui.tasks, ui.cams, ui.more, ui.joints, ui.cmd); ui.bar.hidden = true;
  ui.play = (t) => guard(api.play(t));
  ui.sync = () => {
    const one = S.mode !== "all", spec = one ? S.bot.spec : null; ui.who.fill([["All five", "all"], ...NAMES.map((n) => [LABEL[n], n])], S.mode); ui.cams.fill(one ? [["Orbit", "orbit"], ...Object.keys(spec.cameras).filter((c) => c !== spec.default_camera).map((c) => [CAMS[c] || c, c])] : [], S.cam);
    ui.tasks.textContent = ""; ui.tasks.hidden = !one; if (one) for (const d of spec.tasks) { const t = d.task.replace(/put the (\w+) on the plate, then put the (\w+) on the plate/, "Both: $1, then $2").replace(/put the (\w+) on the plate/, "$1 on plate"), b = btn(t[0].toUpperCase() + t.slice(1), () => ui.play(d.task), "lab-main"); b.setAttribute("aria-pressed", S.demo?.rec === d); ui.tasks.append(b); }
    ui.more.hidden = !one; ui.links.setAttribute("aria-pressed", S.links); ui.jb.setAttribute("aria-pressed", !ui.joints.hidden); if (!one) ui.joints.hidden = true; ui.cmd.hidden = !one; if (one) { ui.code.textContent = api.command(); if (!ui.joints.hidden) sliders(); } pins(); wake();
  };
  go.addEventListener("click", () => { start().catch(() => {}); }); for (const n of ["pointerenter", "touchstart", "focus"]) go.addEventListener(n, () => warm(true), { passive: true, once: true });
  /* look around: drag to turn, swipe from cube to cube on a narrow screen, tap a cube to open its robot, wheel with the pointer pressed or pinch to come closer */
  stage.addEventListener("pointerdown", (e) => { if (!S.ready || e.target.closest("button")) return; drag = { x: e.clientX, y: e.clientY, a: goal.a, e: goal.e, t: orbit.at.y, k: all.k, now: performance.now(), id: e.pointerId, moved: 0 }; if (S.mode === "all") all.glide = null; stage.setPointerCapture(e.pointerId); wake(); });
  stage.addEventListener("pointermove", (e) => {
    if (!drag) { if (S.ready && S.mode === "all" && e.pointerType === "mouse") { all.hot = e.target.closest("button") ? null : cubeAt(e); stage.style.cursor = all.hot ? "pointer" : ""; wake(); } return; } if (e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved = Math.max(drag.moved, Math.hypot(dx, dy)); if (S.cam !== "orbit" && drag.moved > 6) { S.cam = "orbit"; ui.sync(); }
    if (S.mode !== "all") { goal.a = drag.a - dx * 0.006; if (e.pointerType !== "touch") goal.e = clamp(drag.e + dy * 0.005, 0.03, 1.45); }
    else if (all.wide) { goal.a = all.a = clamp(drag.a - dx * 0.0022, -0.5, 0.5); if (e.pointerType !== "touch") goal.e = all.e = clamp(drag.e + dy * 0.003, 0.14, 1.0); else all.e = goal.e; }
    else { goal.at.y = orbit.at.y = drag.t - dx * 2 * EYE * Math.tan(orbit.fov * DEG / 2) / stage.clientHeight; const c = cubeOf(drag.k - Math.sign(dx)); if (drag.moved > 8 && !c.ready) cube(c, "high").catch(() => {}); } wake();
  });
  stage.addEventListener("pointerleave", () => { all.hot = null; wake(); });
  for (const n of ["pointerup", "pointercancel"]) stage.addEventListener(n, (e) => {
    const d = drag; drag = null; wake(); if (!d || S.mode !== "all") return; const tap = n === "pointerup" && d.moved < 8, c = tap ? cubeAt(e) : null, dx = e.clientX - d.x;
    if (all.wide) { if (!tap) { all.own = 1; all.wait = 5; } if (c) guard(api.load(c.name)); return; }
    const went = (orbit.at.y - d.t) / all.pitch, go = Math.abs(went) > 0.17 || (Math.abs(dx) > 24 && performance.now() - d.now < 350) ? -Math.sign(dx) * Math.max(1, Math.round(Math.abs(went))) : 0; all.wait = 9;
    if (c && Math.abs(c.place.p.y - orbit.at.y + MID) < 0.3) guard(api.load(c.name)); else glideTo(c ? Math.round(c.place.p.y / all.pitch) : d.k + go, c ? 0.8 : 0.45, !!c);
  });
  stage.addEventListener("wheel", (e) => { if (!S.ready || !(e.ctrlKey || e.metaKey)) return; e.preventDefault(); if (S.mode === "all") goal.fov = clamp(goal.fov * Math.exp(e.deltaY * 0.004), 5, 24); else goal.r = clamp(goal.r * Math.exp(e.deltaY * 0.004), 0.5, 7); wake(); }, { passive: false });
}
/** A handle on each gripper. */
function pins() {
  ui.over.textContent = ""; ui.pins = {}; ui.hint.hidden = S.mode !== "all"; if (S.mode !== "all") { all.hot = null; ui.stage.style.cursor = ""; }
  if (S.mode !== "all") S.bot.spec.arms.forEach((a, k) => {
    const b = el("button", "ss-grab"); b.type = "button"; b.setAttribute("aria-label", "Drag the " + (S.bot.spec.arms.length > 1 ? a.name + " " : "") + "gripper. Arrow keys move it, space opens and closes it."); let h = null;
    const move = (p) => { S.demo = null; S.bot.reach(p, h?.q, k, 24); refresh(); ui.code.textContent = api.command(); wake(); }, grab = () => { S.bot.setGrip(S.bot.grip[k] > 0.5 ? 0 : 1, k); S.bot.fk(); refresh(); wake(); };
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); if (S.demo) stopDemo(); const t = S.bot.tip(k); h = { q: t.q, p: t.p, x: e.clientX, y: e.clientY, moved: 0 }; b.setPointerCapture(e.pointerId); b.classList.add("on"); });
    b.addEventListener("pointermove", (e) => { if (!h) return; const n = cam.see(h.p), r = ui.stage.getBoundingClientRect(), dx = e.clientX - h.x, dy = e.clientY - h.y; h.moved = Math.max(h.moved, Math.hypot(dx, dy)); const w = cam.through(n.x + dx / r.width * 2, n.y - dy / r.height * 2, n.z); w.z = Math.max(0.012, w.z); move(w); });
    for (const n of ["pointerup", "pointercancel"]) b.addEventListener(n, () => { if (h && h.moved < 5) grab(); h = null; b.classList.remove("on"); ui.sync(); });
    b.addEventListener("keydown", (e) => { const d = { ArrowUp: V(0, 0, 0.02), ArrowDown: V(0, 0, -0.02), ArrowLeft: V(0, 0.02, 0), ArrowRight: V(0, -0.02, 0) }[e.key]; if (d) { e.preventDefault(); const t = S.bot.tip(k); h = { q: t.q }; move(t.p.add(d)); h = null; } else if (e.key === " ") { e.preventDefault(); grab(); } });
    ui.over.append(b); ui.pins[a.name] = { b, p: () => S.bot.tip(k).p, grab: true };
  });
}
ui.pin = () => { const w = ui.w, h = ui.h; for (const k in ui.pins) { const { b, p, grab } = ui.pins[k], n = cam.see(p()), off = n.z < cam.near || Math.abs(n.x) > 0.98 || Math.abs(n.y) > 0.97 || (grab && (S.cam !== "orbit" || S.demo)); b.hidden = off; if (!off) b.style.transform = `translate(${((n.x + 1) / 2 * w).toFixed(1)}px, ${((1 - n.y) / 2 * h).toFixed(1)}px) translate(-50%, -50%)`; } };
function sliders() {
  ui.joints.textContent = ""; const spec = S.bot.spec, row = (label, min, max, step, val, f) => { const l = el("label"), i = el("input"), o = el("output", null, String(val)); i.type = "range"; Object.assign(i, { min, max, step, value: val }); i.addEventListener("input", () => { S.demo = null; o.textContent = i.value; f(+i.value); S.bot.fk(); refresh(); ui.code.textContent = api.command(); wake(); }); l.append(el("span", null, label), i, o); ui.joints.append(l); };
  spec.arms.forEach((a, k) => { for (const j of a.joints) { const J = spec.joints[j]; row(J.name.replaceAll("_", " ").replace("/", " "), Math.round(J.range[0] / DEG), Math.round(J.range[1] / DEG), 1, Math.round(S.bot.q[j] / DEG), (v) => { S.bot.q[j] = v * DEG; }); } row((spec.arms.length > 1 ? a.name + " " : "") + "gripper", 0, 1, 0.01, +S.bot.grip[k].toFixed(2), (v) => S.bot.setGrip(v, k)); });
}
function fit(keep) {
  const r = ui.stage.getBoundingClientRect(); if (!painter || !r.width) return; const k = dots() * S.sharp, w = Math.floor(r.width * k), h = Math.floor(r.height * k); ui.w = r.width; ui.h = r.height;
  if (ui.gl.width !== w || ui.gl.height !== h) { ui.gl.width = w; ui.gl.height = h; } const was = cam.aspect; cam.aspect = r.width / r.height; if (S.ready && Math.abs(was - cam.aspect) > 0.02) { if (S.mode === "all") { frameAll(); others(); } else frameLab(); } if (S.ready && keep !== true) { paint(); wake(); }
}

/* ---------- opening ---------- */
/** What the film shows, now or some seconds from now: the cube in front (from 0), how far the camera is between two, the turn of the camera, and the moment of the motion. */
function film(wide, ahead = 0) {
  const v = ui.gate.querySelector("video"), t = v && v.duration && v.readyState > 1 ? (v.currentTime + ahead) / v.duration % 1 : 0; if (wide) { const w = (t + 0.275) % 1; return { i: 2, y: 2, a: 0.05 * Math.sin(2 * Math.PI * w), u: 2 * w }; }   // that film starts a little later in the motion
  const HOLD = 0.56, s = (t * 5 + 2) % 5, i = Math.floor(s), u = s % 1, w = clamp((u - HOLD) / (1 - HOLD), 0, 1), y = i + ease(w), k = Math.round(y) % 5;
  return { i: k, y: y >= 4.5 ? y - 5 : y, a: -0.075 * Math.cos(Math.PI * (u < HOLD ? u / HOLD : 1 + w)), at: (n) => { const g = (s - k + 2.5 + 5) % 5 - 2.5; return clamp(((g + 0.30) / 1.12 * (n + 8) + 1 - (n - all.longest) / 2) / (all.longest + 10), 0, 1); } };
}
const idle = window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 1500 }) : (f) => setTimeout(f, 60);
const stageWide = () => { const r = ui.stage.getBoundingClientRect(); return r.width / r.height > 1.45; };
/** Get the first look ready before anyone asks: the cube in the film and the one that comes next. Not on slow or metered lines, unless a finger is on its way to the button. */
function warm(soon) {
  const n = navigator.connection; if (starting || (!soon && n && (n.saveData || /2g|3g/.test(n.effectiveType || "")))) return; const wide = stageWide();
  for (const c of wide ? all.cast : soon ? [all.cast[film().i]] : [all.cast[film().i], all.cast[film(false, 3).i]]) fetchCube(c, soon ? "high" : "low").then(() => idle(() => cube(c).catch(() => {}))).catch(() => {}); if (!wide && !soon && !all.cast.every((c) => c.ready)) setTimeout(function again() { if (ui.stage.getBoundingClientRect().bottom > 0) warm(); else setTimeout(again, 1000); }, 1000);
}
function start() {
  return starting ||= (async () => {
    ui.go.disabled = true; ui.go.textContent = "Loading\u2026"; const v = ui.gate.querySelector("video"); v?.pause();
    try {
      const wide = stageWide(), now = film(wide), first = wide ? all.cast : [...new Set([now.i, Math.floor(now.y + 5) % 5, Math.ceil(now.y) % 5])].map((i) => all.cast[i]), wait = first.map((c) => fetchCube(c, "high")); for (const w of wait) w.catch(() => {});
      brush(); all.k = now.i - 2; fit(); all.wide = wide; await Promise.all(first.map((c) => cube(c)));
      frameAll(true); all.u = wide ? now.u : now.at(cubeOf(all.k).Q.frames); orbit.a = now.a; if (!wide) orbit.at.y = MID + (now.y - 2) * all.pitch; lineUp(); stepAll(0); S.ready = true; paint();
      new ResizeObserver(() => fit()).observe(ui.stage); new IntersectionObserver((en) => { visible = en.some((x) => x.isIntersecting); wake(); }).observe(root); ui.bar.hidden = false; ui.sync(); requestAnimationFrame(() => { ui.gate.classList.add("gone"); setTimeout(() => ui.gate.remove(), 500); }); others();
    } catch (e) { console.error(e); starting = null; v?.play().catch(() => {}); ui.go.disabled = false; ui.go.textContent = "Try again"; const n = ui.gate.querySelector("span"); if (n) n.textContent = /WebGL/i.test(String(e)) ? "The live version needs WebGL 2, which this browser did not provide. The film shows the same scene." : "Could not load the live version: " + e.message; throw e; }
  })();
}
/** The rest, quietly: first the cubes, the next one first, then what the lab needs to be there at once. */
async function others() { try { for (const k of [1, -1, 2, -2, 0]) await cube(cubeOf(all.k + k)); await quick("franka", "low"); await quick("ur5", "low"); } catch { /* it is fetched again when it is needed */ } }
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
  async load(name) { await start(); if (name !== "all" && !NAMES.includes(name)) throw new Error(`Unknown robot "${name}". Use one of: ${NAMES.join(", ")}, all.`); if (S.demo) stopDemo(); if (S.mode !== name) await enter(name); return api.state(); },
  /** Set the joints of the robot. Angles in the order of state().joints. grip: 0 closed to 1 open, or one per arm. */
  async setJoints({ deg, rad, grip, arm } = {}) {
    await start(); const bot = one(); if (S.demo) stopDemo(); const arms = arm == null ? bot.spec.arms : [bot.spec.arms[armOf(bot, arm)]], J = arms.flatMap((a) => a.joints), a = deg || rad;
    if (a) { if (!Array.isArray(a) && !ArrayBuffer.isView(a) || a.length !== J.length || [...a].some((v) => !Number.isFinite(+v))) throw new Error(`${S.mode} needs ${J.length} angles: ${J.map((j) => bot.spec.joints[j].name).join(", ")}.`); J.forEach((j, i) => { const v = deg ? a[i] * DEG : +a[i], [lo, hi] = bot.spec.joints[j].range; if (v < lo - 1e-3 || v > hi + 1e-3) throw new Error(`${bot.spec.joints[j].name} = ${(v / DEG).toFixed(1)} deg is outside its range, ${Math.round(lo / DEG)} to ${Math.round(hi / DEG)} deg.`); }); J.forEach((j, i) => { bot.q[j] = deg ? a[i] * DEG : +a[i]; }); }
    if (grip != null) arms.forEach((x, i) => { const v = Array.isArray(grip) ? grip[i] : grip; if (!(v >= 0 && v <= 1)) throw new Error("grip goes from 0 (closed) to 1 (open)."); bot.setGrip(+v, bot.spec.arms.indexOf(x)); });
    bot.fk(); refresh(); ui.sync(); wake(); return api.state();
  },
  /** Move the fingertips to a point (metres: x forward from the robot, y to its left, z up). */
  async reach({ x, y, z, arm } = {}) { await start(); const bot = one(), k = arm == null && bot.spec.arms.length > 1 ? (y >= 0 ? 0 : 1) : armOf(bot, arm); if (S.demo) stopDemo(); const keep = Float64Array.from(bot.q), left = bot.reach(V(+x, +y, +z), bot.tip(k).q, k, 200); if (left > 0.01) { bot.q.set(keep); bot.fk(); throw new Error(`Out of reach: the closest is ${(left * 100).toFixed(1)} cm away. Workspace: x ${bot.spec.workspace.x}, y ${bot.spec.workspace.y}.`); } refresh(); ui.sync(); wake(); return api.state(); },
  /** Play a recorded physics demonstration, for example play("put the apple on the plate"). Resolves when it ends. */
  async play(task) {
    await start(); const bot = one(), want = String(task).toLowerCase(), all_ = bot.spec.tasks, d = all_.find((x) => x.task === want) || all_.find((x) => ["apple", "banana", "block"].every((o) => want.includes(o) === x.task.includes(o)) && /apple|banana|block/.test(want)); if (!d) throw new Error(`No recording of that on ${S.mode}. Recorded: ${all_.map((x) => `"${x.task}"`).join(", ")}. The Python tool can do more.`);
    const name = S.mode, h = await file(name, "high"); if (S.mode !== name) return { success: false, message: "Stopped.", seconds: 0 }; const i = all_.indexOf(d), [q, o] = h[i] ||= ["q", "o"].map((k) => motion(h.demos[i][k], h.col(`d${i}.${k}`)));
    if (S.demo) stopDemo(); layout(d); const p = new Promise((done) => { S.demo = { rec: d, q, o, t: 0, buf: new Float64Array(d.objects.length * 7), done }; }); ui.sync(); wake(); if (!visible) { S.demo.t = q.frames; stepDemo(0); } return p;
  },
  /** A 640 x 360 picture from one of the robot's cameras, as a PNG data URL. */
  async image(name, width = 640) { await start(); await (S.mode === "all" ? 0 : lab.fine); if (S.mode !== "all") { const c = Object.keys(S.bot.spec.cameras); name ??= "orbit"; if (name !== "orbit" && !c.includes(name)) throw new Error(`Unknown camera "${name}". Use one of: ${c.join(", ")}, orbit.`); } else name = "orbit"; return picture(name, clamp(width, 64, 1920)); },
  links(on = true) { S.links = !!on; if (S.mode !== "all") refresh(); ui.sync(); return S.links; },
  /** The same pose on the command line. */
  command() { const bot = one(), J = bot.spec.arms.flatMap((a) => a.joints), g = bot.grip.map((v) => +v.toFixed(2)); return `splatsim image --robot ${S.mode} --deg "${J.map((j) => +(bot.q[j] / DEG).toFixed(1)).join(" ")}" --grip "${g.join(" ")}" --out ${S.mode}.png`; },
  state() {
    if (!S.ready) return { ready: false, robots: NAMES.slice(), hint: 'call await splatsim.load("franka") first' }; if (S.mode === "all") return { ready: true, robot: "all", robots: NAMES.slice() }; const b = S.bot, s = b.spec, r3 = (v) => v.toArray().map((x) => +x.toFixed(4));
    return { ready: true, robot: S.mode, title: s.title, joints: Object.fromEntries(s.arms.flatMap((a) => a.joints).map((j) => [s.joints[j].name, +(b.q[j] / DEG).toFixed(2)])), grip: Object.fromEntries(s.arms.map((a, k) => [a.name, +b.grip[k].toFixed(3)])), fingertips: Object.fromEntries(s.arms.map((a, k) => [a.name, r3(b.tip(k).p)])), objects: Object.fromEntries(S.scene.objects.map((n) => [n, r3(lab.things[n].at.p)])), cameras: Object.keys(s.cameras), tasks: s.tasks.map((d) => d.task), playing: !!S.demo, command: api.command() };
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
if (root) { build(); const later = () => setTimeout(warm, 600); if (document.readyState === "complete") later(); else addEventListener("load", later); const asked = () => location.hash === "#3d" && start().catch(() => {}); asked(); addEventListener("hashchange", asked); }
export { api, S, all, lab, cam, orbit, goal, paint, wake, fit, picture };

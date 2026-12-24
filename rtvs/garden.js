/* The RTVS page's visual. You look through a camera in a captured garden. The view is
 * tinted by the optical flow still left to the goal view, and particles stream along it.
 * The RTVS controller (rtvs.js) runs live and flies the camera until the flow is gone.
 * Below, the interaction matrix L(Z) is drawn as six flow fields, one per camera axis.
 *
 * Agents: see window.rtvs, or https://qureshinomaan.github.io/rtvs/llms.txt */
import * as THREE from "three";
import { RTVS, leastSquares, interactionMatrix, cite, rng, AXES } from "./rtvs.js";
import { Field, readSpz } from "./field.js";

const root = document.getElementById("rtvs-lab"), FOV = 50, TY = Math.tan(FOV * Math.PI / 360), SCENE = new URL("../assets/splats/garden/", import.meta.url);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const add = (p, ...k) => { p.append(...k); return p; }, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), calm = matchMedia("(prefers-reduced-motion: reduce)").matches, small = Math.min(innerWidth, screen.width || 9999) < 760, lean = !!navigator.connection?.saveData;
const INK = ["#ff7a6b", "#f3a24d", "#f1d15c", "#7fd6ac", "#63b8ee", "#b09bff"], NAMES = ["left / right", "up / down", "forward / back", "tilt", "pan", "roll"], sym = (i) => { const b = el("b", null, i < 3 ? "v" : "\u03C9"); b.append(el("sub", null, "xyz"[i % 3])); return b; };
const FORM = [["\u22121/Z", "0"], ["0", "\u22121/Z"], ["x/Z", "y/Z"], ["xy", "1+y\u00B2"], ["\u2212(1+x\u00B2)", "\u2212xy"], ["y", "\u2212x"]];

/* direction -> hue: an even-lightness wheel, so no direction shouts */
const WHEEL = (() => { const a = new Uint8ClampedArray(360 * 3); for (let i = 0; i < 360; i++) { const h = (i + 25) * Math.PI / 180, L = .74, A = .165 * Math.cos(h), B = .165 * Math.sin(h), l = (L + .3963377774 * A + .2158037573 * B) ** 3, m = (L - .1055613458 * A - .0638541728 * B) ** 3, s = (L - .0894841775 * A - 1.291485548 * B) ** 3; [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s].forEach((c, k) => { c = clamp(c, 0, 1); a[i * 3 + k] = 255 * (c <= .0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - .055); }); } return a; })();
const hueOf = (x, y) => ((Math.atan2(y, x) * 57.29578 + 360) | 0) % 360;

/* ---------- the page around the scene ---------- */
const ui = {};
function build() {
  root.textContent = "";
  const stage = ui.stage = el("div", "lab-stage");
  for (const k of ["gl", "tint", "wind", "mark"]) { ui[k] = el("canvas", "lab-" + k); stage.append(ui[k]); }
  ui.gl.setAttribute("role", "img"); ui.gl.setAttribute("aria-label", "View through a robot camera in a garden, coloured by the optical flow left to the goal view");
  ui.status = el("p", "lab-status"); ui.goal = el("canvas"); ui.goal.width = 480; ui.goal.height = 270; const goal = add(el("figure", "lab-goal"), ui.goal, el("figcaption", null, "Goal view"));
  ui.legend = el("canvas"); ui.legend.width = ui.legend.height = 132; const legend = add(el("figure", "lab-wheel"), ui.legend, el("figcaption", null, "Flow direction")); add(stage, ui.status, goal, legend);
  const gate = ui.gate = el("div", "lab-gate"), go = ui.go = el("button", "lab-go", "Enter the garden"); go.type = "button"; gate.style.setProperty("--poster", `url("${root.dataset.poster}")`); add(gate, go, ui.note = el("span", null, small || lean ? "A real garden as Gaussian splats, about 2 MB" : "A real garden as Gaussian splats, about 2 MB, then 12 MB for full detail")); stage.append(gate);

  const bar = el("div", "lab-bar"), btn = (t, f, cls) => { const b = el("button", cls, t); b.type = "button"; b.addEventListener("click", f); return b; };
  const group = (label, items, pick, now) => { const g = el("div", "lab-seg"); g.setAttribute("role", "group"); g.setAttribute("aria-label", label); const bs = items.map(([t, v]) => { const b = btn(t, () => { sync(v); pick(v); }); b.dataset.v = v; return b; }), sync = (v) => bs.forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === String(v))); sync(now); g.sync = sync; g.append(...bs); return g; };
  ui.play = btn("Pause", () => { S.auto = false; S.mode = S.mode === "servo" ? "pause" : "servo"; }, "lab-main"); ui.fresh = btn("New view", () => { S.auto = false; newView(); });
  ui.look = group("What to show", [["Blend", "blend"], ["Flow", "flow"], ["Photo", "photo"]], (v) => { S.look = v; }, "blend");
  ui.streams = btn("Streams", () => { S.streams = !S.streams; ui.streams.setAttribute("aria-pressed", S.streams); }); ui.streams.setAttribute("aria-pressed", !calm);
  ui.ctrl = group("Controller", [["RTVS", "rtvs"], ["Least squares", "ls"]], (v) => { S.ctrl = v; }, "rtvs");
  ui.sharp = btn("Sharper scene (12 MB)", sharpen); add(bar, ui.play, ui.fresh, ui.look, ui.streams, ui.ctrl, ui.sharp);

  const eq = el("div", "lab-eq"), tile = (cap, sub) => { const f = el("figure"), c = el("canvas"); c.width = 160; c.height = 90; add(f, c, add(el("figcaption"), el("b", null, cap), el("span", null, sub))); f.c = c; return f; };
  ui.target = tile("Flow to the goal", "what the camera should cause"); ui.pred = tile("Predicted flow", "h \u00B7 L(Z) \u00B7 v, all six added up");
  const cols = el("div", "lab-cols"); ui.cols = AXES.map((a, i) => {
    const b = el("div", "lab-col"), c = el("canvas"), g = el("canvas", "lab-gauge"); c.width = 160; c.height = 90; g.width = 320; g.height = 60; b.style.setProperty("--ink", INK[i]); b.tabIndex = 0; b.setAttribute("role", "slider"); b.setAttribute("aria-label", `Drive the camera: ${NAMES[i]}`); b.setAttribute("aria-valuemin", -1); b.setAttribute("aria-valuemax", 1); b.setAttribute("aria-valuenow", 0);
    const f = el("span", "lab-form"); add(f, el("i", null, FORM[i][0]), el("i", null, FORM[i][1])); const head = add(el("span", "lab-ax"), sym(i), el("span", null, NAMES[i])); add(b, c, head, f, g); Object.assign(b, { c, g });
    const drive = (e) => { const r = b.getBoundingClientRect(), k = clamp((e.clientX - r.left) / r.width * 2 - 1, -1, 1); S.hand = AXES.map((_, j) => (j === i ? k * (i < 3 ? .55 : .5) : 0)); };
    b.addEventListener("pointerdown", (e) => { if (!S.ready) return; b.setPointerCapture(e.pointerId); S.auto = false; b.classList.add("on"); drive(e); }); b.addEventListener("pointermove", (e) => { if (b.hasPointerCapture(e.pointerId)) drive(e); });
    for (const n of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(n, () => { b.classList.remove("on"); S.hand = null; });
    b.addEventListener("keydown", (e) => { const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (!k || !S.ready) return; e.preventDefault(); S.auto = false; S.hand = AXES.map((_, j) => (j === i ? k * .3 : 0)); }); b.addEventListener("keyup", () => { S.hand = null; });
    return b;
  }); cols.append(...ui.cols);
  add(eq, add(el("div", "lab-side"), ui.target, ui.pred), add(el("div", "lab-L"), add(el("p", "lab-cap"), el("b", null, "The interaction matrix, one picture per column. "), document.createTextNode("Press and drag a picture to move the camera along that axis. Below each: the velocity in use (dot), the network\u2019s eight guesses (small marks) and the exact least-squares answer (white).")), cols));
  const probe = ui.probe = el("div", "lab-probe"); ui.where = el("p"); const t = ui.table = el("table"), rows = ["", "horizontal", "vertical", "velocity v"].map((n, r) => { const tr = el("tr"), h = el("th", null, n); h.scope = "row"; tr.append(h); for (let i = 0; i < 6; i++) { const c = el(r ? "td" : "th"); if (!r) c.append(sym(i)); c.style.setProperty("--ink", INK[i]); tr.append(c); } tr.append(el(r ? "td" : "th", "lab-sum", r ? "" : "flow")); return tr; }); t.append(...rows); add(probe, ui.where, add(el("div", "lab-scroll"), t));
  const live = [bar, eq, probe]; live.forEach((n) => { n.inert = true; }); ui.live = live; add(root, stage, ...live);
  const g = ui.legend.getContext("2d"), im = g.createImageData(132, 132); for (let y = 0; y < 132; y++) for (let x = 0; x < 132; x++) { const a = x - 65.5, b = y - 65.5, r = Math.hypot(a, b), h = hueOf(a, b) * 3, o = (y * 132 + x) * 4; im.data[o] = WHEEL[h]; im.data[o + 1] = WHEEL[h + 1]; im.data[o + 2] = WHEEL[h + 2]; im.data[o + 3] = 255 * clamp(65 - r, 0, 1) * clamp((r - 20) / 30, 0, 1); } g.putImageData(im, 0, 0);
  go.addEventListener("click", () => start()); stage.addEventListener("pointerdown", (e) => { if (S.ready) { pick(e); stage.setPointerCapture(e.pointerId); } }); stage.addEventListener("pointermove", (e) => { if (S.ready && (stage.hasPointerCapture(e.pointerId) || e.pointerType === "mouse")) pick(e); });
}
function pick(e) { const r = ui.stage.getBoundingClientRect(); S.probe = [clamp((e.clientX - r.left) / r.width, .02, .98), clamp((e.clientY - r.top) / r.height, .02, .98)]; }

/* ---------- state ---------- */
const S = { ready: false, mode: "servo", look: "blend", streams: !calm, ctrl: "rtvs", auto: !calm, hand: null, probe: [.6, .52], v: [0, 0, 0, 0, 0, 0], out: null, ls: null, t: 0, ticks: 0, seed: 1, arrived: 0, fly: null, h: 1.5, asp: 16 / 9 };
let renderer, scene, cam, mesh, Spark, splats, F, tctrl, rand = rng(11), goalCam, loading, thumb, raf = 0, visible = true, last = 0, acc = 0, frames = 0, jobs = [];
const GOALS = [[[1.42, .84, 1.02], [0, .24, 0]], [[-1.05, .72, 1.38], [.02, .22, 0]], [[.35, 1.02, -1.62], [0, .2, 0]], [[-1.6, .66, -.55], [0, .26, 0]]];
const eye = () => { const c = new THREE.PerspectiveCamera(FOV, S.asp, .03, 60); c.sync = () => { c.updateMatrixWorld(true); c.matrixWorldInverse.copy(c.matrixWorld).invert(); return c; }; return c; };
const aim = (c, p, at, roll = 0) => { c.position.fromArray(p); c.up.set(0, 1, 0); c.lookAt(at[0], at[1], at[2]); c.rotateZ(roll); return c.sync(); };

async function start() {
  if (loading) return loading; ui.go.disabled = true; ui.go.textContent = "Opening\u2026";
  return loading = (async () => {
    try {
      Spark = await import("@sparkjsdev/spark"); const buf = await (await fetch(new URL("lite.spz", SCENE))).arrayBuffer(); splats = await readSpz(buf);
      if (small) { const p = new Float32Array(Math.ceil(splats.length / 8) * 4); for (let i = 0, k = 0; i < splats.length; i += 8, k += 4) { p.set(splats.subarray(i, i + 4), k); p[k + 3] *= 1.35; } splats = p; }
      renderer = new THREE.WebGLRenderer({ canvas: ui.gl, antialias: false, powerPreference: "high-performance" }); renderer.setPixelRatio(1); scene = new THREE.Scene(); scene.background = new THREE.Color("#c3cdd2");
      scene.add(new Spark.SparkRenderer({ renderer })); mesh = new Spark.SplatMesh({ fileBytes: new Uint8Array(buf) }); scene.add(mesh); await mesh.initialized;
      cam = eye(); goalCam = eye(); thumb = el("canvas"); thumb.width = 160; thumb.height = 90; tctrl = new RTVS({ h: S.h }); fit(); new ResizeObserver(fit).observe(ui.stage); seedWind();
      aim(cam, ...GOALS[0]); S.goalId = 0; aim(goalCam, ...GOALS[0]); S.ready = true; ui.live.forEach((n) => { n.inert = false; }); await capture(goalCam); newView(true); ui.gate.classList.add("gone"); setTimeout(() => ui.gate.remove(), 900);
      new IntersectionObserver((en) => { visible = en.some((x) => x.isIntersecting); if (visible) wake(); }, { threshold: 0 }).observe(root); wake(); if (!small && !lean && !window.__rtvsTest) setTimeout(sharpen, 1500);
    } catch (e) { console.error(e); ui.go.remove(); ui.note.textContent = "This visual needs WebGL 2, which this browser did not provide. The text on this page covers the same ideas."; throw e; }
  })();
}
async function sharpen() { if (ui.sharp.disabled) return; ui.sharp.disabled = true; ui.sharp.textContent = "Loading 12 MB\u2026"; try { const m = new Spark.SplatMesh({ url: new URL("scene.spz", SCENE).href }); await m.initialized; while (S.fly || S.mode === "wait" || jobs.length) await new Promise((r) => setTimeout(r, 200)); scene.add(m); scene.remove(mesh); mesh.dispose?.(); mesh = m; ui.sharp.remove(); await capture(goalCam); } catch { ui.sharp.textContent = "Could not load it"; } }
const keep = (c) => [c.position.clone(), c.quaternion.clone()], put = (c, [p, q]) => { c.position.copy(p); c.quaternion.copy(q); c.sync(); };
function fit() { const r = ui.stage.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, small ? 1.6 : 1.5), w = Math.round(r.width * d), h = Math.round(r.height * d); if (!w || !renderer) return; if (ui.gl.width !== w || ui.gl.height !== h) { renderer.setSize(w, h, false); for (const k of ["wind", "mark"]) { ui[k].width = w; ui[k].height = h; } S.d = d; }
  const asp = w / h; if (!F || Math.abs(asp - S.asp) > .01) { S.asp = asp; const H = small ? 66 : 90; F = new Field(Math.round(H * asp), H); F.view(TY * asp, TY); S.colx = S.coly = S.sumx = S.sumy = S.wx = S.wy = null; for (const c of [cam, goalCam]) { c.aspect = asp; c.updateProjectionMatrix(); } root.style.setProperty("--asp", asp.toFixed(3)); if (S.ready && !S.fly) { const was = S.mode; capture(goalCam).then(() => { S.mode = was; }); } } }

/** Render a pose for a few frames, so the splats sort for it, then keep the picture as the goal. */
function capture(c) {
  return new Promise((done) => {
    const j = { pose: keep(c), n: 0, done }; jobs.push(j); wake();
    (async () => { while (jobs.includes(j)) { if (!raf) paint(); await new Promise((r) => setTimeout(r, 30)); } })();   // off screen there is no animation loop, so paint here
  });
}

function newView(first) {
  const id = first ? 0 : (S.goalId + 1 + (rand() * (GOALS.length - 1) | 0)) % GOALS.length, g = GOALS[id], from = keep(cam); let best = null;
  const s = eye(), q = eye(); aim(q, ...g);
  for (let i = 0; i < 24; i++) {
    const a = Math.atan2(g[0][2], g[0][0]) + (rand() - .5) * 1.05, r = Math.hypot(g[0][0], g[0][2]) * (1 + (rand() - .15) * .4); aim(s, [Math.cos(a) * r, clamp(g[0][1] + (rand() - .4) * .7, .42, 1.5), Math.sin(a) * r], [g[1][0] + (rand() - .5) * .7, g[1][1] + (rand() - .5) * .35, g[1][2] + (rand() - .5) * .7], (rand() - .5) * .75);
    F.depth(splats, s.matrixWorldInverse.elements).flowTo(s.matrixWorld.elements, q.matrixWorldInverse.elements); const score = F.overlap > .55 && F.overlap < .93 ? F.error : -1; if (!best || score > best.score) best = { score, pose: keep(s) }; if (i > 7 && best.score > .28) break;
  }
  const go = () => { S.arrived = 0; S.t = 0; S.ticks = 0; S.v.fill(0); S.mode = "servo"; tctrl.reset(); };
  const run = (async () => { if (id !== S.goalId || first) { S.goalId = id; aim(goalCam, ...g); if (!first) { S.mode = "wait"; await capture(goalCam); } } if (first || calm || window.__rtvsTest) { put(cam, best.pose); go(); } else { put(cam, from); S.mode = "fly"; S.fly = { a: from, b: best.pose, t: 0, go }; } })();
  return run;
}

/* ---------- one tick of the world ---------- */
function look() { F.depth(splats, cam.matrixWorldInverse.elements).flowTo(cam.matrixWorld.elements, goalCam.matrixWorldInverse.elements); }
function move(v, dt) { const p = new THREE.Vector3(v[0], -v[1], -v[2]).multiplyScalar(dt).applyQuaternion(cam.quaternion), w = new THREE.Vector3(v[3], -v[4], -v[5]), a = w.length() * dt; cam.position.add(p); cam.position.y = Math.max(.18, cam.position.y); if (a > 1e-9) cam.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(w.normalize(), a)).normalize(); cam.sync(); }
function think() { const P = F.points(small ? 4 : 5); if (P.x.length < 12) return false; S.ls = leastSquares(P, { h: S.h }); S.out = tctrl.step(P); return true; }
function tick(dt) {
  if (S.fly) { const f = S.fly; f.t = Math.min(1, f.t + dt / 1.9); const u = f.t * f.t * (3 - 2 * f.t); cam.position.lerpVectors(f.a[0], f.b[0], u); cam.position.y += Math.sin(u * Math.PI) * .12; cam.quaternion.slerpQuaternions(f.a[1], f.b[1], u); cam.sync(); if (f.t >= 1) { S.fly = null; f.go(); } return; }
  if (S.hand) { S.v = S.v.map((q, i) => q + (S.hand[i] - q) * .18); move(S.v, dt); S.arrived = 0; return; }
  if (S.mode !== "servo" || S.arrived) { S.v = S.v.map((q) => q * .86); if (S.arrived && (S.arrived += dt) > 4.2 && S.auto && !S.busy) newView(); return; }
  if (!think()) return; const want = S.ctrl === "ls" ? S.ls : S.out.v, k = Math.min(1, .8 / (Math.hypot(...want) || 1)); S.v = S.v.map((q, i) => q + (want[i] * k - q) * .22); move(S.v, dt); S.t += dt; S.ticks++; if (F.error < .006) S.arrived = 1e-6;
}

/* ---------- drawing ---------- */
let N = 0, px, py, age;
function seedWind() { N = small ? 620 : 1500; px = new Float32Array(N); py = new Float32Array(N); age = new Float32Array(N); for (let i = 0; i < N; i++) { px[i] = Math.random(); py[i] = Math.random(); age[i] = Math.random() * 90; } }
function windField() { if (!S.hand) return [F.fx, F.fy, 1]; const n = F.Z.length, a = S.wx ||= new Float32Array(n), b = S.wy ||= new Float32Array(n); for (let k = 0; k < n; k++) { const [p, q] = interactionMatrix(F.x[k], F.y[k], F.Z[k]); let u = 0, w = 0; for (let j = 0; j < 6; j++) { u += p[j] * S.v[j]; w += q[j] * S.v[j]; } a[k] = u * S.h; b[k] = w * S.h; } return [a, b, 1]; }
function drawWind(fx, fy, err) {
  const c = ui.wind, g = c.getContext("2d"), W = c.width, H = c.height; g.globalCompositeOperation = "destination-out"; g.fillStyle = "rgba(0,0,0,.075)"; g.fillRect(0, 0, W, H); g.globalCompositeOperation = "source-over"; if (err < .012 || !S.streams) { g.globalCompositeOperation = "destination-out"; g.fillRect(0, 0, W, H); g.fillRect(0, 0, W, H); g.globalCompositeOperation = "source-over"; return; }
  const bins = Array.from({ length: 18 }, () => []), sx = 1 / (2 * F.tx), sy = 1 / (2 * F.ty), gain = .024 / Math.sqrt(Math.max(err, .02));
  for (let i = 0; i < N; i++) {
    if (--age[i] < 0) { px[i] = Math.random(); py[i] = Math.random(); age[i] = 40 + Math.random() * 70; } const k = F.at(px[i], py[i]), u = fx[k], v = fy[k], m = Math.hypot(u, v), s = gain / Math.sqrt(Math.max(m, .004)) * Math.sqrt(m / Math.max(err, .01)) * .55, a = px[i] + u * s * sx, b = py[i] + v * s * sy;
    if (a < 0 || a > 1 || b < 0 || b > 1) { age[i] = 0; continue; } bins[hueOf(u, v) / 20 | 0].push(px[i] * W, py[i] * H, a * W, b * H); px[i] = a; py[i] = b;
  }
  g.lineCap = "round"; g.lineWidth = (small ? 1.15 : 1.35) * S.d; g.globalAlpha = clamp(err / .05, .25, .95);
  bins.forEach((l, h) => { if (!l.length) return; const o = ((h * 20 + 10) % 360) * 3; g.strokeStyle = `rgb(${WHEEL[o] * .55 + 115 | 0},${WHEEL[o + 1] * .55 + 115 | 0},${WHEEL[o + 2] * .55 + 115 | 0})`; g.beginPath(); for (let i = 0; i < l.length; i += 4) { g.moveTo(l[i], l[i + 1]); g.lineTo(l[i + 2], l[i + 3]); } g.stroke(); }); g.globalAlpha = 1;
}
const img = {}; function paintFlow(c, fx, fy, scale, dark) {               // hue from direction, strength from speed
  const g = c.getContext("2d"); if (c.width !== F.w && c === ui.tint) { c.width = F.w; c.height = F.h; } const key = F.w + "x" + F.h, im = img[key] ||= new ImageData(F.w, F.h), d = im.data;
  for (let k = 0, o = 0; k < fx.length; k++, o += 4) { const m = Math.hypot(fx[k], fy[k]), a = 1 - Math.exp(-m / scale), h = hueOf(fx[k], fy[k]) * 3; if (dark) { d[o] = 11 + (WHEEL[h] - 11) * a; d[o + 1] = 16 + (WHEEL[h + 1] - 16) * a; d[o + 2] = 27 + (WHEEL[h + 2] - 27) * a; d[o + 3] = 255; } else { d[o] = WHEEL[h]; d[o + 1] = WHEEL[h + 1]; d[o + 2] = WHEEL[h + 2]; d[o + 3] = 255 * a; } }
  if (c === ui.tint) { g.putImageData(im, 0, 0); return; } const t = S.tmp ||= el("canvas"); if (t.width !== F.w) { t.width = F.w; t.height = F.h; } t.getContext("2d").putImageData(im, 0, 0); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; g.drawImage(t, 0, 0, c.width, c.height); g.globalCompositeOperation = "soft-light"; g.globalAlpha = .75; g.drawImage(thumb, 0, 0, c.width, c.height); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
}
function arrows(c, fx, fy, scale) { const g = c.getContext("2d"), W = c.width, H = c.height; g.strokeStyle = "#fff"; g.fillStyle = "#fff"; g.lineWidth = 1.1; g.beginPath(); for (let j = 0; j < 5; j++) for (let i = 0; i < 9; i++) { const u = (i + .5) / 9, v = (j + .5) / 5, k = F.at(u, v), a = fx[k] / scale, b = fy[k] / scale, m = Math.hypot(a, b), s = m > 1 ? 1 / m : 1, x = u * W, y = v * H, ex = x + a * s * 8.5, ey = y + b * s * 8.5; g.moveTo(x, y); g.lineTo(ex, ey); if (m > .25) { const t = Math.atan2(ey - y, ex - x); g.moveTo(ex - 3 * Math.cos(t - .6), ey - 3 * Math.sin(t - .6)); g.lineTo(ex, ey); g.lineTo(ex - 3 * Math.cos(t + .6), ey - 3 * Math.sin(t + .6)); } } g.stroke(); }
function columns() {
  const n = F.Z.length, A = S.colx ||= AXES.map(() => new Float32Array(n)), B = S.coly ||= AXES.map(() => new Float32Array(n)), X = S.sumx ||= new Float32Array(n), Y = S.sumy ||= new Float32Array(n);
  for (let k = 0; k < n; k++) { const x = F.x[k], y = F.y[k], i = 1 / F.Z[k], v = S.v, h = S.h; A[0][k] = -i; B[1][k] = -i; A[2][k] = x * i; B[2][k] = y * i; A[3][k] = x * y; B[3][k] = 1 + y * y; A[4][k] = -(1 + x * x); B[4][k] = -x * y; A[5][k] = y; B[5][k] = -x; let p = 0, q = 0; for (let j = 0; j < 6; j++) { p += A[j][k] * v[j]; q += B[j][k] * v[j]; } X[k] = p * h; Y[k] = q * h; }
  const SC = [.55, .55, .3, .8, .8, .4]; ui.cols.forEach((b, i) => { paintFlow(b.c, A[i], B[i], SC[i], true); arrows(b.c, A[i], B[i], SC[i] * 1.4); gauge(b.g, i); b.setAttribute("aria-valuenow", S.v[i].toFixed(2)); });
  const sc = Math.max(.06, F.error || .06); paintFlow(ui.target.c, F.fx, F.fy, sc, true); arrows(ui.target.c, F.fx, F.fy, sc * 1.5); paintFlow(ui.pred.c, X, Y, sc, true); arrows(ui.pred.c, X, Y, sc * 1.5);
}
function gauge(c, i) {
  const g = c.getContext("2d"), W = c.width, m = S.span = Math.max(.12, (S.span || .4) * .995, ...S.v.map(Math.abs)), X = (q) => W / 2 + clamp(q / m, -1, 1) * (W / 2 - 14); g.clearRect(0, 0, W, 60); g.fillStyle = "#ffffff2b"; g.fillRect(12, 29, W - 24, 2); g.fillRect(W / 2 - 1, 20, 2, 20);
  if (S.out && !S.hand && S.mode === "servo" && !S.arrived) { g.fillStyle = INK[i] + "c0"; for (const q of S.out.candidates) g.fillRect(X(q.v[i]) - 1, 2, 2.4, 13); g.fillStyle = "#fff"; g.fillRect(X(S.ls[i]) - 1.5, 17, 3, 26); }
  g.fillStyle = INK[i]; g.beginPath(); g.arc(X(S.v[i]), 30, 10, 0, 7); g.fill();
}
function drawProbe() {
  const c = ui.mark, g = c.getContext("2d"), W = c.width, H = c.height, d = S.d; g.clearRect(0, 0, W, H); if (S.fly || !S.probe) return; const [u, v] = S.probe, k = F.at(u, v), x = F.x[k], y = F.y[k], Z = F.Z[k], L = interactionMatrix(x, y, Z), kx = W / (2 * F.tx), ky = H / (2 * F.ty);
  let ax = u * W, ay = v * H; const x0 = ax, y0 = ay, part = AXES.map((_, i) => [L[0][i] * S.v[i] * S.h * kx, L[1][i] * S.v[i] * S.h * ky]), len = part.reduce((s, p) => s + Math.hypot(...p), 0), zoom = clamp(150 * d / Math.max(len, 1), .8, 6);
  const line = (a, b, e, f, col, w) => { const t = Math.atan2(f - b, e - a), h = Math.min(9 * d, Math.hypot(e - a, f - b) * .5); g.strokeStyle = col; g.lineWidth = w * d; g.beginPath(); g.moveTo(a, b); g.lineTo(e, f); g.moveTo(e - h * Math.cos(t - .5), f - h * Math.sin(t - .5)); g.lineTo(e, f); g.lineTo(e - h * Math.cos(t + .5), f - h * Math.sin(t + .5)); g.stroke(); }; g.lineCap = g.lineJoin = "round"; const show = !S.arrived && len > 1.5 * d;
  if (show) { const pts = [[ax, ay]]; for (const p of part) { ax += p[0] * zoom; ay += p[1] * zoom; pts.push([ax, ay]); } for (const [w, dark] of [[6.5, 1], [3, 0]]) part.forEach((p, i) => { if (Math.hypot(...p) * zoom > 2.5 * d) line(...pts[i], ...pts[i + 1], dark ? "#0b101bcc" : INK[i], w); }); g.lineWidth = 2 * d; g.strokeStyle = "#0b101b"; g.beginPath(); g.arc(ax, ay, 7 * d, 0, 7); g.stroke(); g.strokeStyle = "#fff"; g.beginPath(); g.arc(ax, ay, 5.5 * d, 0, 7); g.stroke(); }
  g.fillStyle = "#0b101b"; g.beginPath(); g.arc(x0, y0, 6 * d, 0, 7); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.arc(x0, y0, 3.6 * d, 0, 7); g.fill();
  if (frames % 5) return; const R = ui.table.rows, f = (q, n = 2) => (q < 0 ? "\u2212" : "") + Math.abs(q).toFixed(n); let a = 0, b = 0; for (let i = 0; i < 6; i++) { R[1].cells[i + 1].textContent = f(L[0][i]); R[2].cells[i + 1].textContent = f(L[1][i]); R[3].cells[i + 1].textContent = f(S.v[i]); a += L[0][i] * S.v[i] * S.h; b += L[1][i] * S.v[i] * S.h; } R[1].cells[7].textContent = f(a, 3); R[2].cells[7].textContent = f(b, 3); R[3].cells[7].textContent = "";
  ui.where.textContent = `L(Z) at the white dot, ${Z.toFixed(2)} m away. On the picture, the coloured arrows are its six columns times v, laid end to end; the ring is the flow they predict. Tap anywhere to move the dot.`;
}
function status() { const e = F.error; ui.play.textContent = S.mode === "servo" && !S.arrived ? "Pause" : "Servo"; ui.status.textContent = S.hand ? "You are driving. The streams show the flow your motion causes." : S.fly || S.mode === "wait" ? "Moving to a new start" : S.arrived ? `Arrived in ${S.t.toFixed(1)} s. The real colours are back.` : `Flow left ${isNaN(e) ? "\u2013" : e.toFixed(3)}, step ${S.ticks}`; }
function paint() {
  if (jobs.length) { const j = jobs[0], was = keep(cam); put(cam, j.pose); renderer.render(scene, cam); if (++j.n >= 12) { ui.goal.height = Math.round(480 / S.asp); ui.goal.getContext("2d").drawImage(ui.gl, 0, 0, 480, ui.goal.height); jobs.shift(); put(cam, was); look(); j.done(); } else put(cam, was); return; }
  look(); renderer.render(scene, cam); const [fx, fy] = windField(), err = S.hand ? .12 : F.error || 0, amt = S.look === "photo" ? 0 : S.look === "flow" ? 1 : clamp(err / .03, 0, 1) * .88;
  if (frames % 6 === 0) { thumb.getContext("2d").drawImage(ui.gl, 0, 0, 160, 90); columns(); status(); }
  ui.tint.style.opacity = amt; ui.tint.classList.toggle("solid", S.look === "flow"); if (amt) paintFlow(ui.tint, fx, fy, S.look === "flow" ? Math.max(.03, err) : .045, S.look === "flow"); drawWind(fx, fy, err); drawProbe(); frames++;
}
function wake() { if (!raf && visible && !window.__rtvsTest) { last = 0; raf = requestAnimationFrame(loop); } }
function loop(now) { raf = 0; if (!visible) return; raf = requestAnimationFrame(loop); const dt = last ? Math.min(.05, (now - last) / 1000) : .016; last = now; if (!jobs.length && !S.busy) { acc += dt; let n = 0; while (acc >= 1 / 60 && n++ < 3) { acc -= 1 / 60; if (n > 1) look(); tick(1 / 60); } if (n >= 3) acc = 0; } paint(); }

/* ---------- for agents: a small API on window, also offered as WebMCP tools ---------- */
const round = (a, n = 4) => Array.from(a, (q) => +q.toFixed(n));
const need = () => { if (!S.ready) return start(); };
async function simulate(seconds, each, realtime) { S.busy = true; S.auto = false; const steps = Math.max(1, Math.round(seconds * 60)); try { for (let k = 0; k < steps; k++) { look(); if (each(1 / 60) === false) break; if (realtime && visible && !document.hidden) await new Promise((r) => setTimeout(r, 16)); else if (k % 30 === 29) await new Promise((r) => setTimeout(r)); } } finally { S.busy = false; } look(); if (!realtime || document.hidden) paint(); return api.state(); }
const api = {
  help: "await rtvs.start(); rtvs.state(); await rtvs.act([vx,vy,vz,wx,wy,wz], seconds); await rtvs.servo({controller:'rtvs'|'least-squares',maxSeconds}); await rtvs.reset({seed}); rtvs.probe(u,v); rtvs.grid(cols,rows); rtvs.image('camera'|'goal'); rtvs.cite('bibtex'|'text'|'json'). Units: m, s, rad. Camera frame: x right, y down, z forward. Flow is goal minus current, in units of focal length. Docs: https://qureshinomaan.github.io/rtvs/llms.txt",
  async start() { await start(); return api.state(); },
  /** What a controller would want to know, as plain numbers. */
  state() { if (!S.ready) return { ready: false, hint: "call await rtvs.start() first" }; look(); return { ready: true, flowError: +F.error.toFixed(5), arrived: F.error < .006, overlap: +F.overlap.toFixed(3), velocity: round(S.v), suggested: { rtvs: S.out && round(S.out.v), leastSquares: S.ls && round(S.ls) }, seconds: +S.t.toFixed(2), steps: S.ticks, camera: { position: round(cam.position.toArray()), quaternion: round(cam.quaternion.toArray()) }, goal: { position: round(goalCam.position.toArray()), quaternion: round(goalCam.quaternion.toArray()) }, medianDepth: +[...F.Z].sort((a, b) => a - b)[F.Z.length >> 1].toFixed(3) }; },
  /** Apply a camera velocity for a while, then report. */
  async act(v, seconds = .5, { realtime = true } = {}) { await need(); if (!Array.isArray(v) || v.length !== 6 || !v.every(Number.isFinite)) throw new Error("act() needs six numbers: [vx, vy, vz, wx, wy, wz]"); const w = v.map((q) => clamp(q, -1, 1)); S.mode = "pause"; S.arrived = 0; return simulate(clamp(seconds, 0, 10), (dt) => { S.v = w; move(w, dt); }, realtime); },
  /** Let a controller drive to the goal. */
  async servo({ controller = "rtvs", maxSeconds = 25, realtime = true } = {}) { await need(); S.ctrl = controller === "least-squares" ? "ls" : "rtvs"; ui.ctrl.sync(S.ctrl); S.mode = "servo"; S.arrived = 0; const r = await simulate(clamp(maxSeconds, 0, 120), (dt) => { tick(dt); return !S.arrived; }, realtime); return r; },
  async reset({ seed } = {}) { await need(); S.auto = false; if (seed != null) { rand = rng(seed); S.seed = seed; S.goalId = Math.abs(seed | 0) % GOALS.length; } const t = window.__rtvsTest; S.fly = null; window.__rtvsTest = true; try { await newView(); } finally { window.__rtvsTest = t; } S.mode = "pause"; wake(); return api.state(); },
  /** Depth, interaction matrix and flow at one pixel; u, v from 0 to 1. */
  probe(u = .5, v = .5) { look(); const k = F.at(u, v), L = interactionMatrix(F.x[k], F.y[k], F.Z[k]); S.probe = [u, v]; return { x: +F.x[k].toFixed(4), y: +F.y[k].toFixed(4), depth: +F.Z[k].toFixed(4), interactionMatrix: L.map((r) => round(r)), columns: AXES, flowToGoal: round([F.fx[k], F.fy[k]]) }; },
  /** A coarse grid of points in the form controllers take: { x, y, Z, fx, fy }. */
  grid(cols = 16, rows = 9) { look(); const P = { x: [], y: [], Z: [], fx: [], fy: [] }; for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const k = F.at((i + .5) / cols, (j + .5) / rows); if (!F.ok[k]) continue; for (const q in P) P[q].push(+F[q][k].toFixed(4)); } return P; },
  image(which = "camera") { if (which === "goal") return ui.goal.toDataURL("image/jpeg", .85); renderer.render(scene, cam); return ui.gl.toDataURL("image/jpeg", .85); },
  cite
};
window.rtvs = api;
{
  const obj = (properties = {}, required = []) => ({ type: "object", properties, required }), num = (description) => ({ type: "number", description }), T = [
    ["rtvs_state", "Read the garden servoing scene: flow error to the goal view, camera pose, goal pose, and the velocity each controller suggests.", obj(), async () => { await need(); return api.state(); }, true],
    ["rtvs_act", "Move the camera at a chosen velocity [vx, vy, vz, wx, wy, wz] (m/s, rad/s; x right, y down, z forward) and return the new state.", obj({ velocity: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6 }, seconds: num("Duration, up to 10. Default 0.5.") }, ["velocity"]), (a) => api.act(a.velocity, a.seconds)],
    ["rtvs_servo", "Let a visual servoing controller drive the camera to the goal view.", obj({ controller: { type: "string", enum: ["rtvs", "least-squares"] }, maxSeconds: num("Give up after this long. Default 25.") }), (a) => api.servo(a)],
    ["rtvs_reset", "Pick a new goal view and start pose. The same seed gives the same one.", obj({ seed: num("Any integer") }), (a) => api.reset(a)],
    ["rtvs_probe", "Depth, the 2x6 interaction matrix and the flow to the goal at one pixel.", obj({ u: num("0 left to 1 right"), v: num("0 top to 1 bottom") }), async (a) => { await need(); return api.probe(a.u, a.v); }, true],
    ["rtvs_cite", "Citation for the RTVS paper (IROS 2021) as BibTeX, text or JSON.", obj({ format: { type: "string", enum: ["bibtex", "text", "json"] } }), (a) => cite(a.format), true]
  ], ctx = document.modelContext || navigator.modelContext;
  api.tools = T.map(([name, description, inputSchema]) => ({ name, description, inputSchema }));
  if (ctx?.registerTool) for (const [name, description, inputSchema, run, ro] of T) try { Promise.resolve(ctx.registerTool({ name, description, inputSchema, annotations: { readOnlyHint: !!ro }, execute: async (a) => { const r = await run(a || {}); return typeof r === "string" ? r : JSON.stringify(r); } })).catch(() => {}); } catch { /* an older or stricter browser: window.rtvs still works */ }
}
if (root) { build(); if (new URLSearchParams(location.search).has("autostart")) start().catch(() => {}); }
export { api, S, paint, tick, look };

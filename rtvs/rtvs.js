/* SPDX-License-Identifier: MIT
 * Copyright (c) 2026 M. Nomaan Qureshi. Licence text: https://qureshinomaan.github.io/rtvs/LICENSE.txt
 *
 * rtvs.js: visual servoing from optical flow, in one file with no dependencies.
 *
 *   import { RTVS, leastSquares, interactionMatrix, cite } from "https://qureshinomaan.github.io/rtvs/rtvs.js";
 *
 *   const controller = new RTVS();
 *   const { v } = controller.step(points);   // camera velocity [vx vy vz wx wy wz]
 *   console.log(cite());                     // BibTeX for the paper
 *
 * A compact re-implementation, written for the web, of the controller in
 *   Qureshi, Katara, Gupta et al., "RTVS: A Lightweight Differentiable MPC Framework
 *   for Real-Time Visual Servoing", IROS 2021. https://doi.org/10.1109/IROS51168.2021.9636290
 * If it helps your work, please cite the paper: cite() returns the BibTeX.
 *
 * Conventions. Camera frame: x right, y down, z forward. Image coordinates are
 * normalised, x = (u - cx) / fx and y = (v - cy) / fy. Depth Z is along z. Flow is
 * goal minus current, in the same normalised units. Velocities are m/s and rad/s.
 * `points` is { x, y, Z, fx, fy }: five equal-length arrays (flow is fx, fy).
 */

export const PAPER = Object.freeze({
  title: "RTVS: A Lightweight Differentiable MPC Framework for Real-Time Visual Servoing",
  authors: ["M. Nomaan Qureshi", "Pushkal Katara", "Abhinav Gupta", "Harit Pandya", "Y V S Harish", "AadilMehdi Sanchawala", "Gourav Kumar", "Brojeshwar Bhowmick", "K. Madhava Krishna"],
  venue: "2021 IEEE/RSJ International Conference on Intelligent Robots and Systems (IROS)",
  year: 2021, pages: "3798-3805", doi: "10.1109/IROS51168.2021.9636290",
  url: "https://qureshinomaan.github.io/papers/rtvs/"
});

/** Citation for the paper: "bibtex" (default), "text" or "json". */
export function cite(format = "bibtex") {
  const p = PAPER;
  if (format === "json") return JSON.stringify(p, null, 2);
  if (format === "text") return `${p.authors.join(", ")}. "${p.title}." ${p.venue}, ${p.year}, pp. ${p.pages}. doi:${p.doi}`;
  return `@inproceedings{qureshi2021rtvs,
  author    = {${p.authors.join(" and ")}},
  title     = {${p.title}},
  booktitle = {${p.venue}},
  year      = {${p.year}},
  pages     = {${p.pages}},
  doi       = {${p.doi}}
}`;
}

export const AXES = ["vx", "vy", "vz", "wx", "wy", "wz"];

/** The 2x6 interaction matrix L(Z) of a point: image velocity = L(Z) * camera velocity (eq. 3). */
export function interactionMatrix(x, y, Z) {
  const i = 1 / Z;
  return [[-i, 0, x * i, x * y, -(1 + x * x), y], [0, -i, y * i, 1 + y * y, -x * y, -x]];
}

/** Flow that camera velocity v is predicted to cause over horizon h: F = h * L(Z) * v (eq. 4). */
export function predictFlow({ x, y, Z }, v, h = 1) {
  const n = x.length, fx = new Float32Array(n), fy = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const [a, b] = interactionMatrix(x[k], y[k], Z[k]);
    let p = 0, q = 0; for (let j = 0; j < 6; j++) { p += a[j] * v[j]; q += b[j] * v[j]; }
    fx[k] = p * h; fy[k] = q * h;
  }
  return { fx, fy };
}

/** The paper's flow depth normalisation layer: nu * (sigmoid(z) - 0.5), with nu = 0.4 (eq. 7). */
export const normaliseFlowDepth = (z, nu = 0.4) => nu * (1 / (1 + Math.exp(-z)) - 0.5);

/** Turn a dense flow image (pixels, interleaved u,v) and a depth image into `points`. */
export function fromImages({ flow, depth, width, height, fx, fy = fx, cx = width / 2, cy = height / 2, stride = 7 }) {
  const P = { x: [], y: [], Z: [], fx: [], fy: [] };
  for (let v = stride >> 1; v < height; v += stride) for (let u = stride >> 1; u < width; u += stride) {
    const k = v * width + u, Z = depth[k]; if (!(Z > 0) || !Number.isFinite(Z) || !Number.isFinite(flow[2 * k])) continue;
    P.x.push((u + 0.5 - cx) / fx); P.y.push((v + 0.5 - cy) / fy); P.Z.push(Z); P.fx.push(flow[2 * k] / fx); P.fy.push(flow[2 * k + 1] / fy);
  }
  return P;
}

/* Everything the loss needs from the image, once per tick: L'L, L'F and F'F.
 * Scoring a candidate velocity is then a 6x6 product, however many points there are. */
function moments({ x, y, Z, fx, fy }) {
  const A = new Float64Array(36), g = new Float64Array(6); let c = 0; const n = x.length;
  for (let k = 0; k < n; k++) {
    const [a, b] = interactionMatrix(x[k], y[k], Z[k]), p = fx[k], q = fy[k]; c += p * p + q * q;
    for (let i = 0; i < 6; i++) { g[i] += a[i] * p + b[i] * q; for (let j = i; j < 6; j++) A[i * 6 + j] += a[i] * a[j] + b[i] * b[j]; }
  }
  const m = 1 / Math.max(1, 2 * n);
  for (let i = 0; i < 6; i++) { g[i] *= m; for (let j = i; j < 6; j++) A[j * 6 + i] = A[i * 6 + j] *= m; }
  return { A, g, c: c * m, n };
}
const lossOf = (m, v, h) => { let q = 0, l = 0; for (let i = 0; i < 6; i++) { l += m.g[i] * v[i]; for (let j = 0; j < 6; j++) q += m.A[i * 6 + j] * v[i] * v[j]; } return h * h * q - 2 * h * l + m.c; };

/** Closed-form velocity that best explains the flow over horizon h: classical one-step servoing. */
export function leastSquares(points, { h = 1, damping = 1e-4 } = {}) {
  const { A, g } = moments(points), M = [];
  for (let i = 0; i < 6; i++) { M.push([]); for (let j = 0; j < 6; j++) M[i].push(A[i * 6 + j] + (i === j ? damping : 0)); M[i].push(g[i]); }
  for (let c = 0; c < 6; c++) {
    let p = c; for (let r = c + 1; r < 6; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]]; const d = M[c][c] || 1e-12;
    for (let r = 0; r < 6; r++) if (r !== c) { const f = M[r][c] / d; for (let k = c; k < 7; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[6] / (r[i] || 1e-12) / h);
}

/** Mean length of the flow vectors: the error that servoing drives to zero. */
export function flowError({ fx, fy }) { let s = 0; for (let k = 0; k < fx.length; k++) s += Math.hypot(fx[k], fy[k]); return fx.length ? s / fx.length : NaN; }

/** Small seeded generator, so runs repeat exactly. */
export function rng(seed = 1) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** The control generator: a Gaussian feeds a small network, the network proposes velocities,
 *  each is scored by the flow it would cause, and one gradient step per tick trains the network.
 *  Layers 6-16-32-256-64-6, eight samples, Adam at 0.005, as in the paper. Written for this
 *  page: the target flow is scaled to unit size before the network sees it, so one set of
 *  weights serves both the long approach and the last millimetre. */
export class RTVS {
  constructor({ samples = 8, elites = 3, h = 1, lr = 0.005, layers = [16, 32, 256, 64], reach = 3.5, inner = 1, seed = 7 } = {}) {
    Object.assign(this, { samples, elites, h, lr, reach, inner }); this.rand = rng(seed);
    this.sizes = [6, ...layers, 6]; this.reset();
  }
  gauss() { return Math.sqrt(-2 * Math.log(this.rand() + 1e-12)) * Math.cos(6.283185307 * this.rand()); }
  reset() {
    this.mu = new Float64Array(6); this.sigma = new Float64Array(6).fill(0.5); this.t = 0;
    this.net = this.sizes.slice(1).map((n, l) => {
      const m = this.sizes[l], last = l === this.sizes.length - 2, k = Math.sqrt((last ? 1 : 2) / m) * (last ? 0.3 : 1), W = new Float32Array(n * m); for (let i = 0; i < W.length; i++) W[i] = this.gauss() * k;
      const z = (s) => new Float32Array(s); return { n, m, W, b: z(n), gW: z(n * m), gb: z(n), mW: z(n * m), vW: z(n * m), mb: z(n), vb: z(n) };
    });
  }
  forward(input) {
    const acts = [input]; let a = input;
    this.net.forEach((L, l) => {
      const out = new Float32Array(L.n), last = l === this.net.length - 1;
      for (let i = 0; i < L.n; i++) { let s = L.b[i]; const o = i * L.m; for (let j = 0; j < L.m; j++) s += L.W[o + j] * a[j]; out[i] = last ? 2 / (1 + Math.exp(-s)) - 1 : s > 0 ? s : 0; }
      acts.push(a = out);
    });
    return acts;
  }
  backward(acts, grad) {
    let d = Float32Array.from(grad, (g, i) => { const o = acts.at(-1)[i]; return g * (1 - o * o) / 2; });
    for (let l = this.net.length - 1; l >= 0; l--) {
      const L = this.net[l], a = acts[l], back = new Float32Array(L.m);
      for (let i = 0; i < L.n; i++) { const e = d[i]; if (!e) continue; L.gb[i] += e; const o = i * L.m; for (let j = 0; j < L.m; j++) { L.gW[o + j] += e * a[j]; back[j] += e * L.W[o + j]; } }
      if (l) for (let j = 0; j < L.m; j++) if (!(a[j] > 0)) back[j] = 0; d = back;
    }
  }
  adam() {
    this.t++; const b1 = 0.9, b2 = 0.999, k = this.lr * Math.sqrt(1 - b2 ** this.t) / (1 - b1 ** this.t);
    const up = (w, g, m, v) => { for (let i = 0; i < w.length; i++) { m[i] = b1 * m[i] + (1 - b1) * g[i]; v[i] = b2 * v[i] + (1 - b2) * g[i] * g[i]; w[i] -= k * m[i] / (Math.sqrt(v[i]) + 1e-8); g[i] = 0; } };
    for (const L of this.net) { up(L.W, L.gW, L.mW, L.vW); up(L.b, L.gb, L.mb, L.vb); }
  }
  /** One control tick. Returns the velocity to apply and everything that was considered. */
  step(points) {
    const m = moments(points), size = Math.sqrt(m.c) || 1e-9, unit = { A: m.A, g: m.g.map((q) => q / size), c: 1, n: m.n }, h = this.reach;
    let list = [];
    for (let it = 0; it < this.inner; it++) {
      list = [];
      for (let s = 0; s < this.samples; s++) {
        const z = Float32Array.from(this.mu, (u, i) => u + this.sigma[i] * this.gauss()), acts = this.forward(z), out = acts.at(-1), g = new Float32Array(6);
        for (let i = 0; i < 6; i++) { let q = 0; for (let j = 0; j < 6; j++) q += unit.A[i * 6 + j] * out[j]; g[i] = 2 * (h * h * q - h * unit.g[i]) / this.samples; }
        this.backward(acts, g); list.push({ unit: out, loss: lossOf(unit, out, h) });
      }
      this.adam(); list.sort((a, b) => a.loss - b.loss);
    }
    const top = list.slice(0, this.elites);                 // refit the Gaussian to the best few
    for (let i = 0; i < 6; i++) { const mean = top.reduce((s, c) => s + c.unit[i], 0) / top.length, sd = Math.sqrt(top.reduce((s, c) => s + (c.unit[i] - mean) ** 2, 0) / top.length); this.mu[i] = mean; this.sigma[i] = Math.min(0.5, Math.max(0.05, sd)); }
    const k = size * h / this.h, candidates = list.map((c) => ({ v: Array.from(c.unit, (q) => q * k), loss: c.loss * m.c }));
    return { v: candidates[0].v, candidates, loss: candidates[0].loss, mean: Array.from(this.mu, (q) => q * k), sigma: Array.from(this.sigma, (q) => q * k), n: m.n };
  }
}

/** Reset-and-step environment on a cloud of points: practise servoing without a renderer or a robot. */
export class PointWorld {
  constructor({ points = 300, seed = 1, fov = 0.42 } = {}) { Object.assign(this, { count: points, seed, fov }); this.reset(seed); }
  reset(seed = this.seed) {
    const r = rng(seed), u = (a, b) => a + (b - a) * r(); this.t = 0;
    this.goal = { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], p: [0, 0, 0] };
    this.world = Array.from({ length: this.count }, () => { const Z = u(1.2, 3.5); return [u(-1, 1) * Z * this.fov * 1.6, u(-1, 1) * Z * this.fov * 1.2, Z]; });
    this.cam = { R: rot([u(-.16, .16), u(-.16, .16), u(-.35, .35)]), p: [u(-.4, .4), u(-.3, .3), u(-.5, .1)] };
    return this.observe();
  }
  observe() {
    const P = { x: [], y: [], Z: [], fx: [], fy: [] };
    for (const w of this.world) { const a = see(this.cam, w), b = see(this.goal, w); if (a[2] < .1 || Math.abs(a[0]) > this.fov * 1.4 || Math.abs(a[1]) > this.fov || b[2] < .1) continue; P.x.push(a[0]); P.y.push(a[1]); P.Z.push(a[2]); P.fx.push(b[0] - a[0]); P.fy.push(b[1] - a[1]); }
    const error = flowError(P); return { points: P, error, done: error < 0.004, t: this.t };
  }
  /** Move the camera by velocity v for dt seconds and look again. */
  step(v, dt = 1 / 30) {
    const { R, p } = this.cam, d = [v[0] * dt, v[1] * dt, v[2] * dt]; for (let i = 0; i < 3; i++) p[i] += R[i * 3] * d[0] + R[i * 3 + 1] * d[1] + R[i * 3 + 2] * d[2];
    this.cam.R = mul(R, rot([v[3] * dt, v[4] * dt, v[5] * dt])); this.t += dt; return this.observe();
  }
}
function rot([a, b, c]) { const t = Math.hypot(a, b, c); if (t < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1]; const x = a / t, y = b / t, z = c / t, s = Math.sin(t), k = 1 - Math.cos(t); return [1 - k * (y * y + z * z), k * x * y - s * z, k * x * z + s * y, k * x * y + s * z, 1 - k * (x * x + z * z), k * y * z - s * x, k * x * z - s * y, k * y * z + s * x, 1 - k * (x * x + y * y)]; }
function mul(A, B) { const C = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C.push(A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]); return C; }
function see({ R, p }, w) { const d = [w[0] - p[0], w[1] - p[1], w[2] - p[2]], q = [0, 1, 2].map((j) => R[j] * d[0] + R[3 + j] * d[1] + R[6 + j] * d[2]); return [q[0] / q[2], q[1] / q[2], q[2]]; }

/** Run a controller until the flow is gone. Returns { error, seconds, steps, done }. */
export function servo(world, controller = new RTVS(), { dt = 1 / 30, maxSteps = 3000, limit = 1.2 } = {}) {
  let o = world.observe(), k = 0;
  while (!o.done && k < maxSteps) { const v = controller.step(o.points).v, s = Math.min(1, limit / Math.hypot(...v)); o = world.step(v.map((q) => q * s), dt); k++; }
  return { error: o.error, seconds: o.t, steps: k, done: o.done };
}

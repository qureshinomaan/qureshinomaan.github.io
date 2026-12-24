/* field.js: dense depth and flow for a Gaussian splat scene, on the CPU.
 * Splat centres are projected into a small z-buffer, holes are filled from coarser
 * levels, and the depth gives exact flow to any goal pose and every column of L(Z). */

/** Splat centres and sizes from an .spz file (version 2, gzip). */
export async function readSpz(buffer) {
  const raw = new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip")));
  const d = new DataView(await raw.arrayBuffer()), n = d.getUint32(8, true), frac = 1 / (1 << d.getUint8(13)), out = new Float32Array(n * 4); let k = 0;
  const A = 16 + n * 9, S = A + n * 4;
  for (let i = 0; i < n; i++) {
    if (d.getUint8(A + i) < 110) continue;                       // skip the faint ones: they are haze, not surface
    const o = 16 + i * 9, c = (j) => { const v = d.getUint8(o + j) | d.getUint8(o + j + 1) << 8 | d.getUint8(o + j + 2) << 16; return (v & 0x800000 ? v - 0x1000000 : v) * frac; };
    const s = [0, 1, 2].map((j) => Math.exp(d.getUint8(S + i * 3 + j) / 16 - 10)).sort((a, b) => a - b);
    out[k++] = c(0); out[k++] = c(3); out[k++] = c(6); out[k++] = s[1];
  }
  return out.slice(0, k);
}

/** A w x h depth image. `tx`, `ty` are the half-extents of the view in normalised image units. */
export class Field {
  constructor(w, h) { this.w = w; this.h = h; this.Z = new Float32Array(w * h); this.tmp = new Float32Array(w * h); this.fx = new Float32Array(w * h); this.fy = new Float32Array(w * h); this.x = new Float32Array(w * h); this.y = new Float32Array(w * h); this.ok = new Uint8Array(w * h); }
  view(tx, ty) { this.tx = tx; this.ty = ty; for (let j = 0, k = 0; j < this.h; j++) for (let i = 0; i < this.w; i++, k++) { this.x[k] = ((i + .5) / this.w * 2 - 1) * tx; this.y[k] = ((j + .5) / this.h * 2 - 1) * ty; } }
  /** `m` is the camera's world-to-view matrix, column major, three.js convention (looks along -z). */
  depth(P, m) {
    const { w, h, Z, tx, ty } = this, ax = w / 2 / tx, ay = h / 2 / ty; Z.fill(1e9);
    for (let i = 0; i < P.length; i += 4) {
      const X = P[i], Y = P[i + 1], W = P[i + 2], z = -(m[2] * X + m[6] * Y + m[10] * W + m[14]); if (z < .6) continue;               // leaves brushing the lens
      const u = (m[0] * X + m[4] * Y + m[8] * W + m[12]) / z * ax + w / 2, v = -(m[1] * X + m[5] * Y + m[9] * W + m[13]) / z * ay + h / 2, r = Math.min(3, P[i + 3] / z * ax);
      const a = Math.max(0, Math.floor(u - r)), b = Math.min(w - 1, Math.floor(u + r)), c = Math.max(0, Math.floor(v - r)), e = Math.min(h - 1, Math.floor(v + r));
      for (let y = c; y <= e; y++) for (let x = a, k = y * w + a; x <= b; x++, k++) if (z < Z[k]) Z[k] = z;
    }
    this.fill(); this.median(); return this;
  }
  fill() {                                                        // push down, pull up: empty cells take the coarser level's depth
    const lv = [{ w: this.w, h: this.h, z: this.Z }];
    while (lv.at(-1).w > 2 && lv.at(-1).h > 2) { const p = lv.at(-1), w = (p.w + 1) >> 1, h = (p.h + 1) >> 1, z = new Float32Array(w * h).fill(1e9); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const a = x * 2 + i, b = y * 2 + j; if (a < p.w && b < p.h && p.z[b * p.w + a] < 1e8) { s += p.z[b * p.w + a]; n++; } } if (n) z[y * w + x] = s / n; } lv.push({ w, h, z }); }
    const far = lv.at(-1).z.find((v) => v < 1e8) ?? 5; lv.at(-1).z.forEach((v, i, a) => { if (v > 1e8) a[i] = far; });
    for (let l = lv.length - 2; l >= 0; l--) { const p = lv[l], c = lv[l + 1]; for (let y = 0, k = 0; y < p.h; y++) for (let x = 0; x < p.w; x++, k++) if (p.z[k] > 1e8) p.z[k] = c.z[(y >> 1) * c.w + (x >> 1)]; }
  }
  median() {                                                      // 3x3 median: removes stray splats, keeps edges
    const { w, h, Z, tmp } = this, a = new Float32Array(9); tmp.set(Z);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { let n = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const v = tmp[(y + j) * w + x + i]; let q = n++; while (q && a[q - 1] > v) { a[q] = a[q - 1]; q--; } a[q] = v; } Z[y * w + x] = a[4]; }
  }
  /** Flow to a goal view. `c` is this camera's view-to-world matrix, `g` the goal's world-to-view matrix. */
  flowTo(c, g) {
    const r = (i, j) => g[i] * c[j * 4] + g[i + 4] * c[j * 4 + 1] + g[i + 8] * c[j * 4 + 2], T = [0, 1, 2].map((i) => [r(i, 0), r(i, 1), r(i, 2), r(i, 3) + g[i + 12]]), { x, y, Z, fx, fy, ok, tx, ty } = this; let s = 0, n = 0;
    for (let k = 0; k < Z.length; k++) {
      const X = x[k] * Z[k], Y = -y[k] * Z[k], W = -Z[k], z = -(T[2][0] * X + T[2][1] * Y + T[2][2] * W + T[2][3]);
      if (z < .1) { fx[k] = fy[k] = 0; ok[k] = 0; continue; }
      const a = (T[0][0] * X + T[0][1] * Y + T[0][2] * W + T[0][3]) / z, b = -(T[1][0] * X + T[1][1] * Y + T[1][2] * W + T[1][3]) / z;
      fx[k] = a - x[k]; fy[k] = b - y[k]; ok[k] = Math.abs(a) < tx * 1.08 && Math.abs(b) < ty * 1.08 ? 1 : 0; if (ok[k]) { s += Math.hypot(fx[k], fy[k]); n++; }
    }
    this.error = n ? s / n : NaN; this.overlap = n / Z.length; return this;
  }
  /** Every `stride`-th valid pixel, as the `points` the controllers take. */
  points(stride = 5) {
    const P = { x: [], y: [], Z: [], fx: [], fy: [] };
    for (let j = stride >> 1; j < this.h; j += stride) for (let i = stride >> 1; i < this.w; i += stride) { const k = j * this.w + i; if (!this.ok[k]) continue; P.x.push(this.x[k]); P.y.push(this.y[k]); P.Z.push(this.Z[k]); P.fx.push(this.fx[k]); P.fy.push(this.fy[k]); }
    return P;
  }
  at(u, v) { return Math.min(this.h - 1, Math.max(0, v * this.h | 0)) * this.w + Math.min(this.w - 1, Math.max(0, u * this.w | 0)); }
}

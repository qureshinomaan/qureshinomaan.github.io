/* Gaussian splats for a web page, small and quick: WebGL 2, no library.
 * Every splat rides on a body, so moving the bodies moves the picture. Flat boards carry photographs, shadows are soft sheets.
 * open() reads the files that dev/pack.py writes. Painter draws. */

/* ---------- vectors and turns ---------- */
export class Vec {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { return this.set(v.x, v.y, v.z); }
  clone() { return new Vec(this.x, this.y, this.z); }
  add(v, k = 1) { this.x += v.x * k; this.y += v.y * k; this.z += v.z * k; return this; }
  sub(v) { return this.add(v, -1); }
  times(k) { this.x *= k; this.y *= k; this.z *= k; return this; }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  cross(v) { return this.set(this.y * v.z - this.z * v.y, this.z * v.x - this.x * v.z, this.x * v.y - this.y * v.x); }
  length() { return Math.hypot(this.x, this.y, this.z); }
  setLength(l) { return this.times(l / (this.length() || 1)); }
  lerp(v, k) { this.x += (v.x - this.x) * k; this.y += (v.y - this.y) * k; this.z += (v.z - this.z) * k; return this; }
  turn(q) {
    const { x, y, z } = this, a = 2 * (q.y * z - q.z * y), b = 2 * (q.z * x - q.x * z), c = 2 * (q.x * y - q.y * x);
    return this.set(x + q.w * a + q.y * c - q.z * b, y + q.w * b + q.z * a - q.x * c, z + q.w * c + q.x * b - q.y * a);
  }
  toArray() { return [this.x, this.y, this.z]; }
}
export class Turn {
  constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
  static of([w, x, y, z]) { const l = Math.hypot(w, x, y, z) || 1; return new Turn(x / l, y / l, z / l, w / l); }
  static about(axis, a) { return new Turn().about(axis, a); }
  set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; return this; }
  copy(q) { return this.set(q.x, q.y, q.z, q.w); }
  clone() { return new Turn(this.x, this.y, this.z, this.w); }
  about(axis, a) { const s = Math.sin(a / 2) / (axis.length() || 1); return this.set(axis.x * s, axis.y * s, axis.z * s, Math.cos(a / 2)); }
  times(q) { const { x, y, z, w } = this; return this.set(w * q.x + x * q.w + y * q.z - z * q.y, w * q.y - x * q.z + y * q.w + z * q.x, w * q.z + x * q.y - y * q.x + z * q.w, w * q.w - x * q.x - y * q.y - z * q.z); }
  back() { return this.set(-this.x, -this.y, -this.z, this.w); }
}
/** A place in the world: moved, turned and scaled. */
export class Place {
  constructor(p = new Vec(), q = new Turn(), s = 1) { this.p = p; this.q = q; this.s = s; }
  /** This place, seen from the one it stands in. */
  on(o) { return new Place(this.p.clone().times(o.s).turn(o.q).add(o.p), o.q.clone().times(this.q), o.s * this.s); }
}

/** z is up. ndc: x and y from -1 to 1 in the picture. */
export class Camera {
  constructor() { this.eye = new Vec(); this.right = new Vec(1, 0, 0); this.up = new Vec(0, 0, 1); this.back = new Vec(0, -1, 0); this.fov = 40; this.aspect = 1; this.near = 0.02; this.far = 40; }
  look(eye, at) { this.eye.copy(eye); this.back.copy(eye).sub(at).setLength(1); this.right.set(0, 0, 1).cross(this.back).setLength(1); this.up.copy(this.back).cross(this.right); return this; }
  /** From a camera frame with x to the right, y down and z forward. */
  from(eye, q) { this.eye.copy(eye); this.right.set(1, 0, 0).turn(q); this.up.set(0, -1, 0).turn(q); this.back.set(0, 0, -1).turn(q); return this; }
  get zoom() { return 1 / Math.tan(this.fov * Math.PI / 360); }
  see(p) { const d = p.clone().sub(this.eye), z = -d.dot(this.back), k = this.zoom / z; return new Vec(d.dot(this.right) * k / this.aspect, d.dot(this.up) * k, z); }
  /** The point at `depth` in front of the camera behind (x, y) in the picture. */
  through(x, y, depth) { const k = depth / this.zoom; return this.eye.clone().add(this.right, x * k * this.aspect).add(this.up, y * k).add(this.back, -depth); }
  rows() { return [this.right, this.up, this.back].map((r) => [r.x, r.y, r.z, -r.dot(this.eye)]); }
  /** Projection times view times place, for the graphics card. */
  matrix(m) {
    const R = this.rows(), Q = m ? axes(m) : [1, 0, 0, 0, 1, 0, 0, 0, 1], t = m ? [m.p.x, m.p.y, m.p.z] : [0, 0, 0], V = R.map((r) => [0, 1, 2].map((j) => r[0] * Q[j] + r[1] * Q[3 + j] + r[2] * Q[6 + j]).concat(r[0] * t[0] + r[1] * t[1] + r[2] * t[2] + r[3]));
    const f = this.zoom, a = f / this.aspect, c = (this.far + this.near) / (this.near - this.far), d = 2 * this.far * this.near / (this.near - this.far), o = new Float32Array(16);
    for (let j = 0; j < 4; j++) { o[4 * j] = a * V[0][j]; o[4 * j + 1] = f * V[1][j]; o[4 * j + 2] = c * V[2][j] + (j === 3 ? d : 0); o[4 * j + 3] = -V[2][j]; }
    return o;
  }
}
/** Rotation times scale, row by row. */
function axes({ q, s }) {
  const { x, y, z, w } = q, k = 2 * s;
  return [s - k * (y * y + z * z), k * (x * y - w * z), k * (x * z + w * y), k * (x * y + w * z), s - k * (x * x + z * z), k * (y * z - w * x), k * (x * z - w * y), k * (y * z + w * x), s - k * (x * x + y * y)];
}

/* ---------- files ---------- */
/** Description and columns of a file made by pack.py. */
export async function open(url, priority = "auto") {
  const r = await fetch(url, { priority }); if (!r.ok) throw new Error("Could not load " + String(url).split("/").pop());
  const b = globalThis.DecompressionStream ? await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : inflate(new Uint8Array(await r.arrayBuffer())).buffer;
  const n = new DataView(b).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)));
  head.col = (k) => { const a = head.at[k]; return a && new Uint8Array(b, 4 + n + a[0], a[1]); }; return head;
}
export async function image(url, priority = "auto") {
  try { const r = await fetch(url, { priority }); if (r.ok) return await createImageBitmap(await r.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" }); } catch { /* the plain way */ }
  const i = new Image(); i.src = url; await i.decode(); return i;
}
/** Unzip, for browsers without DecompressionStream. */
function inflate(z) {
  let at = 10, hold = 0, have = 0, out = new Uint8Array(z.length * 4), n = 0; if (z[3] & 8) while (z[at++]);
  const bits = (k) => { while (have < k) { hold |= z[at++] << have; have += 8; } const v = hold & ((1 << k) - 1); hold >>>= k; have -= k; return v; };
  const tree = (len) => { const count = new Uint16Array(16), first = new Uint16Array(16), sym = []; for (const l of len) count[l]++; count[0] = 0; for (let i = 1; i < 16; i++) first[i] = first[i - 1] + count[i - 1]; const next = first.slice(); len.forEach((l, s) => { if (l) sym[next[l]++] = s; }); return { count, sym }; };
  const read = ({ count, sym }) => { let code = 0, first = 0, i = 0; for (let l = 1; l < 16; l++) { code |= bits(1); const c = count[l]; if (code - c < first) return sym[i + code - first]; i += c; first = (first + c) << 1; code <<= 1; } throw new Error("The file is damaged"); };
  const put = (k) => { if (n + k > out.length) { const o = new Uint8Array(Math.max(out.length * 2, n + k)); o.set(out); out = o; } }, base = (extra, from) => { const o = []; for (const e of extra) { o.push(from); from += 1 << e; } return o; };
  const LE = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0], LB = base(LE, 3), DE = [0, 0, 0, 0, ...Array.from({ length: 26 }, (_, i) => 1 + (i >> 1))], DB = base(DE, 1); LB[28] = 258;
  for (let last = 0; !last;) {
    last = bits(1); const kind = bits(2);
    if (!kind) { hold = have = 0; const l = z[at] | z[at + 1] << 8; at += 4; put(l); out.set(z.subarray(at, at + l), n); at += l; n += l; continue; }
    let L, D;
    if (kind === 1) { L = tree(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)); D = tree(Array(30).fill(5)); }
    else { const a = bits(5) + 257, b = bits(5) + 1, c = bits(4) + 4, l = Array(19).fill(0), all = []; for (let i = 0; i < c; i++) l[[16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15][i]] = bits(3); const t = tree(l); while (all.length < a + b) { const s = read(t); if (s < 16) all.push(s); else { const v = s === 16 ? all[all.length - 1] : 0; for (let i = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7); i; i--) all.push(v); } } L = tree(all.slice(0, a)); D = tree(all.slice(a)); }
    for (;;) { const s = read(L); if (s === 256) break; if (s < 256) { put(1); out[n++] = s; continue; } const l = LB[s - 257] + bits(LE[s - 257]), d = read(D), from = DB[d] + bits(DE[d]); put(l); for (let i = 0; i < l; i++, n++) out[n] = out[n - from]; }
  }
  return out.slice(0, n);
}
/** Recorded motion: at(t) is the pose between two frames. */
export function motion(m, col) {
  const { frames: f, width: w, k } = m, a = new Int16Array(f * w); for (let j = 0, i = 0; j < w; j++) for (let t = 0, v = 0; t < f; t++, i++) { v += col[i] | col[f * w + i] << 8; a[t * w + j] = v; }
  return { frames: f, width: w, at(t, out) { const c = Math.min(f - 1, Math.max(0, t)), i = Math.max(0, Math.min(Math.floor(c), f - 2)), u = c - i, b = Math.min(i + 1, f - 1); for (let j = 0; j < w; j++) out[j] = (a[i * w + j] * (1 - u) + a[b * w + j] * u) * k; return out; } };
}

/* A splat is four numbers of 32 bits:
 *   where: 11, 11 and 10 bits inside its box          which way: 11 and 11 bits for the thin axis, 10 for the turn around it
 *   how large: three times 7 bits, eight to a doubling; the box: 11 bits        colour and opacity: four times 8 bits */
const weave = (v) => { v &= 0x09249249; v = (v | v >>> 2) & 0x030C30C3; v = (v | v >>> 4) & 0x0300F00F; v = (v | v >>> 8) & 0x030000FF; return (v | v >>> 16) & 1023; };
/** Splats of one part, ready for the graphics card. */
export function unpack(h, col) {
  const n = h.n, pos = new Uint32Array(n), rest = new Uint32Array(n * 3), gap = col("gap"), low = col("low"), na = col("na"), nb = col("nb"), y = col("y"), co = col("co"), cg = col("cg"), boxes = [];
  for (let i = 0, bit = 0, b = 0; b < h.runs.length; b++) {
    const [body, count, ...at] = h.runs[b], from = i; let c = 0;
    for (; i < from + count; i++) {
      const s = gap[i], k = (s >> 1) - 1; let g = 1;                        // the first two bits of the step, then k more
      if (k >= 0) { let v = 0; if (k) { const q = bit >> 3, o = bit & 7; v = ((low[q] | low[q + 1] << 8 | low[q + 2] << 16 | low[q + 3] << 24) >>> o) + (o ? (low[q + 4] & ((1 << o) - 1)) * 2 ** (32 - o) : 0); v = k < 32 ? v % 2 ** k : v; bit += k; } g = (2 + (s & 1)) * 2 ** k + v; }
      c += g - 1; const u = c >>> 0; pos[i] = weave(u) | (u >>> 30 & 1) << 10 | (weave(u >>> 1) | (u >>> 31) << 10) << 11 | weave(u >>> 2) << 22;
    }
    boxes.push({ body, from, to: i, at });
  }
  const K = (1 << h.face) - 1, [ly, lc] = h.col, Y = 255 / ((1 << ly) - 1), T = 255 / ((1 << lc - 1) - 1), my = (1 << ly) - 1, mc = (1 << lc) - 1, half = 1 << lc - 1, up = 2047 / K, byte = (v) => v < 0 ? 0 : v > 255 ? 255 : v + 0.5 | 0;
  const f = h.flat, one = f && (f[0] | f[0] << 7 | f[1] << 14), s1 = col("s1"), s2 = col("s2"), s3 = col("s3"), t = col("t"), a = col("a"), A = f ? 0 : 255 / ((1 << h.clear) - 1);
  for (let i = 0, u = 0, v = 0, l = 0, p = 0, q = 0; i < n; i++) {
    u = u + na[i] & K; v = v + nb[i] & K; l = l + y[i] & my; p = p + co[i] & mc; q = q + cg[i] & mc;
    const L = l * Y, P = (p < half ? p : p - 2 * half) * T, Q = (q < half ? q : q - 2 * half) * T, w = L - Q / 2;
    rest[3 * i] = (u * up + 0.5 | 0) | (v * up + 0.5 | 0) << 11 | (f ? 0 : t[i] << 10 - h.turn) << 22; rest[3 * i + 1] = f ? one : s1[i] * h.size[0] | (s1[i] - s2[i]) * h.size[0] << 7 | s3[i] * h.size[1] << 14;
    rest[3 * i + 2] = byte(w + P / 2) | byte(L + Q / 2) << 8 | byte(w - P / 2) << 16 | (f ? f[2] : byte(a[i] * A)) << 24;
  }
  return { n, d: h.d, pos, rest, boxes };
}
/** A few points of a part, with the body each one rides on. */
export function points(p, many) { const o = [], k = Math.max(1, Math.floor(p.n / many)); for (const b of p.boxes) for (let i = Math.ceil(b.from / k) * k; i < b.to; i += k) { const c = p.pos[i]; o.push({ b: b.body, p: new Vec((b.at[0] + (c & 2047)) * p.d, (b.at[1] + (c >>> 11 & 2047)) * p.d, (b.at[2] + (c >>> 22)) * p.d) }); } return o; }

/* ---------- drawing ---------- */
const HEAD = "#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp usampler2D;\n";
const SHADERS = {
  splats: [`layout(location = 0) in vec2 corner; layout(location = 1) in uint id;
uniform usampler2D splats; uniform sampler2D places; uniform vec4 lens; uniform vec2 size; uniform float cut;
out vec4 ink; out vec2 at;
void main() {
  gl_Position = vec4(0., 0., 2., 1.);
  uvec4 s = texelFetch(splats, ivec2(id & 1023u, id >> 10), 0);
  int k = int(s.z >> 21) * 4; ivec2 row = ivec2(k & 1023, k >> 10);
  vec4 X = texelFetch(places, row, 0), Y = texelFetch(places, row + ivec2(1, 0), 0), Z = texelFetch(places, row + ivec2(2, 0), 0), tint = texelFetch(places, row + ivec2(3, 0), 0);
  vec4 p = vec4(s.x & 2047u, (s.x >> 11) & 2047u, s.x >> 22, 1.);
  vec3 c = vec3(dot(X, p), dot(Y, p), dot(Z, p));
  float z = -c.z; vec2 g = c.xy / z, ndc = g * lens.xy;
  if (z < lens.z || z > lens.w || abs(ndc.x) > 1.4 || abs(ndc.y) > 1.4) return;
  vec2 e = vec2(s.y & 2047u, (s.y >> 11) & 2047u) / 1023.5 - 1., t = vec2(e.x + e.y, e.x - e.y) * .5;
  vec3 n = normalize(vec3(t, 1. - abs(t.x) - abs(t.y)));
  float a = -1. / (1. + n.z), b = n.x * n.y * a, w = float(s.y >> 22) * .0030679616, C = cos(w), S = sin(w);
  vec3 u = vec3(1. + n.x * n.x * a, b, -n.x), v = vec3(b, 1. + n.y * n.y * a, -n.y), r = exp2(vec3(s.z & 127u, (s.z >> 7) & 127u, (s.z >> 14) & 127u) * .125 - 6.);
  mat3 M = mat3(X.xyz, Y.xyz, Z.xyz);
  vec3 A = (C * u + S * v) * r.x * M, B = (C * v - S * u) * r.y * M, N = n * r.z * M;
  vec2 f = .5 * size * lens.xy / z, i = f * (A.xy + g * A.z), j = f * (B.xy + g * B.z), l = f * (N.xy + g * N.z);   // its three axes in the picture, in pixels
  float xx = i.x * i.x + j.x * j.x + l.x * l.x, yy = i.y * i.y + j.y * j.y + l.y * l.y, xy = i.x * i.y + j.x * j.y + l.x * l.y, sharp = xx * yy - xy * xy;
  xx += .3; yy += .3;                                                       // a touch of blur, so that small splats do not flicker
  float det = xx * yy - xy * xy; ink = vec4(s.w & 255u, (s.w >> 8) & 255u, (s.w >> 16) & 255u, s.w >> 24) / 255.; ink.a *= sqrt(max(0., sharp) / det); if (ink.a < .002) return;
  if (tint.a > 0.) ink.rgb = min(vec3(1.), tint.rgb * (.5 + .75 * dot(ink.rgb, vec3(.3, .59, .11))));
  float m = .5 * (xx + yy), h = .5 * (xx - yy), q = sqrt(h * h + xy * xy), big = m + q, slim = max(0., det / big);
  vec2 way = h >= 0. ? vec2(q + h, xy) : vec2(xy, q - h); way = dot(way, way) > 0. ? normalize(way) : vec2(1., 0.);
  at = corner * cut; vec2 px = at.x * sqrt(big) * way + at.y * sqrt(slim) * vec2(way.y, -way.x);
  gl_Position = vec4((ndc + 2. * px / size) * z, (lens.w + lens.z) / (lens.w - lens.z) * z - 2. * lens.w * lens.z / (lens.w - lens.z), z);
}`, `in vec4 ink; in vec2 at; uniform float cut; out vec4 o;
void main() { float r = dot(at, at); if (r > cut * cut) discard; float a = ink.a * exp(-.5 * r); if (a < .002) discard; o = vec4(ink.rgb * a, a); }`],
  board: [`layout(location = 0) in vec3 p; layout(location = 1) in vec2 uv; layout(location = 2) in vec3 c; uniform mat4 m; uniform float back; out vec2 at; out vec3 ink;
void main() { gl_Position = m * vec4(p, 1.); gl_Position.z += back * gl_Position.w; at = uv; ink = c; }`, `in vec2 at; in vec3 ink; uniform sampler2D pic; out vec4 o;
void main() { vec3 c = texture(pic, at).rgb * ink; o = vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)), 1.); }`],
  shade: [`layout(location = 0) in vec2 corner; uniform mat4 m; uniform vec4 box; uniform float high; out vec2 at;
void main() { at = corner * .5 + .5; gl_Position = m * vec4(box.xy + at * box.zw, high, 1.); }`, `in vec2 at; uniform sampler2D pic; uniform vec3 ink; out vec4 o; void main() { float a = texture(pic, at).r; o = vec4(ink * a, a); }`],
  sky: [`layout(location = 0) in vec2 corner; out vec2 at; void main() { at = corner; gl_Position = vec4(corner, .9999, 1.); }`, `in vec2 at; uniform float wide; out vec4 o;
void main() { float x = at.x * .5 / wide, y = (.04 - at.y * .5) / .7, w = exp(-x * x - y * y), n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5; o = vec4((vec3(4., 18., 26.) + vec3(19., 47., 48.) * w + n) / 255., 1.); }`]
};

/** Splats that are sorted and drawn together. parts: { name: part }. */
class Layer {
  constructor(painter, parts) {
    this.painter = painter; this.boxes = []; let n = 0; for (const k in parts) n += parts[k].n; this.n = n; this.high = Math.max(1, Math.ceil(n / 1024));
    this.pos = new Uint32Array(n); this.data = new Uint32Array(this.high * 4096); this.keys = new Uint16Array(n); this.order = new Uint32Array(n); this.counts = new Uint32Array(n > 60000 ? 65536 : 16384); let at = 0;
    for (const k in parts) {
      const p = parts[k]; this.pos.set(p.pos, at);
      for (const b of p.boxes) { const j = this.boxes.length << 21; for (let i = b.from; i < b.to; i++) { const o = 4 * (at + i); this.data[o] = p.pos[i]; this.data[o + 1] = p.rest[3 * i]; this.data[o + 2] = p.rest[3 * i + 1] | j; this.data[o + 3] = p.rest[3 * i + 2]; } let x = 0, y = 0, z = 0; for (let i = b.from; i < b.to; i++) { const c = p.pos[i]; x = Math.max(x, c & 2047); y = Math.max(y, c >>> 11 & 2047); z = Math.max(z, c >>> 22); } this.boxes.push({ part: k, body: b.body, from: at + b.from, to: at + b.to, at: b.at, d: p.d, size: [x, y, z], m: new Float64Array(12), tint: null, on: true }); }
      at += p.n;
    }
    this.rows = Math.max(1, Math.ceil(this.boxes.length / 256)); this.places = new Float32Array(this.rows * 4096); this.make();
  }
  make() {
    const gl = this.painter.gl; this.tex = this.painter.grid(gl.RGBA32UI, 1024, this.high, gl.RGBA_INTEGER, gl.UNSIGNED_INT, this.data); this.where = this.painter.grid(gl.RGBA32F, 1024, this.rows, gl.RGBA, gl.FLOAT, this.places);
    this.list = gl.createBuffer(); this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.painter.square); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.list); gl.enableVertexAttribArray(1); gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, 0, 0); gl.vertexAttribDivisor(1, 1); gl.bindVertexArray(null);
  }
  free() { const gl = this.painter.gl; gl.deleteTexture(this.tex); gl.deleteTexture(this.where); gl.deleteBuffer(this.list); gl.deleteVertexArray(this.vao); this.painter.kept.delete(this); }
  /** Put a part somewhere: one place, or one for each body. */
  put(part, places) {
    for (const b of this.boxes) if (b.part === part) {
      const w = places instanceof Place ? places : places[b.body], A = axes(w), m = b.m, d = b.d, [x, y, z] = b.at, t = [w.p.x, w.p.y, w.p.z];
      for (let r = 0; r < 3; r++) { const i = 3 * r, j = 4 * r; m[j] = A[i] * d; m[j + 1] = A[i + 1] * d; m[j + 2] = A[i + 2] * d; m[j + 3] = m[j] * x + m[j + 1] * y + m[j + 2] * z + t[r]; }
    }
  }
  show(part, on) { for (const b of this.boxes) if (b.part === part) b.on = on; }
  /** Colour by body: of(body) gives red, green and blue, or nothing for the real colours. */
  tint(part, of) { for (const b of this.boxes) if (b.part === part) b.tint = of ? of(b.body) : null; }
  draw(cam, W, H) {
    const { painter: P, boxes, places, pos, keys, order, counts } = this, gl = P.gl, R = cam.rows(), f = cam.zoom, lx = f / cam.aspect, seen = []; let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < boxes.length; k++) {
      const b = boxes[k], m = b.m, o = 16 * k; if (!b.on || b.to === b.from) continue;
      for (let r = 0; r < 3; r++) for (let j = 0; j < 4; j++) places[o + 4 * r + j] = R[r][0] * m[j] + R[r][1] * m[4 + j] + R[r][2] * m[8 + j] + (j === 3 ? R[r][3] : 0);
      for (let j = 0; j < 4; j++) places[o + 12 + j] = b.tint ? (j < 3 ? b.tint[j] : 1) : 0;
      let out = 31, near = -Infinity, far = Infinity;                       // skip boxes that are outside the picture altogether
      for (let c = 0; c < 8; c++) { const x = c & 1 ? b.size[0] : 0, y = c & 2 ? b.size[1] : 0, z = c & 4 ? b.size[2] : 0, v = (r) => places[o + r] * x + places[o + r + 1] * y + places[o + r + 2] * z + places[o + r + 3], d = -v(8), X = v(0) * lx, Y = v(4) * f; out &= (X > 1.4 * d ? 1 : 0) | (X < -1.4 * d ? 2 : 0) | (Y > 1.4 * d ? 4 : 0) | (Y < -1.4 * d ? 8 : 0) | (d < cam.near ? 16 : 0); near = Math.max(near, -d); far = Math.min(far, -d); }
      if (out) continue; seen.push(b, o + 8); lo = Math.min(lo, far); hi = Math.max(hi, near);
    }
    // far ones first: count how many lie at each depth, then give every splat its place in the line
    const N = counts.length, k = (N - 1) / (hi - lo + 1e-9); counts.fill(0); let n = 0;
    for (let s = 0; s < seen.length; s += 2) { const b = seen[s], o = seen[s + 1], x = places[o] * k, y = places[o + 1] * k, z = places[o + 2] * k, w = (places[o + 3] - lo) * k + 0.01, to = b.to; for (let i = b.from; i < to; i++) { const p = pos[i], d = x * (p & 2047) + y * (p >>> 11 & 2047) + z * (p >>> 22) + w; counts[keys[i] = d > 0 ? d < N ? d | 0 : N - 1 : 0]++; } n += to - b.from; }
    for (let i = 0, s = 0; i < N; i++) { const c = counts[i]; counts[i] = s; s += c; }
    for (let s = 0; s < seen.length; s += 2) { const b = seen[s]; for (let i = b.from; i < b.to; i++) order[counts[keys[i]]++] = i; }
    if (!n) return;
    const p = P.use("splats"); gl.uniform4f(p.lens, lx, f, cam.near, cam.far); gl.uniform2f(p.size, W, H); gl.uniform1f(p.cut, P.cut); gl.uniform1i(p.splats, 0); gl.uniform1i(p.places, 1);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.where); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1024, this.rows, gl.RGBA, gl.FLOAT, places); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.list); gl.bufferData(gl.ARRAY_BUFFER, order.subarray(0, n), gl.STREAM_DRAW); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  }
}
/** Flat faces that share one picture. faces: { pos, uv, ink (as light, not sRGB), index }. */
class Board {
  constructor(painter, faces, pic, back = 0) { this.painter = painter; this.faces = faces; this.pic = pic; this.back = back; this.count = faces.index.length; this.make(); }
  make() {
    const gl = this.painter.gl, f = this.faces, n = f.pos.length / 3, a = new Float32Array(n * 8); for (let i = 0; i < n; i++) { a.set(f.pos.slice(3 * i, 3 * i + 3), 8 * i); a.set(f.uv.slice(2 * i, 2 * i + 2), 8 * i + 3); a.set(f.ink ? f.ink.slice(3 * i, 3 * i + 3) : [1, 1, 1], 8 * i + 5); }
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); [[3, 0], [2, 12], [3, 20]].forEach(([k, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, k, gl.FLOAT, false, 32, o); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(f.index), gl.STATIC_DRAW); gl.bindVertexArray(null);
    this.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, this.pic); gl.generateMipmap(gl.TEXTURE_2D);
    const x = gl.getExtension("EXT_texture_filter_anisotropic"); if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(x.MAX_TEXTURE_MAX_ANISOTROPY_EXT))); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  free() { const gl = this.painter.gl; gl.deleteTexture(this.tex); gl.deleteVertexArray(this.vao); this.painter.kept.delete(this); }
  draw(cam, place) { const gl = this.painter.gl, p = this.painter.use("board"); gl.uniformMatrix4fv(p.m, false, cam.matrix(place)); gl.uniform1f(p.back, this.back); gl.uniform1i(p.pic, 0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.bindVertexArray(this.vao); gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0); }
}
/** A dark, soft sheet: opacities on an nx by ny grid over a box [x, y, width, depth] at a height, in the colour ink. */
class Shade {
  constructor(painter, nx, ny, box, high, ink) { Object.assign(this, { painter, nx, ny, box, high, ink, a: new Uint8Array(nx * ny) }); this.make(); }
  make() { const gl = this.painter.gl; this.tex = this.painter.grid(gl.R8, this.nx, this.ny, gl.RED, gl.UNSIGNED_BYTE, this.a, gl.LINEAR); }
  update() { const gl = this.painter.gl; gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.nx, this.ny, gl.RED, gl.UNSIGNED_BYTE, this.a); }
  free() { this.painter.gl.deleteTexture(this.tex); this.painter.kept.delete(this); }
  draw(cam, place) { const P = this.painter, gl = P.gl, p = P.use("shade"); gl.uniformMatrix4fv(p.m, false, cam.matrix(place)); gl.uniform4f(p.box, ...this.box); gl.uniform1f(p.high, this.high); gl.uniform3f(p.ink, ...this.ink); gl.uniform1i(p.pic, 0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.bindVertexArray(P.quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
}
export class Painter {
  /** cut: how many standard deviations of a splat are drawn. */
  constructor(canvas, { smooth = true, cut = Math.sqrt(8), lost } = {}) {
    const gl = this.gl = canvas.getContext("webgl2", { antialias: smooth, alpha: false, stencil: false, powerPreference: "high-performance" }); if (!gl) throw new Error("WebGL 2 is not available");
    this.canvas = canvas; this.cut = cut; this.kept = new Set(); this.make();
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.gone = true; }); canvas.addEventListener("webglcontextrestored", () => { this.make(); for (const k of this.kept) k.make(); this.gone = false; lost?.(); });
  }
  make() {
    const gl = this.gl; this.programs = {}; this.now = null;
    for (const k in SHADERS) { const p = gl.createProgram(); SHADERS[k].forEach((s, i) => { const h = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER); gl.shaderSource(h, HEAD + s); gl.compileShader(h); gl.attachShader(p, h); }); gl.linkProgram(p); this.programs[k] = { p }; }
    this.square = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.square); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); this.quad = gl.createVertexArray(); gl.bindVertexArray(this.quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
  }
  use(k) {
    const gl = this.gl, o = this.programs[k]; if (!o.ready) { if (!gl.getProgramParameter(o.p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("Could not set up the drawing: " + k + " " + [...gl.getAttachedShaders(o.p).map((h) => gl.getShaderInfoLog(h)), gl.getProgramInfoLog(o.p)].join(" ")); for (let i = gl.getProgramParameter(o.p, gl.ACTIVE_UNIFORMS); i--;) { const u = gl.getActiveUniform(o.p, i); o[u.name] = gl.getUniformLocation(o.p, u.name); } o.ready = true; }
    if (this.now !== o) { gl.useProgram(o.p); this.now = o; } return o;
  }
  grid(kind, w, h, format, type, data, filter) { const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texStorage2D(gl.TEXTURE_2D, 1, kind, w, h); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, format, type, data); for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, filter || gl.NEAREST); for (const f of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, f, gl.CLAMP_TO_EDGE); return t; }
  keep(x) { this.kept.add(x); return x; }
  layer(parts) { return this.keep(new Layer(this, parts)); }
  board(faces, pic, back) { return this.keep(new Board(this, faces, pic, back)); }
  shade(...how) { return this.keep(new Shade(this, ...how)); }
  /** what: { back: [r, g, b] or "sky", boards: [[board, place]], shades: [[shade, place]], layers: [layer], far ones first }. */
  draw(cam, what, W = this.canvas.width, H = this.canvas.height) {
    if (this.gone) return; const gl = this.gl, sky = what.back === "sky"; gl.viewport(0, 0, W, H); gl.disable(gl.BLEND); gl.depthMask(true); gl.clearColor(...(sky ? [0, 0, 0] : what.back), 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.activeTexture(gl.TEXTURE0);
    gl.disable(gl.DEPTH_TEST); if (sky) { const p = this.use("sky"); gl.uniform1f(p.wide, 0.62 * Math.max(1, 1 / cam.aspect)); gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); for (const [b, place] of what.boards || []) b.draw(cam, place);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); for (const [s, place] of what.shades || []) s.draw(cam, place); for (const l of what.layers || []) l.draw(cam, W, H);
    gl.bindVertexArray(null); gl.depthMask(true);
  }
  /** The same picture in any size, as a canvas. Drawn twice as large and made smaller, for clean edges. */
  picture(cam, what, w, h) {
    const gl = this.gl, k = 2 * Math.max(w, h) <= gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) ? 2 : 1, W = w * k, H = h * k, f = gl.createFramebuffer(), bufs = [[gl.COLOR_ATTACHMENT0, gl.RGBA8], [gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24]].map(([at, kind]) => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, kind, W, H); return [at, r]; });
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); for (const [at, r] of bufs) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r); const px = new Uint8ClampedArray(W * H * 4);
    try { this.draw(cam, what, W, H); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); } finally { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); for (const [, r] of bufs) gl.deleteRenderbuffer(r); }
    for (let i = 3; i < px.length; i += 4) px[i] = 255; const a = document.createElement("canvas"), o = document.createElement("canvas"); a.width = W; a.height = H; o.width = w; o.height = h; a.getContext("2d").putImageData(new ImageData(px, W, H), 0, 0); const g = o.getContext("2d"); g.imageSmoothingQuality = "high"; g.translate(0, h); g.scale(1, -1); g.drawImage(a, 0, 0, w, h); return o;
  }
}

/*
 * Home: the canopy, alive.
 *
 * The homepage is set inside a painting (a plate: day for the light theme,
 * night for the dark one). This script draws that plate on a canvas laid
 * exactly over it and makes it move:
 *
 *   - the painted leaves rustle (the plate is displaced by a wind field,
 *     only where there is foliage) and the light through them flickers;
 *   - real leaves, coloured from the painting beneath them, flutter on top
 *     and a few drift down;
 *   - the pointer stirs the leaves it passes, real and painted;
 *   - light shafts shimmer from the sun or moon, dust floats in them, and at
 *     night there are fireflies and twinkling stars;
 *   - the view shifts with depth as the pointer moves (a depth map of the
 *     plate says how near each part is);
 *   - a small robot sits on the branch and turns its head to the pointer.
 *     At night it holds a lantern;
 *   - when the page opens the light arrives: it spreads from the sun or
 *     moon, and the forest comes into focus and colour as it passes; the
 *     leaves stir, the dust shows, and the robot wakes (the page's own half
 *     of this is in the stylesheet, under .arrive-go);
 *   - (parked: shown only with ?owl in the address) now and then an owl
 *     crosses, behind the near leaves, and the robot watches it go.
 *
 * The plate's place on the page is read from the CSS of .scene, so the canvas
 * and the stylesheet can never disagree about where the picture is.
 *
 * Test hooks (query string): ct=<seconds> freezes time, cn=0|1 forces day or
 * night, cd=<dpr> fixes the pixel ratio, ca=0 turns adaptive resolution off,
 * cx=robot,leaves,motes,fall,bird hides parts, cb=<pass>:<0..1> holds the bird at
 * that point of that pass, cr=<ms> holds the arrival at that moment, cdbg exposes window.__canopy.
 */
import * as THREE from "three";

const qs = new URLSearchParams(location.search);
const DEG = Math.PI / 180;
const V3 = THREE.Vector3;
const BASE = new URL("../../images/home/", import.meta.url);
const hide = (qs.get("cx") || "").split(",");

/* Where things are in each plate, as fractions of it (x from the left, y from the top). */
const SETS = {
  wide: {
    day: "canopy-day.jpg", night: "canopy-night.jpg", depth: "canopy-depth.jpg",
    sun: [0.824, 0.345], moon: [0.822, 0.333], fan: [56, 166],
    seat: [0.838, 0.712], size: 0.104, yaw: -0.72,
    leaf: 0.0165, leaves: 330, near: [98, 200],
    span: 0.291, passes: [
      // up out of the mist past the robot and into the light, where the canopy under the name takes it
      { time: 6.5, beats: [[0.15, 2]], pts: [[0.6845, 0.75, 0.75], [0.767, 0.5771, 0.92], [0.7485, 0.4587, 1.0], [0.6845, 0.3768, 1.05], [0.6311, 0.345, 1.03]] },
      // out of the canopy by the sun or moon, down through the shafts, and away into the mist
      { time: 7.5, beats: [[3.6, 2]], pts: [[0.8592, 0.3131, 0.9], [0.7913, 0.4132, 1.0], [0.7476, 0.486, 1.04], [0.6456, 0.6317, 0.92], [0.5777, 0.7864, 0.78]] },
    ],
  },
  tall: {
    day: "canopy-day-phone.jpg", night: "canopy-night-phone.jpg", depth: "canopy-depth-phone.jpg",
    sun: [0.793, 0.268], moon: [0.789, 0.256], fan: [62, 150],
    seat: [0.731, 0.756], size: 0.09, yaw: -0.72,
    leaf: 0.0088, leaves: 240, near: [118, 200],
    span: 0.121, passes: [
      { time: 5.8, beats: [[0.1, 2], [4.3, 1]], pts: [[0.9707, 0.3473, 0.8], [0.8677, 0.2931, 0.95], [0.7892, 0.2645, 1.06], [0.6274, 0.2549, 1], [0.353, 0.2581, 0.92], [0.049, 0.2836, 0.8]] },
    ],
  },
};
/* leaf: how long a painted leaf is, as a fraction of the plate's height. The wind, the real leaves and the
 * pointer's reach are all measured in leaves, so both plates move alike. near: the band of the depth map
 * that real leaves may be planted in. */
const LEAF0 = 0.0088;
/* The owl. Its picture shows it from below with its wings spread, and the places in it are fractions of the
 * picture (x from the left, y from the top). In each plate: span = its wingspan as a fraction of the plate's
 * height; passes = the ways it may cross: points on the plate with how near it comes there (1 = its usual
 * size), how many seconds the crossing takes, and when it beats its wings ([seconds in, how many beats]). */
const BIRD = {
  file: "owl.webp",
  axis: 0.5, shoulderY: 0.369, shoulder: 0.049, wrist: 0.251, tip: 0.44, lead: 0.345, trail: 0.585, tail: 0.585, tailEnd: 0.722,
  near: 0.43,                      // how near it flies, on the depth map's scale: in front of what is further, behind what is nearer
  first: 6.5, rest: [[38, 65], [30, 55]],     // seconds before the first pass; and between passes, by day and by night
  rate: 0.85, bank: 0.6, lean: 0.49,          // wing beats a second; how readily it leans into a turn, and the most it leans
};
const NEAR = 5.5;          // metres to the nearest things in the plate (the trunk, the branch, the robot)
const FOV = 36 * DEG;

function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lin = (hex, k = 1) => { const c = new THREE.Color(hex); return new V3(c.r * k, c.g * k, c.b * k); };

/* ---------------------------------------------------------------- shaders */

const NOISE2 = /* glsl */ `
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise2(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;
/* The wind, as a displacement of the plate. The same field moves the real leaves, so they ride the painted branches. */
const WINDUV = /* glsl */ `
float gustUv(vec2 uv, float t){
  return clamp(0.5 + 0.3 * sin(uv.x * 5.0 + uv.y * 2.0 - t * 0.6) + 0.25 * sin(-uv.x * 3.0 + uv.y * 6.0 - t * 0.41 + 1.7), 0.0, 1.0);
}
vec2 windUv(vec2 uv, float t, float aspect){
  float g = gustUv(uv, t);
  vec2 big = vec2(sin(t * 0.8 + uv.x * 9.0 + uv.y * 4.0), 0.6 * cos(t * 0.62 + uv.y * 8.0 - uv.x * 5.0));
  vec2 mid = vec2(sin(t * 1.9 + uv.y * 38.0 + uv.x * 17.0), cos(t * 1.6 + uv.x * 41.0 - uv.y * 13.0));
  return (big * (0.35 + g) * 0.0023 + mid * g * 0.0011) * uLeaf * vec2(1.0 / aspect, 1.0);
}
`;
/* How bright the shafts are at q, the offset from the sun or moon (in plate heights). */
const SHAFT = /* glsl */ `
float inFan(vec2 q, vec2 fan){
  float r = length(q), ang = atan(q.y, q.x);
  return smoothstep(fan.x - 0.2, fan.x + 0.12, ang) * (1.0 - smoothstep(fan.y - 0.12, fan.y + 0.2, ang)) * smoothstep(0.02, 0.16, r) * exp(-r * 1.5);
}
float shaft(vec2 q, float t, vec2 fan){
  float ang = atan(q.y, q.x);
  float beams = pow(vnoise2(vec2(ang * 6.0 + t * 0.03, 1.5)), 2.0) + 0.7 * pow(vnoise2(vec2(ang * 17.0 - t * 0.045, 7.5)), 2.0);
  return beams * (0.7 + 0.3 * vnoise2(vec2(ang * 55.0, t * 0.6))) * inFan(q, fan);
}
`;
const FS_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const BG_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`;

/* What each part of the plate is: r = how near, g = how much it may rustle (foliage), b = sky. */
const INFO_FRAG = /* glsl */ `
uniform sampler2D tPlate, tDepth; uniform float uHasDepth, uNightPlate, uAspect; uniform vec2 uMoon;
varying vec2 vUv;
void main(){
  vec3 c = textureLod(tPlate, vUv, 2.0).rgb, cb = textureLod(tPlate, vUv, 5.0).rgb;
  float lum = dot(c, vec3(0.3, 0.55, 0.15)), lb = dot(cb, vec3(0.3, 0.55, 0.15));
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), sat = (mx - mn) / max(mx, 1e-4);
  float skyDay = smoothstep(0.38, 0.66, lum) * smoothstep(0.6, 0.34, sat);
  float skyNight = smoothstep(1.5, 2.1, c.b / max(c.g, 1e-4));
  skyNight = max(skyNight, smoothstep(0.05, 0.034, length((vUv - uMoon) * vec2(uAspect, 1.0))));
  float sky = mix(skyDay, skyNight, uNightPlate), rigid = 0.0, near;
  if (uHasDepth > 0.5) {
    float d = texture2D(tDepth, vUv).r;
    sky = max(sky, smoothstep(0.1, 0.03, d));
    rigid = smoothstep(0.93, 0.985, d);
    near = d * (1.0 - smoothstep(0.1, 0.03, d));
  } else {
    float dark = mix(smoothstep(0.14, 0.01, lb), smoothstep(0.05, 0.003, lb), uNightPlate);
    near = (1.0 - sky) * mix(0.15, 0.5, dark);
  }
  gl_FragColor = vec4(near, (1.0 - sky) * (1.0 - rigid), sky, 1.0);
}`;
const COPY_FRAG = /* glsl */ `
uniform sampler2D tPlate; varying vec2 vUv;
void main(){ gl_FragColor = vec4(sqrt(clamp(textureLod(tPlate, vUv, 2.0).rgb, 0.0, 1.0)), 1.0); }`;

const PLATE_FRAG = /* glsl */ `
uniform sampler2D tDay, tNight, tInfo;
uniform vec4 uRect, uArr; uniform vec2 uRes, uPar, uSun, uMoon, uLamp, uFan, uPtr, uTurn;
uniform vec3 uRayCol, uLampCol, uBird;
uniform float uTime, uWind, uNight, uRays, uBoost, uSharp, uLeaf, uStir, uStirR, uBirdSh;
varying vec2 vUv;
${NOISE2}
${WINDUV}
${SHAFT}
// the painting: day, night, or (only while the theme is changing) both
vec3 plate(vec2 u, float b, float nt){
  if (uNight <= 0.0) return texture2D(tDay, u, b).rgb;
  if (uNight >= 1.0) return texture2D(tNight, u, b).rgb;
  return mix(texture2D(tDay, u, b).rgb, texture2D(tNight, u, b).rgb, nt);
}
void main(){
  vec2 p = vec2(vUv.x, 1.0 - vUv.y) * uRes;
  vec2 uv0 = (p - uRect.xy) / uRect.zw;
  // depth: near things slide further than far ones as the eye moves
  vec2 k = uPar / uRect.zw;
  float n1 = texture2D(tInfo, uv0).r, n2 = texture2D(tInfo, uv0 + k * n1).r;
  vec2 uv = uv0 + k * 0.5 * (n1 + n2);
  vec4 info = texture2D(tInfo, uv);
  float aspect = uRect.z / uRect.w, leaf = info.g, sky = info.b;
  // the light arriving, as the page opens: it spreads from the sun or moon, and what it has not reached yet is dim,
  // drained and out of focus. Nothing marks the front itself: it shows only in what it touches.
  vec2 src = mix(uSun, uMoon, uNight);
  vec2 q = (uv - src) * vec2(aspect, 1.0);
  float r = length(q);
  float lit = 1.0, rustle = 0.0;
  if (uArr.x < 100.0) {
    // what is pale in the painting catches the light a little sooner
    vec3 dim = plate(uv, 4.0, uNight);
    float catches = (dot(dim, vec3(0.3, 0.55, 0.15)) - 0.25) * 0.3 + (vnoise2(uv * vec2(aspect, 1.0) * 5.0) - 0.5) * 0.14;
    float x = clamp((uArr.x - r) / uArr.y + catches, 0.0, 1.0), pass = clamp((uArr.z - r) / uArr.y + catches, 0.0, 1.0);
    lit = x * x * x * (x * (x * 6.0 - 15.0) + 10.0);
    rustle = 6.75 * pass * (1.0 - pass) * (1.0 - pass) * mix(1.0, 0.5, uNight);
  }
  float blur = 4.4 * (1.0 - lit) + uArr.w;
  // when the time of day changes it does not change everywhere at once: night closes in on the moon from the edges
  // of the picture, and day opens out from the sun
  float nt = uNight;
  if (uNight > 0.0 && uNight < 1.0) { float front = mix(uTurn.x + uTurn.y, -uTurn.y, uNight); nt = smoothstep(front - uTurn.y, front + uTurn.y, r); }
  // wind: branches sway together, leaves tremble on their own
  float g = gustUv(uv, uTime);
  vec2 cell = uv * vec2(aspect, 1.0) * 190.0 / uLeaf;
  vec2 fine = vec2(vnoise2(cell + vec2(uTime * 1.9, 0.0)), vnoise2(cell + vec2(31.7, uTime * 2.1))) - 0.5;
  // the pointer brushes the leaves it passes: they shiver, and settle again
  vec2 dp = (uv - uPtr) * vec2(aspect, 1.0);
  float brush = uStir * exp(-dot(dp, dp) / (uStirR * uStirR));
  vec2 quick = vec2(0.0);
  if (uStir > 0.002) quick = vec2(vnoise2(cell * 0.8 + vec2(uTime * 4.6, 9.1)), vnoise2(cell * 0.8 + vec2(47.3, uTime * 5.1))) - 0.5;
  g = min(1.0, g + 0.45 * brush + 0.5 * rustle);
  vec2 off = windUv(uv, uTime, aspect) + (fine * (0.18 + 0.82 * g) + quick * 0.6 * brush) * vec2(1.0 / aspect, 1.0) * 0.0034 * uLeaf;
  vec2 uvw = uv + off * leaf * uWind;
  vec3 c = plate(uvw, blur, nt);
  if (uArr.x < 100.0 || uArr.w > 0.0) {
    // out of focus: a few samples around, so that it is soft and not blocky
    vec2 sp = vec2(1.0 / aspect, 1.0) * 0.0003 * (exp2(blur) - 1.0);
    vec3 a = c;
    for (int i = 0; i < 4; i++) {
      float th = 0.6 + 1.5708 * float(i);
      vec2 o = uvw + sp * vec2(cos(th), sin(th));
      a += plate(o, blur, nt);
    }
    c = a * 0.2;
  }
  vec3 soft = plate(uvw, 2.2 + blur, nt);
  c = max(c + (c - soft) * uSharp, 0.0);
  float lum = dot(c, vec3(0.3, 0.55, 0.15)), ls = dot(soft, vec3(0.3, 0.55, 0.15));
  // light through moving leaves
  float fl = vnoise2(cell * 0.4 + vec2(uTime * 0.8, uTime * 0.55)) - 0.5;
  c *= 1.0 + leaf * 0.55 * fl * (0.25 + 0.75 * g) * smoothstep(mix(0.02, 0.003, uNight), mix(0.3, 0.05, uNight), lum) * uWind;
  // stars twinkle
  // (only once in focus: on the soft picture, as the page opens, it would be speckle)
  float star = sky * nt * smoothstep(0.012, 0.09, lum - ls) * clamp(1.0 - 1.5 * blur, 0.0, 1.0);
  c *= 1.0 + star * 1.8 * (vnoise2(uv * vec2(aspect, 1.0) * 430.0 + uTime * 1.2) - 0.4);
  // (before the light: a stop and a half darker, and most of the colour gone to a cool grey)
  c = mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))) * mix(vec3(0.5, 0.9, 0.82), vec3(0.62, 0.82, 1.1), uNight), c, 0.3 + 0.7 * lit) * mix(0.32, 1.0, lit);
  // shafts of light, breathing
  // the bird's shadow, thrown down the shafts from where it crosses the light
  vec2 qb = (uBird.xy - src) * vec2(aspect, 1.0);
  float rb = max(length(qb), 0.02), wide = uBird.z / rb;
  float across = abs(q.x * qb.y - q.y * qb.x) / (rb * max(r, 1e-3));
  float shade = uBirdSh * smoothstep(1.3 * wide, 0.35 * wide, across) * step(0.0, dot(q, qb)) * smoothstep(rb, rb + 0.05, r) * exp(-(r - rb) * 2.4);
  c *= 1.0 - shade * (1.0 - sky);
  c += uRayCol * uRays * lit * shaft(q, uTime, uFan) * (1.0 - shade) * (1.0 - sky) * (1.0 - 0.8 * smoothstep(0.8, 0.97, info.r));
  // the sun or moon: bright enough to bloom, flickering as leaves cross it
  float hl = smoothstep(0.72, 1.0, max(c.r, max(c.g, c.b)));
  float flick = 0.8 + 0.4 * vnoise2(vec2(uTime * 0.9, 3.0));
  c *= 1.0 + hl * uBoost * flick * exp(-r * r / 0.0045);
  // the lantern's light on whatever is near it
  vec2 ql = (uv - uLamp) * vec2(aspect, 1.0);
  float l2 = dot(ql, ql);
  c += uLampCol * (exp(-l2 / 0.0035) * (0.1 + 2.6 * lum) + exp(-l2 / 0.03) * (0.012 + 0.6 * lum));
  gl_FragColor = vec4(c, 1.0);
}`;

const LEAF_VERT = /* glsl */ `
attribute vec3 aPos, aT, aN, aColDay, aColNight; attribute vec4 aSF, aUv;
uniform vec3 uPtrDir, uLightDir; uniform vec2 uWorldPerUv, uSrcUv, uTurn; uniform vec4 uArr;
uniform float uTime, uWind, uNight, uStir, uStirK, uLeaf, uAspect, uFall, uLitAll;
varying vec2 vUv; varying vec3 vCol; varying float vLobe, vLit;
${WINDUV}
void main(){
  float t = uTime, ph = aUv.z * 6.2831, depth = aUv.w;
  vec3 c = aPos;
  float g = gustUv(aUv.xy, t) * uWind;
  if (uFall > 0.5) {
    // a leaf coming down: it falls, slides from side to side and turns over
    float life = fract(aUv.z + t * (0.022 + 0.02 * aSF.y));
    c.y += (0.5 - life) * 9.0;
    c.x += 0.45 * sin(life * 21.0 + ph) + (life - 0.5) * 1.6;
    c.z += 0.3 * cos(life * 17.0 + ph * 1.3);
    g = 1.0;
  } else {
    vec2 off = windUv(aUv.xy, t, uAspect) * aSF.y * uWind;
    c += vec3(-off.x * uWorldPerUv.x, off.y * uWorldPerUv.y, 0.0) * depth;
  }
  vec3 toLeaf = normalize(c - cameraPosition);
  float st = uStir * exp(-(1.0 - dot(toLeaf, uPtrDir)) / uStirK);
  float sp = uFall > 0.5 ? 0.45 : 1.0, big = uFall > 0.5 ? 2.6 : 1.0;
  // as the page opens: a leaf shows when the light reaches it, and leans a few degrees as the light passes
  float rr = length((aUv.xy - uSrcUv) * vec2(uAspect, 1.0));
  float pass = uFall > 0.5 ? 1.0 : clamp((uArr.z - rr) / uArr.y, 0.0, 1.0), rustle = 6.75 * pass * (1.0 - pass) * (1.0 - pass) * mix(1.0, 0.5, uNight);
  float lx = clamp((uArr.x - rr) / uArr.y - 0.15, 0.0, 1.0);
  vLit = uFall > 0.5 ? uLitAll : lx * lx * (3.0 - 2.0 * lx);
  float a = big * (0.1 + 0.6 * g) * sin(t * sp * (3.1 + 2.0 * fract(ph * 3.7)) + ph) + st * 1.0 * sin(t * 19.0 + ph * 3.0) + 0.075 * rustle;
  float b = big * (0.07 + 0.34 * g) * sin(t * sp * (2.3 + 1.5 * fract(ph * 5.3)) + ph * 1.7) + st * 0.6 * sin(t * 14.0 + ph * 5.0) + 0.05 * rustle;
  vec3 T = normalize(aT), N = normalize(aN), B = cross(N, T);
  vec3 B2 = B * cos(a) + N * sin(a), N2 = N * cos(a) - B * sin(a);
  vec3 T2 = T * cos(b) + N2 * sin(b); N2 = N2 * cos(b) - T * sin(b);
  vec3 wp = c + T2 * (position.y * aSF.x) + B2 * (position.x * aSF.x * aSF.z);
  // the leaf brightens as it turns its face to the light
  float face = abs(dot(N2, uLightDir));
  float nt = uNight;
  if (uFall < 0.5 && uNight > 0.0 && uNight < 1.0) { float front = mix(uTurn.x + uTurn.y, -uTurn.y, uNight); nt = smoothstep(front - uTurn.y, front + uTurn.y, rr); }
  vec3 col = mix(aColDay, aColNight, nt);
  // the sampled paint is an average with the gaps between leaves, so by day it comes out duller than a leaf is
  col = max(mix(vec3(dot(col, vec3(0.3, 0.55, 0.15))), col, mix(1.2, 0.95, uNight)), 0.0);
  vCol = col * (0.74 + 0.4 * face + 0.4 * st) * mix(0.32, 1.0, vLit);
  vUv = vec2(position.x * 2.0, position.y); vLobe = aSF.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const LEAF_FRAG = /* glsl */ `
varying vec2 vUv; varying vec3 vCol; varying float vLobe, vLit;
void main(){
  float y = clamp((vUv.y - 0.07) / 0.93, 0.0, 1.0), ax = abs(vUv.x);
  float w = pow(sin(3.14159 * pow(y, 0.62)), 0.9);
  w *= 1.0 - 0.55 * vLobe * (0.5 + 0.5 * cos(y * 17.0 + 1.2));
  w *= 1.0 - 0.05 * abs(sin(y * 52.0));
  float d = max(w - ax, vUv.y < 0.1 ? 0.045 - ax : -1.0);
  float alpha = clamp(d / max(fwidth(d), 1e-4) + 0.5, 0.0, 1.0) * vLit;
  if (alpha < 0.03) discard;
  float rib = smoothstep(0.0, 0.08, ax);
  gl_FragColor = vec4(vCol * (0.8 + 0.2 * rib), alpha);
}`;

const MOTE_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime, uPx, uFire, uMs, uOn; uniform vec3 uBox, uCenter; uniform vec2 uSrc, uFan;
varying float vA; varying float vSoft;
void main(){
  float t = uTime, s = aSeed.w * 6.2831;
  vec3 p = aSeed.xyz * uBox;
  if (uFire > 0.5) {
    p += vec3(sin(t * 0.31 + s) + 0.6 * sin(t * 0.83 + s * 2.3), 0.7 * sin(t * 0.27 + s * 1.7), cos(t * 0.29 + s * 1.3) + 0.6 * cos(t * 0.71 + s * 3.1)) * 0.55;
  } else {
    p += vec3(t * 0.03, -t * (0.02 + 0.03 * aSeed.w), t * 0.012) + 0.2 * vec3(sin(t * 0.21 + s), sin(t * 0.17 + s * 1.9), cos(t * 0.19 + s * 2.7));
  }
  p = mod(p + uBox * 0.5, uBox) - uBox * 0.5 + uCenter;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float dist = max(-mv.z, 0.05);
  float size = uFire > 0.5 ? 0.075 : 0.007 + 0.012 * fract(aSeed.w * 7.3);
  float px = size * uPx / dist;
  vSoft = clamp(px / 9.0, 0.0, 1.0);
  gl_Position = projectionMatrix * mv;
  // dust shows where the light falls: in the fan of shafts under the sun
  vec2 q = gl_Position.xy / gl_Position.w - uSrc;
  float ang = atan(-q.y, q.x), r = length(q);
  float lit = smoothstep(uFan.x - 0.25, uFan.x + 0.15, ang) * (1.0 - smoothstep(uFan.y - 0.15, uFan.y + 0.25, ang)) * exp(-r * 0.9);
  float a = uFire > 0.5
    ? pow(max(sin(t * (0.6 + 1.2 * fract(aSeed.w * 3.1)) + s * 5.0), 0.0), 2.0)
    : (0.06 + 1.5 * lit) * (0.55 + 0.45 * sin(t * (0.8 + 2.0 * fract(aSeed.w * 5.7)) + s * 3.0));
  a *= smoothstep(0.5, 1.6, dist) * (1.0 - smoothstep(13.0, 17.0, dist));
  // as the page opens the dust comes up together; the fireflies light one by one
  float lights = 1300.0 + 1700.0 * fract(aSeed.w * 9.7);
  a *= uFire > 0.5 ? smoothstep(lights, lights + 400.0 + 400.0 * fract(aSeed.w * 5.3), uMs) : uOn;
  vA = a * (uFire > 0.5 ? 1.0 : min(1.0, 14.0 / (px * px + 1.0) + 0.1));
  gl_PointSize = clamp(px, uFire > 0.5 ? 9.0 : 1.5, 70.0);
}`;
const MOTE_FRAG = /* glsl */ `
uniform vec3 uCol; uniform float uFire;
varying float vA; varying float vSoft;
void main(){
  float r = length(gl_PointCoord - 0.5) * 2.0;
  // a bright core in a feathered glow; big, near dust goes soft rather than hard-edged
  float glow = exp(-r * r * 26.0) + 0.3 * exp(-r * r * 4.5);
  float disc = mix(glow, 0.5 * smoothstep(1.0, 0.25, r), vSoft * (1.0 - uFire));
  gl_FragColor = vec4(uCol * vA * disc * smoothstep(1.0, 0.7, r), 1.0);
}`;

/* The owl is one painting of it from below with its wings spread, on a sheet that bends at the shoulder and the wrist. */
const BIRD_VERT = /* glsl */ `
uniform vec3 uJoint;     // along a wing, as fractions of its length: the shoulder and the wrist; and how far down the tail begins
uniform vec3 uChord;     // how far ahead of the shoulders the wing's leading edge is, the wing's depth from front to back, the tail's length
uniform float uPhase, uBeat, uDih, uFanTail;
varying vec2 vUv; varying vec3 vWing;
void main(){
  vUv = uv;
  vec2 q = position.xy;
  float s = abs(q.x), side = q.x < 0.0 ? -1.0 : 1.0;
  float tail = smoothstep(uJoint.z + 0.05, uJoint.z - 0.05, q.y) * (1.0 - smoothstep(0.2, 0.3, s)), wing = 1.0 - tail;
  // the stroke runs out along the wing and back across it: the wrist follows the shoulder, the trailing edge the leading one
  float ph = uPhase - 0.4 * clamp((uChord.x - q.y) / uChord.y, 0.0, 1.0);
  float a1 = (uDih + uBeat * (0.044 + 0.375 * sin(ph))) * wing;
  float a2 = (-0.5 * uDih + uBeat * 0.42 * sin(ph - 0.59)) * wing;
  // on the way up the hand folds back a little
  float fold = uBeat * 0.24 * smoothstep(-0.3, 1.0, cos(ph - 0.4)) * wing;
  float e = max(0.0, s - uJoint.y);
  float ds = (s - e * (1.0 - cos(fold))) / 8.0, x = 0.0, lift = 0.0, th = 0.0;
  for (int i = 0; i < 8; i++) {
    float sg = (float(i) + 0.5) * ds;
    th = a1 * smoothstep(uJoint.x - 0.05, uJoint.x + 0.05, sg) + a2 * smoothstep(uJoint.y - 0.07, uJoint.y + 0.07, sg);
    x += cos(th) * ds; lift += sin(th) * ds;
  }
  vWing = vec3(th, s, tail);
  // the tail opens from its root; and up, for a bird overhead, is away from us
  float fan = 1.0 + uFanTail * tail * clamp((uJoint.z - q.y) / uChord.z, 0.0, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(side * x * fan, q.y - e * sin(fold), -lift, 1.0);
}`;
const BIRD_FRAG = /* glsl */ `
uniform sampler2D tBird, tInfo, tDay, tNight;
uniform vec4 uRect, uKeep; uniform vec2 uRes, uBuf, uPar, uSun, uMoon, uFan, uFeather;
uniform vec3 uRayCol, uLo, uMid, uHi, uGlowCol, uJoint;
uniform float uTime, uWind, uNight, uLeaf, uRays, uNb, uFade, uAir, uMist, uWash;
varying vec2 vUv; varying vec3 vWing;
${NOISE2}
${WINDUV}
${SHAFT}
void main(){
  vec4 tx = texture2D(tBird, vUv);
  if (tx.a < 0.004) discard;
  // what the painting has at this pixel, exactly as the plate is drawn: the eye's sway and the wind included
  vec2 sc = gl_FragCoord.xy / uBuf;
  vec2 p = vec2(sc.x, 1.0 - sc.y) * uRes;
  vec2 uv0 = (p - uRect.xy) / uRect.zw, k = uPar / uRect.zw;
  float n1 = texture2D(tInfo, uv0).r, n2 = texture2D(tInfo, uv0 + k * n1).r;
  vec2 uv = uv0 + k * 0.5 * (n1 + n2);
  vec4 info = texture2D(tInfo, uv);
  float aspect = uRect.z / uRect.w;
  vec2 uvw = uv + windUv(uv, uTime, aspect) * info.g * uWind;
  vec3 pc = mix(texture2D(tDay, uvw).rgb, texture2D(tNight, uvw).rgb, uNight);
  vec3 ps = mix(texture2D(tDay, uvw, 2.0).rgb, texture2D(tNight, uvw, 2.0).rgb, uNight);
  // it flies behind the near leaves and branches: it shows in the open sky, through the gaps between leaves, and against the far crowns
  float lum = dot(pc, vec3(0.3, 0.55, 0.15)), mx = max(pc.r, max(pc.g, pc.b)), mn = min(pc.r, min(pc.g, pc.b)), sat = (mx - mn) / max(mx, 1e-4);
  // (where the depth map has open sky, anything that is not a leaf is sky or glare; elsewhere only what is as pale as sky)
  float skyDay = mix(smoothstep(0.38, 0.66, lum) * smoothstep(0.6, 0.34, sat), smoothstep(0.7, 0.5, sat), 1.0 - smoothstep(0.02, 0.08, info.r));
  float skyNight = smoothstep(1.5, 2.1, ps.b / max(ps.g, 1e-4));
  float gap = mix(skyDay, skyNight, uNight);
  float beyond = smoothstep(0.05, 0.12, info.r) * (1.0 - smoothstep(uNb - 0.04, uNb + 0.04, info.r));
  float vis = max(gap, beyond);
  // the painting's lights and darks, in the colours of the hour; its chest stays in its own shadow
  float tone = pow(clamp((dot(tx.rgb / max(tx.a, 1e-3), vec3(0.3, 0.55, 0.15)) - 0.2) / 0.75, 0.0, 1.0), 1.6);
  float body = (1.0 - smoothstep(uJoint.x * 0.9, uJoint.x * 2.0, vWing.y)) * (1.0 - vWing.z);
  tone = clamp(tone * (1.0 - 0.22 * body) * (1.0 + 0.25 * sin(vWing.x)), 0.0, 1.0);
  vec3 c = tone < 0.5 ? mix(uLo, uMid, tone * 2.0) : mix(uMid, uHi, tone * 2.0 - 1.0);
  // near the sun or moon the thin flight feathers let the light through
  vec2 q = (uv - mix(uSun, uMoon, uNight)) * vec2(aspect, 1.0);
  float r2 = dot(q, q);
  float feather = max(smoothstep(0.3, 0.8, (vUv.y - uFeather.x) / uFeather.y), smoothstep(uJoint.y * 0.85, uJoint.y * 1.2, vWing.y));
  float thin = max(feather * (1.0 - body), vWing.z);
  c = mix(c, uGlowCol * (0.22 + 0.95 * tone), 0.9 * thin * smoothstep(0.26, 0.04, sqrt(r2)));
  // the air between us and it: more of it far off, and the glare around the light takes its edges
  vec3 air = mix(texture2D(tDay, uv, 6.0).rgb, texture2D(tNight, uv, 6.0).rgb, uNight);
  c = mix(c, air, clamp(uAir + uMist + 0.22 * exp(-r2 / 0.006), 0.0, 0.95));
  // the shafts fall in front of it: the painted ones and the live ones
  vec3 haze = mix(texture2D(tDay, uv, 3.5).rgb, texture2D(tNight, uv, 3.5).rgb, uNight);
  float bright = smoothstep(mix(0.03, 0.008, uNight), mix(0.3, 0.08, uNight), dot(haze, vec3(0.3, 0.55, 0.15)));
  c = mix(c, haze * 1.15, uWash * inFan(q, uFan) * bright * (1.0 - info.b));
  c += uRayCol * uRays * shaft(q, uTime, uFan) * (1.0 - info.b) * 0.8;
  float a = tx.a * vis * uFade;
  a *= 1.0 - 0.8 * exp(-r2 / 0.002);        // the disc itself burns through
  // it never darkens the name: near the letters it thins away
  vec2 dk = max(uKeep.xy - p, p - uKeep.zw);
  a *= 0.12 + 0.88 * smoothstep(10.0, 70.0, length(max(dk, 0.0)) + min(max(dk.x, dk.y), 0.0));
  gl_FragColor = vec4(c * a, a);
}`;

const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThr;
varying vec2 vUv;
void main(){
  vec3 s = texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb
         + texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  s = min(s * 0.25, vec3(12.0));
  float l = max(s.r, max(s.g, s.b));
  gl_FragColor = vec4(s * smoothstep(uThr, uThr * 1.8, l), 1.0);
}`;
const DOWN_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel;
varying vec2 vUv;
void main(){
  vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
  s += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  s += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(s / 8.0, 1.0);
}`;
const UP_FRAG = /* glsl */ `
uniform sampler2D tSrc, tAdd; uniform vec2 uTexel; uniform float uMix;
varying vec2 vUv;
void main(){
  vec3 s = texture2D(tSrc, vUv + uTexel * vec2(-2.0, 0.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(2.0, 0.0)).rgb
         + texture2D(tSrc, vUv + uTexel * vec2(0.0, 2.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.0, -2.0)).rgb;
  s += 2.0 * (texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb
            + texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb);
  gl_FragColor = vec4(s / 12.0 + texture2D(tAdd, vUv).rgb * uMix, 1.0);
}`;
/* The picture is the plate's own colours: no tone curve, only a soft shoulder for what bloom adds. */
const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene, tBloom; uniform float uBloom, uTime, uFoot;
varying vec2 vUv;
${NOISE2}
vec3 shoulder(vec3 x){ return mix(x, 0.8 + 0.2 * (1.0 - exp(-(x - 0.8) / 0.2)), step(0.8, x)); }
vec3 srgb(vec3 x){ return mix(x * 12.92, 1.055 * pow(x, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, x)); }
void main(){
  vec3 c = texture2D(tScene, vUv).rgb + texture2D(tBloom, vUv).rgb * uBloom;
  c = srgb(shoulder(max(c, 0.0)));
  c += (hash21(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 255.0;
  // the picture thins away over its last fifth, into the deep of the forest behind the page
  float m = mix(1.0, clamp(vUv.y / 0.2, 0.0, 1.0), uFoot);
  gl_FragColor = vec4(c * m, m);
}`;

/* ------------------------------------------------------------------ robot */

function roundedBox(w, h, d, r, seg = 5) {
  const g = new THREE.BoxGeometry(w, h, d, seg * 2, seg * 2, seg * 2);
  const p = g.attributes.position, n = g.attributes.normal;
  const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r, v = new V3(), c = new V3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // crowd the grid into the corners so the rounding is smooth
    v.x = Math.sign(v.x) * (w / 2) * Math.pow(Math.abs(v.x) / (w / 2), 0.6);
    v.y = Math.sign(v.y) * (h / 2) * Math.pow(Math.abs(v.y) / (h / 2), 0.6);
    v.z = Math.sign(v.z) * (d / 2) * Math.pow(Math.abs(v.z) / (d / 2), 0.6);
    c.set(clamp(v.x, -hx, hx), clamp(v.y, -hy, hy), clamp(v.z, -hz, hz));
    v.sub(c);
    if (v.lengthSq() > 1e-10) { v.normalize(); n.setXYZ(i, v.x, v.y, v.z); p.setXYZ(i, c.x + v.x * r, c.y + v.y * r, c.z + v.z * r); }
    else p.setXYZ(i, c.x, c.y, c.z);
  }
  return g;
}

function buildRobot() {
  const M = {
    shell: new THREE.MeshStandardMaterial({ color: 0xd3cbae, roughness: 0.55, metalness: 0.02 }),
    trim: new THREE.MeshStandardMaterial({ color: 0xb5ab8a, roughness: 0.6, metalness: 0.02 }),
    joint: new THREE.MeshStandardMaterial({ color: 0x303a34, roughness: 0.6, metalness: 0.2 }),
    visor: new THREE.MeshStandardMaterial({ color: 0x06080b, roughness: 0.18, metalness: 0.5 }),
    eye: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 2.3, 2.5) }),
    coral: new THREE.MeshStandardMaterial({ color: 0xff7a5c, roughness: 0.4, emissive: 0xff5533, emissiveIntensity: 0.9 }),
    bronze: new THREE.MeshStandardMaterial({ color: 0x6b4f2a, roughness: 0.45, metalness: 0.6 }),
    glass: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.3, 1.3, 0.45) }),
    flame: new THREE.MeshBasicMaterial({ color: new THREE.Color(7.0, 4.2, 1.5) }),
  };
  const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
  const capsule = (r, len, mat) => { const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 5, 14), mat); m.position.y = -len / 2; return m; };
  const ball = (r, mat) => new THREE.Mesh(new THREE.SphereGeometry(r, 18, 12), mat);

  // Origin: where it sits. +y is up and it faces +z. From the seat to the top of the head is ROBOT_H.
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  body.add(mesh(roundedBox(0.2, 0.1, 0.16, 0.045), M.trim, 0, 0.05, 0.0));
  const torso = new THREE.Group(); torso.position.y = 0.1; body.add(torso);
  torso.add(mesh(roundedBox(0.24, 0.27, 0.17, 0.07), M.shell, 0, 0.135, 0));
  const chest = mesh(new THREE.SphereGeometry(0.02, 16, 10), M.coral, 0, 0.17, 0.084); chest.scale.z = 0.4; torso.add(chest);
  torso.add(mesh(new THREE.CylinderGeometry(0.034, 0.04, 0.06, 16), M.joint, 0, 0.29, 0));

  const head = new THREE.Group(); head.position.set(0, 0.315, 0); torso.add(head);
  head.add(mesh(roundedBox(0.4, 0.29, 0.3, 0.11, 7), M.shell, 0, 0.15, 0.01));
  head.add(mesh(roundedBox(0.32, 0.17, 0.04, 0.02, 4), M.visor, 0, 0.15, 0.146));
  const eyes = new THREE.Group(); eyes.position.set(0, EYE_Y, 0.168); head.add(eyes);
  const eyeGeo = new THREE.CapsuleGeometry(0.022, 0.03, 5, 14);
  const eyeL = mesh(eyeGeo, M.eye, -0.072, 0, 0), eyeR = mesh(eyeGeo, M.eye, 0.072, 0, 0);
  eyeL.scale.z = eyeR.scale.z = 0.25; eyes.add(eyeL, eyeR);
  for (const s of [-1, 1]) {
    const ear = mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.03, 20), M.trim, s * 0.205, 0.15, 0.01); ear.rotation.z = Math.PI / 2; head.add(ear);
    const cap = mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.04, 16), M.joint, s * 0.21, 0.15, 0.01); cap.rotation.z = Math.PI / 2; head.add(cap);
  }
  const antenna = new THREE.Group(); antenna.position.set(0.11, 0.285, -0.02); antenna.rotation.z = -0.3; head.add(antenna);
  antenna.add(mesh(new THREE.CylinderGeometry(0.005, 0.007, 0.14, 8), M.joint, 0, 0.07, 0));
  antenna.add(mesh(new THREE.SphereGeometry(0.023, 16, 12), M.coral, 0, 0.152, 0));

  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(s * 0.15, 0.22, 0); torso.add(sh);
    sh.add(ball(0.04, M.joint));
    sh.add(capsule(0.028, 0.1, M.shell));
    const el = new THREE.Group(); el.position.y = -0.135; sh.add(el);
    el.add(ball(0.032, M.joint));
    el.add(capsule(0.026, 0.09, M.shell));
    const hand = ball(0.036, M.trim); hand.position.y = -0.13; el.add(hand);
    arms.push({ sh, el, hand, s });
  }
  // thighs along the branch towards us, shins hanging off it
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(s * 0.068, 0.05, 0.05); body.add(hip);
    hip.rotation.x = -Math.PI / 2 + 0.08; hip.rotation.z = s * 0.14;
    hip.add(capsule(0.04, 0.1, M.shell));
    const knee = new THREE.Group(); knee.position.y = -0.14; hip.add(knee);
    knee.add(ball(0.042, M.joint));
    knee.add(capsule(0.033, 0.17, M.shell));
    knee.add(mesh(roundedBox(0.085, 0.055, 0.14, 0.025), M.shell, 0, -0.24, 0.028));
    knee.add(mesh(roundedBox(0.078, 0.014, 0.13, 0.006, 2), M.joint, 0, -0.27, 0.028));
    legs.push({ hip, knee, s });
  }
  // the lantern, carried at night. Origin: the top of its handle.
  const lantern = new THREE.Group();
  const handle = mesh(new THREE.TorusGeometry(0.046, 0.006, 6, 20, Math.PI), M.bronze, 0, -0.05, 0); lantern.add(handle);
  lantern.add(mesh(new THREE.CylinderGeometry(0.014, 0.062, 0.045, 16), M.bronze, 0, -0.072, 0));
  lantern.add(mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.012, 16), M.bronze, 0, -0.098, 0));
  lantern.add(mesh(new THREE.CylinderGeometry(0.05, 0.056, 0.135, 16), M.glass, 0, -0.17, 0));
  lantern.add(mesh(new THREE.SphereGeometry(0.02, 12, 8), M.flame, 0, -0.17, 0.05));
  lantern.add(mesh(new THREE.CylinderGeometry(0.066, 0.06, 0.03, 16), M.bronze, 0, -0.252, 0));
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.6; lantern.add(mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.14, 5), M.bronze, Math.cos(a) * 0.057, -0.17, Math.sin(a) * 0.057)); }
  const band = mesh(new THREE.TorusGeometry(0.056, 0.0045, 5, 20), M.bronze, 0, -0.17, 0); band.rotation.x = Math.PI / 2; lantern.add(band);
  return { root, body, torso, head, eyes, eyeL, eyeR, antenna, arms, legs, lantern, M };
}
const ROBOT_H = 0.71, EYE_Y = 0.152;

/* ------------------------------------------------------------------ scene */

const DAY = { rayCol: lin("#ffe2a1"), rays: 0.11, boost: 0.9, bloom: 0.17, thr: 1.15, mote: lin("#fff3cf", 1.0), wind: 1, sharp: 0.3,
  hemiSky: lin("#eeeacb", 1.7), hemiGround: lin("#2c5c48", 1.25), key: lin("#fff2d6", 1.6), rim: lin("#ffdc9a", 4.4), lamp: 0, leafGain: 1.12,
  owlLo: lin("#2b2416"), owlMid: lin("#6f5a36"), owlHi: lin("#b89a64"), owlGlow: lin("#f4c877", 1.0), owlAir: 0.1, owlWash: 0.2, owlDim: 0.16, owlShade: 0.12 };
const NIGHT = { rayCol: lin("#9fcfff"), rays: 0.056, boost: 1.0, bloom: 0.34, thr: 0.95, mote: lin("#bcd6ff", 0.35), wind: 0.7, sharp: 0.3,
  hemiSky: lin("#3b5f96", 1.5), hemiGround: lin("#0c1b2e", 1.2), key: lin("#9dbfee", 0.8), rim: lin("#b9e3ff", 3.6), lamp: 1, leafGain: 1.2,
  owlLo: lin("#0d252e"), owlMid: lin("#33565f"), owlHi: lin("#7c9ca3"), owlGlow: lin("#c5e6ea", 0.8), owlAir: 0.12, owlWash: 0.12, owlDim: 0.09, owlShade: 0.07 };

function start(host) {
  const canvas = host.querySelector("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: true, depth: false, stencil: false, powerPreference: "high-performance" });
  if (!renderer.capabilities.isWebGL2 || !renderer.extensions.has("EXT_color_buffer_float")) throw new Error("canopy: needs WebGL 2 with float targets");
  renderer.setClearColor(0x000000, 1);

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches && !qs.has("cmotion");
  // with reduced motion the scene is a still: only the robot moves, and only to look at the pointer
  const frozen = qs.has("ct") ? parseFloat(qs.get("ct")) : reduced ? 3 : null;
  const fixedDpr = qs.has("cd") ? parseFloat(qs.get("cd")) : null;
  const adapt = qs.get("ca") !== "0";
  const tallQuery = window.matchMedia("(max-aspect-ratio: 4/5)");
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  let resScale = 1;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV / DEG, 1.6, 0.1, 200);
  const ty = Math.tan(FOV / 2);
  const fsGeo = new THREE.BufferGeometry();
  fsGeo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const fsCam = new THREE.Camera();
  function pass(frag, uniforms, vert) {
    const m = new THREE.ShaderMaterial({ vertexShader: vert || FS_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    const mesh = new THREE.Mesh(fsGeo, m); mesh.frustumCulled = false;
    const sc = new THREE.Scene(); sc.add(mesh);
    return { u: uniforms, mesh, draw(target) { renderer.setRenderTarget(target); renderer.render(sc, fsCam); } };
  }
  const tex = (v = null) => ({ value: v }), v2 = (x = 0, y = 0) => ({ value: new THREE.Vector2(x, y) });
  const uTime = { value: 0 }, uWind = { value: 1 }, uNight = { value: 0 }, uLeaf = { value: 1 }, uStir = { value: 0 };
  // the arrival (see below). uArr: how far the light has reached, how soft its edge is, how far the rustle behind it has
  // reached (all in plate heights), and any extra softness of focus; uMs: milliseconds into it; uOn: the dust.
  const uArr = { value: new THREE.Vector4(1e3, 0.3, 1e3, 0) }, uMs = { value: 1e6 }, uOn = { value: 1 };
  // the change of theme: how far the farthest corner is from the sun or moon, and how soft the edge (plate heights)
  const uTurn = { value: new THREE.Vector2(2.4, 0.9) };

  /* ---- the plate ---- */
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); black.needsUpdate = true;
  const grey = new THREE.DataTexture(new Uint8Array([70, 0, 0, 255]), 1, 1); grey.needsUpdate = true;
  const plateU = {
    tDay: tex(black), tNight: tex(black), tInfo: tex(grey), uRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uRes: v2(1, 1), uPar: v2(),
    uSun: v2(), uMoon: v2(), uLamp: v2(-9, -9), uFan: v2(1, 2.8), uRayCol: { value: new V3() }, uLampCol: { value: new V3() },
    uTime, uWind, uNight, uRays: { value: 0.5 }, uBoost: { value: 2 }, uSharp: { value: 0.3 },
    uLeaf, uStir, uPtr: v2(-9, -9), uStirR: { value: 0.13 }, uBird: { value: new V3(-9, -9, 0.05) }, uBirdSh: { value: 0 }, uArr, uTurn,
  };
  const plate = new THREE.Mesh(fsGeo, new THREE.ShaderMaterial({ vertexShader: BG_VERT, fragmentShader: PLATE_FRAG, uniforms: plateU, depthTest: false, depthWrite: false }));
  plate.frustumCulled = false; plate.renderOrder = -10;
  scene.add(plate);

  const rtInfo = new THREE.WebGLRenderTarget(384, 256, { depthBuffer: false });
  const rtCopy = new THREE.WebGLRenderTarget(384, 256, { depthBuffer: false });
  const pInfo = pass(INFO_FRAG, { tPlate: tex(), tDepth: tex(black), uHasDepth: { value: 0 }, uNightPlate: { value: 0 }, uAspect: { value: 1.5 }, uMoon: v2() });
  const pCopy = pass(COPY_FRAG, { tPlate: tex() });
  // Pictures are decoded away from the main thread (createImageBitmap), so that taking one in never holds up a frame.
  const loader = new THREE.TextureLoader();
  const dress = (t, srgb) => {
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = false;
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4; t.needsUpdate = true; return t;
  };
  const loadTex = async (name, srgb) => {
    const url = new URL(name, BASE).href;
    if (window.createImageBitmap) {
      try {
        const got = await fetch(url);
        if (got.ok) return dress(new THREE.Texture(await createImageBitmap(await got.blob())), srgb);
      } catch (e) { /* fall through to the plain way */ }
    }
    return new Promise((res, rej) => loader.load(url, (t) => res(dress(t, srgb)), undefined, rej));
  };
  const nextFrame = () => new Promise((res) => requestAnimationFrame(() => res()));

  let set = null, setName = "", infoPx = null;
  const colPx = { day: null, night: null };
  const plates = { day: null, night: null };
  function readBack(rt) { const px = new Uint8Array(rt.width * rt.height * 4); renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, px); return px; }
  async function loadSet(name) {
    const s = SETS[name];
    const wantNight = wantsNight();
    const first = wantNight ? "night" : "day", second = wantNight ? "day" : "night";
    const [t0, depth] = await Promise.all([loadTex(s[first], true), s.depth ? loadTex(s.depth, false) : Promise.resolve(null)]);
    if (name !== currentSetName()) return;
    set = s; setName = name; uLeaf.value = s.leaf / LEAF0;
    plates.day = plates.night = null;
    plates[first] = t0;
    plateU.tDay.value = plateU.tNight.value = t0;
    const aspect = t0.image.width / t0.image.height;
    const iw = aspect > 1 ? 384 : 192, ih = Math.round(iw / aspect);
    rtInfo.setSize(iw, ih); rtCopy.setSize(iw, ih);
    pInfo.u.tPlate.value = t0; pInfo.u.tDepth.value = depth || black; pInfo.u.uHasDepth.value = depth ? 1 : 0;
    pInfo.u.uNightPlate.value = wantNight ? 1 : 0; pInfo.u.uAspect.value = aspect; pInfo.u.uMoon.value.set(s.moon[0], s.moon[1]);
    pInfo.draw(rtInfo); infoPx = readBack(rtInfo);
    plateU.tInfo.value = rtInfo.texture;
    pCopy.u.tPlate.value = t0; pCopy.draw(rtCopy); colPx[first] = readBack(rtCopy); colPx[second] = null;
    plateU.uSun.value.set(s.sun[0], s.sun[1]); plateU.uMoon.value.set(s.moon[0], s.moon[1]);
    plateU.uFan.value.set(s.fan[0] * DEG, s.fan[1] * DEG);
    W = 0; resize();
    plantLeaves();
    ready = true; wake();
    hatch();
    // the other time of day, when there is a quiet moment (not while the light is arriving: it would stutter)
    await settled;
    const t1 = await loadTex(s[second], true);
    if (name !== setName) return;
    // (a step a frame, so that none of them is felt: to the graphics card; its colours read back; the leaves tinted)
    await nextFrame(); renderer.initTexture(t1);
    await nextFrame(); if (name !== setName) return;
    pCopy.u.tPlate.value = t1; pCopy.draw(rtCopy); colPx[second] = readBack(rtCopy);
    await nextFrame(); if (name !== setName) return;
    plates[second] = t1;
    plateU.tDay.value = plates.day; plateU.tNight.value = plates.night;
    tintLeaves(); wake();
  }
  const currentSetName = () => (tallQuery.matches ? "tall" : "wide");

  /* ---- real leaves over the painted ones ---- */
  const LEAVES = hide.includes("leaves") ? 0 : Math.max(SETS.wide.leaves, SETS.tall.leaves);
  const leafGeo = new THREE.InstancedBufferGeometry();
  leafGeo.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  leafGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const LA = {};
  for (const [name, size] of [["aPos", 3], ["aT", 3], ["aN", 3], ["aColDay", 3], ["aColNight", 3], ["aSF", 4], ["aUv", 4]]) {
    LA[name] = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, LEAVES) * size), size);
    leafGeo.setAttribute(name, LA[name]);
  }
  leafGeo.instanceCount = 0;
  leafGeo.boundingSphere = new THREE.Sphere(new V3(), 1e4);
  const leafU = { uTime, uWind, uNight, uPtrDir: { value: new V3(0, 0, -1) }, uLightDir: { value: new V3(0.3, 0.5, 0.8).normalize() }, uWorldPerUv: v2(1, 1), uStir, uStirK: { value: 0.0035 }, uLeaf, uAspect: { value: 1.5 }, uFall: { value: 0 }, uArr, uTurn, uSrcUv: v2(), uLitAll: { value: 1 } };
  const leafMat = new THREE.ShaderMaterial({ vertexShader: LEAF_VERT, fragmentShader: LEAF_FRAG, side: THREE.DoubleSide, alphaToCoverage: true, uniforms: leafU });
  const leaves = new THREE.Mesh(leafGeo, leafMat); leaves.frustumCulled = false; scene.add(leaves);
  const leafUv = [];       // where each leaf sits on the plate
  const colAt = (px, w, h, u, v, out) => {
    const i = (clamp(Math.floor(v * h), 0, h - 1) * w + clamp(Math.floor(u * w), 0, w - 1)) * 4;
    out[0] = (px[i] / 255) ** 2; out[1] = (px[i + 1] / 255) ** 2; out[2] = (px[i + 2] / 255) ** 2; return out;
  };
  function plantLeaves() {
    leafUv.length = 0;
    if (!LEAVES || !infoPx) { leafGeo.instanceCount = 0; return; }
    const w = rtInfo.width, h = rtInfo.height, R = mulberry(setName === "tall" ? 7 : 3);
    const px = colPx.day || colPx.night, isNight = !colPx.day;
    const cand = [], wts = [], c3 = [0, 0, 0];
    for (let j = 2; j < h - 2; j++) for (let i = 2; i < w - 2; i++) {
      const k = (j * w + i) * 4;
      if (infoPx[k + 1] < 215 || (set.depth && (infoPx[k] < set.near[0] || infoPx[k] > set.near[1]))) continue;   // foliage, near, and not on the trunk
      let rim = 0;
      for (const [dx, dy] of [[5, 0], [-5, 0], [0, 5], [0, -5], [4, 4], [-4, 4], [4, -4], [-4, -4]]) {
        const ii = clamp(i + dx, 0, w - 1), jj = clamp(j + dy, 0, h - 1);
        if (infoPx[(jj * w + ii) * 4 + 2] > 150) { rim = 1; break; }
      }
      colAt(px, w, h, (i + 0.5) / w, (j + 0.5) / h, c3);
      const lum = 0.3 * c3[0] + 0.55 * c3[1] + 0.15 * c3[2];
      // only where the painting has distinct leaves: the lit sprays, and the edge of the opening
      const mx = Math.max(c3[0], c3[1], c3[2]), sat = (mx - Math.min(c3[0], c3[1], c3[2])) / Math.max(mx, 1e-4);
      const bright = isNight ? smooth(0.012, 0.07, lum) * (c3[1] > c3[0] * 1.15 && sat > 0.3 ? 1 : 0) : smooth(0.07, 0.3, lum) * (c3[1] > c3[2] * 1.6 && sat > 0.5 ? 1 : 0);
      const wt = 2.6 * bright + 1.1 * rim * (0.35 + bright);
      if (wt < 0.3) continue;
      cand.push(k / 4); wts.push(wt);
    }
    const n = Math.min(LEAVES, set.leaves, cand.length);
    const T = new V3(), N = new V3();
    for (let m = 0; m < n; m++) {
      // a weighted draw: keep trying places until one is leafy enough
      let idx = Math.floor(R() * cand.length);
      for (let tries = 0; tries < 40 && wts[idx] < R() * 3.7; tries++) idx = Math.floor(R() * cand.length);
      const pick = cand[idx];
      const i = pick % w, j = (pick - i) / w;
      const u = (i + R()) / w, v = (j + R()) / h;
      const near = clamp(infoPx[pick * 4] / 255, 0.22, 1);
      const depth = NEAR / near * (0.94 + 0.08 * R());
      const a = R() * Math.PI * 2;
      T.set(Math.cos(a), Math.sin(a), 0.5 * (R() - 0.5)).normalize();
      N.set(0.9 * (R() - 0.5), 0.9 * (R() - 0.5), 1); N.addScaledVector(T, -N.dot(T)).normalize();
      LA.aT.setXYZ(m, T.x, T.y, T.z); LA.aN.setXYZ(m, N.x, N.y, N.z);
      LA.aSF.setXYZW(m, 0.009 * (0.75 + 0.6 * R()), infoPx[pick * 4 + 1] / 255, 0.5 + 0.22 * R(), R() < 0.35 ? 0.3 + 0.5 * R() : 0.1 * R());
      LA.aUv.setXYZW(m, u, v, R(), depth);
      leafUv.push(u, v, depth);
    }
    leafGeo.instanceCount = n;
    LA.aT.needsUpdate = LA.aN.needsUpdate = LA.aSF.needsUpdate = LA.aUv.needsUpdate = true;
    tintLeaves(); placeLeaves();
  }
  // a leaf takes the colour of the leafiest paint beside it, not of the sky showing between the leaves
  const leafColAt = (px, w, h, u, v, isNight, out) => {
    const i0 = clamp(Math.floor(u * w), 0, w - 1), j0 = clamp(Math.floor(v * h), 0, h - 1);
    let best = -1e9;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const k = (clamp(j0 + dj, 0, h - 1) * w + clamp(i0 + di, 0, w - 1)) * 4;
      const r = (px[k] / 255) ** 2, g = (px[k + 1] / 255) ** 2, b = (px[k + 2] / 255) ** 2;
      const mx = Math.max(r, g, b), sat = (mx - Math.min(r, g, b)) / Math.max(mx, 1e-4), lum = 0.3 * r + 0.55 * g + 0.15 * b;
      const leafy = isNight ? Math.min(2, g / Math.max(b, 1e-4)) * smooth(0.003, 0.02, lum) : sat * (g >= r * 0.9 && g > b ? 1 : 0.3) * smooth(0.02, 0.12, lum);
      const score = leafy - 0.03 * Math.hypot(di, dj);
      if (score > best) { best = score; out[0] = r; out[1] = g; out[2] = b; }
    }
    return out;
  };
  function tintLeaves() {
    const w = rtInfo.width, h = rtInfo.height, c3 = [0, 0, 0], n = leafUv.length / 3;
    for (let m = 0; m < n; m++) {
      const u = leafUv[m * 3], v = leafUv[m * 3 + 1];
      const d = leafColAt(colPx.day || colPx.night, w, h, u, v, !colPx.day, c3); LA.aColDay.setXYZ(m, d[0], d[1], d[2]);
      const e = leafColAt(colPx.night || colPx.day, w, h, u, v, !!colPx.night, c3); LA.aColNight.setXYZ(m, e[0], e[1], e[2]);
    }
    LA.aColDay.needsUpdate = LA.aColNight.needsUpdate = true;
  }
  /* A few leaves on their way down. */
  const FALL = hide.includes("fall") ? 0 : 9;
  const fallGeo = new THREE.InstancedBufferGeometry();
  fallGeo.setAttribute("position", leafGeo.attributes.position); fallGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const FA = {};
  {
    const R = mulberry(41);
    for (const [name, size] of [["aPos", 3], ["aT", 3], ["aN", 3], ["aColDay", 3], ["aColNight", 3], ["aSF", 4], ["aUv", 4]]) {
      FA[name] = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, FALL) * size), size); fallGeo.setAttribute(name, FA[name]);
    }
    const dayA = lin("#c8cf45"), dayB = lin("#7fa833"), nightA = lin("#3d6a66"), nightB = lin("#1b3a3c");
    for (let m = 0; m < FALL; m++) {
      const a = R() * 6.28, k = R();
      FA.aT.setXYZ(m, Math.cos(a), Math.sin(a), 0.3); FA.aN.setXYZ(m, 0.4 * (R() - 0.5), 0.4 * (R() - 0.5), 1);
      FA.aSF.setXYZW(m, 0.06 * (0.8 + 0.5 * R()), R(), 0.52 + 0.2 * R(), R() * 0.5);
      FA.aUv.setXYZW(m, R(), R(), R(), 1);
      FA.aColDay.setXYZ(m, mix(dayA.x, dayB.x, k), mix(dayA.y, dayB.y, k), mix(dayA.z, dayB.z, k));
      FA.aColNight.setXYZ(m, mix(nightA.x, nightB.x, k), mix(nightA.y, nightB.y, k), mix(nightA.z, nightB.z, k));
      FA.aPos.setXYZ(m, (R() - 0.5) * 7, 0, -(3.2 + R() * 4.2));
    }
    fallGeo.instanceCount = FALL; fallGeo.boundingSphere = new THREE.Sphere(new V3(), 1e4);
  }
  const fallU = Object.assign({}, leafU, { uFall: { value: 1 }, uStir: { value: 0 } });
  const fall = new THREE.Mesh(fallGeo, new THREE.ShaderMaterial({ vertexShader: LEAF_VERT, fragmentShader: LEAF_FRAG, side: THREE.DoubleSide, alphaToCoverage: true, uniforms: fallU }));
  fall.frustumCulled = false; scene.add(fall);

  /* ---- dust and fireflies ---- */
  function motes(count, fire, box) {
    const R = mulberry(fire ? 91 : 90), seed = new Float32Array(count * 4);
    for (let i = 0; i < count * 4; i++) seed[i] = i % 4 === 3 ? R() : R() - 0.5;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute("aSeed", new THREE.Float32BufferAttribute(seed, 4));
    g.boundingSphere = new THREE.Sphere(new V3(), 1e4);
    const m = new THREE.ShaderMaterial({
      vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
      uniforms: { uTime, uPx: { value: 1000 }, uFire: { value: fire ? 1 : 0 }, uBox: { value: box }, uCenter: { value: new V3(0, 0, -7) }, uSrc: v2(), uFan: v2(), uCol: { value: new V3() }, uMs, uOn },
    });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 5; scene.add(pts);
    return pts;
  }
  const off = hide.includes("motes");
  const dust = motes(off ? 1 : 420, false, new V3(11, 7, 10));
  const flies = motes(off ? 1 : 42, true, new V3(10, 5.5, 8));

  /* ---- the robot ---- */
  const bot = buildRobot();
  const hemi = new THREE.HemisphereLight(0xffffff, 0x223322, 1);
  const key = new THREE.DirectionalLight(0xffffff, 1), rim = new THREE.DirectionalLight(0xffffff, 1);
  const lamp = new THREE.PointLight(0xffb347, 0, 0, 2);
  key.position.set(-0.5, 0.7, 1); rim.position.set(-0.35, 0.9, -0.75);
  scene.add(hemi, key, key.target, rim, rim.target, lamp);
  const blobTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(0,0,0,0.75)"); gr.addColorStop(0.55, "rgba(0,0,0,0.32)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, color: 0x000000 }));
  blob.material.opacity = 0.6; blob.renderOrder = -5;
  if (!hide.includes("robot")) scene.add(blob, bot.root, bot.lantern);
  const gaze = { yaw: 0, pitch: 0, vy: 0, vp: 0, blink: 2, blinkT: 0, look: new V3() };

  /* ---- the owl ---- */
  const birdU = {
    tBird: tex(black), tInfo: plateU.tInfo, tDay: plateU.tDay, tNight: plateU.tNight,
    uRect: plateU.uRect, uRes: plateU.uRes, uBuf: v2(1, 1), uPar: plateU.uPar, uSun: plateU.uSun, uMoon: plateU.uMoon, uFan: plateU.uFan,
    uRayCol: plateU.uRayCol, uRays: plateU.uRays, uTime, uWind, uNight, uLeaf,
    uLo: { value: new V3() }, uMid: { value: new V3() }, uHi: { value: new V3() }, uGlowCol: { value: new V3() },
    uNb: { value: BIRD.near }, uFade: { value: 0 }, uAir: { value: 0.2 }, uMist: { value: 0 }, uWash: { value: 0.2 },
    uKeep: { value: new THREE.Vector4(-9, -9, -9, -9) }, uFeather: v2(BIRD.lead, BIRD.trail - BIRD.lead),
    uJoint: { value: new V3() }, uChord: { value: new V3() }, uPhase: { value: 0 }, uBeat: { value: 0 }, uDih: { value: 0.1 }, uFanTail: { value: 0 },
  };
  let bird = null, hatched = false;
  const flight = { on: false, x: 0, y: 0, open: 0, bank: 0, cover: 0, pass: -1, seen: -1e9, gone: -1e9 };
  const held = qs.has("cb") ? qs.get("cb").split(":").map(parseFloat) : null;
  async function hatch() {
    if (hatched || reduced || hide.includes("bird") || !(qs.has("owl") || held)) return;   // parked: only on request
    hatched = true;
    try {
      const t = await new Promise((res, rej) => loader.load(new URL(BIRD.file, BASE).href, res, undefined, rej));
      // kept as painted (not turned to linear light) and multiplied by its own outline, so its edge filters cleanly
      t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.premultiplyAlpha = true;
      t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
      birdU.tBird.value = t;
      // a sheet over the picture, measured in wing lengths from the point between the shoulders
      const B = BIRD, k = t.image.height / t.image.width / B.tip, nx = 72, ny = 14, pos = [], uvs = [], idx = [];
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const u = i / nx, v = j / ny; pos.push((u - B.axis) / B.tip, (B.shoulderY - v) * k, 0); uvs.push(u, v); }
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, c = a + nx + 1; idx.push(a, c, a + 1, a + 1, c, c + 1); }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
      birdU.uJoint.value.set(B.shoulder / B.tip, B.wrist / B.tip, (B.shoulderY - B.tail) * k);
      birdU.uChord.value.set((B.shoulderY - B.lead) * k, (B.trail - B.lead) * k, (B.tailEnd - B.tail) * k);
      bird = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: BIRD_VERT, fragmentShader: BIRD_FRAG, uniforms: birdU, side: THREE.DoubleSide, transparent: true, premultipliedAlpha: true, depthWrite: false }));
      bird.frustumCulled = false; bird.renderOrder = 2; bird.visible = false; scene.add(bird); wake();
    } catch (err) { console.warn("canopy: no owl", err); }
  }
  // a pass is a smooth line through its points, flown at an even speed
  const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  const lineAt = (pts, g, out) => {
    const n = pts.length - 1, f = clamp(g, 0, 1) * n, i = Math.min(n - 1, Math.floor(f)), t = f - i;
    const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(n, i + 2)];
    for (let m = 0; m < 3; m++) out[m] = cr(a[m], b[m], c[m], d[m], t);
    return out;
  };
  const measured = new Map();
  function passAt(pts, f, out) {
    let tab = measured.get(pts);
    if (!tab) {
      const asp = rect.w / rect.h, a = lineAt(pts, 0, [0, 0, 0]), b = [0, 0, 0];
      tab = [0];
      for (let i = 1; i <= 64; i++) { lineAt(pts, i / 64, b); tab.push(tab[i - 1] + Math.hypot((b[0] - a[0]) * asp, b[1] - a[1])); a[0] = b[0]; a[1] = b[1]; }
      measured.set(pts, tab);
    }
    const want = clamp(f, 0, 1) * tab[64];
    let i = 0; while (i < 63 && tab[i + 1] < want) i++;
    return lineAt(pts, (i + (want - tab[i]) / Math.max(tab[i + 1] - tab[i], 1e-6)) / 64, out);
  }
  // which pass it is on at time t, and how far along. The waits between passes vary, but always the same way.
  const chance = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  function passNow(t, out) {
    const passes = set.passes;
    if (held) { out.n = held[0] | 0; out.f = clamp(held[1] || 0, 0, 0.999); return true; }
    let start = BIRD.first;
    for (let n = 0; n < 2000 && t >= start; n++) {
      const time = passes[n % passes.length].time;
      if (t < start + time) { out.n = n; out.f = (t - start) / time; return true; }
      const r = wantsNight() ? BIRD.rest[1] : BIRD.rest[0];
      start += time + mix(r[0], r[1], chance(n));
    }
    return false;
  }
  const pa = [0, 0, 1], pb = [0, 0, 1], pn = [0, 0, 1], now = { n: 0, f: 0 };
  function flyBird(t, dt) {
    if (!bird || !set || !set.passes || !passNow(t, now)) {
      if (bird) bird.visible = false;
      if (flight.on) { flight.on = false; flight.gone = performance.now(); }
      flight.pass = -1; flight.cover = 0; plateU.uBirdSh.value = 0; return;
    }
    const P = set.passes[now.n % set.passes.length], pts = P.pts, f = now.f, e = 0.012, same = flight.pass === now.n;
    passAt(pts, f, pa); passAt(pts, f - e, pb); passAt(pts, f + e, pn);
    // it heads along its line, and leans into a turn: the inner wing dips towards us
    const h1 = Math.atan2(-(pa[1] - pb[1]) * rect.h, (pa[0] - pb[0]) * rect.w), h2 = Math.atan2(-(pn[1] - pa[1]) * rect.h, (pn[0] - pa[0]) * rect.w);
    const heading = Math.atan2(-(pn[1] - pb[1]) * rect.h, (pn[0] - pb[0]) * rect.w);
    const lean = clamp((BIRD.bank * Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1))) / (e * P.time), -BIRD.lean, BIRD.lean);
    flight.bank = same ? flight.bank + (lean - flight.bank) * (1 - Math.exp(-dt * 3)) : lean;
    const far = NEAR / BIRD.near;
    plateToWorld(pa[0], pa[1], far / pa[2], bird.position);
    bird.scale.setScalar(((set.span * rect.h) / 2 / focal) * far);
    bird.rotation.set(0, flight.bank, heading - Math.PI / 2, "ZYX");
    // a few slow beats, then a glide: always whole beats, so the wings come to rest level
    let beat = 0, phase = 0;
    const tp = f * P.time, ramp = 0.5 / BIRD.rate;
    for (const [ts, count] of P.beats) {
      const te = ts + count / BIRD.rate;
      if (tp > ts && tp < te) { phase = (tp - ts) * BIRD.rate * Math.PI * 2; beat = smooth(0, ramp, tp - ts) * smooth(0, ramp, te - tp); }
    }
    birdU.uPhase.value = phase; birdU.uBeat.value = beat;
    birdU.uDih.value = 0.11 + 0.03 * Math.sin(t * 0.9) + 0.015 * Math.sin(t * 2.3);
    birdU.uFanTail.value = 0.7 * Math.abs(flight.bank) + 0.1 * beat;
    // it comes out of the mist and goes back into it
    const fade = smooth(0, 0.14, f) * smooth(0, 0.14, 1 - f);
    birdU.uFade.value = fade; birdU.uMist.value = 0.45 * (1 - fade); bird.visible = fade > 0;
    // is it in the open here, or behind the leaves? (for its shadow, and for the robot)
    let open = 0;
    if (infoPx && pa[0] > 0 && pa[0] < 1 && pa[1] > 0 && pa[1] < 1) {
      const iw = rtInfo.width, ih = rtInfo.height, ki = (Math.floor(pa[1] * ih) * iw + Math.floor(pa[0] * iw)) * 4;
      open = Math.max(infoPx[ki + 2] / 255, infoPx[ki] / 255 < BIRD.near ? 1 : 0);
    }
    flight.open = same ? flight.open + (open - flight.open) * (1 - Math.exp(-dt * 5)) : open;
    if (!flight.on) flight.seen = performance.now();
    flight.pass = now.n; flight.on = true;
    flight.x = ((rect.x + pa[0] * rect.w) / W) * 2 - 1; flight.y = 1 - ((rect.y + pa[1] * rect.h) / H) * 2;
    // its shadow in the shafts, and the light it takes from the sun or moon as it crosses
    const src = night > 0.5 ? set.moon : set.sun, reach = 0.3 * set.span * pa[2];
    plateU.uBird.value.set(pa[0], pa[1], reach);
    plateU.uBirdSh.value = pal.owlShade * fade * flight.open;
    const d2 = ((pa[0] - src[0]) * rect.w / rect.h) ** 2 + (pa[1] - src[1]) ** 2;
    flight.cover += (fade * Math.exp(-d2 / (reach * reach)) - flight.cover) * (1 - Math.exp(-dt / 0.24));
    plateU.uBoost.value = pal.boost * (1 - pal.owlDim * flight.cover); pFinal.u.uBloom.value = pal.bloom * (1 - pal.owlDim * flight.cover);
  }
  // where the name is on the canvas: the owl thins away behind it
  function markName() {
    const h1 = document.querySelector("h1");
    if (!h1) return;
    const a = h1.getBoundingClientRect(), b = host.getBoundingClientRect();
    birdU.uKeep.value.set(a.left - b.left, a.top - b.top, a.right - b.left, a.bottom - b.top);
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { markName(); wake(); });

  /* ---- the arrival: when the page opens, the light comes through ---- */
  // One long, soft movement: every part of the picture takes about half a second to come up, and the parts overlap.
  // Times are milliseconds on the arrival's own clock, which starts when the scene is ready and running evenly, and
  // which never jumps: a slow frame makes it a frame late, not a step ahead. The script in the page's head decides
  // whether there is an arrival at all (the whole one when the site is opened or reloaded, a short pull into focus on
  // coming back to this page, none on the back button) and shows the page's own half of it; the stylesheet has that
  // half's timings.
  const AR = { light: 1800, feather: 1.05, rustle: 180, sun: 560, dust: [900, 1200], fall: [700, 900], eyes: [1550, 180], lift: [1600, 700], blink: [2450, 120], look: 2600, lamp: 2000, end: 3800, short: 520 };
  const page = window.__arrive, root0 = document.documentElement;
  const arrival = { mode: "none", on: false, ms: 0, reach: 2, robotR: 1, glow: 1, rays: 1, lit: 1, eyes: 1, lift: 1, shut: 0, lamp: 1, look: true, hold: qs.has("cr") ? parseFloat(qs.get("cr")) : null, log: qs.has("cdbg") ? [] : null };
  if (page && !reduced && (arrival.hold != null || (frozen == null && root0.classList.contains("scene-wait")))) arrival.mode = page.mode === "short" ? "short" : "full";
  let arrived; const settled = new Promise((res) => { arrived = res; });
  setTimeout(() => arrived(), 9000);
  const outC = (x) => 1 - (1 - clamp(x, 0, 1)) ** 3, ease = (x) => smooth(0, 1, x), span = (t, a) => clamp((t - a[0]) / a[1], 0, 1);
  const softer = (x) => { x = clamp(x, 0, 1); return x * x * x * (x * (x * 6 - 15) + 10); };
  function arrivalAt(ms) {
    if (arrival.mode === "short") { uArr.value.set(1e3, uArr.value.y, 1e3, 2.6 * (1 - softer(ms / AR.short))); return; }
    const feather = uArr.value.y, far = arrival.reach + 1.2 * feather;
    // the light sets off gently, travels, and slows into the far corners
    uArr.value.x = 0.02 + ease(ms / AR.light) * far; uArr.value.z = ease((ms - AR.rustle) / AR.light) * far;
    // the sun comes up from a pinprick to a little more than itself, and settles; the shafts swell once with it
    const peak = mix(1.22, 1.08, night);
    arrival.glow = ms < AR.sun ? mix(0.1, peak, outC(ms / AR.sun)) : mix(peak, 1, ease((ms - AR.sun) / 1100));
    arrival.rays = 1 + 0.15 * Math.sin(Math.PI * span(ms, [600, 1500])) ** 2;
    uOn.value = ease(span(ms, AR.dust)); uMs.value = ms; leafU.uLitAll.value = ease(span(ms, AR.fall));
    // the robot is in the dark until the light reaches it; then its eyes come on, it lifts its head and blinks
    arrival.lit = softer((uArr.value.x - arrival.robotR) / feather + 0.1);
    arrival.eyes = ease(span(ms, AR.eyes)); arrival.lift = softer(span(ms, AR.lift)); arrival.shut = Math.sin(Math.PI * span(ms, AR.blink));
    // at night its lantern catches, flares a little, and settles
    arrival.lamp = ms < AR.lamp + 260 ? 1.2 * outC((ms - AR.lamp) / 260) : mix(1.2, 1, ease((ms - AR.lamp - 260) / 500));
    arrival.look = ms > AR.look;
  }
  function reachOf() {     // from the sun or moon to the farthest corner of the canvas, in plate heights, as the shaders measure
    const src = night > 0.5 ? set.moon : set.sun, asp = rect.w / rect.h;
    let reach = 0;
    for (const [cx, cy] of [[0, 0], [W, 0], [0, H], [W, H]]) reach = Math.max(reach, Math.hypot(((cx - rect.x) / rect.w - src[0]) * asp, (cy - rect.y) / rect.h - src[1]));
    return reach;
  }
  function endArrival() {
    arrival.on = false; arrival.mode = "none"; arrived();
    uArr.value.set(1e3, uArr.value.y, 1e3, 0); uMs.value = 1e6; uOn.value = 1; leafU.uLitAll.value = 1;
    arrival.glow = arrival.rays = arrival.lit = arrival.eyes = arrival.lift = arrival.lamp = 1; arrival.shut = 0; arrival.look = true;
    bot.M.glass.color.setRGB(2.3, 1.3, 0.45); bot.M.flame.color.setRGB(7, 4.2, 1.5);
  }
  function beginArrival() {
    if (arrival.mode === "none") { arrived(); if (page) { root0.classList.remove("scene-wait"); page.go(); } return; }
    if (!root0.classList.contains("scene-wait") && arrival.hold == null) { endArrival(); return; }   // too late: the still plate is already showing
    // the light has to reach the farthest corner of the canvas
    const src = night > 0.5 ? set.moon : set.sun, asp = rect.w / rect.h;
    arrival.reach = reachOf(); uArr.value.y = AR.feather;
    arrival.robotR = Math.hypot((set.seat[0] - src[0]) * asp, set.seat[1] - src[1]);
    arrival.on = true; arrival.ms = 0;
    const h1 = document.querySelector(".masthead h1");
    if (h1) { const a = h1.getBoundingClientRect(), b = host.getBoundingClientRect(); arrival.name = [(((a.left + a.right) / 2 - b.left) / b.width) * 2 - 1, 1 - (((a.top + a.bottom) / 2 - b.top) / b.height) * 2]; }
    try { performance.mark("scene-ready"); } catch (e) {}
    arrivalAt(arrival.hold != null ? arrival.hold : 0);
    root0.classList.remove("scene-wait"); page.go();
    if (arrival.hold != null) { root0.classList.remove("arrive-wait"); root0.classList.add("arrive-go"); requestAnimationFrame(() => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = arrival.hold; })); }
  }
  if (arrival.mode === "full") uArr.value.set(0.02, AR.feather, 0, 0);     // the first frames are already the dark before the light
  if (page && arrival.hold != null) page.hold = true;

  /* ---- targets and passes ---- */
  const rtOpts = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const rtScene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true, samples: 4 });
  const mk = () => new THREE.WebGLRenderTarget(4, 4, rtOpts);
  const rtB = [mk(), mk(), mk(), mk(), mk()], rtU = [mk(), mk(), mk(), mk()];
  const pBright = pass(BRIGHT_FRAG, { tSrc: tex(), uTexel: v2(), uThr: { value: 1 } });
  const pDown = pass(DOWN_FRAG, { tSrc: tex(), uTexel: v2() });
  const pUp = pass(UP_FRAG, { tSrc: tex(), tAdd: tex(), uTexel: v2(), uMix: { value: 1 } });
  const pFinal = pass(FINAL_FRAG, { tScene: tex(), tBloom: tex(), uBloom: { value: 0.4 }, uTime, uFoot: { value: 0 } });

  /* ---- size: the plate's rectangle comes from the stylesheet ---- */
  let W = 0, H = 0, dpr = 0, tx = 1, focal = 1000, ready = false, stirPx = 160;
  const sway = { x: 0, y: 0 };   // how far the eye may move, in metres: never past the plate's spare edge
  const rect = { x: 0, y: 0, w: 1, h: 1 };
  const plateToWorld = (u, v, depth, out) => {
    const nx = ((rect.x + u * rect.w) / W) * 2 - 1, ny = 1 - ((rect.y + v * rect.h) / H) * 2;
    return out.set(nx * tx * depth, ny * ty * depth, -depth);
  };
  function placeLeaves() {
    const p = new V3(), n = leafUv.length / 3;
    for (let m = 0; m < n; m++) { plateToWorld(leafUv[m * 3], leafUv[m * 3 + 1], leafUv[m * 3 + 2], p); LA.aPos.setXYZ(m, p.x, p.y, p.z); }
    LA.aPos.needsUpdate = true;
    // a leaf is about as long as a painted one, wherever it sits
    const per = rect.h / focal, leaf = set ? set.leaf : LEAF0;
    for (let m = 0; m < n; m++) LA.aSF.setX(m, per * leafUv[m * 3 + 2] * leaf * (0.75 + 0.6 * ((m * 0.6180339) % 1)));
    LA.aSF.needsUpdate = true;
    // the pointer stirs the leaves within about fourteen leaf lengths of it
    stirPx = clamp(14.4 * leaf * rect.h, 90, 300);
    leafU.uStirK.value = 0.5 * (stirPx / focal) ** 2; plateU.uStirR.value = stirPx / rect.h;
    leafU.uWorldPerUv.value.set(rect.w / focal, rect.h / focal); leafU.uAspect.value = rect.w / rect.h;
  }
  function placeRobot() {
    if (!set) return;
    plateToWorld(set.seat[0], set.seat[1], NEAR, bot.root.position);
    const s = (set.size * rect.h / focal) * NEAR / ROBOT_H;
    bot.root.scale.setScalar(s); bot.root.rotation.set(0, set.yaw, 0); bot.lantern.scale.setScalar(s);
    blob.position.copy(bot.root.position); blob.position.y += 0.012 * s; blob.position.z -= 0.1 * s; blob.scale.set(0.5 * s, 0.14 * s, 1);
  }
  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    const d = fixedDpr || Math.max(0.75, Math.min(window.devicePixelRatio || 1, coarse ? 2 : 1.5) * resScale);
    if (w === W && h === H && d === dpr) return;
    W = w; H = h; dpr = d;
    renderer.setPixelRatio(dpr); renderer.setSize(W, H, false);
    const cs = getComputedStyle(host);
    const size = cs.backgroundSize.split(" ").map(parseFloat), pos = cs.backgroundPosition.split(" ").map(parseFloat);
    if (size.length === 2 && size.every(isFinite) && pos.length === 2 && pos.every(isFinite)) { rect.w = size[0]; rect.h = size[1]; rect.x = pos[0]; rect.y = pos[1]; }
    else { rect.w = Math.max(W, H * 1.5); rect.h = rect.w / 1.5; rect.x = (W - rect.w) / 2; rect.y = (H - rect.h) * 0.42; }
    camera.aspect = W / H; camera.updateProjectionMatrix();
    tx = ty * camera.aspect; focal = H / 2 / ty;
    plateU.uRect.value.set(rect.x, rect.y, rect.w, rect.h); plateU.uRes.value.set(W, H);
    const spareX = Math.max(0, Math.min(-rect.x, rect.x + rect.w - W)), spareY = Math.max(0, Math.min(-rect.y, rect.y + rect.h - H));
    sway.x = Math.min(0.065, (0.7 * spareX * NEAR) / focal); sway.y = Math.min(0.036, (0.7 * spareY * NEAR) / focal);
    const pw = Math.round(W * dpr), ph = Math.round(H * dpr);
    rtScene.setSize(pw, ph); birdU.uBuf.value.set(pw, ph);
    let bw = Math.max(2, pw >> 2), bh = Math.max(2, ph >> 2);
    for (let i = 0; i < 5; i++) { rtB[i].setSize(bw, bh); if (i < 4) rtU[i].setSize(bw, bh); bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1); }
    dust.material.uniforms.uPx.value = flies.material.uniforms.uPx.value = focal * dpr;
    placeLeaves(); placeRobot(); markName();
  }

  /* ---- theme ---- */
  const root = document.documentElement;
  function wantsNight() {
    if (qs.has("cn")) return qs.get("cn") === "1";
    const t = root.getAttribute("data-theme");
    return t === "dark" || (t !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
  let night = wantsNight() ? 1 : 0, nightTo = night;
  const retheme = () => { nightTo = wantsNight() ? 1 : 0; wake(); };
  new MutationObserver(retheme).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", retheme);
  const pal = {};
  function palette(k) {
    for (const name in DAY) {
      const a = DAY[name], b = NIGHT[name];
      if (typeof a === "number") pal[name] = mix(a, b, k);
      else (pal[name] || (pal[name] = new V3())).copy(a).lerp(b, k);
    }
    uNight.value = k; uWind.value = reduced ? 0 : pal.wind;
    plateU.uRayCol.value.copy(pal.rayCol); plateU.uRays.value = pal.rays; plateU.uBoost.value = pal.boost; plateU.uSharp.value = pal.sharp;
    pFinal.u.uBloom.value = pal.bloom;
    dust.material.uniforms.uCol.value.copy(pal.mote);
    flies.material.uniforms.uCol.value.set(2.4, 1.9, 0.5).multiplyScalar(k); flies.visible = k > 0.01;
    hemi.color.setRGB(pal.hemiSky.x, pal.hemiSky.y, pal.hemiSky.z); hemi.groundColor.setRGB(pal.hemiGround.x, pal.hemiGround.y, pal.hemiGround.z);
    key.color.setRGB(pal.key.x, pal.key.y, pal.key.z); rim.color.setRGB(pal.rim.x, pal.rim.y, pal.rim.z);
    lamp.intensity = 0.15 * pal.lamp;
    bot.lantern.visible = pal.lamp > 0.02;
    bot.M.eye.color.setRGB(mix(1.5, 2.6, k), mix(2.3, 2.3, k), mix(2.5, 1.6, k));
    birdU.uLo.value.copy(pal.owlLo); birdU.uMid.value.copy(pal.owlMid); birdU.uHi.value.copy(pal.owlHi);
    birdU.uGlowCol.value.copy(pal.owlGlow); birdU.uAir.value = pal.owlAir; birdU.uWash.value = pal.owlWash;
  }

  /* ---- pointer ---- */
  const ptr = { x: 0.2, y: 0.1, px: 0, py: 0, sx: 0, sy: 0, seen: -1e9, stir: 0, has: false };
  const point = (e) => {
    const r = host.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    // how far it travelled, against its reach: the same sweep of the hand stirs the leaves as much in any window
    if (ptr.has && e.type === "pointermove") ptr.stir = Math.min(1.5, ptr.stir + Math.hypot(e.clientX - ptr.px, e.clientY - ptr.py) / (0.56 * stirPx));
    ptr.x = x; ptr.y = y; ptr.px = e.clientX; ptr.py = e.clientY; ptr.has = true; ptr.seen = performance.now(); wake();
  };
  // The page can move under a pointer that is not moving: scrolling carries the scene past it. The pointer is then
  // somewhere else in the picture, though no pointer event says so: work it out again, so that the robot's eyes stay
  // on it all the way down the page and do not jump when the mouse next moves.
  const carry = () => {
    if (!ptr.has) return;
    const r = host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    ptr.x = ((ptr.px - r.left) / r.width) * 2 - 1; ptr.y = 1 - ((ptr.py - r.top) / r.height) * 2;
    ptr.seen = performance.now(); wake();
  };
  window.addEventListener("scroll", carry, { passive: true });
  window.addEventListener("resize", carry);
  window.addEventListener("pointermove", point, { passive: true });
  window.addEventListener("pointerdown", point, { passive: true });   // on a touch screen the robot glances at where you touched

  /* ---- each frame ---- */
  const tmp = new V3(), hp = new V3(), tg = new V3(), hand = new V3();
  function animate(t, dt) {
    // the eye moves a little with the pointer; near things slide more
    const kx = clamp(ptr.x, -1, 1), ky = clamp(ptr.y, -1, 1);
    const rate = 1 - Math.exp(-dt * 18);
    ptr.sx += ((coarse || reduced ? 0 : kx) - ptr.sx) * rate; ptr.sy += ((coarse || reduced ? 0 : ky) - ptr.sy) * rate;
    const cx = sway.x * (0.8 * ptr.sx + (reduced ? 0 : 0.2 * Math.sin(t * 0.13))), cy = sway.y * (0.8 * ptr.sy + (reduced ? 0 : 0.2 * Math.sin(t * 0.1 + 1)));
    camera.position.set(cx, cy, 0); camera.updateMatrixWorld();
    plateU.uPar.value.set((cx * focal) / NEAR, (-cy * focal) / NEAR);
    tmp.set(ptr.x * tx, ptr.y * ty, -1).normalize();
    leafU.uPtrDir.value.copy(tmp);
    ptr.stir *= Math.exp(-dt * 2.4);
    uStir.value = reduced ? 0 : Math.min(1, ptr.stir);
    plateU.uPtr.value.set((((ptr.x + 1) / 2) * W - rect.x) / rect.w, (((1 - ptr.y) / 2) * H - rect.y) / rect.h);
    // where the light comes from, on screen, for the dust
    const src = night > 0.5 ? set.moon : set.sun;
    const sxn = ((rect.x + src[0] * rect.w) / W) * 2 - 1, syn = 1 - ((rect.y + src[1] * rect.h) / H) * 2;
    for (const m of [dust, flies]) { m.material.uniforms.uSrc.value.set(sxn, syn); m.material.uniforms.uFan.value.copy(plateU.uFan.value); }
    tmp.set(sxn * tx, syn * ty, -0.55).normalize(); leafU.uLightDir.value.copy(tmp);
    leafU.uSrcUv.value.set(src[0], src[1]);
    // the arrival, while it lasts
    if (arrival.on) {
      if (arrival.hold == null) arrival.ms += Math.min(dt * 1000, 34);
      if (arrival.log) arrival.log.push(Math.round(dt * 1000));
      const ms = arrival.hold != null ? arrival.hold : arrival.ms;
      if (ms > (arrival.mode === "short" ? AR.short : AR.end) && arrival.hold == null) endArrival(); else arrivalAt(ms);
    } else if (arrival.mode !== "none" && !live) arrivalAt(0);
    plateU.uBoost.value = pal.boost * arrival.glow; pFinal.u.uBloom.value = pal.bloom * arrival.glow; plateU.uRays.value = pal.rays * arrival.rays;
    hemi.intensity = key.intensity = rim.intensity = mix(0.1, 1, arrival.lit);

    flyBird(t, dt);

    /* the robot */
    const R = bot.root, s = R.scale.x;
    hp.set(0, 0.56, 0).multiplyScalar(s).applyAxisAngle(THREE.Object3D.DEFAULT_UP, R.rotation.y).add(R.position);
    const idle = !arrival.look || !ptr.has || performance.now() - ptr.seen > 4200;
    let gx = ptr.x, gy = ptr.y;
    if (idle) { gx = 0.25 + 0.5 * Math.sin(t * 0.21) + 0.2 * Math.sin(t * 0.53 + 1); gy = 0.1 + 0.35 * Math.sin(t * 0.17 + 2); }
    // when the pointer is still it watches the owl go over: a moment late, and only a glance
    const clockNow = performance.now();
    const watching = flight.on && flight.open > 0.3 && clockNow - flight.seen > 350 && (!ptr.has || clockNow - ptr.seen > 1400);
    if (watching) { gx = flight.x; gy = flight.y; }
    // as it wakes, the first thing it looks at is the name, whose letters are still coming to rest
    if (arrival.on && !arrival.look && arrival.name) { gx = arrival.name[0]; gy = arrival.name[1]; }
    tg.set(gx * tx, gy * ty, -1).multiplyScalar(NEAR * 0.78).add(camera.position).sub(hp);
    tg.applyAxisAngle(THREE.Object3D.DEFAULT_UP, -R.rotation.y);
    const wantYaw = clamp(Math.atan2(tg.x, tg.z), watching ? -0.4 : -1.15, watching ? 0.4 : 1.15), wantPitch = clamp(Math.atan2(tg.y, Math.hypot(tg.x, tg.z)), -0.55, watching ? 0.26 : 0.6);
    // a spring: quick, and it settles without wobble
    const w0 = watching ? 6 : clockNow - flight.gone < 1400 ? 3.2 : idle ? 5 : 15;
    gaze.vy += (w0 * w0 * (wantYaw - gaze.yaw) - 2 * w0 * gaze.vy) * dt; gaze.yaw += gaze.vy * dt;
    gaze.vp += (w0 * w0 * (wantPitch - gaze.pitch) - 2 * w0 * gaze.vp) * dt; gaze.pitch += gaze.vp * dt;
    bot.head.rotation.set(-gaze.pitch * 0.85 * arrival.lift + 0.157 * (1 - arrival.lift), gaze.yaw * 0.8 * arrival.lift, 0.12 - gaze.yaw * 0.12, "YXZ");
    bot.torso.rotation.set(0.03 * Math.sin(t * 1.3), gaze.yaw * 0.16, 0);
    bot.torso.scale.y = 1 + 0.012 * Math.sin(t * 1.5);
    // the eyes get there first
    bot.eyes.position.x = clamp((wantYaw - gaze.yaw) * 0.07 + gaze.yaw * 0.016, -0.028, 0.028);
    bot.eyes.position.y = EYE_Y + clamp((wantPitch - gaze.pitch) * 0.055 + gaze.pitch * 0.012, -0.02, 0.02);
    gaze.blink -= dt;
    if (gaze.blink < 0) { gaze.blink = 2.2 + 4 * Math.random(); gaze.blinkT = 0.16; }
    gaze.blinkT = Math.max(0, gaze.blinkT - dt);
    const open = 1 - Math.sin(Math.PI * clamp(gaze.blinkT / 0.16, 0, 1)) * 0.9;
    bot.eyeL.scale.y = bot.eyeR.scale.y = open * (0.12 + 0.88 * arrival.eyes) * (1 - 0.9 * arrival.shut);
    bot.eyes.visible = arrival.eyes > 0;
    if (arrival.on) {      // (the palette has just set these: asleep its eyes are dark, and at night its lantern is not yet lit)
      bot.M.eye.color.multiplyScalar(arrival.eyes);
      const lit = mix(0.04, 1, Math.min(1, arrival.lamp)); bot.M.glass.color.setRGB(2.3 * lit, 1.3 * lit, 0.45 * lit); bot.M.flame.color.setRGB(7 * lit, 4.2 * lit, 1.5 * lit);
    }
    bot.antenna.rotation.z = -0.3 + 0.07 * Math.sin(t * 2.3) - clamp(gaze.vy * 0.05, -0.35, 0.35);
    for (const l of bot.legs) l.knee.rotation.x = 1.42 + 0.2 * Math.sin(t * 1.55 + (l.s > 0 ? 0 : 2.4));
    const k = pal.lamp;
    for (const a of bot.arms) {
      if (a.s < 0) {     // the arm on our left: on its knee by day, holding the lantern out at night
        a.sh.rotation.set(mix(-0.62, -0.5, k), 0, mix(-0.12, -0.95, k)); a.el.rotation.set(mix(-0.5, -1.25, k), 0, mix(0.1, 0.25, k));
      } else { a.sh.rotation.set(0.2, 0, 0.32); a.el.rotation.set(-0.42, 0, 0.0); }
    }
    R.updateMatrixWorld(true);
    bot.arms[0].hand.getWorldPosition(hand);
    bot.lantern.position.copy(hand); bot.lantern.position.y -= 0.03 * s;
    bot.lantern.rotation.set(0.07 * Math.sin(t * 1.7), 0, 0.09 * Math.sin(t * 1.3 + 1));
    lamp.position.copy(bot.lantern.position); lamp.position.y -= 0.17 * s; lamp.position.z += 0.06;
    lamp.intensity = 0.15 * k * arrival.lamp * (0.9 + 0.1 * Math.sin(t * 9) * Math.sin(t * 5.3));
    // its light on the painting
    tmp.copy(lamp.position).project(camera);
    plateU.uLamp.value.set((((tmp.x + 1) / 2) * W - rect.x) / rect.w, (((1 - tmp.y) / 2) * H - rect.y) / rect.h);
    plateU.uLampCol.value.set(1.0, 0.6, 0.22).multiplyScalar(0.46 * k * arrival.lamp * (0.92 + 0.08 * Math.sin(t * 9) * Math.sin(t * 5.3)));
  }

  function draw() {
    renderer.setRenderTarget(rtScene);
    renderer.render(scene, camera);
    pBright.u.tSrc.value = rtScene.texture; pBright.u.uTexel.value.set(1 / rtScene.width, 1 / rtScene.height); pBright.u.uThr.value = pal.thr;
    pBright.draw(rtB[0]);
    for (let i = 1; i < 5; i++) { pDown.u.tSrc.value = rtB[i - 1].texture; pDown.u.uTexel.value.set(1 / rtB[i - 1].width, 1 / rtB[i - 1].height); pDown.draw(rtB[i]); }
    let src = rtB[4];
    for (let i = 3; i >= 0; i--) { pUp.u.tSrc.value = src.texture; pUp.u.tAdd.value = rtB[i].texture; pUp.u.uTexel.value.set(1 / src.width, 1 / src.height); pUp.u.uMix.value = i === 0 ? 0.5 : 1; pUp.draw(rtU[i]); src = rtU[i]; }
    pFinal.u.tScene.value = rtScene.texture; pFinal.u.tBloom.value = rtU[0].texture;
    pFinal.draw(null);
  }

  let last = performance.now(), clock = frozen != null ? frozen : 0, raf = 0, live = false, slow = 0, frames = 0, idleUntil = 0, visible = true, even = 0, liveAt = 0, settledIn = false;
  function tick(now) {
    raf = 0;
    if (!ready || !visible) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (frozen == null) clock += dt;
    if (night !== nightTo && plates.day && plates.night) { night += clamp(nightTo - night, -dt / 1.7, dt / 1.7); uTurn.value.x = reachOf(); }
    else if (night !== nightTo && !(plates.day && plates.night)) idleUntil = now + 400;
    palette(night * night * (3 - 2 * night));
    uTime.value = clock;
    resize();
    // (once the canvas is fully in, the still plate under it and the browser's mask over it are dropped: the canvas
    // fades out at its own foot from here on, which costs nothing, where the mask cost a full-screen pass a frame.
    // Both change in this one frame, before it is drawn.)
    if (live && !settledIn && now - liveAt > 900) { settledIn = true; pFinal.u.uFoot.value = 1; host.classList.add("is-set"); }
    animate(clock, dt);
    draw();
    frames++;
    // (an arrival waits for a few even frames first: the very first ones are busy with setting up, and would stutter)
    even = dt < 0.024 ? even + 1 : 0;
    if (!live && frames > 2 && (arrival.mode === "none" || even >= 4 || frames > 26)) { live = true; liveAt = now; host.classList.add("is-live"); void canvas.offsetWidth; beginArrival(); }

    if (adapt && !fixedDpr && frames > 40) {
      if (dt > 0.024) slow++; else slow = Math.max(0, slow - 1);
      if (slow > 28 && resScale > 0.55) { slow = 0; resScale *= 0.8; }
    }
    if (frozen != null && now > idleUntil && night === nightTo) return;
    raf = requestAnimationFrame(tick);
  }
  function wake() { idleUntil = performance.now() + 500; if (!raf && ready && visible) { last = performance.now(); raf = requestAnimationFrame(tick); } }
  window.addEventListener("resize", wake);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); });
  if ("IntersectionObserver" in window) new IntersectionObserver((es) => { visible = es[0].isIntersecting; if (visible) wake(); }).observe(host);
  tallQuery.addEventListener("change", () => { ready = false; loadSet(currentSetName()).catch(fail); });
  const fail = (err) => { host.classList.add("is-off"); document.documentElement.classList.remove("scene-wait"); if (window.__arrive) window.__arrive.go(); console.error(err); };

  palette(night);
  loadSet(currentSetName()).catch(fail);
  if (qs.has("cdbg")) window.__canopy = { scene, camera, renderer, bot, rect, pal, plateU, birdU, flight, wake, leafGeo, ptr, get bird() { return bird; }, arrival, get info() { return { px: infoPx, w: rtInfo.width, h: rtInfo.height }; }, step(t) { clock = t; uTime.value = t; resize(); animate(t, 1 / 60); draw(); }, get frames() { return frames; }, get res() { return [rtScene.width, rtScene.height, dpr, resScale]; } };
}

const host = document.getElementById("scene");
if (host) {
  try { start(host); } catch (err) {
    host.classList.add("is-off"); document.documentElement.classList.remove("scene-wait"); if (window.__arrive) window.__arrive.go(); console.error(err);
  }
}

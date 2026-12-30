// 00_core.js — constants, math, seeded RNG, 3D helpers
var VERSION = '8.0.0';
var W = 400, H = 400, WW = 1200, WH = 800, scale = 1.4375;
var TAU = Math.PI * 2, PI = Math.PI;
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
function easeOut(t) { t = clamp(t, 0, 1); return 1 - (1 - t) * (1 - t) * (1 - t); }
function easeIn(t) { t = clamp(t, 0, 1); return t * t * t; }
function angleDiff(target, cur) { var d = (target - cur) % TAU; if (d > PI) d -= TAU; if (d < -PI) d += TAU; return d; }
function nowIe() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }

// xorshift32: deterministic under __dbg.setSeed, seeded RNG only (no host entropy calls).
var rngState = 0x9e3779b9, seedLocked = false;
function rnd() {
  var x = rngState;
  x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
  rngState = x >>> 0;
  return rngState / 4294967296;
}
function seedRng(s) {
  rngState = ((s >>> 0) || 0x9e3779b9) >>> 0;
  for (var i = 0; i < 6; i++) rnd();
}
function range(a, b) { return a + (b - a) * rnd(); }
function debugSeed(s) { seedLocked = true; seedRng(s); }

// ---- 3D vector helpers ----
function v3(x, y, z) { return { x: x, y: y, z: z || 0 }; }
function add3(a, b) { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
function sub3(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
function mul3(a, s) { return { x: a.x * s, y: a.y * s, z: a.z * s }; }
function dot3(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function cross3(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }
function len3(a) { return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z) || 1e-9; }
function norm3(a) { var l = len3(a) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; }
function lerp3(a, b, t) { return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) }; }
function dist3(a, b) { return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y) + (a.z - b.z) * (a.z - b.z)); }

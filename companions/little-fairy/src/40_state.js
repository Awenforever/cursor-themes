// 40_state.js — palette, pose channels, clips, state machine, self-play, 3D chains, FX simulation
var COLORS = ['#FFFFFF', '#FFE4F6', '#F0D9FF', '#CFEBFF', '#FFF1BE', '#FFC9E8', '#D8C2FF'];
var C = {
  hairHi: '#f4f8ff', hairL: '#cbd9f8', hairM: '#9fb2e8', hairD: '#7386d6', hairS: '#5b6cc2',
  skinHi: '#fff5ef', skinM: '#f9e1d5', skinD: '#ecc4b8',
  dressT: '#2e3290', dressM: '#4b49c2', dressB: '#7f6bea', dressH: '#d1b9ff',
  inner: '#e7dcff', innerD: '#b8a5f2',
  silver: '#e8f1ff', silverD: '#a9bce2', gem: '#7cc0ff',
  lash: '#25214f', brow: '#8b98c9', lip: '#c45f80', blush: '#ff9fb6',
  wingA: '#f2f9ff', wingB: '#c7e8ff', wingC: '#e6d3ff', vein: '#ffffff',
  gold: '#fff1be', pink: '#ffe4f6', blue: '#cfebff', ink: '#3c4089', inkSoft: '#6e79ba',
  moonHi: '#f5f8ff', moonMid: '#cfdcf5', moonLo: '#9eb2dc'
};
var RGBA_CACHE = {};
function rgba(hex, a) {
  a = Math.round(a * 1000) / 1000;
  var key = hex + '|' + a, hit = RGBA_CACHE[key];
  if (hit !== undefined) return hit;
  var s = hex.replace('#', '');
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  var out = 'rgba(' + parseInt(s.slice(0, 2), 16) + ',' + parseInt(s.slice(2, 4), 16) + ',' + parseInt(s.slice(4, 6), 16) + ',' + a + ')';
  RGBA_CACHE[key] = out;
  return out;
}

var P0 = {
  raiseWand: 0.16, raiseFree: 0.05, wingOpen: 0.90, wingSpeed: 2.0, tuck: 0, curl: 0, spread: 0.08,
  dangle: 0, stretch: 0, surprise: 0, happy: 0.2, sleepy: 0, mouthOpen: 0, yawn: 0, blush: 0.4,
  tilt: 0, leanX: 0, leanZ: 0, armSpread: 0
};
var P = {}, PT = {};
(function () { for (var k in P0) { P[k] = P0[k]; PT[k] = P0[k]; } })();

// Keyframed clips: keys carry partial channel sets; e = easing into that key.
// smooth = cubic, hit = fast attack (1-(1-u)^5), in = cubic-in, out = cubic-out, linear.
var CLIPS = {
  idle: { dur: 2.8, loop: true, keys: [
    { t: 0, p: { raiseWand: 0.16, raiseFree: 0.05, wingOpen: 0.90, wingSpeed: 2.0, spread: 0.08, happy: 0.22, blush: 0.40, tuck: 0, curl: 0, stretch: 0, sleepy: 0, leanX: 0, leanZ: 0, tilt: 0 } },
    { t: 1.4, e: 'smooth', p: { raiseWand: 0.22, raiseFree: 0.10, wingOpen: 0.96, wingSpeed: 2.25, spread: 0.11, happy: 0.30, blush: 0.44, tilt: 0.015, leanX: 0.04 } },
    { t: 2.8, e: 'smooth', p: { raiseWand: 0.16, raiseFree: 0.05, wingOpen: 0.90, wingSpeed: 2.0, spread: 0.08, happy: 0.22, blush: 0.40, tilt: 0, leanX: 0 } }
  ] },
  fly: { dur: 1.2, loop: true, keys: [
    { t: 0, p: { raiseWand: 0.12, raiseFree: 0.0, wingOpen: 1.0, wingSpeed: 4.2, spread: 0.18, happy: 0.36, leanZ: 0.05, curl: 0.05, tuck: 0, dangle: 0 } },
    { t: 0.6, e: 'smooth', p: { raiseWand: 0.10, raiseFree: 0.03, wingOpen: 1.04, wingSpeed: 5.2, spread: 0.24, happy: 0.42, leanZ: 0.1, leanX: 0.05 } },
    { t: 1.2, e: 'smooth', p: { raiseWand: 0.12, raiseFree: 0.0, wingOpen: 1.0, wingSpeed: 4.2, spread: 0.18, leanZ: 0.05, leanX: 0 } }
  ] },
  cast: { dur: 1.72, loop: false, keys: [
    { t: 0, p: { raiseWand: 0.22, raiseFree: 0.08, wingOpen: 0.9, wingSpeed: 2.4, spread: 0.1, happy: 0.25, mouthOpen: 0.05, leanZ: 0, tilt: -0.04, surprise: 0 } },
    { t: 0.24, e: 'out', p: { raiseWand: 0.42, raiseFree: 0.25, wingOpen: 0.82, wingSpeed: 3.4, spread: 0.12, happy: 0.2, mouthOpen: 0.1, leanZ: -0.08, tilt: -0.1, surprise: 0.1 } },
    { t: 0.36, e: 'hit', p: { raiseWand: 1.0, raiseFree: 0.35, wingOpen: 1.0, wingSpeed: 6.4, spread: 0.26, happy: 0.45, mouthOpen: 0.25, leanZ: 0.1, tilt: 0.06, surprise: 0.15 } },
    { t: 0.62, e: 'smooth', p: { raiseWand: 0.94, raiseFree: 0.36, wingOpen: 1.0, wingSpeed: 5.6, spread: 0.24, happy: 0.55, mouthOpen: 0.3, leanZ: 0.06, tilt: 0.04 } },
    { t: 0.95, e: 'out', p: { raiseWand: 0.9, raiseFree: 0.42, wingOpen: 1.02, wingSpeed: 5.0, spread: 0.3, happy: 0.82, mouthOpen: 0.62, blush: 0.55, leanZ: 0.02, tilt: 0.02 } },
    { t: 1.4, e: 'smooth', p: { raiseWand: 0.55, raiseFree: 0.22, wingOpen: 0.94, wingSpeed: 3.8, spread: 0.18, happy: 0.55, mouthOpen: 0.2, blush: 0.48, tilt: 0 } },
    { t: 1.72, e: 'smooth', p: { raiseWand: 0.2, raiseFree: 0.07, wingOpen: 0.9, wingSpeed: 2.2, spread: 0.09, happy: 0.26, mouthOpen: 0.03, blush: 0.42, leanZ: 0, tilt: 0 } }
  ] },
  twinkle: { dur: 1.1, loop: false, keys: [
    { t: 0, p: { raiseWand: 0.35, raiseFree: 0.3, wingOpen: 0.9, wingSpeed: 3.0, spread: 0.15, happy: 0.4, mouthOpen: 0.1, surprise: 0 } },
    { t: 0.18, e: 'hit', p: { raiseWand: 0.98, raiseFree: 0.95, wingOpen: 1.05, wingSpeed: 7.0, spread: 0.46, happy: 0.9, mouthOpen: 0.55, blush: 0.55, surprise: 0.1, tilt: 0.05 } },
    { t: 0.55, e: 'out', p: { raiseWand: 1.0, raiseFree: 0.92, wingOpen: 1.04, wingSpeed: 6.4, spread: 0.42, happy: 0.88, mouthOpen: 0.45, blush: 0.55 } },
    { t: 1.1, e: 'smooth', p: { raiseWand: 0.25, raiseFree: 0.12, wingOpen: 0.92, wingSpeed: 2.6, spread: 0.1, happy: 0.35, mouthOpen: 0.05, blush: 0.44, tilt: 0 } }
  ] },
  twirl: { dur: 0.8, loop: true, keys: [
    { t: 0, p: { raiseWand: 0.55, raiseFree: 0.72, wingOpen: 1.0, wingSpeed: 8.0, spread: 0.62, happy: 0.6, mouthOpen: 0.32, blush: 0.5, tuck: 0, dangle: 0, curl: 0 } },
    { t: 0.4, e: 'smooth', p: { raiseWand: 0.62, raiseFree: 0.82, wingOpen: 1.06, wingSpeed: 8.6, spread: 0.78, happy: 0.68, mouthOpen: 0.38, blush: 0.52 } },
    { t: 0.8, e: 'smooth', p: { raiseWand: 0.55, raiseFree: 0.72, wingOpen: 1.0, wingSpeed: 8.0, spread: 0.62, happy: 0.6, mouthOpen: 0.32, blush: 0.5 } }
  ] },
  dizzy: { dur: 1.35, loop: false, keys: [
    { t: 0, p: { raiseWand: 0.28, raiseFree: 0.45, wingOpen: 0.62, wingSpeed: 4.2, spread: 0.45, happy: 0.2, sleepy: 0.42, surprise: 0.25, mouthOpen: 0.45, tilt: 0.12, dangle: 0.35, tuck: 0, curl: 0 } },
    { t: 0.45, e: 'smooth', p: { raiseWand: 0.22, raiseFree: 0.35, wingOpen: 0.56, wingSpeed: 3.8, spread: 0.38, happy: 0.18, sleepy: 0.5, surprise: 0.3, mouthOpen: 0.5, tilt: -0.14, dangle: 0.42 } },
    { t: 0.9, e: 'smooth', p: { raiseWand: 0.28, raiseFree: 0.42, wingOpen: 0.6, wingSpeed: 4.0, spread: 0.42, happy: 0.2, sleepy: 0.46, surprise: 0.25, mouthOpen: 0.42, tilt: 0.1, dangle: 0.36 } },
    { t: 1.35, e: 'smooth', p: { raiseWand: 0.16, raiseFree: 0.08, wingOpen: 0.86, wingSpeed: 2.3, spread: 0.1, happy: 0.22, sleepy: 0.08, surprise: 0.02, mouthOpen: 0.05, tilt: 0, dangle: 0 } }
  ] },
  grabbed: { dur: 1.0, loop: true, keys: [
    { t: 0, p: { raiseWand: 0.42, raiseFree: 0.6, wingOpen: 0.56, wingSpeed: 9.0, spread: 0.3, happy: 0.1, dangle: 1.0, surprise: 1.0, mouthOpen: 0.75, blush: 0.55, tuck: 0, curl: 0 } },
    { t: 0.5, e: 'smooth', p: { raiseWand: 0.36, raiseFree: 0.54, wingOpen: 0.62, wingSpeed: 9.6, dangle: 0.92, surprise: 0.9, mouthOpen: 0.68, blush: 0.58 } },
    { t: 1.0, e: 'smooth', p: { raiseWand: 0.42, raiseFree: 0.6, wingOpen: 0.56, wingSpeed: 9.0, dangle: 1.0, surprise: 1.0, mouthOpen: 0.75, blush: 0.55 } }
  ] },
  tossed: { dur: 1.0, loop: false, keys: [
    { t: 0, p: { raiseWand: 0.5, raiseFree: 0.65, wingOpen: 0.75, wingSpeed: 8.5, spread: 0.4, happy: 0.15, dangle: 0.85, surprise: 0.8, mouthOpen: 0.55, blush: 0.5, tuck: 0, curl: 0, sleepy: 0 } },
    { t: 0.35, e: 'hit', p: { raiseWand: 0.4, raiseFree: 0.55, wingOpen: 1.0, wingSpeed: 7.2, spread: 0.35, happy: 0.2, dangle: 0.45, surprise: 0.45, mouthOpen: 0.35, blush: 0.46 } },
    { t: 0.7, e: 'smooth', p: { raiseWand: 0.28, raiseFree: 0.25, wingOpen: 0.96, wingSpeed: 5.0, spread: 0.22, happy: 0.3, dangle: 0.15, surprise: 0.15, mouthOpen: 0.15, blush: 0.42 } },
    { t: 1.0, e: 'smooth', p: { raiseWand: 0.16, raiseFree: 0.06, wingOpen: 0.9, wingSpeed: 2.6, spread: 0.1, happy: 0.26, dangle: 0, surprise: 0, mouthOpen: 0.04, blush: 0.4 } }
  ] },
  rest: { dur: 1.25, loop: false, keys: [
    { t: 0, p: { tuck: 0.35, curl: 0.4, wingOpen: 0.62, wingSpeed: 1.6, sleepy: 0.45, raiseWand: 0.14, raiseFree: 0.16, happy: 0.15, spread: 0.04, stretch: 0, dangle: 0, yawn: 0, mouthOpen: 0.05 } },
    { t: 0.55, e: 'out', p: { tuck: 0.82, curl: 0.88, wingOpen: 0.34, wingSpeed: 1.0, sleepy: 0.82, raiseWand: 0.12, raiseFree: 0.22, happy: 0.1, spread: 0, tilt: 0.08, yawn: 0.2, mouthOpen: 0.2 } },
    { t: 1.25, e: 'smooth', p: { tuck: 1.0, curl: 1.0, wingOpen: 0.2, wingSpeed: 0.68, sleepy: 1.0, raiseWand: 0.1, raiseFree: 0.22, happy: 0.05, spread: 0, tilt: 0.1, yawn: 0, mouthOpen: 0.02 } }
  ] },
  sleep: { dur: 3.2, loop: true, keys: [
    { t: 0, p: { tuck: 1.0, curl: 1.0, wingOpen: 0.18, wingSpeed: 0.62, sleepy: 1.0, happy: 0.05, raiseWand: 0.1, raiseFree: 0.22, spread: 0, tilt: 0.1 } },
    { t: 1.6, e: 'smooth', p: { tuck: 1.02, curl: 1.04, wingOpen: 0.22, wingSpeed: 0.7, sleepy: 1.0, happy: 0.06, happy2: 0, tilt: 0.12 } },
    { t: 3.2, e: 'smooth', p: { tuck: 1.0, curl: 1.0, wingOpen: 0.18, wingSpeed: 0.62, sleepy: 1.0, happy: 0.05, tilt: 0.1 } }
  ] },
  wake: { dur: 1.15, loop: false, keys: [
    { t: 0, p: { tuck: 0.8, curl: 0.85, wingOpen: 0.28, wingSpeed: 1.0, sleepy: 0.9, stretch: 0, raiseWand: 0.12, raiseFree: 0.2, yawn: 0.25, mouthOpen: 0.25, happy: 0.1, spread: 0 } },
    { t: 0.2, e: 'hit', p: { tuck: 0.1, curl: 0.1, wingOpen: 1.08, wingSpeed: 5.0, sleepy: 0.55, stretch: 1.0, raiseWand: 0.85, raiseFree: 0.9, yawn: 1.0, mouthOpen: 0.9, happy: 0.3, spread: 0.16 } },
    { t: 0.66, e: 'out', p: { tuck: 0.02, curl: 0.02, wingOpen: 1.05, wingSpeed: 4.6, sleepy: 0.14, stretch: 0.45, raiseWand: 0.78, raiseFree: 0.86, yawn: 0.18, mouthOpen: 0.22, happy: 0.5, spread: 0.12, blush: 0.46 } },
    { t: 1.15, e: 'smooth', p: { tuck: 0, curl: 0, wingOpen: 0.92, wingSpeed: 2.4, sleepy: 0.03, stretch: 0, raiseWand: 0.18, raiseFree: 0.08, yawn: 0, mouthOpen: 0.03, happy: 0.3, spread: 0.09, tilt: 0 } }
  ] }
};

function evalClipInto(clip, t, out) {
  var keys = clip.keys, tl = clip.loop ? (t % clip.dur) : Math.min(t, clip.dur), ch;
  for (ch in P0) out[ch] = P0[ch];
  for (ch in P0) {
    var prev = P0[ch], prevT = 0, nextT = -1, v1 = prev, e = 'smooth', foundPrev = false;
    for (var i = 0; i < keys.length; i++) {
      var kk = keys[i], vv = kk.p ? kk.p[ch] : undefined;
      if (vv === undefined) continue;
      if (kk.t <= tl) { prev = vv; prevT = kk.t; foundPrev = true; }
      else { v1 = vv; nextT = kk.t; e = kk.e || 'smooth'; break; }
    }
    if (!foundPrev && nextT < 0) { out[ch] = P0[ch]; continue; }
    if (nextT < 0 || nextT === prevT) { out[ch] = prev; continue; }
    var u = clamp((tl - prevT) / (nextT - prevT), 0, 1), u2;
    if (e === 'linear') u2 = u;
    else if (e === 'hit') { var q = 1 - u; u2 = 1 - q * q * q * q * q; }
    else if (e === 'in') u2 = u * u * u;
    else if (e === 'out') u2 = 1 - (1 - u) * (1 - u) * (1 - u);
    else u2 = smooth(u);
    out[ch] = lerp(prev, v1, u2);
  }
}

// ---------------- runtime state ----------------
var x = 600, y = 400, vx = 0, vy = 0;
var pointerX = 600, pointerY = 400, hasPtr = false, ptrVX = 0, ptrVY = 0;
var lastSimPX = 600, lastSimPY = 400, lastPtrMove = 0, ptrSpeed = 0;
var ptrHist = [];
var time = 0, stateName = 'idle', stateT = 0, lastActivity = 0, orbitT = 0;
var previewMode = false, trailMode = 'normal';
var grabbed = false, grabPrevX = 0, grabPrevY = 0, dragVX = 0, dragVY = 0, grabWobble = 0;
var spinVel = 0, twirlCount = 0, twirlTimes = [], twinkleT = 0, castCount = 0, lastCastTime = -99;
var yaw = 0, headYaw = 0, headPitch = 0, headTilt = 0, roll = 0, bobPx = 0, wingPhase = 0;
var cast = null;
var play = null, playNext = 1.8, playUntil = 0, playCooldownUntil = 0, playLast = '', playHist = [];
var SCENE_DUR = { stretch: 0.75, twirl: 0.65, mote: 0.9, minicast: 0.8, groom: 0.7, bounce: 0.5, peek: 0.6, doze: 0.9 };
var SCENE_NAMES = ['stretch', 'twirl', 'mote', 'minicast', 'groom', 'bounce', 'peek', 'doze'];
var trail = [], sparks = [], zs = [], rings = [];
var trailAcc = 0, zAcc = 0;
var evLog = [];
var FA = {
  blinkNext: 1.8, blinkStart: -9, blink2Start: -9, blinkDur: 0.12, blinkK: 0,
  earTwL: 0, earTwR: 0, earNext: 3.2,
  idleNext: 1.7, idleStart: -9, idleKind: 0, idleA: 0, idleGlint: 0,
  gazeX: 0, gazeY: 0, gazeSX: 0, gazeSY: 0, gazeNext: 1.4,
  squash: 1, squashV: 0, ahoge: 0, ahogeV: 0,
  react: '', reactT: 9, reactW: 0, reactCd: 0,
  lookX: 0, lookY: 0, prevState: 'idle', clipName: 'idle'
};
var timeAcc = 0, simSteps = 0, frameCount = 0;
var RIG = null, WANCH = { x: 0, y: 0 };
var winOx = 0, winOy = 0, winInit = false;
var lastOrder = [];
var rootBaseX = 600, rootBaseY = 400;
var rootSq = 1, cosY = 1, sinY = 0, cosP = 1, sinP = 0, cosR = 1, sinR = 0;
var camE = 0.18, camCE = Math.cos(camE), camSE = Math.sin(camE), FOCAL = 260;
var resetStats = null;

function logEv(e) { evLog.push(e); if (evLog.length > 60) evLog.shift(); }
function setState(s) {
  if (stateName === s) return;
  stateName = s; stateT = 0;
  if (s === 'grabbed') { FA.squashV += 0.9; }
  else if (s === 'tossed') { FA.squashV += 0.7; }
  else if (s === 'wake') { FA.squashV += 1.1; }
  else if (s === 'rest' || s === 'sleep') { FA.squashV -= 0.45; }
  else if (s === 'twirl') { FA.squashV += 0.5; }
  else if (s === 'fly') { FA.squashV += 0.3; }
}
function clipForState() { return CLIPS[stateName] || CLIPS.idle; }
function trailLimit() { return trailMode === 'short' ? 14 : trailMode === 'long' ? 44 : 26; }
function trailRateMul() { return trailMode === 'short' ? 0.62 : trailMode === 'long' ? 1.38 : 1.0; }

// ---------------- particles / gestures (seeded) ----------------
function spawnRing(px, py, r0, r1, col, life, lw) {
  rings.push({ x: px, y: py, r0: r0, r1: r1, age: 0, life: life || 0.5, col: col || C.gold, lw: lw || 1.4 });
  if (rings.length > 34) rings.shift();
}
function spawnSpark(px, py, opt) {
  var a = rnd() * TAU, sp = opt.sp || 0;
  sparks.push({
    x: px + (rnd() - 0.5) * 2, y: py + (rnd() - 0.5) * 2,
    vx: (opt.vx != null ? opt.vx : Math.cos(a) * sp), vy: (opt.vy != null ? opt.vy : Math.sin(a) * sp),
    age: 0, life: opt.life || (0.45 + rnd() * 0.5), r: opt.r || (1.0 + rnd() * 1.6),
    col: opt.col || COLORS[(rnd() * COLORS.length) | 0], kind: opt.kind != null ? opt.kind : (rnd() < 0.45 ? 1 : 0),
    rot: rnd() * TAU, vr: (rnd() - 0.5) * 7, grav: opt.grav == null ? 24 : opt.grav, drag: opt.drag == null ? 2.2 : opt.drag,
    sparkR: opt.sparkR || 2.2
  });
  if (sparks.length > 360) sparks.shift();
}
function spawnBurst(px, py, count, power, col) {
  var s = scale / 1.4375;
  for (var i = 0; i < count; i++) {
    var a = rnd() * TAU, sp = (35 + rnd() * 190) * power * s;
    spawnSpark(px, py, { vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 16 * s, col: col || COLORS[(rnd() * COLORS.length) | 0], r: (1.0 + rnd() * 1.8) * s, kind: rnd() < 0.5 ? 1 : 0, sparkR: 2.0 + rnd() * 1.3 });
  }
}
function spawnStarRing(px, py, count, radius, power, col) {
  var s = scale / 1.4375, spin = rnd() * TAU;
  for (var i = 0; i < count; i++) {
    var a = spin + i / count * TAU + (rnd() - 0.5) * 0.14, sp = radius * (0.75 + rnd() * 0.45) * power * s;
    spawnSpark(px, py, { vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, col: col || (i % 3 === 0 ? C.gold : (i % 3 === 1 ? C.blue : C.pink)), r: (1.2 + rnd() * 1.2) * s, kind: 1, life: 0.55 + rnd() * 0.45, grav: 8, drag: 2.6, sparkR: 2.6 + rnd() * 1.2 });
  }
  spawnRing(px, py, 6 * s, radius * 1.25 * power * s, col || C.pink, 0.55, 1.6);
}
function spawnTrailAt(px, py, mx, my, kindOverride) {
  var s = scale / 1.4375, kind = kindOverride != null ? kindOverride : (rnd() < 0.32 ? 1 : 0);
  trail.push({ x: px + (rnd() - 0.5) * 6 * s, y: py + (rnd() - 0.5) * 6 * s, vx: (mx || 0) * 0.45 + (rnd() - 0.5) * 14 * s, vy: (my || 0) * 0.45 - (6 + rnd() * 11) * s, age: 0, life: 0.55 + rnd() * 0.8, r: (0.85 + rnd() * 1.75) * s, kind: kind, col: COLORS[(rnd() * COLORS.length) | 0], rot: rnd() * TAU, vr: (rnd() - 0.5) * 3.2 });
  var lim = trailLimit();
  if (trail.length > lim) trail.splice(0, trail.length - lim);
}
function startCast(px, py) {
  var s = scale / 1.4375, combo = (time - lastCastTime < 0.95);
  lastCastTime = time;
  cast = { t: 0, dur: 1.72, x0: px, y0: py, x1: x, y1: y - 10 * s, nx: 0, ny: 1, dl: 1, c1x: px, c1y: py, c2x: px, c2y: py, burst: false, combo: combo, side: rnd() < 0.5 ? -1 : 1 };
  castCount++;
  setState('cast'); lastActivity = 0; play = null; playUntil = 0;
  logEv(combo ? 'cast-combo' : 'cast');
  spawnBurst(px, py, combo ? 16 : 10, combo ? 1.15 : 0.85, C.gold);
  spawnRing(px, py, 8 * s, (combo ? 62 : 48) * s, C.gold, 0.6, 1.7);
}
function startTwinkle() {
  var s = scale / 1.4375, wp = WANCH.wandStar || { x: x, y: y - 12 * s };
  twinkleT = 0; setState('twinkle'); lastActivity = 0; play = null; playUntil = 0;
  logEv('twinkle');
  spawnStarRing(wp.x, wp.y, 13, 42, 1.0, C.gold);
  spawnRing(wp.x, wp.y, 5 * s, 58 * s, C.pink, 0.7, 1.5);
  spawnRing(x, y - 4 * s, 18 * s, 74 * s, C.blue, 0.8, 1.3);
  spawnBurst(wp.x, wp.y, 14, 0.8, C.pink);
}
function startDizzy() {
  var s = scale / 1.4375;
  setState('dizzy'); spinVel = 0; twirlCount = 0; twirlTimes = []; lastActivity = 0; play = null;
  logEv('dizzy');
  spawnRing(x, y - 34 * s, 10 * s, 48 * s, '#D8C2FF', 0.6, 1.4);
  spawnBurst(x, y - 32 * s, 10, 0.6, '#D8C2FF');
}
function startWake() {
  if (stateName !== 'sleep' && stateName !== 'rest') return;
  var s = scale / 1.4375;
  setState('wake'); lastActivity = 0; zs.length = 0;
  logEv('wake');
  spawnBurst(x, y - 20 * s, 12, 0.65, C.blue);
  spawnRing(x, y - 20 * s, 12 * s, 50 * s, C.pink, 0.6, 1.3);
}
function wakeForInput() { if (stateName === 'sleep' || stateName === 'rest') startWake(); lastActivity = 0; }

// ---------------- self-play (near cursor) ----------------
function envPlay(t, dur) {
  var a = smooth(t / (dur * 0.3)), b = smooth((dur - t) / (dur * 0.28));
  return clamp(Math.min(a, b), 0, 1);
}
function startPlayScene() {
  var opts = [];
  for (var i = 0; i < SCENE_NAMES.length; i++) {
    var n = SCENE_NAMES[i];
    if (n === playLast || playHist.indexOf(n) >= 0) continue;
    if (n === 'doze' && (time - lastPtrMove < 8.0 || rnd() > 0.4)) continue;
    opts.push(n);
  }
  if (!opts.length) opts = ['stretch', 'peek', 'mote'];
  var name = opts[(rnd() * opts.length) | 0], s1 = scale / 1.4375;
  var ang = rnd() * TAU, rad = (26 + rnd() * 52) * s1;
  var mx = 72 * scale, mtop = 74 * scale, mbot = 70 * scale;
  var tx = clamp(pointerX + Math.cos(ang) * rad, mx, Math.max(mx, WW - mx));
  var ty = clamp(pointerY + Math.sin(ang) * rad * 0.72 - 6 * s1, mtop, Math.max(mtop, WH - mbot));
  var ddx = tx - pointerX, ddy = ty - pointerY, dl = Math.hypot(ddx, ddy), lim = 90 * s1;
  if (dl > lim) { tx = pointerX + ddx / dl * lim; ty = pointerY + ddy / dl * lim; }
  play = { name: name, t: 0, dur: SCENE_DUR[name], tx: tx, ty: ty, fx: false, side: rnd() < 0.5 ? -1 : 1 };
  playLast = name;
  playHist.push(name); if (playHist.length > 3) playHist.shift();
  logEv('play:' + name);
  if (name === 'twirl') { spinVel += (rnd() < 0.5 ? -1 : 1) * 5.4; }
  else if (name === 'bounce') { FA.squashV += 1.15; }
  else if (name === 'minicast') { FA.earTwL = 1; }
}
function applyPlayPose(PTx, w, pl) {
  if (w <= 0) return;
  switch (pl.name) {
    case 'stretch': PTx.stretch = Math.max(PTx.stretch, w); PTx.wingOpen = Math.max(PTx.wingOpen, 0.72 + 0.34 * w); PTx.raiseWand = Math.max(PTx.raiseWand, 0.16 + 0.12 * w); PTx.happy += 0.18 * w; PTx.yawn += 0.25 * w; break;
    case 'twirl': PTx.spread += 0.5 * w; PTx.happy += 0.3 * w; PTx.wingSpeed += 3.0 * w; PTx.raiseFree += 0.5 * w; break;
    case 'mote': PTx.raiseFree += 0.35 * w; PTx.leanX += 0.25 * pl.side * w; PTx.happy += 0.3 * w; PTx.armSpread += 0.2 * w; break;
    case 'minicast': PTx.raiseWand += 0.75 * w; PTx.happy += 0.4 * w; PTx.blush += 0.15 * w; PTx.spread += 0.18 * w; PTx.wingSpeed += 2.2 * w; break;
    case 'groom': PTx.raiseFree += 0.78 * w; PTx.tuck += 0.12 * w; PTx.tilt += 0.08 * w; PTx.happy += 0.2 * w; break;
    case 'bounce': PTx.happy += 0.42 * w; PTx.wingOpen += 0.12 * w; PTx.stretch += 0.3 * w; PTx.raiseFree += 0.15 * w; break;
    case 'peek': PTx.happy += 0.32 * w; PTx.blush += 0.18 * w; PTx.tilt += 0.06 * pl.side * w; break;
    case 'doze': PTx.sleepy = Math.max(PTx.sleepy, 0.55 + 0.4 * w); PTx.tuck = Math.max(PTx.tuck, 0.55 * w); PTx.wingOpen *= (1 - 0.45 * w); PTx.wingSpeed = Math.max(0.8, PTx.wingSpeed - 1.2 * w); PTx.yawn += 0.35 * w; break;
  }
}
function updatePlay(dt, s1) {
  if (play) {
    play.t += dt;
    var u = clamp(play.t / play.dur, 0, 1), w = envPlay(play.t, play.dur);
    if (!play.fx) {
      if (play.name === 'minicast' && play.t >= play.dur * 0.48) {
        play.fx = true;
        var wp = WANCH.wandStar || { x: x, y: y };
        spawnBurst(wp.x, wp.y, 7, 0.55, C.gold); spawnStarRing(wp.x, wp.y, 5, 22, 0.6, C.pink);
      } else if (play.name === 'mote' && play.t >= play.dur * 0.78) {
        play.fx = true;
        var hx = (WANCH.head ? WANCH.head.x : x) + 12 * play.side * scale, hy = (WANCH.head ? WANCH.head.y : y);
        spawnSpark(hx, hy, { vx: 8 * play.side * s1, vy: -18 * s1, kind: 1, r: 2.2 * s1, life: 0.7, col: C.gold });
        spawnBurst(hx, hy, 5, 0.35, C.blue);
      }
    }
    if (play.t >= play.dur) {
      var ended = play.name;
      if (ended === 'doze' && stateName === 'idle') { setState('rest'); }
      play = null;
      playNext = time + (0.12 + rnd() * 0.14);
    }
  }
  // budget: only while genuinely idle near cursor
  if (stateName === 'idle' && hasPtr && time - lastPtrMove > 1.0 && time >= playCooldownUntil) {
    if (playUntil === 0) { playUntil = time + 4.6; playNext = time + 0.05; }
    if (!play && time < playUntil && time >= playNext) startPlayScene();
  }
  if ((stateName === 'sleep' || stateName === 'rest' || stateName === 'fly' || stateName === 'cast' || stateName === 'twirl' || stateName === 'grabbed' || stateName === 'tossed' || stateName === 'wake' || stateName === 'twinkle' || stateName === 'dizzy') && play) {
    play = null;
  }
}

// ---------------- 3D Verlet chains (root-local units) ----------------
function makeChain3(n, widths, collide) {
  return { n: n, widths: widths, collide: collide, pts: new Float32Array(n * 3), prev: new Float32Array(n * 3), init: false, phase: rnd() * TAU };
}
var chains = {
  backHair: [makeChain3(6, [6.2, 8.2, 8.2, 6.4, 4.0, 1.0], true), makeChain3(6, [6.8, 8.8, 8.8, 6.8, 4.2, 1.0], true), makeChain3(6, [6.8, 8.8, 8.8, 6.8, 4.2, 1.0], true), makeChain3(6, [6.0, 8.0, 8.0, 6.2, 3.8, 1.0], true)],
  sideL: makeChain3(5, [2.8, 2.5, 1.9, 1.25, 0.45], true),
  sideR: makeChain3(5, [2.8, 2.5, 1.9, 1.25, 0.45], true),
  trainL: makeChain3(6, [2.8, 2.7, 2.4, 2.0, 1.4, 0.5], true),
  trainR: makeChain3(6, [2.8, 2.7, 2.4, 2.0, 1.4, 0.5], true),
  wand1: makeChain3(4, [1.7, 1.4, 1.05, 0.4], false),
  wand2: makeChain3(4, [1.6, 1.3, 1.0, 0.4], false)
};
var CHAIN_SEG = { back: 5.4, side: 4.5, train: 5.0, wand: 3.0 };
function resetChain3(ch, a, seg) {
  for (var i = 0; i < ch.n; i++) {
    var j = i * 3, d = i * seg;
    ch.pts[j] = a.x + d * 0.04; ch.pts[j + 1] = a.y - d; ch.pts[j + 2] = a.z - d * 0.16;
    ch.prev[j] = ch.pts[j]; ch.prev[j + 1] = ch.pts[j + 1]; ch.prev[j + 2] = ch.pts[j + 2];
  }
  ch.init = true;
}
function stepChain3(ch, a, seg, grav, windAmp, wx, wy, wz, dt, kDamp) {
  if (!ch.init) resetChain3(ch, a, seg);
  var pts = ch.pts, prev = ch.prev, n = ch.n, i, j;
  if (Math.abs(pts[0] - a.x) + Math.abs(pts[1] - a.y) + Math.abs(pts[2] - a.z) > 90) resetChain3(ch, a, seg);
  var damp = Math.exp(-kDamp * dt), dt2 = dt * dt;
  pts[0] = a.x; pts[1] = a.y; pts[2] = a.z; prev[0] = a.x; prev[1] = a.y; prev[2] = a.z;
  for (i = 1; i < n; i++) {
    j = i * 3;
    var px = pts[j], py = pts[j + 1], pz = pts[j + 2];
    var vx0 = (px - prev[j]) * damp, vy0 = (py - prev[j + 1]) * damp, vz0 = (pz - prev[j + 2]) * damp;
    prev[j] = px; prev[j + 1] = py; prev[j + 2] = pz;
    var w = Math.sin(time * 1.9 + i * 0.62 + ch.phase) * windAmp;
    var w2 = Math.cos(time * 1.4 + i * 0.5 + ch.phase) * windAmp * 0.4;
    pts[j] = px + vx0 + (wx + w) * dt2;
    pts[j + 1] = py + vy0 + (grav + wy + w2) * dt2;
    pts[j + 2] = pz + vz0 + wz * dt2;
  }
  var hc = RIG ? RIG.headC : { x: 0, y: 42, z: 0 };
  for (var it = 0; it < 3; it++) {
    for (i = 1; i < n; i++) {
      j = i * 3;
      var ax = pts[j - 3], ay = pts[j - 2], az = pts[j - 1];
      var dx = pts[j] - ax, dy = pts[j + 1] - ay, dz = pts[j + 2] - az;
      var d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-5;
      var diff = (d - seg) / d;
      if (i === 1) { pts[j] -= dx * diff; pts[j + 1] -= dy * diff; pts[j + 2] -= dz * diff; }
      else {
        pts[j - 3] += dx * diff * 0.3; pts[j - 2] += dy * diff * 0.3; pts[j - 1] += dz * diff * 0.3;
        pts[j] -= dx * diff * 0.7; pts[j + 1] -= dy * diff * 0.7; pts[j + 2] -= dz * diff * 0.7;
      }
    }
    pts[0] = a.x; pts[1] = a.y; pts[2] = a.z;
    if (ch.collide) {
      for (i = 1; i < n; i++) {
        j = i * 3;
        var hx = pts[j] - hc.x, hy = pts[j + 1] - hc.y, hz = pts[j + 2] - hc.z;
        var hd = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1e-5;
        if (hd < 13.4) { var push = (13.4 - hd) / hd; pts[j] += hx * push; pts[j + 1] += hy * push; pts[j + 2] += hz * push; }
      }
    }
  }
}
function updateChains(dt, s1) {
  if (!RIG || !RIG.chainAnchors) return;
  var A = RIG.chainAnchors, wind = 60 * s1, wake = 1;
  if (stateName === 'sleep' || stateName === 'rest') { wind *= 0.35; wake = 0.55; }
  var wx = -vx / scale * 0.55 * wake, wy = -vy / scale * 0.55 * wake, wz = 0;
  for (var i = 0; i < chains.backHair.length; i++) stepChain3(chains.backHair[i], A.backHair[i], CHAIN_SEG.back, 170 * 0.75 * wake, wind * 0.75, wx, wy, wz, dt, 6.2);
  stepChain3(chains.sideL, A.sideL, CHAIN_SEG.side, 150 * 0.7 * wake, wind * 0.55, wx, wy, wz, dt, 6.8);
  stepChain3(chains.sideR, A.sideR, CHAIN_SEG.side, 150 * 0.7 * wake, wind * 0.55, wx, wy, wz, dt, 6.8);
  stepChain3(chains.trainL, A.trainL, CHAIN_SEG.train, 82 * 0.42 * wake, wind * 0.9, wx, wy, wz, dt, 5.2);
  stepChain3(chains.trainR, A.trainR, CHAIN_SEG.train, 82 * 0.42 * wake, wind * 0.9, wx, wy, wz, dt, 5.2);
  stepChain3(chains.wand1, A.wand1, CHAIN_SEG.wand, 130 * 0.5 * wake, wind * 0.8, wx, wy, wz, dt, 6.2);
  stepChain3(chains.wand2, A.wand2, CHAIN_SEG.wand, 130 * 0.5 * wake, wind * 0.8, wx, wy, wz, dt, 6.2);
}

// ---------------- fixed-step simulation ----------------
function stepSim(dt) {
  time += dt; stateT += dt; simSteps++;
  if (stateName === 'twinkle') twinkleT += dt;
  wingPhase += dt * P.wingSpeed * TAU;
  var s1 = scale / 1.4375;

  // pointer velocity from simulation positions (dt-correct EMA)
  if (hasPtr) {
    var rvx = (pointerX - lastSimPX) / dt, rvy = (pointerY - lastSimPY) / dt;
    var ka = 1 - Math.exp(-16 * dt);
    ptrVX = lerp(ptrVX, rvx, ka); ptrVY = lerp(ptrVY, rvy, ka);
    lastSimPX = pointerX; lastSimPY = pointerY;
    ptrSpeed = Math.hypot(ptrVX, ptrVY);
  } else { var kd = Math.exp(-4 * dt); ptrVX *= kd; ptrVY *= kd; ptrSpeed = Math.hypot(ptrVX, ptrVY); }
  lastActivity += dt; FA.reactCd = Math.max(0, FA.reactCd - dt);

  // spin from scroll / self-play
  if (Math.abs(spinVel) > 0.02) {
    yaw += spinVel * dt;
    spinVel *= Math.exp(-1.5 * dt);
    if (Math.abs(spinVel) < 0.35) spinVel = 0;
  }

  // micro timers (time-driven)
  if (time > FA.blinkNext) {
    FA.blinkStart = time; FA.blinkDur = (P.sleepy > 0.65 && rnd() < 0.45) ? 0.5 : 0.125;
    FA.blinkNext = time + 2.2 + rnd() * 3.2;
    if (FA.blinkDur < 0.2 && rnd() < 0.3) FA.blink2Start = time + 0.24;
  }
  var bk = 0, bage = time - FA.blinkStart;
  if (bage >= 0 && bage < FA.blinkDur) bk = Math.pow(Math.max(0, Math.sin(PI * bage / FA.blinkDur)), 0.7);
  var b2 = time - FA.blink2Start;
  if (b2 >= 0 && b2 < 0.12) bk = Math.max(bk, Math.sin(PI * b2 / 0.12));
  FA.blinkK = bk;
  if (time > FA.earNext) { FA.earNext = time + 2.4 + rnd() * 3.6; if (rnd() < 0.5) FA.earTwL = 1; else FA.earTwR = 1; }
  FA.earTwL *= Math.exp(-6.5 * dt); FA.earTwR *= Math.exp(-6.5 * dt);
  if (stateName === 'idle' && !play && time > FA.idleNext) {
    FA.idleNext = time + 2.0 + rnd() * 3.2; FA.idleStart = time; FA.idleKind = (rnd() * 8) | 0;
    if (FA.idleKind === 3) { FA.earTwL = 1; FA.earTwR = 0.75; FA.ahogeV += 5; }
    else if (FA.idleKind === 6) { FA.squashV += 1.0; }
  }
  var iage = time - FA.idleStart;
  FA.idleA = (stateName === 'idle' && iage >= 0 && iage < 0.9) ? Math.sin(PI * iage / 0.9) : 0;
  if (FA.idleA <= 0) { FA.idleGlint = 0; } else if (FA.idleKind === 7) FA.idleGlint = FA.idleA;

  // gaze targets: pointer + idle saccades
  if (time > FA.gazeNext) { FA.gazeNext = time + 0.7 + rnd() * 1.8; FA.gazeSX = (rnd() * 2 - 1) * 0.55; FA.gazeSY = (rnd() * 2 - 1) * 0.4; }
  var gxT = clamp((pointerX - x) / (110 * s1), -1, 1), gyT = clamp((pointerY - (y - 24 * scale)) / (120 * s1), -1, 1);
  if (!hasPtr || time - lastPtrMove > 2.2) { gxT = FA.gazeSX; gyT = FA.gazeSY; }
  FA.gazeX += (gxT - FA.gazeX) * Math.min(1, dt * 9);
  FA.gazeY += (gyT - FA.gazeY) * Math.min(1, dt * 9);

  // state transitions
  if (stateName === 'twinkle' && twinkleT > 1.1) setState('idle');
  else if (stateName === 'dizzy' && stateT > 1.35) setState('idle');
  else if (stateName === 'wake' && stateT > 1.15) setState('idle');
  else if (stateName === 'tossed' && stateT > 1.0) { setState('idle'); lastActivity = 0.3; }
  else if (stateName === 'rest' && stateT > 1.25) setState('sleep');
  else if (stateName === 'twirl' && Math.abs(spinVel) < 0.7 && stateT > 0.2) { if (twirlCount >= 3) startDizzy(); else setState('idle'); }
  else if (stateName === 'cast' && !cast) setState('idle');

  var spNow = Math.hypot(vx, vy);
  var quiet = hasPtr && time - lastPtrMove > 0.05;
  if (stateName === 'idle' || stateName === 'fly') {
    if (spNow > 62 * s1) { if (stateName !== 'fly' && !quiet) setState('fly'); }
    else if (stateName === 'fly' && spNow < 28 * s1) setState('idle');
  }

  // self-play director (may change state to rest on doze end)
  updatePlay(dt, s1);

  if (stateName === 'idle' && lastActivity > 4.4 && spNow < 24 * s1 && !play && !(hasPtr && time < playUntil)) setState('rest');

  // ---- clip evaluation -> PT, dynamic modifiers ----
  var clip = clipForState();
  FA.clipName = stateName;
  evalClipInto(clip, stateT, PT);
  if (stateName === 'fly') {
    var sf = clamp(spNow / (900 * s1), 0, 1);
    PT.wingOpen = 1.0 + 0.06 * sf; PT.wingSpeed = 4.2 + 2.6 * sf; PT.spread = 0.16 + 0.16 * sf; PT.happy = 0.34 + 0.1 * sf;
  } else if (stateName === 'cast' && cast) {
    var ct = cast.t / cast.dur;
    if (ct > 0.56) { PT.mouthOpen = Math.max(PT.mouthOpen, 0.6); PT.happy = Math.max(PT.happy, 0.55); }
  }
  // proximity / reaction layer
  if (FA.react) {
    FA.reactT += dt;
    if (FA.reactT < 0.7) {
      var rw = Math.sin(PI * clamp(FA.reactT / 0.7, 0, 1));
      FA.reactW = rw;
      if (FA.react === 'peek') { PT.happy = Math.max(PT.happy, 0.25 + 0.5 * rw); PT.blush = Math.min(0.75, PT.blush + 0.2 * rw); PT.tilt += 0.07 * FA.reactDir * rw; }
      else if (FA.react === 'flinch') { PT.surprise = Math.max(PT.surprise, 0.65 * rw); PT.wingSpeed += 2.5 * rw; PT.mouthOpen = Math.max(PT.mouthOpen, 0.25 * rw); }
    } else { FA.react = ''; FA.reactW = 0; }
  }
  // idle micro actions additively
  if (FA.idleA > 0) {
    var ia = FA.idleA;
    if (FA.idleKind === 1) PT.raiseWand += 0.12 * ia;
    else if (FA.idleKind === 2) PT.tilt += 0.15 * ia;
    else if (FA.idleKind === 4) { PT.leanX += 0.55 * ia; PT.tilt -= 0.08 * ia; }
    else if (FA.idleKind === 5) { PT.happy = Math.max(PT.happy, 0.2 + 0.65 * ia); PT.blush += 0.12 * ia; }
    else if (FA.idleKind === 0) PT.wingSpeed += 3.2 * ia;
  }
  if (play) { var pw = envPlay(play.t, play.dur); applyPlayPose(PT, pw, play); }
  // smooth pose channels (clip transitions are exponential crossfades)
  for (var k in P0) {
    var rate = (k === 'wingOpen') ? 8 : (k === 'wingSpeed') ? 6 : (k === 'sleepy') ? 5 : 15;
    P[k] += (PT[k] - P[k]) * (1 - Math.exp(-rate * dt));
  }

  // ---- movement ----
  var gx = x, gy = y;
  if (grabbed) {
    gx = pointerX; gy = pointerY + 8 * s1;
    vx += ((gx - x) * 150 - vx * 19) * dt; vy += ((gy - y) * 150 - vy * 19) * dt;
    var pdx = (pointerX - grabPrevX) / dt, pdy = (pointerY - grabPrevY) / dt, kd2 = 1 - Math.exp(-18 * dt);
    dragVX = lerp(dragVX, pdx, kd2); dragVY = lerp(dragVY, pdy, kd2);
    grabPrevX = pointerX; grabPrevY = pointerY; grabWobble += dt * 9;
  } else if (stateName === 'sleep' || stateName === 'rest') {
    var ksl = Math.exp(-6 * dt); vx *= ksl; vy *= ksl;
  } else {
    orbitT += dt * (stateName === 'fly' ? 2.1 : (play ? 0.55 : 0.85));
    var ox0 = 42 * s1, oy0 = 23 * s1, of = 1 / (1 + ptrSpeed / (430 * s1));
    var tx = pointerX + Math.cos(orbitT) * ox0 * of, ty = pointerY + Math.sin(orbitT * 1.27) * oy0 * of - 16 * s1;
    if (!hasPtr) { tx = x; ty = y; }
    if (play) { tx = play.tx; ty = play.ty; }
    if (stateName === 'tossed') { vx += ((tx - x) * 7 - vx * 2.4) * dt; vy += ((ty - y) * 7 - vy * 2.4) * dt; }
    else {
      var kk = (stateName === 'fly') ? 34 : (play ? 18 : 26), dd = (stateName === 'fly') ? 8.5 : (play ? 6.8 : 8.2);
      if (stateName === 'twirl' || stateName === 'dizzy') { kk = 18; dd = 6.4; }
      vx += ((tx - x) * kk - vx * dd) * dt; vy += ((ty - y) * kk - vy * dd) * dt;
    }
  }
  // comfort-zone bound during self-play (≤ ~90 local units from pointer)
  if (play && hasPtr) {
    var lx = x - pointerX, ly = y - pointerY, ld = Math.hypot(lx, ly), lim = 92 * s1;
    if (ld > lim) { var nx = pointerX + lx / ld * lim, ny = pointerY + ly / ld * lim; x = nx; y = ny; vx *= 0.5; vy *= 0.5; }
  }
  // self-play never trips the fly threshold; keep scene motion gentle and settle as idle
  var capWindow = quiet;
  if (capWindow && stateName === 'idle') {
    var spc = Math.hypot(vx, vy), capS = 56 * s1;
    if (spc > capS) { vx *= capS / spc; vy *= capS / spc; }
  }
  var maxSp = 1550 * s1, spv = Math.hypot(vx, vy);
  if (spv > maxSp) { vx *= maxSp / spv; vy *= maxSp / spv; spv = maxSp; }
  x += vx * dt; y += vy * dt;
  var mx = 68 * scale, mTop = 72 * scale, mBot = 70 * scale;
  if (x < mx) { x = mx; vx = Math.abs(vx) * 0.35; }
  if (x > WW - mx) { x = WW - mx; vx = -Math.abs(vx) * 0.35; }
  if (y < mTop) { y = mTop; vy = Math.abs(vy) * 0.35; }
  if (y > WH - mBot) { y = WH - mBot; vy = -Math.abs(vy) * 0.35; }

  // ---- yaw / pitch / roll / head / bob ----
  var spv2 = Math.hypot(vx, vy), yawT;
  if (stateName === 'sleep' || stateName === 'rest') yawT = 0.32;
  else if (grabbed || stateName === 'tossed') yawT = clamp(vx / (1800 * s1), -0.6, 0.6);
  else if (stateName === 'dizzy') yawT = 0.15 + Math.sin(time * 9) * 0.35;
  else if (stateName === 'fly' && spv2 > 80 * s1) yawT = clamp(vx / (260 * s1), -1.05, 1.05);
  else if (stateName === 'cast' && cast) { var cdx = cast.x0 - x; yawT = Math.abs(cdx) > 20 ? clamp(cdx / (220 * s1), -0.9, 0.9) : 0.2; }
  else if (hasPtr) yawT = clamp((pointerX - x) / (155 * s1), -0.9, 0.9);
  else yawT = 0;
  if (Math.abs(spinVel) < 0.05) {
    var yr = (stateName === 'fly') ? 9 : (stateName === 'grabbed' ? 14 : 7);
    yaw += angleDiff(yawT, yaw) * Math.min(1, dt * yr);
  }
  var pitchT = clamp(vy / (980 * s1), -0.32, 0.32) + (stateName === 'fly' ? clamp(vy / (760 * s1), -0.3, 0.3) : 0);
  if (stateName === 'grabbed') pitchT = clamp(vy / (1400 * s1), -0.35, 0.35) + Math.sin(grabWobble) * 0.09;
  if (stateName === 'tossed') pitchT = Math.sin(stateT * 11) * 0.28;
  bodyPitch += (pitchT - bodyPitch) * Math.min(1, dt * 7);
  var rollT = clamp(vx / (1150 * s1), -0.3, 0.3) + Math.sin(time * 1.2) * 0.02;
  if (stateName === 'grabbed') rollT = clamp(vx / (720 * s1), -0.5, 0.5) + Math.sin(grabWobble) * 0.1;
  else if (stateName === 'dizzy') rollT = Math.sin(time * 8.5) * 0.15;
  else if (stateName === 'tossed') rollT = Math.sin(stateT * 11) * 0.35;
  else if (stateName === 'sleep' || stateName === 'rest') rollT = 0.1;
  else if (stateName === 'twirl') rollT = Math.sin(time * 3.2) * 0.06;
  roll += (rollT - roll) * Math.min(1, dt * 7.5);

  var bobT = Math.sin(time * 2.05) * (2.1 * s1) * (1 - 0.72 * P.sleepy) + Math.sin(time * 1.15) * 1.2 * s1 * P.sleepy;
  if (stateName === 'fly') bobT += Math.sin(time * 6.2) * 1.1 * s1;
  if (grabbed) bobT = Math.sin(grabWobble) * 1.4 * s1;
  bobPx += (bobT - bobPx) * Math.min(1, dt * 12);

  // head look (world target -> local head yaw)
  var lookWorld = 0, lookPitch = 0;
  if ((stateName !== 'sleep' && stateName !== 'rest') && hasPtr) {
    lookWorld = clamp((pointerX - x) / (100 * s1), -1.25, 1.25);
    lookPitch = -clamp(((y - 18 * scale) - pointerY) / (scale * 92), -0.42, 0.42) * 0.62;
  } else if (stateName === 'sleep' || stateName === 'rest') { lookWorld = 0; lookPitch = 0.1; }
  var hLocalT = clamp(lookWorld - yaw, -1.1, 1.1);
  headYaw += (hLocalT - headYaw) * Math.min(1, dt * 9);
  headPitch += (lookPitch - headPitch) * Math.min(1, dt * 8);
  var htT = 0.06 * headYaw - 0.25 * roll + 0.05 * Math.sin(time * 0.7 + 1.2) + P.tilt
    + (stateName === 'dizzy' ? Math.sin(time * 7.5) * 0.18 : 0) + (P.dangle > 0.1 ? Math.sin(time * 10) * 0.06 * P.dangle : 0);
  headTilt += (htT - headTilt) * Math.min(1, dt * 10);
  FA.lookX += (headYaw - FA.lookX) * Math.min(1, dt * 10);
  FA.lookY += (headPitch - FA.lookY) * Math.min(1, dt * 10);

  // micro springs
  FA.squashV += (1 - FA.squash) * 120 * dt;
  FA.squashV *= Math.exp(-9 * dt);
  FA.squash = clamp(FA.squash + FA.squashV * dt, 0.86, 1.14);
  FA.ahogeV += (Math.sin(time * 2.1) * 0.5 + clamp(vx / (900 * s1), -1, 1) * 1.2 - FA.ahoge) * 60 * dt;
  FA.ahogeV *= Math.exp(-6 * dt);
  FA.ahoge += FA.ahogeV * dt;

  // ---- rig, world anchors, chains ----
  rootSq = FA.squash;
  computeRigLocal();
  computeRootTransform();
  rootBaseX = x; rootBaseY = y + bobPx;
  updateWorldAnchors();
  updateChains(dt, s1);

  // cast tracking
  if (cast) {
    cast.t += dt;
    var ep = WANCH.wandStar || { x: x, y: y - 10 * s1 };
    cast.x1 = ep.x; cast.y1 = ep.y;
    var dx2 = cast.x1 - cast.x0, dy2 = cast.y1 - cast.y0, dl = Math.hypot(dx2, dy2) || 1;
    cast.dl = dl; cast.nx = -dy2 / dl; cast.ny = dx2 / dl;
    var bend = Math.min(260 * s1, Math.max(84 * s1, dl * 0.62)) * (cast.combo ? 1.2 : 1), dir = cast.side;
    cast.c1x = cast.x0 + dx2 * 0.2 + cast.nx * bend * dir; cast.c1y = cast.y0 + dy2 * 0.2 + cast.ny * bend * dir;
    cast.c2x = cast.x0 + dx2 * 0.74 - cast.nx * bend * 0.62 * dir; cast.c2y = cast.y0 + dy2 * 0.74 - cast.ny * bend * 0.62 * dir;
    if (!cast.burst && cast.t >= cast.dur * 0.62) {
      cast.burst = true;
      spawnStarRing(cast.x1, cast.y1, cast.combo ? 22 : 16, 46, 1.08, C.pink);
      spawnBurst(cast.x1, cast.y1, cast.combo ? 28 : 20, 1.15, C.gold);
      spawnRing(cast.x1, cast.y1, 8 * s1, 56 * s1, C.pink, 0.62, 2.0);
      spawnRing(cast.x1, cast.y1, 4 * s1, 38 * s1, C.blue, 0.52, 1.5);
    }
    if (cast.t > cast.dur + 0.35) { cast = null; if (stateName === 'cast') setState('idle'); }
  }

  // emission
  var rate = 5 * trailRateMul();
  if (stateName === 'fly') rate += Math.min(85, spv2 * 0.072);
  if (stateName === 'twirl') rate += 62;
  if (stateName === 'tossed') rate += 38;
  if (stateName === 'cast') rate += 26;
  if (stateName === 'twinkle') rate += 34;
  if (stateName === 'sleep' || stateName === 'rest') rate = 0;
  if (play && (play.name === 'twirl' || play.name === 'minicast')) rate += 26;
  trailAcc += dt * rate;
  while (trailAcc >= 1) {
    trailAcc -= 1;
    if (stateName === 'fly' || stateName === 'tossed') spawnTrailAt(x - vx * 0.035 + (rnd() - 0.5) * 22 * s1, y + bobPx - 16 * s1 + (rnd() - 0.5) * 24 * s1, -vx * 0.14, -vy * 0.14);
    else if (WANCH.wingTip && rnd() < 0.55) spawnTrailAt(WANCH.wingTip.x, WANCH.wingTip.y, (rnd() - 0.5) * 8, -4);
    else spawnTrailAt(x + (rnd() - 0.5) * 34 * s1, y + bobPx - 8 * s1 + (rnd() - 0.5) * 30 * s1, 0, 0);
  }
  if (stateName === 'sleep') {
    zAcc += dt;
    if (zAcc > 0.46) {
      zAcc = 0;
      zs.push({ x: (WANCH.head ? WANCH.head.x : x) + (18 + rnd() * 8) * s1, y: (WANCH.head ? WANCH.head.y : y) - 10 * s1, vx: (10 + rnd() * 9) * s1, vy: (-15 - rnd() * 8) * s1, age: 0, life: 2.0 + rnd() * 0.5, size: (5.5 + rnd() * 3.2) * s1 });
    }
  } else zAcc = 0;
  if (stateName === 'idle' && rnd() < dt * 2.0) spawnSpark(x + (rnd() - 0.5) * 38 * s1, y + bobPx + (rnd() - 0.5) * 34 * s1, { vx: (rnd() - 0.5) * 9 * s1, vy: -10 * s1, life: 0.5 + rnd() * 0.4, r: (0.8 + rnd() * 1.0) * s1, kind: rnd() < 0.7 ? 1 : 0, sparkR: 1.7 });

  // particles
  var i, p;
  for (i = trail.length - 1; i >= 0; i--) { p = trail[i]; p.age += dt; if (p.age >= p.life) { trail.splice(i, 1); continue; } p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.exp(-1.1 * dt); p.vy *= Math.exp(-0.9 * dt); p.rot += p.vr * dt; }
  for (i = sparks.length - 1; i >= 0; i--) { p = sparks[i]; p.age += dt; if (p.age >= p.life) { sparks.splice(i, 1); continue; } p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.exp(-p.drag * dt); p.vy = p.vy * Math.exp(-p.drag * dt) + p.grav * dt; p.rot += p.vr * dt; }
  for (i = rings.length - 1; i >= 0; i--) { p = rings[i]; p.age += dt; if (p.age >= p.life) rings.splice(i, 1); }
  for (i = zs.length - 1; i >= 0; i--) {
    p = zs[i]; p.age += dt;
    if (p.age >= p.life) { zs.splice(i, 1); continue; }
    if (zs.length > 14) continue;
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.exp(-0.5 * dt);
  }
}

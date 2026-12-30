// 80_api.js — runtime API, fixed-step driver, subpixel window anchoring, edge clamp, debug hooks
var H_STEP = 1 / 120;
var peakStat = 0, overflowFrames = 0, lastN = 0;

function setRenderBase(bx, by) { rootBaseX = bx; rootBaseY = by; }

function clampFrameEdges() {
  // Ensure drawn content (incl. FX aura bbox tracked by sink) stays 4px inside the screen and inside the window.
  var bb = sink.bbox(); if (!bb) return false;
  var pad = 4, dx = 0, dy = 0;
  var sl = winOx + bb[0], sr = winOx + bb[2], st = winOy + bb[1], sb = winOy + bb[3];
  if (sl < pad) dx = pad - sl; else if (sr > WW - pad) dx = (WW - pad) - sr;
  if (st < pad) dy = pad - st; else if (sb > WH - pad) dy = (WH - pad) - sb;
  if (bb[0] + dx < 0) dx += -(bb[0] + dx);
  if (bb[2] + dx > W) dx -= (bb[2] + dx - W);
  if (bb[1] + dy < 0) dy += -(bb[1] + dy);
  if (bb[3] + dy > H) dy -= (bb[3] + dy - H);
  if (dx === 0 && dy === 0) return false;
  // Push physics softly inward and draw this frame at the corrected screen position.
  x = clamp(x + dx * 0.55, 12, Math.max(12, WW - 12));
  y = clamp(y + dy * 0.55, 12, Math.max(12, WH - 12));
  if (vx * dx < 0) vx *= 0.4;
  if (vy * dy < 0) vy *= 0.4;
  return true;
}

function next(dt, draw) {
  var d = (typeof dt === 'number' && isFinite(dt)) ? clamp(dt, 0.001, 0.05) : (1 / 60);
  timeAcc += d;
  if (timeAcc > 0.1) timeAcc = 0.1;
  var steps = 0;
  while (timeAcc >= H_STEP && steps < 6) { stepSim(H_STEP); timeAcc -= H_STEP; steps++; }
  if (timeAcc >= H_STEP) timeAcc = 0;
  if (!RIG) {
    computeRootTransform(); computeRigLocal(); rootBaseX = x; rootBaseY = y + bobPx; updateWorldAnchors(); updateChains(H_STEP, scale / 1.4375);
  }
  if (draw === false) return 'skip';
  frameCount++;

  var ox = 0, oy = 0;
  if (previewMode) {
    setRenderBase(x, y + bobPx);
    renderFrame(0, 0);
  } else {
    // Integer window origin with dead-zone hysteresis; content stays continuous inside the window.
    var D = Math.min(48, W * 0.16), cx = W * 0.5, cy = H * 0.55;
    if (!winInit) { winOx = Math.round(x - cx); winOy = Math.round(y - cy); winInit = true; }
    if (Math.abs(x - (winOx + cx)) > D) winOx = Math.round(x - cx);
    if (Math.abs(y - (winOy + cy)) > D) winOy = Math.round(y - cy);
    var maxOx = Math.max(0, WW - W), maxOy = Math.max(0, WH - H);
    if (winOx < 0) winOx = 0; else if (winOx > maxOx) winOx = maxOx;
    if (winOy < 0) winOy = 0; else if (winOy > maxOy) winOy = maxOy;
    ox = winOx; oy = winOy;
    setRenderBase(x, y + bobPx);
    renderFrame(ox, oy);
    // Edge clamp: alternate screen-position shifts and integer window shifts until both
    // (a) drawn content stays 4px inside the screen and (b) buffer coords fit inside the window.
    for (var pass = 0; pass < 5; pass++) {
      var bb = CORE_BB; if (!bb) break;
      var dx = 0, dy = 0, pad = 4;
      var sl = ox + bb[0], sr = ox + bb[2], st = oy + bb[1], sb = oy + bb[3];
      if (sl < pad) dx = pad - sl; else if (sr > WW - pad) dx = (WW - pad) - sr;
      if (st < pad) dy = pad - st; else if (sb > WH - pad) dy = (WH - pad) - sb;
      if (dx !== 0 || dy !== 0) {
        x = clamp(x + dx * 0.55, 12, Math.max(12, WW - 12));
        y = clamp(y + dy * 0.55, 12, Math.max(12, WH - 12));
        if (vx * dx < 0) vx *= 0.4;
        if (vy * dy < 0) vy *= 0.4;
        setRenderBase(x + dx * 0.45, y + bobPx + dy * 0.45);
        renderFrame(ox, oy);
        continue;
      }
      var ndx = 0, ndy = 0;
      if (bb[0] < 0) ndx = Math.ceil(-bb[0]); else if (bb[2] > W) ndx = Math.floor(W - bb[2]);
      if (bb[1] < 0) ndy = Math.ceil(-bb[1]); else if (bb[3] > H) ndy = Math.floor(H - bb[3]);
      if (ndx !== 0 || ndy !== 0) {
        var nox = clamp(ox + ndx, 0, maxOx), noy = clamp(oy + ndy, 0, maxOy);
        if (nox !== ox || noy !== oy) { winOx = ox = nox; winOy = oy = noy; renderFrame(ox, oy); continue; }
      }
      break;
    }
  }
  lastN = sink.count();
  if (sink.overflow()) overflowFrames++;
  if (sink.peak() > peakStat) peakStat = sink.peak();

  return stateName + '|' + Math.round(x) + '|' + Math.round(y) + '|' + Math.round(scale * 1000) / 1000 + '|0|0|' + ox + '|' + oy + '|' + W + '|' + H + '|' + lastN + '|none,0,0,0,0,0,0||0';
}

function resetAll(opt) {
  opt = opt || {};
  if (!seedLocked) seedRng(((Date.now() & 0x7fffffff) ^ 0x5f3759df) >>> 0);
  previewMode = !!opt.preview;
  W = opt.w || 400; H = opt.h || 400; WW = opt.bw || W; WH = opt.bh || H;
  scale = (opt.scale > 0 ? opt.scale : 1.4375) * 1.32;
  sink.ctx.canvas.width = W; sink.ctx.canvas.height = H;
  x = opt.x != null ? opt.x : WW * 0.5; y = opt.y != null ? opt.y : WH * 0.55;
  pointerX = x; pointerY = y; lastSimPX = x; lastSimPY = y; hasPtr = false; ptrVX = ptrVY = 0; ptrSpeed = 0; ptrHist = [];
  vx = vy = 0; time = 0; stateT = 0; stateName = 'idle'; lastActivity = 0; lastPtrMove = 0; orbitT = 0;
  yaw = 0; bodyPitch = 0; headYaw = 0; headPitch = 0; headTilt = 0; roll = 0; bobPx = 0; wingPhase = 0;
  grabbed = false; grabPrevX = x; grabPrevY = y; dragVX = dragVY = 0; grabWobble = 0;
  spinVel = 0; twirlCount = 0; twirlTimes = []; twinkleT = 0; castCount = 0; lastCastTime = -99; cast = null;
  play = null; playNext = 1.8; playUntil = 0; playCooldownUntil = 0; playLast = ''; playHist = [];
  trail = []; sparks = []; zs = []; rings = []; trailAcc = 0; zAcc = 0; evLog = [];
  timeAcc = 0; simSteps = 0; frameCount = 0; peakStat = 0; overflowFrames = 0; lastN = 0;
  winOx = 0; winOy = 0; winInit = false; lastOrder = [];
  FA.blinkNext = 1.8; FA.blinkStart = -9; FA.blink2Start = -9; FA.blinkDur = 0.12; FA.blinkK = 0;
  FA.earTwL = 0; FA.earTwR = 0; FA.earNext = 3.2; FA.idleNext = 1.7; FA.idleStart = -9; FA.idleKind = 0; FA.idleA = 0; FA.idleGlint = 0;
  FA.gazeX = 0; FA.gazeY = 0; FA.gazeSX = 0; FA.gazeSY = 0; FA.gazeNext = 1.4; FA.squash = 1; FA.squashV = 0; FA.ahoge = 0; FA.ahogeV = 0;
  FA.react = ''; FA.reactT = 9; FA.reactW = 0; FA.reactCd = 0; FA.lookX = 0; FA.lookY = 0; FA.prevState = 'idle'; FA.clipName = 'idle';
  for (var k in P0) { P[k] = P0[k]; PT[k] = P0[k]; }
  for (var kk in chains) {
    var ch = chains[kk];
    if (ch instanceof Array) { for (var j = 0; j < ch.length; j++) { ch[j].init = false; ch[j].phase = rnd() * TAU; } }
    else { ch.init = false; ch.phase = rnd() * TAU; }
  }
  FA.squash = 1; rootSq = 1;
  HC = { x: 0, y: 41.9, z: 0.9 }; HR = v3(1, 0, 0); HU = v3(0, 1, 0); HF = v3(0, 0, 1);
  RIG = null; WANCH = { x: x, y: y };
  computeRootTransform(); computeRigLocal(); rootBaseX = x; rootBaseY = y + bobPx; updateWorldAnchors(); updateChains(H_STEP, scale / 1.4375);
  sink.reset();
  return 'init-ok';
}
function init(opt) {
  resetAll(opt || {});
  return 'init-ok';
}
function resize(w, h, sc) {
  var changed = (w !== W || h !== H);
  W = w || W; H = h || H;
  sink.ctx.canvas.width = W; sink.ctx.canvas.height = H;
  if (sc > 0) { var ns = sc * 1.32; if (Math.abs(ns - scale) > 1e-4) { scale = ns; changed = true; } }
  if (changed) winInit = false;
  return 'ok';
}
function setSetting(k, v) {
  if (k === 'trail' && (v === 'short' || v === 'normal' || v === 'long')) trailMode = v;
}
function abortPlay(reason) {
  if (play) { logEv(reason || 'play:abort'); play = null; }
  playUntil = 0;
}
function move(px, py, t) {
  if (hasPtr) {
    var d = Math.hypot(px - pointerX, py - pointerY);
    if (d >= 0.5) {
      lastActivity = 0; lastPtrMove = time;
      abortPlay('play:abort'); playCooldownUntil = time + 1.1; playNext = time + 1.5;
      if (stateName === 'sleep' || stateName === 'rest') startWake();
    }
    // pointer velocity from host timestamps where supplied (fps-independent proximity checks)
    var nowT = (typeof t === 'number' && isFinite(t)) ? t : nowIe();
    ptrHist.push({ x: px, y: py, t: nowT }); if (ptrHist.length > 4) ptrHist.shift();
    var hv = 0;
    if (ptrHist.length >= 2) {
      var a = ptrHist[0], b = ptrHist[ptrHist.length - 1], dtm = (b.t - a.t) / 1000;
      if (dtm > 0.004) hv = Math.hypot(b.x - a.x, b.y - a.y) / dtm;
    }
    if (FA.reactCd <= 0 && !grabbed && stateName !== 'sleep' && stateName !== 'rest' && stateName !== 'wake') {
      var s1 = scale / 1.4375, hx = (WANCH.chest ? WANCH.chest.x : x), hy = (WANCH.chest ? WANCH.chest.y : y - 18 * scale);
      var dd = Math.hypot(px - hx, py - hy);
      if (hv > 900 * s1 && dd < 110 * s1 && FA.react !== 'flinch') { FA.react = 'flinch'; FA.reactT = 0; FA.reactCd = 1.1; logEv('react:flinch'); }
      else if (dd < 58 * s1 && FA.react === '') { FA.react = 'peek'; FA.reactT = 0; FA.reactCd = 1.4; FA.reactDir = px >= hx ? 1 : -1; logEv('react:peek'); }
    }
  }
  pointerX = px; pointerY = py; hasPtr = true;
}
function press(side, px, py, t) {
  if (stateName === 'sleep' || stateName === 'rest') wakeForInput();
  lastActivity = 0; abortPlay('play:abort'); playCooldownUntil = time + 1.2;
  if (side === 'left') { startCast(px != null ? px : pointerX, py != null ? py : pointerY); return true; }
  if (side === 'right') { startTwinkle(); return true; }
  return false;
}
function scroll(dx, dy, t) {
  wakeForInput(); abortPlay('play:abort'); playCooldownUntil = time + 1.2;
  var s = scale / 1.4375, dir = (dy !== 0) ? (dy < 0 ? -1 : 1) : (dx < 0 ? -1 : 1);
  spinVel = clamp(spinVel + dir * 13.5, -21, 21);
  twirlTimes.push(time);
  while (twirlTimes.length && time - twirlTimes[0] > 1.6) twirlTimes.shift();
  twirlCount = twirlTimes.length;
  if (stateName !== 'grabbed' && stateName !== 'tossed') setState('twirl');
  logEv('twirl');
  spawnStarRing(x, y - 6 * s * scale, 8, 28, 0.75, dir > 0 ? C.blue : C.pink);
  spawnRing(x, y - 10 * s * scale, 10 * s * scale, 52 * s * scale, C.pink, 0.5, 1.3);
  return true;
}
function grabH(h, dy) {
  if (stateName === 'sleep' || stateName === 'rest') wakeForInput();
  abortPlay('play:abort'); playCooldownUntil = time + 1.2;
  grabbed = true; grabPrevX = pointerX; grabPrevY = pointerY; dragVX = 0; dragVY = 0; grabWobble = 0;
  spinVel = 0; twirlCount = 0; twirlTimes = []; cast = null; headYaw *= 0.4; roll *= 0.25; vx *= 0.2; vy *= 0.2; lastActivity = 0;
  setState('grabbed'); logEv('grab');
  spawnBurst(x, y - 10 * scale, 8, 0.65, C.blue);
  return true;
}
function drop() {
  if (!grabbed) return false;
  grabbed = false; setState('tossed');
  var s = scale / 1.4375;
  vx = clamp(dragVX, -1200 * s, 1200 * s) * 0.82; vy = clamp(dragVY, -1200 * s, 1200 * s) * 0.82 - 35 * s;
  lastActivity = 0; logEv('drop');
  spawnBurst(x, y, 10, 0.7, C.pink); spawnRing(x, y, 8 * s, 44 * s, C.blue, 0.45, 1.3);
  return true;
}

globalThis.__rt = {
  f32buf: sink.buf.buffer,
  btoybuf: dummyBuf.buffer,
  init: init, resize: resize, next: next,
  setToy: function () { return 'none'; },
  setSetting: setSetting, move: move, press: press, scroll: scroll, grabH: grabH, drop: drop,
  pointerDown: function () { return ''; }, pointerUp: function () { return ''; },
  meow: function () { return false; }, trigger: function () { return false; },
  state: function () { return stateName; },
  events: function () { var s = evLog.join(','); evLog.length = 0; return s; },
  size: function () { return [W, H]; },
  toyInfo: function () { return JSON.stringify({ toy: 'none', cast: castCount, state: stateName, v: VERSION }); }
};

if (typeof globalThis.__FAIRY_DEBUG__ !== 'undefined' && globalThis.__FAIRY_DEBUG__) {
  PROFILE = typeof globalThis.__FAIRY_PROFILE__ !== 'undefined' && !!globalThis.__FAIRY_PROFILE__;
  globalThis.__rt.__dbg = {
    profile: function () { var o = {}; if (lastProfile) for (var k in lastProfile) o[k] = lastProfile[k]; if (lastItemProfile) o.itemsDetail = lastItemProfile; return o; },
    setSeed: debugSeed,
    stats: function () { return { version: VERSION, floats: lastN, peak: peakStat, cap: sink.cap, overflow: overflowFrames, lod: LOD, winOx: winOx, winOy: winOy, x: x, y: y, state: stateName, frames: frameCount, steps: simSteps, order: lastOrder.slice(), play: play ? play.name : '', time: time }; },
    bbox: function () { return CORE_BB ? [winOx + CORE_BB[0], winOy + CORE_BB[1], winOx + CORE_BB[2], winOy + CORE_BB[3]] : null; },
    coreRaw: function () { return CORE_BB; },
    rawBbox: function () { return sink.bbox(); },
    anchors: function () { return { head: WANCH.head, chest: WANCH.chest, wandStar: WANCH.wandStar, wingTip: WANCH.wingTip }; },
    anchorsLocal: function () { return { head: HC, hr: HR, hu: HU, hf: HF, wand: RIG ? RIG.wand : null, wingTip: RIG ? RIG.wings[2].tip : null, handR: RIG ? RIG.armR.hand : null, handL: RIG ? RIG.armL.hand : null }; },
    pose: function () { var o = {}; for (var k in P) o[k] = P[k]; return o; },
    snapPose: function (obj) { if (obj) for (var k in obj) if (P0[k] !== undefined) { P[k] = obj[k]; PT[k] = obj[k]; } return P; },
    stateInfo: function () { return { state: stateName, stateT: stateT, play: play ? { name: play.name, t: play.t, dur: play.dur, tx: play.tx, ty: play.ty } : null, x: x, y: y, yaw: yaw, headYaw: headYaw, pitch: bodyPitch, roll: roll, blink: FA.blinkK, squash: FA.squash, pointerX: pointerX, pointerY: pointerY, playUntil: playUntil, time: time }; },
    setYaw: function (a) { yaw = a; computeRootTransform(); },
    project: function (lx, ly, lz) { return project(lx, ly, lz); },
    forceState: function (s) { if (CLIPS[s]) { stateName = s; stateT = 0; } },
    setScale: function (sc) { scale = sc; },
    trailCap: function () { return trailLimit(); },
    eyeInfo: function () {
      computeRootTransform();
      var f = rotVec(HF.x, HF.y, HF.z).z, hp = project(HC.x, HC.y, HC.z), vis = [], azs = [-0.36, 0.36];
      for (var i = 0; i < 2; i++) {
        var s3 = headSurf(azs[i], -0.02, 1.0), pp = project(s3.x, s3.y, s3.z);
        vis.push(f > -0.16 ? clamp((pp.z - hp.z + 2.0) / 3.2, 0, 1) * clamp((f + 0.16) / 0.16, 0, 1) : 0);
      }
      var count = 0; for (i = 0; i < 2; i++) if (vis[i] > 0.5) count++;
      return { facing: f, vis: vis, count: count };
    },
    simulate: function (sec, dt) {
      dt = dt || 1 / 60; var n = Math.max(1, Math.round(sec / dt)), last = '';
      for (var i = 0; i < n; i++) last = next(dt, true);
      return last;
    }
  };
}

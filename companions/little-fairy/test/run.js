#!/usr/bin/env node
// Little Fairy v8 deterministic test suite (Node >= 18, zero deps, no GUI).
// Usage: node test/run.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const cp = require('child_process');
const root = path.resolve(__dirname, '..');
const FAIRY = path.join(root, 'fairy.js');
const H_STEP = 1 / 120;
const hrt = () => Number(process.hrtime.bigint()) / 1e6;

let fails = 0, passes = 0;
function check(cond, name, info) {
  if (cond) { passes++; console.log('  ok   ' + name); }
  else { fails++; console.log('  FAIL ' + name + (info !== undefined ? ' :: ' + info : '')); }
}
function section(n) { console.log('\n[' + n + ']'); }

function mk(opt, seed) {
  const ctx = { console, Math, Date, performance: { now: hrt }, __FAIRY_DEBUG__: true };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(FAIRY, 'utf8'), ctx, { filename: 'fairy.js' });
  const rt = ctx.__rt;
  rt.__dbg.setSeed(seed == null ? 12345 : seed);
  rt.init(opt);
  return rt;
}
const BASE = { x: 1280, y: 700, scale: 1.15, bw: 2560, bh: 1440, w: 700, h: 700, preview: 0 };
function sim(rt, sec, dt, draw) {
  dt = dt || 1 / 60; const n = Math.round(sec / dt); let h = '';
  for (let i = 0; i < n; i++) h = rt.next(dt, !!draw);
  return h;
}
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function finitePose(p) { for (const k in p) if (!isFinite(p[k])) return false; return true; }

// ---------------- 1. contract ----------------
section('t_contract');
{
  const rt = mk(BASE, 1);
  const keys = ['f32buf', 'btoybuf', 'init', 'resize', 'next', 'setToy', 'setSetting', 'move', 'press', 'scroll', 'grabH', 'drop', 'pointerDown', 'pointerUp', 'meow', 'trigger', 'state', 'events', 'size', 'toyInfo'];
  check(keys.every(k => k in rt), 'runtime API keys present', keys.filter(k => !(k in rt)).join(','));
  check(rt.f32buf.byteLength === 524288 * 4, 'command buffer 524288 floats', rt.f32buf.byteLength);
  check(rt.setToy('yarn') === 'none', 'setToy returns none (no toys)');
  check(rt.next(1 / 60, false) === 'skip', 'next(dt,false) === skip');
  const h = rt.next(1 / 60, true), p = h.split('|');
  check(p.length === 14, 'header has 14 fields', p.length);
  check(p[4] === '0' && p[5] === '0' && p[11] === 'none,0,0,0,0,0,0' && p[12] === '' && p[13] === '0', 'header fixed fields', h);
  check(['idle', 'fly', 'cast', 'twinkle', 'twirl', 'dizzy', 'grabbed', 'tossed', 'rest', 'sleep', 'wake'].indexOf(rt.state()) >= 0, 'state is one of 11', rt.state());
  check(rt.size()[0] === 700 && rt.size()[1] === 700, 'size returns [W,H]', JSON.stringify(rt.size()));
  check(rt.__dbg.stats().version === '8.0.0', 'runtime version 8.0.0');
  rt.setSetting('trail', 'short'); const c1 = rt.__dbg.trailCap();
  rt.setSetting('trail', 'long'); const c2 = rt.__dbg.trailCap();
  rt.setSetting('trail', 'normal'); const c3 = rt.__dbg.trailCap();
  check(c1 === 14 && c2 === 44 && c3 === 26, 'trail setting short/normal/long caps', [c1, c3, c2].join('/'));

  // interactions via simulation only
  const rt2 = mk(BASE, 2);
  rt2.move(1280, 700, 0);
  rt2.press('left', 1280, 700, 1000);
  check(rt2.state() === 'cast', 'left press -> cast', rt2.state());
  sim(rt2, 2.2, 1 / 60, false);
  check(rt2.state() === 'idle', 'cast ends -> idle', rt2.state());
  rt2.press('right', 1280, 700, 3000);
  check(rt2.state() === 'twinkle', 'right press -> twinkle', rt2.state());
  sim(rt2, 1.2, 1 / 60, false);
  check(rt2.state() === 'idle', 'twinkle ends -> idle', rt2.state());
  rt2.scroll(0, 120, 5000);
  check(rt2.state() === 'twirl', 'scroll -> twirl', rt2.state());
  rt2.grabH(2, 0);
  check(rt2.state() === 'grabbed', 'grabH -> grabbed', rt2.state());
  rt2.move(1300, 680, 5200); sim(rt2, 0.3, 1 / 60, false);
  rt2.drop();
  check(rt2.state() === 'tossed', 'drop -> tossed', rt2.state());
  sim(rt2, 1.2, 1 / 60, false);
  check(rt2.state() === 'idle', 'tossed ends -> idle', rt2.state());
  const ev = rt2.events();
  check(['cast', 'twinkle', 'twirl', 'grab', 'drop'].every(e => ev.indexOf(e) >= 0), 'events emitted', ev);
  const before = rt2.state();
  rt2.resize(500, 500, 1.0);
  check(rt2.resize(700, 700, 1.15) === 'ok' && rt2.state() === before, 'resize keeps state');
}

// ---------------- 2. physics fps invariance ----------------
section('t_physics');
{
  function runAt(dt) {
    const rt = mk(BASE, 7);
    rt.move(1280, 700, 0);
    let guard = 0;
    while (rt.__dbg.stats().steps < 360 && guard++ < 100000) rt.next(dt, false);
    return { pose: rt.__dbg.pose(), anchors: rt.__dbg.anchors(), st: rt.__dbg.stateInfo(), steps: rt.__dbg.stats().steps };
  }
  const a = runAt(1 / 30), b = runAt(1 / 60), c = runAt(1 / 120), d = runAt(1 / 144);
  function maxPoseDiff(x, y) { let m = 0; for (const k in x.pose) m = Math.max(m, Math.abs(x.pose[k] - y.pose[k])); return m; }
  function maxAnchorDiff(x, y) { let m = 0; for (const k of ['head', 'chest', 'wandStar', 'wingTip']) m = Math.max(m, dist(x.anchors[k], y.anchors[k])); return m; }
  check(maxPoseDiff(a, b) < 1e-4 && maxPoseDiff(b, c) < 1e-4 && maxPoseDiff(c, d) < 1e-4, 'pose identical at 30/60/120/144 Hz', [maxPoseDiff(a, b), maxPoseDiff(b, c), maxPoseDiff(c, d)].join(','));
  check(maxAnchorDiff(a, c) < 1e-3 && maxAnchorDiff(b, d) < 1e-3, 'anchors identical across frame rates', [maxAnchorDiff(a, c), maxAnchorDiff(b, d)].join(','));
  check(a.steps === 360 && d.steps === 360, 'fixed-step counts align', a.steps + '/' + d.steps);
  check(finitePose(a.pose), 'pose finite');
}

// ---------------- 3. slow move / sleep ----------------
section('t_slowmove');
{
  const rt = mk(BASE, 3);
  rt.move(1280, 700, 0);
  sim(rt, 7.0, 1 / 60, false);
  check(rt.state() === 'rest' || rt.state() === 'sleep', '7s quiet -> rest/sleep', rt.state());
  const tiny = mk(BASE, 4); tiny.move(1280, 700, 0); sim(tiny, 7.0, 1 / 60, false);
  const s0 = tiny.state(); tiny.move(1280.49, 700, 8000); tiny.next(1 / 60, false);
  check(tiny.state() === s0, '0.49px does not wake', s0 + '->' + tiny.state());
  rt.move(1280.6, 700, 8000); rt.next(1 / 60, false);
  check(rt.state() === 'wake' || rt.state() === 'idle' || rt.state() === 'fly', '0.6px wakes from rest/sleep', rt.state());
  sim(rt, 2.0, 1 / 60, false);
  let mx = 1281, sawRest = false;
  for (let i = 0; i < 300; i++) {
    if (i % 9 === 0) { mx += 0.6; rt.move(mx, 700, hrt()); }
    rt.next(1 / 60, false);
    if (rt.state() === 'rest' || rt.state() === 'sleep') sawRest = true;
  }
  check(!sawRest, '0.6px drift every 150ms never rests', rt.state());
}

// ---------------- 4. rig / 3D ----------------
section('t_rig');
{
  const rt = mk(BASE, 9);
  rt.next(0.001, true); // zero-step render; no pointer look offset so yaw is the only rotation
  let maxStep = 0, prev = null, eyes = {};
  const pts = [[0, 52, 0], [0, 0, 0], [20, 25, -5], [-20, 25, -5], [0, 42, 10], [0, 42, -10], [13, 58, 4]];
  for (let deg = 0; deg <= 360; deg += 1) {
    rt.__dbg.setYaw(deg * Math.PI / 180);
    const cur = pts.map(p => rt.__dbg.project(p[0], p[1], p[2]));
    if (!cur.every(p => isFinite(p.x) && isFinite(p.y))) maxStep = Infinity;
    if (prev) for (let i = 0; i < cur.length; i++) maxStep = Math.max(maxStep, Math.hypot(cur[i].x - prev[i].x, cur[i].y - prev[i].y));
    prev = cur;
    if (deg === 0 || deg === 90 || deg === 270 || deg === 180) eyes[deg] = rt.__dbg.eyeInfo();
  }
  check(maxStep < 8 && isFinite(maxStep), 'yaw sweep projection C0 continuous (<8px per 1deg)', maxStep.toFixed(3));
  check(eyes[0].count === 2, 'yaw 0: two eyes', JSON.stringify(eyes[0]));
  check(eyes[90].count === 1 && eyes[270].count === 1, 'yaw +-90: one profile eye', eyes[90].count + '/' + eyes[270].count);
  check(eyes[180].count === 0, 'yaw 180: zero eyes', JSON.stringify(eyes[180]));
  rt.__dbg.setYaw(90 * Math.PI / 180);
  check(eyes[90].vis[0] > 0.9 && eyes[90].vis[1] < 0.05, 'profile: near eye visible, far hidden', eyes[90].vis.join(','));
  check(eyes[0].facing > 0.9 && eyes[180].facing < -0.9, 'head facing flips with yaw', eyes[0].facing.toFixed(2) + '/' + eyes[180].facing.toFixed(2));

  // depth order: front wings behind torso/head; back wings & back hair come forward
  const rt2 = mk(BASE, 10); rt2.next(0.001, true);
  rt2.__dbg.setYaw(0); rt2.next(0.001, true);
  const fo = rt2.__dbg.stats().order, fi = id => fo.indexOf(id);
  check(fi('w0') >= 0 && fi('w0') < fi('torso') && fi('torso') < fi('head'), 'front: wings < torso < head', fo.join(','));
  rt2.__dbg.setYaw(Math.PI); rt2.next(0.001, true);
  const bo = rt2.__dbg.stats().order, bi = id => bo.indexOf(id);
  check(bi('torso') < bi('head') && bi('torso') < bi('w0') && bi('head') < bi('bh0'), 'back: torso < head < wings/backhair', bo.join(','));

  // anchor alignment across states
  let maxAnchor = 0;
  for (const act of ['idle', 'cast', 'twirl', 'grabbed']) {
    const rt3 = mk(BASE, 11); rt3.move(1280, 700, 0);
    if (act === 'cast') rt3.press('left', 1400, 500, 100);
    if (act === 'twirl') rt3.scroll(0, 120, 100);
    if (act === 'grabbed') rt3.grabH(2, 0);
    sim(rt3, 0.35, 1 / 60, false);
    const al = rt3.__dbg.anchorsLocal(), aw = rt3.__dbg.anchors();
    const hp = rt3.__dbg.project(al.head.x, al.head.y, al.head.z);
    const wp = rt3.__dbg.project(al.wand.tip.x, al.wand.tip.y, al.wand.tip.z);
    maxAnchor = Math.max(maxAnchor, Math.hypot(hp.x - aw.head.x, hp.y - aw.head.y), Math.hypot(wp.x - aw.wandStar.x, wp.y - aw.wandStar.y));
    check(finitePose(rt3.__dbg.pose()), 'pose finite in ' + act);
  }
  check(maxAnchor < 0.05, 'FX anchors match projected joints across states (<0.05px)', maxAnchor.toFixed(4));
}

// ---------------- 5. anim timing / dizzy / crossfade ----------------
section('t_anim');
{
  const rt = mk(BASE, 12); rt.move(1280, 700, 0);
  let states = {}, guard = 0;
  for (let i = 0; i < 3; i++) { rt.scroll(0, 120, 100 + i * 20); sim(rt, 0.12, 1 / 60, false); }
  while (guard++ < 400) { rt.next(1 / 60, false); states[rt.state()] = 1; if (guard > 80 && rt.state() === 'idle') break; }
  check(states.twirl === 1 && states.dizzy === 1, '3 quick scrolls -> twirl -> dizzy', Object.keys(states).join(','));
  check(rt.state() === 'idle', 'dizzy recovers to idle', rt.state());
  // state timers in isolation
  const r1 = mk(BASE, 13); r1.move(1280, 700, 0); r1.press('right', 1280, 700, 100); sim(r1, 1.0, 1 / 60, false);
  check(r1.state() === 'twinkle', 'twinkle active before 1.1s', r1.state()); sim(r1, 0.15, 1 / 60, false);
  check(r1.state() === 'idle', 'twinkle ends at 1.1s', r1.state());
  const r2 = mk(BASE, 14); r2.move(1280, 700, 0); sim(r2, 7.0, 1 / 60, false);
  check(r2.state() === 'rest' || r2.state() === 'sleep', 'rest path starts after quiet play window', r2.state());
  sim(r2, 1.5, 1 / 60, false);
  check(r2.state() === 'sleep', 'rest -> sleep', r2.state());
}

// ---------------- 6. self-play / proximity / yield ----------------
section('t_behavior');
{
  const rt = mk(BASE, 21); const px = 1280, py = 700;
  rt.move(px, py, 0);
  const seen = new Set(), playNames = new Set(); let maxDist = 0, states = new Set();
  for (let i = 0; i < 30 * 60; i++) {
    rt.next(1 / 60, false);
    const st = rt.__dbg.stateInfo(); states.add(st.state);
    if (st.play) playNames.add(st.play.name);
    if (st.state !== 'sleep') maxDist = Math.max(maxDist, Math.hypot(st.x - px, st.y - py));
    if (i % 15 === 0) { const ev = rt.events(); ev.split(',').forEach(e => { if (e.indexOf('play:') === 0 && e !== 'play:abort') seen.add(e.slice(5)); }); }
  }
  const ev = rt.events(); ev.split(',').forEach(e => { if (e.indexOf('play:') === 0 && e !== 'play:abort') seen.add(e.slice(5)); });
  check(seen.size >= 4, '30s quiet: >=4 distinct self-play scenes', Array.from(seen).join(',') + ' / active=' + Array.from(playNames).join(','));
  check(['idle', 'rest', 'sleep'].every(s => states.has(s)) && Array.from(states).every(s => s === 'idle' || s === 'rest' || s === 'sleep'), 'quiet states stay in idle/rest/sleep', Array.from(states).join(','));
  check(maxDist <= 100 * 1.45 * 1.2, 'self-play stays near cursor (comfort zone)', maxDist.toFixed(1) + 'px vs limit ' + (100 * 1.45 * 1.2).toFixed(0));

  // yield on 0.6px move mid-scene
  const ry = mk(BASE, 22); ry.move(px, py, 0); let started = false;
  for (let i = 0; i < 60 * 6; i++) { ry.next(1 / 60, false); if (ry.__dbg.stateInfo().play) { started = true; break; } }
  check(started, 'self-play scene started');
  ry.events();
  ry.move(px + 0.6, py, hrt()); ry.next(1 / 60, false); ry.next(1 / 60, false);
  const ev2 = ry.events();
  check(ry.__dbg.stateInfo().play === null && ry.state() === 'idle', '0.6px move aborts self-play immediately', ry.state() + ' play=' + JSON.stringify(ry.__dbg.stateInfo().play));
  check(ev2.indexOf('play:abort') >= 0, 'play:abort event emitted', ev2);

  // proximity peek
  const rp = mk(BASE, 23); rp.move(px, py, 0); sim(rp, 0.4, 1 / 60, false); rp.events();
  const ch = rp.__dbg.anchors().chest;
  rp.move(ch.x + 10, ch.y + 6, hrt()); rp.next(1 / 60, false);
  const evp = rp.events();
  check(evp.indexOf('react:peek') >= 0, 'pointer approaching chest triggers peek', evp);
}

// ---------------- 7. crisp / edge / subpixel window / resize ----------------
section('t_crisp');
{
  const cases = [[0.86, 650], [1.15, 700], [1.725, 586], [2.3, 900], [0.5, 240]];
  for (const [sc, win] of cases) {
    const rt = mk({ x: 1280, y: 700, scale: sc, bw: 2560, bh: 1440, w: win, h: win, preview: 0 }, 31);
    rt.move(1280, 700, 0); for (let i = 0; i < 30; i++) rt.next(1 / 60, false);
    let bad = null, h = '';
    for (const [cx, cy] of [[0, 0], [2560, 0], [0, 1440], [2560, 1440]]) {
      rt.move(cx, cy, hrt());
      for (let i = 0; i < 130; i++) rt.next(1 / 60, false);
      for (let i = 0; i < 4; i++) h = rt.next(1 / 60, true);
      const p = h.split('|'), bb = rt.__dbg.bbox(), raw = rt.__dbg.coreRaw();
      const ok = p.length === 14 && bb && raw && bb[0] >= 3.5 && bb[1] >= 3.5 && bb[2] <= 2560 - 3.5 && bb[3] <= 1440 - 3.5 && raw[0] >= -0.6 && raw[1] >= -0.6 && raw[2] <= win + 0.6 && raw[3] <= win + 0.6;
      if (!ok) { bad = { corner: [cx, cy], win, parts: p.length, bb: bb && bb.map(v => +v.toFixed(1)), raw: raw && raw.map(v => +v.toFixed(1)), wx: p[6], wy: p[7] }; break; }
      rt.move(1280, 700, hrt()); for (let i = 0; i < 40; i++) rt.next(1 / 60, false);
    }
    check(!bad, 'edge clamp scale ' + sc + ' win ' + win, bad && JSON.stringify(bad));
  }

  // subpixel window: slow drift, integer origin changes rarely, content motion continuous
  const rs = mk({ x: 500, y: 500, scale: 0.6, bw: 1800, bh: 1000, w: 300, h: 300, preview: 0 }, 32);
  rs.move(500, 500, 0); rs.next(1 / 60, true);
  let lastWin = +rs.next(1 / 60, true).split('|')[6], jumps = 0, prevX = rs.__dbg.stateInfo().x, maxJumpPx = 0, nonInt = 0;
  for (let i = 0; i < 420; i++) {
    const px = 500 + (i + 1) * 0.5; rs.move(px, 500, hrt());
    const h = rs.next(1 / 60, true), w = +h.split('|')[6];
    if (!Number.isInteger(w)) nonInt++;
    if (w !== lastWin) { jumps++; maxJumpPx = Math.max(maxJumpPx, Math.abs(w - lastWin)); lastWin = w; }
    const cx = rs.__dbg.stateInfo().x; if (Math.abs(cx - prevX) > 3) maxJumpPx = 999; prevX = cx;
  }
  check(jumps >= 2 && jumps <= 12, 'window origin jumps rarely over 210px drift (2..12)', jumps);
  check(nonInt === 0 && maxJumpPx < 80, 'window origin integer and content step continuous', 'nonInt=' + nonInt + ' max=' + maxJumpPx);

  // menu shrink path (canonical idle/sleep companion)
  const rm = mk(BASE, 33); sim(rm, 8.0, 1 / 60, false);
  const st0 = rm.state(); let h0 = '';
  for (let i = 0; i < 8; i++) { rm.resize(434, 434, 1.15 * 0.62); h0 = rm.next(1 / 60, true); }
  let p = h0.split('|'), bb = rm.__dbg.bbox(), raw = rm.__dbg.coreRaw();
  check(p.length === 14 && p[8] === '434' && rm.state() === st0 && bb && raw && bb[0] >= 3 && bb[2] <= 2557 && raw[0] >= -1 && raw[2] <= 435, 'menu 0.62x resize keeps state and bounds', JSON.stringify({ p: p.slice(6, 11), bb, raw }));
  for (let i = 0; i < 4; i++) { rm.resize(700, 700, 1.15); h0 = rm.next(1 / 60, true); }
  check(h0.split('|')[8] === '700' && rm.state() === st0, 'menu restore resize', h0.split('|')[8] + ' ' + rm.state());
}

// ---------------- 8. perf / stress / buffer ----------------
section('t_perf');
{
  const rt = mk(BASE, 41); rt.move(1280, 700, 0);
  let t0 = hrt(), frames = 0, h = '';
  for (let i = 0; i < 300; i++) {
    const t = i * 1000 / 60;
    rt.move(1280 + Math.cos(i * 0.08) * 220, 700 + Math.sin(i * 0.11) * 120, hrt());
    if (i % 40 === 10) rt.press('left', 1280 + Math.cos(i * 0.08) * 220, 600, hrt());
    if (i % 55 === 20) rt.scroll(0, i % 2 ? 120 : -120, hrt());
    if (i === 120) rt.grabH(2, 0);
    if (i === 150) rt.drop();
    h = rt.next(1 / 60, true); frames++;
  }
  const ms = (hrt() - t0) / frames, st = rt.__dbg.stats();
  check(st.overflow === 0, 'stress: zero buffer overflow', st.overflow);
  check(st.peak < 0.6 * st.cap, 'stress: peak buffer < 60% (' + st.peak + '/' + st.cap + ')', st.peak);
  check(st.floats > 1000 && st.floats < 120000, 'stress: per-frame floats sane', st.floats);
  console.log('  info avg frame (Node VM, 300 mixed frames): ' + ms.toFixed(2) + ' ms; floats=' + st.floats + ' peak=' + st.peak + ' order=' + st.order.length);
  check(ms < 30, 'stress: avg frame < 30ms in Node VM', ms.toFixed(2));
  check(h.split('|').length === 14, 'stress: header intact', h);

  // LOD2 float budget
  const r2 = mk({ x: 500, y: 500, scale: 0.5, bw: 1800, bh: 1000, w: 240, h: 240, preview: 0 }, 42);
  r2.move(500, 500, 0); for (let i = 0; i < 8; i++) r2.next(1 / 60, true);
  const st2 = r2.__dbg.stats();
  check(st2.lod === 2 && st2.floats < 60000, 'small scale LOD2 lower op budget', st2.lod + '/' + st2.floats);
}

// ---------------- 9. static gates ----------------
section('t_static');
{
  const code = fs.readFileSync(FAIRY, 'utf8');
  check(code.indexOf('Math.random') < 0, 'no Math.random in runtime');
  check(!/\bput\((1[7-9]|2\d|3[0-9])\)/.test(code), 'no opcodes >16 emitted');
  check(code.indexOf('.clip(') < 0, 'no clip() calls in renderer');
  const mf = JSON.parse(fs.readFileSync(path.join(root, 'companion.json'), 'utf8'));
  check(mf.version === '8.0.0' && code.indexOf('v8.0.0') >= 0, 'manifest and bundle versions agree', mf.version);
  let buildOk = true, buildMsg = '';
  try { buildMsg = cp.execFileSync(process.execPath, [path.join(root, 'tools', 'build.js'), '--check'], { encoding: 'utf8' }).trim(); }
  catch (e) { buildOk = false; buildMsg = String(e.stderr || e.message).trim(); }
  check(buildOk, 'fairy.js matches src via tools/build.js --check', buildMsg);
}

console.log('\n==== ' + passes + ' passed, ' + fails + ' failed ====');
process.exit(fails ? 1 : 0);

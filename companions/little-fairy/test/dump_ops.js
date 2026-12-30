#!/usr/bin/env node
// Dumps opcode streams for visual QA in preview mode (no helper/GUI needed).
// Usage: node test/dump_ops.js [outDir]
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.resolve(__dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(root, 'test', '_ops_out'));
fs.mkdirSync(outDir, { recursive: true });
const hrt = () => Number(process.hrtime.bigint()) / 1e6;
const code = fs.readFileSync(path.join(root, 'fairy.js'), 'utf8');
function mk(opt, seed) {
  const ctx = { console, Math, Date, performance: { now: hrt }, __FAIRY_DEBUG__: true };
  vm.createContext(ctx); vm.runInContext(code, ctx, { filename: 'fairy.js' });
  const rt = ctx.__rt; rt.__dbg.setSeed(seed == null ? 500 : seed); rt.init(opt); return rt;
}
const STAGE = { x: 400, y: 440, scale: 2.4, bw: 800, bh: 800, w: 800, h: 800, preview: 1 };
function dump(rt, name, extra) {
  const n = rt.__dbg.stats().floats;
  const arr = Array.from(new Float32Array(rt.f32buf, 0, n));
  const sz = rt.size();
  fs.writeFileSync(path.join(outDir, name + '.json'), JSON.stringify(Object.assign({ name, W: sz[0], H: sz[1], floats: arr }, extra || {})));
}
function step(rt, sec, dt, draw) {
  dt = dt || 1 / 60; const k = Math.round(sec / dt); let h = '';
  for (let i = 0; i < k; i++) h = rt.next(dt, !!draw);
  return h;
}
// 1) yaw gallery (no pointer, pure head/body 3D turn)
{
  const angles = [-120, -90, -60, -30, 0, 30, 60, 90, 120, 150, 180, 210];
  for (const deg of angles) {
    const rt = mk(STAGE, 601);
    rt.next(0.001, true); // zero-step init render
    rt.__dbg.setYaw(deg * Math.PI / 180);
    rt.next(0.001, true);
    dump(rt, 'yaw_' + (deg < 0 ? 'm' : 'p') + Math.abs(deg), { yawDeg: deg });
  }
}
// 2) yaw + head look (head relative yaw) to check ellipsoid face mapping
{
  for (const [yawD, headD] of [[0, 0], [0, 35], [0, 60], [40, 50], [-40, -50], [70, 50], [-70, -50]]) {
    const rt = mk(STAGE, 602);
    rt.move(400 + Math.sin(headD * Math.PI / 180) * 300, 440, 0);
    step(rt, 0.8, 1 / 60, false);
    rt.__dbg.setYaw(yawD * Math.PI / 180);
    rt.next(0.001, true);
    dump(rt, 'look_y' + yawD + '_h' + headD, { yawDeg: yawD, headDeg: headD });
  }
}
// 3) state gallery via real interaction sequences
{
  // idle
  let rt = mk(STAGE, 701); rt.next(0.001, true); dump(rt, 'st_idle');
  // cast (hit moment ~0.45s after press)
  rt = mk(STAGE, 702); rt.move(400, 440, 0); step(rt, 0.2, 1 / 60, false); rt.press('left', 520, 300, 1000); step(rt, 0.42, 1 / 60, false); rt.next(1 / 60, true); dump(rt, 'st_cast');
  // twinkle
  rt = mk(STAGE, 703); rt.move(400, 440, 0); step(rt, 0.2, 1 / 60, false); rt.press('right', 400, 440, 1000); step(rt, 0.28, 1 / 60, false); rt.next(1 / 60, true); dump(rt, 'st_twinkle');
  // twirl
  rt = mk(STAGE, 704); rt.move(400, 440, 0); step(rt, 0.2, 1 / 60, false); rt.scroll(0, 120, 1000); step(rt, 0.16, 1 / 60, false); rt.next(1 / 60, true); dump(rt, 'st_twirl');
  // dizzy
  rt = mk(STAGE, 705); rt.move(400, 440, 0); step(rt, 0.2, 1 / 60, false); for (let k = 0; k < 3; k++) { rt.scroll(0, 120, 1000 + k * 30); step(rt, 0.14, 1 / 60, false); } step(rt, 0.5, 1 / 60, false); rt.next(1 / 60, true); dump(rt, 'st_dizzy');
  // grabbed
  rt = mk(STAGE, 706); rt.move(420, 430, 0); step(rt, 0.3, 1 / 60, false); rt.grabH(2, 0); step(rt, 0.35, 1 / 60, false); rt.next(1 / 60, true); dump(rt, 'st_grabbed');
  // tossed
  rt = mk(STAGE, 707); rt.move(400, 440, 0); step(rt, 0.2, 1 / 60, false); rt.grabH(2, 0); for (let i = 0; i < 18; i++) { rt.move(400 + i * 6, 440 - i * 3, hrt()); rt.next(1 / 60, false); } rt.drop(); step(rt, 0.22, 1 / 60, false); rt.next(1 / 60, true); dump(rt, 'st_tossed');
  // rest
  rt = mk(STAGE, 708); rt.move(400, 440, 0); step(rt, 6.6, 1 / 60, false); rt.next(1 / 60, true); dump(rt, 'st_rest', { state: rt.state() });
  // sleep
  rt = mk(STAGE, 709); rt.move(400, 440, 0); step(rt, 9.0, 1 / 60, false); rt.next(1 / 60, true); dump(rt, 'st_sleep', { state: rt.state() });
  // wake
  rt = mk(STAGE, 710); rt.move(400, 440, 0); step(rt, 9.0, 1 / 60, false); rt.move(400.8, 440, hrt()); step(rt, 0.3, 1 / 60, false); rt.next(1 / 60, true); dump(rt, 'st_wake', { state: rt.state() });
  // fly: real moving pointer
  rt = mk(STAGE, 711); rt.move(380, 460, 0);
  let px = 380, py = 460;
  for (let i = 0; i < 70; i++) { px += 3.2; py -= 0.9; rt.move(px, py, hrt()); rt.next(1 / 60, i === 69); }
  dump(rt, 'st_fly', { state: rt.state() });
}
// 4) 512px package preview (transparent, idle hover)
{
  const rt = mk({ x: 256, y: 316, scale: 2.5, bw: 512, bh: 512, w: 512, h: 512, preview: 1 }, 900);
  step(rt, 0.35, 1 / 60, false);
  rt.next(1 / 60, true);
  dump(rt, 'preview_512');
}
console.log('dumped to', outDir, 'files', fs.readdirSync(outDir).filter(f => f.endsWith('.json')).length);

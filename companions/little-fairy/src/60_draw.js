// 60_draw.js — true 3D projection, ellipsoid face mapping, depth-sorted vector parts, LOD, world FX
var bodyPitch = 0;
var HC = { x: 0, y: 42.2, z: 0.9 }, HR = v3(1, 0, 0), HU = v3(0, 1, 0), HF = v3(0, 0, 1);
var LOD = 0, glowLod = 0;

function lin(x0, y0, x1, y1, stops) { var g = c.createLinearGradient(x0, y0, x1, y1); for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]); return g; }
function rad(x0, y0, r0, x1, y1, r1, stops) { var g = c.createRadialGradient(x0, y0, r0, x1, y1, r1); for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]); return g; }
function lwPx(base) { return Math.max(base, LOD >= 2 ? 0.9 : 0.78); }
function tracePts(pts, close, smoothOn) {
  var n = pts.length; if (!n) return;
  if (!smoothOn || n < 3) {
    c.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < n; i++) c.lineTo(pts[i].x, pts[i].y);
    if (close) c.closePath();
    return;
  }
  if (close) {
    var lx = pts[n - 1].x, ly = pts[n - 1].y;
    c.moveTo((lx + pts[0].x) * 0.5, (ly + pts[0].y) * 0.5);
    for (var j = 0; j < n; j++) {
      var a = pts[j], b = pts[(j + 1) % n];
      c.quadraticCurveTo(a.x, a.y, (a.x + b.x) * 0.5, (a.y + b.y) * 0.5);
    }
    c.closePath();
  } else {
    c.moveTo(pts[0].x, pts[0].y);
    for (var k = 1; k < n - 1; k++) {
      var p = pts[k], q = pts[k + 1];
      c.quadraticCurveTo(p.x, p.y, (p.x + q.x) * 0.5, (p.y + q.y) * 0.5);
    }
    c.lineTo(pts[n - 1].x, pts[n - 1].y);
  }
}
function fillShape(pts, style, outline, lw, alpha, smoothOn) {
  if (!pts || pts.length < 2) return;
  c.globalAlpha = alpha == null ? 1 : alpha;
  c.beginPath(); tracePts(pts, true, !!smoothOn);
  c.fillStyle = style; c.fill();
  if (outline) { c.strokeStyle = outline; c.lineWidth = lw || 1; c.lineJoin = 'round'; c.stroke(); }
  c.globalAlpha = 1;
}
function strokeShape(pts, style, lw, alpha, close, smoothOn) {
  if (!pts || pts.length < 2) return;
  c.globalAlpha = alpha == null ? 1 : alpha;
  c.beginPath(); tracePts(pts, !!close, !!smoothOn);
  c.strokeStyle = style; c.lineWidth = lw || 1; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke();
  c.globalAlpha = 1;
}
function drawCircle(x, y, r, style, alpha) {
  if (r <= 0.02) return;
  c.globalAlpha = alpha == null ? 1 : alpha;
  c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = style; c.fill(); c.globalAlpha = 1;
}
function glow(x, y, r, hex, alpha) {
  if (r <= 0.1 || alpha <= 0.005) return;
  c.globalAlpha = 1; c.beginPath(); c.arc(x, y, r, 0, TAU);
  c.fillStyle = rad(x, y, 0, x, y, r, [[0, rgba(hex, alpha)], [0.42, rgba(hex, alpha * 0.42)], [1, rgba(hex, 0)]]);
  c.fill();
}
function fxOk(x, y, r) {
  if (previewMode) return true;
  return x - r >= 3 && x + r <= WW - 3 && y - r >= 3 && y + r <= WH - 3;
}
function sparklePath(x, y, R, rot, innerRatio) {
  var ir = R * (innerRatio == null ? 0.16 : innerRatio);
  c.beginPath();
  for (var k = 0; k < 4; k++) {
    var a0 = (rot || 0) + k * Math.PI * 0.5 - Math.PI * 0.5;
    var ox = x + Math.cos(a0) * R, oy = y + Math.sin(a0) * R;
    if (k === 0) c.moveTo(ox, oy);
    var am = a0 + Math.PI * 0.25, ix = x + Math.cos(am) * ir, iy = y + Math.sin(am) * ir, a1 = a0 + Math.PI * 0.5;
    c.quadraticCurveTo(ix, iy, x + Math.cos(a1) * R, y + Math.sin(a1) * R);
  }
  c.closePath();
}
function drawSparkle(x, y, R, rot, style, alpha, innerRatio) {
  if (R <= 0.08 || alpha <= 0.01) return;
  c.globalAlpha = alpha == null ? 1 : alpha;
  sparklePath(x, y, R, rot, innerRatio); c.fillStyle = style; c.fill(); c.globalAlpha = 1;
}
function bezPt(ax, ay, bx, by, cx2, cy2, dx, dy, t) {
  var u = 1 - t, k0 = u * u * u, k1 = 3 * u * u * t, k2 = 3 * u * t * t, k3 = t * t * t;
  return { x: k0 * ax + k1 * bx + k2 * cx2 + k3 * dx, y: k0 * ay + k1 * by + k2 * cy2 + k3 * dy };
}
function screenRibbon(pts, widthsPx, style, outline, lw, alpha) {
  var n = pts.length; if (n < 2) return;
  var L = [], R = [], i;
  for (i = 0; i < n; i++) {
    var a = pts[i > 0 ? i - 1 : i], b = pts[i < n - 1 ? i + 1 : i];
    var tx = b.x - a.x, ty = b.y - a.y, len = Math.hypot(tx, ty) || 1, nx = -ty / len, ny = tx / len, w = widthsPx[Math.min(i, widthsPx.length - 1)] * 0.5;
    L.push({ x: pts[i].x + nx * w, y: pts[i].y + ny * w });
    R.push({ x: pts[i].x - nx * w, y: pts[i].y - ny * w });
  }
  c.globalAlpha = alpha == null ? 1 : alpha;
  c.beginPath(); c.moveTo(L[0].x, L[0].y);
  for (i = 1; i < n - 1; i++) { var mx = (L[i].x + L[i + 1].x) * 0.5, my = (L[i].y + L[i + 1].y) * 0.5; c.quadraticCurveTo(L[i].x, L[i].y, mx, my); }
  c.lineTo(L[n - 1].x, L[n - 1].y);
  for (i = n - 1; i >= 0; i--) {
    if (i === n - 1 || i === 0) { c.lineTo(R[i].x, R[i].y); continue; }
    var qx = (R[i].x + R[i - 1].x) * 0.5, qy = (R[i].y + R[i - 1].y) * 0.5;
    c.quadraticCurveTo(R[i].x, R[i].y, qx, qy);
  }
  c.lineTo(R[0].x, R[0].y);
  c.closePath();
  c.fillStyle = style; c.fill();
  if (outline) { c.strokeStyle = outline; c.lineWidth = lw || 1; c.lineJoin = 'round'; c.stroke(); }
  c.globalAlpha = 1;
}
function convexHull(pts) {
  var P = pts.slice().sort(function (a, b) { return a.x === b.x ? a.y - b.y : a.x - b.x; });
  if (P.length < 3) return P;
  function cross(o, a, b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }
  var lo = [], i;
  for (i = 0; i < P.length; i++) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], P[i]) <= 0) lo.pop(); lo.push(P[i]); }
  var up = [];
  for (i = P.length - 1; i >= 0; i--) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], P[i]) <= 0) up.pop(); up.push(P[i]); }
  lo.pop(); up.pop();
  return lo.concat(up);
}
function polyArea2(pts) {
  var a = 0; for (var i = 0; i < pts.length; i++) { var p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; } return Math.abs(a) * 0.5;
}

// ---------------- root transform + camera projection ----------------
function computeRootTransform() {
  rootSq = FA.squash;
  cosY = Math.cos(yaw); sinY = Math.sin(yaw);
  cosP = Math.cos(bodyPitch); sinP = Math.sin(bodyPitch);
  cosR = Math.cos(roll); sinR = Math.sin(roll);
}
function rotVec(lx, ly, lz) {
  var x1 = lx * cosR - ly * sinR, y1 = lx * sinR + ly * cosR, z1 = lz;
  var y2 = y1 * cosP - z1 * sinP, z2 = y1 * sinP + z1 * cosP;
  var x3 = x1 * cosY + z2 * sinY, z3 = -x1 * sinY + z2 * cosY;
  return { x: x3, y: y2 * camCE - z3 * camSE, z: z3 * camCE + y2 * camSE };
}
function project(lx, ly, lz) {
  var inv = 1 / Math.sqrt(rootSq || 1);
  var px = lx * inv, py = ly * (rootSq || 1), pz = lz * inv;
  var x1 = px * cosR - py * sinR, y1 = px * sinR + py * cosR, z1 = pz;
  var y2 = y1 * cosP - z1 * sinP, z2 = y1 * sinP + z1 * cosP;
  var x3 = x1 * cosY + z2 * sinY, z3 = -x1 * sinY + z2 * cosY;
  var yc = y2 * camCE - z3 * camSE, zc = z3 * camCE + y2 * camSE;
  var pp = FOCAL / (FOCAL - zc);
  return { x: rootBaseX + x3 * scale * pp, y: rootBaseY - yc * scale * pp, z: zc, p: pp };
}
function setRootBase(bx, by) { rootBaseX = bx; rootBaseY = by; }

// ---------------- skeleton / rig (root-local 3D) ----------------
function ik3(S, T, l1, l2, pole) {
  var dx = T.x - S.x, dy = T.y - S.y, dz = T.z - S.z;
  var dl = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
  var ux = dx / dl, uy = dy / dl, uz = dz / dl;
  var maxd = l1 + l2 - 0.01, mind = Math.abs(l1 - l2) + 0.01, d = clamp(dl, mind, maxd);
  var hx = S.x + ux * d, hy = S.y + uy * d, hz = S.z + uz * d;
  var a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  var pvx = pole.x - ux * (pole.x * ux + pole.y * uy + pole.z * uz);
  var pvy = pole.y - uy * (pole.x * ux + pole.y * uy + pole.z * uz);
  var pvz = pole.z - uz * (pole.x * ux + pole.y * uy + pole.z * uz);
  var pl = Math.sqrt(pvx * pvx + pvy * pvy + pvz * pvz);
  if (pl < 1e-5) { pvx = 0; pvy = -1; pvz = 0; pl = 1; }
  pvx /= pl; pvy /= pl; pvz /= pl;
  return { elbow: v3(S.x + ux * a + pvx * h, S.y + uy * a + pvy * h, S.z + uz * a + pvz * h), hand: v3(hx, hy, hz) };
}
function headPoint(lx, ly, lz) {
  var chp = Math.cos(headPitch), shp = Math.sin(headPitch), chy = Math.cos(headYaw), shy = Math.sin(headYaw), ct = Math.cos(headTilt), st = Math.sin(headTilt);
  var y1 = ly * chp - lz * shp, z1 = ly * shp + lz * chp;
  var x2 = lx * chy + z1 * shy, z2 = -lx * shy + z1 * chy;
  var x3 = x2 * ct - y1 * st, y3 = x2 * st + y1 * ct;
  return { x: HC.x + x3, y: HC.y + y3, z: HC.z + z2 };
}
var HEAD_RX = 13.2, HEAD_RY = 12.6, HEAD_RZ = 12.0;
function headSurf(az, el, k) {
  var kk = k || 1, ce = Math.cos(el);
  var lx = HEAD_RX * kk * Math.sin(az) * ce, ly = HEAD_RY * kk * Math.sin(el), lz = HEAD_RZ * kk * Math.cos(az) * ce;
  return headPoint(lx, ly, lz);
}
function hpj(az, el, k) { var p = headSurf(az, el, k); return project(p.x, p.y, p.z); }

function buildWingsLocal() {
  var open = clamp((P.wingOpen - 0.08) / 0.98, 0.05, 1.16), out = [], idx = 0;
  var chestY = 0.35 * Math.sin(time * 1.35) + 1.0 * P.stretch - 0.8 * P.tuck;
  for (var si = 0; si < 2; si++) {
    var side = si === 0 ? -1 : 1;
    for (var lo = 0; lo < 2; lo++) {
      var lower = lo === 1;
      var phase = wingPhase + (lower ? 0.92 : 0) + (side > 0 ? 0.42 : 0);
      var flap = Math.sin(phase) * (0.34 + 0.5 * open) + Math.sin(time * 1.7 + side + lo) * 0.04;
      if (FA.idleA > 0 && FA.idleKind === 0) flap += Math.sin(time * 15) * 0.22 * FA.idleA;
      if (baseMoodWing()) flap += 0;
      var baseAng = lower ? -0.42 : 0.66;
      var ang = baseAng + flap * 0.6 * (lower ? 0.8 : 1);
      var L = (lower ? 19.5 : 29) * (0.4 + 0.6 * open) * (1 + 0.22 * P.spread);
      var Wd = (lower ? 7.8 : 11.0) * (0.42 + 0.58 * open);
      var sweep = -0.38 + 0.28 * open;
      var U = norm3(v3(side * Math.cos(ang), Math.sin(ang), sweep * 0.55));
      var V = norm3(v3(-Math.sin(ang) * 0.58, side * Math.cos(ang) * 0.58, -0.18 * side));
      var root = v3(side * 3.0, 23.6 + chestY, -5.2);
      var shapeU = [0, 0.18, 0.48, 0.82, 1.0, 0.86, 0.56, 0.22, 0.0];
      var shapeV = [0, 0.42, 0.62, 0.46, 0.08, -0.22, -0.48, -0.42, -0.14];
      var pts = [];
      for (var k = 0; k < shapeU.length; k++) {
        pts.push(v3(root.x + U.x * L * shapeU[k] + V.x * Wd * shapeV[k], root.y + U.y * L * shapeU[k] + V.y * Wd * shapeV[k], root.z + U.z * L * shapeU[k] + V.z * Wd * shapeV[k]));
      }
      var anchor = v3(root.x + U.x * L * 0.5, root.y + U.y * L * 0.5, root.z + U.z * L * 0.5);
      var tip = pts[5];
      var veins = [];
      var vu = [0.28, 0.5, 0.72], vv = [0.22, 0.36, 0.2];
      for (var vi = 0; vi < 3; vi++) {
        var p1 = v3(root.x + U.x * L * vu[vi] + V.x * Wd * vv[vi], root.y + U.y * L * vu[vi] + V.y * Wd * vv[vi], root.z + U.z * L * vu[vi] + V.z * Wd * vv[vi]);
        veins.push([root, p1]);
      }
      out.push({ root: root, anchor: anchor, tip: tip, pts: pts, veins: veins, side: side, lower: lower, L: L, W: Wd, U: U, V: V, idx: idx++ });
    }
  }
  return out;
}
function baseMoodWing() { return 0; }

function computeRigLocal() {
  var t = time, s = stateName, breath = Math.sin(t * 1.35), sway = Math.sin(t * 0.8 + 0.3), s1 = scale / 1.4375;
  var chestY = 0.35 * breath + 1.0 * P.stretch - 0.8 * P.tuck;
  HC.x = 0.7 * headYaw * 0.5 + sway * 0.35 + P.leanX * 1.1;
  HC.y = 42.2 + 0.35 * breath - 2.0 * P.tuck - 1.0 * P.curl + 0.9 * P.stretch - 0.5 * P.dangle;
  HC.z = 0.9 - 1.8 * P.tuck + 0.9 * P.leanZ;
  HR = sub3(headPoint(1, 0, 0), HC); HU = sub3(headPoint(0, 1, 0), HC); HF = sub3(headPoint(0, 0, 1), HC);

  var shR = v3(8.8, 25.6 + chestY, 0.6), shL = v3(-8.8, 25.6 + chestY, 0.6);
  var ia = FA.idleA, ik = FA.idleKind;
  var wTx = 14.0 + 0.5 * Math.sin(t * 1.5) + 1.0 * P.raiseWand + 0.8 * P.spread + ((ik === 1 && ia > 0) ? 0.8 * ia : 0) + P.armSpread * 2.2;
  var wTy = 10.6 + 0.45 * Math.sin(t * 1.5 + 0.6) + 22.5 * P.raiseWand + ((ik === 1 && ia > 0) ? 2.0 * ia : 0);
  var wTz = 1.6 + 3.4 * P.raiseWand + 1.4 * P.spread + 2.6 * P.dangle + 3.0 * P.tuck;
  if (P.dangle > 0.02) { wTx = lerp(wTx, 11.8, P.dangle); wTy = lerp(wTy, 29.5 + 1.6 * Math.sin(grabWobble), P.dangle); wTz = lerp(wTz, 2.0, P.dangle); }
  if (P.tuck > 0.02) { wTx = lerp(wTx, 5.4, P.tuck); wTy = lerp(wTy, 15.2, P.tuck); wTz = lerp(wTz, 4.4, P.tuck); }
  var armR = ik3(shR, v3(wTx, wTy, wTz), 9.6, 9.2, v3(0.65, -0.85, -0.35));
  var hTx = -13.4 - 0.6 * Math.sin(t * 1.2) - 5.2 * P.raiseFree - P.armSpread * 2.2;
  var hTy = 2.6 + 0.5 * Math.sin(t * 1.2 + 0.9) + 22.0 * P.raiseFree;
  var hTz = 1.2 + 2.4 * P.raiseFree + 1.0 * P.spread + 2.8 * P.tuck;
  if (P.dangle > 0.02) { hTx = lerp(hTx, -10.6, P.dangle); hTy = lerp(hTy, 28.5 + 1.6 * Math.sin(grabWobble + 1), P.dangle); hTz = lerp(hTz, 1.8, P.dangle); }
  if (P.tuck > 0.02) { hTx = lerp(hTx, -6.2, P.tuck); hTy = lerp(hTy, 12.8, P.tuck); hTz = lerp(hTz, 4.6, P.tuck); }
  var armL = ik3(shL, v3(hTx, hTy, hTz), 9.6, 9.2, v3(-0.65, -0.85, -0.35));
  var handR = armR.hand, handL = armL.hand;

  var wa = 0.05 + 0.035 * Math.sin(t * 1.35) - 0.17 * P.raiseWand - 0.34 * P.tuck + ((ik === 1 && ia > 0) ? 0.16 * ia : 0) + (P.dangle > 0.1 ? P.dangle * 0.35 : 0);
  var wd = norm3(v3(Math.sin(wa), Math.cos(wa), 0.26 + 0.42 * P.raiseWand + 0.3 * P.spread));
  var wand = {
    dir: wd, base: handR, bot: add3(handR, mul3(wd, -55)),
    top: add3(handR, mul3(wd, 47.5)), cres: add3(handR, mul3(wd, 54.5)), tip: add3(handR, mul3(wd, 60.8)),
    bow: add3(handR, mul3(wd, 43.7))
  };
  var lat = norm3(cross3(wd, v3(0, 0, 1)));
  wand.lat = lat;
  wand.ribA = add3(wand.bow, mul3(lat, 2.2)); wand.ribB = add3(wand.bow, mul3(lat, -2.2));

  // legs
  function legPose(side, free) {
    var hip = v3(side * 3.3, 2.2, 0);
    var ax = side * (free ? 3.9 : 3.2), ay = free ? -42.6 + 0.7 * Math.sin(t * 1.4) : -44.8 + 0.4 * breath;
    var az = free ? 1.7 : 1.0;
    if (s === 'fly') { ay += 2.4 + 1.2 * Math.sin(t * 5.2 + side); ax += -0.6 * side + 0.5 * clamp(vx / (900 * s1), -1, 1); az += 0.9; }
    if (P.dangle > 0.02) { ax += Math.sin(t * 10 + side * 1.4) * 2.6 * P.dangle; ay += (2.0 + 1.4 * Math.sin(t * 8.2 + side * 2.1)) * P.dangle; az += 0.6 * P.dangle; }
    var fold = Math.max(P.curl * 0.9, P.tuck);
    if (fold > 0.02) { ax = lerp(ax, side * 3.0, fold * 0.8); ay = lerp(ay, free ? -30.5 : -32.0, fold); az = lerp(az, 4.6 + 1.2 * fold, fold); }
    if (P.stretch > 0.02) { ay -= 1.2 * P.stretch; az += 0.6 * P.stretch; }
    var r = ik3(hip, v3(ax, ay, az), 26.8, 24.6, v3(side * 0.28, 0, 1));
    var ank = r.hand, toe = v3(ank.x + side * 0.3, ank.y - 2.2, ank.z + 2.4);
    return { hip: hip, knee: r.elbow, ankle: ank, toe: toe, side: side, free: free };
  }
  var legR = legPose(-1, false), legL = legPose(1, true);

  // skirt rings
  var N = 12, waist = [], hem = [];
  var wRx = 6.1, wRz = 4.1, wY = 9.2 + chestY * 0.3;
  var hRx = 13.2 + 5.8 * P.spread + 1.2 * P.curl, hRz = 8.8 + 3.2 * P.spread;
  var hY = -14.8 - 2.0 * P.curl + 0.4 * breath + (s === 'fly' ? 1.2 : 0);
  for (var i = 0; i < N; i++) {
    var a = i / N * TAU, ca = Math.cos(a), sa = Math.sin(a);
    waist.push(v3(wRx * ca, wY + Math.sin(a * 2 + t * 1.2) * 0.25, wRz * sa));
    var wv = Math.sin(a * 3 + t * 1.9) * 0.85 + Math.sin(a * 2 - t * 1.3) * 0.5;
    hem.push(v3(hRx * ca + 0.6 * sa * P.spread, hY + wv + 0.8 * sa * P.leanZ, hRz * sa + 0.4 * ca * P.spread));
  }

  // torso rings (for hulls)
  function ring(y, rx, rz, cnt) {
    var arr = [], c2 = cnt || 8;
    for (var j = 0; j < c2; j++) { var an = j / c2 * TAU; arr.push(v3(rx * Math.cos(an), y, rz * Math.sin(an))); }
    return arr;
  }
  var torsoBody = [].concat(ring(22.5, 8.6, 5.2), ring(17, 7.6, 4.8), ring(10, 6.0, 3.9), ring(3.4, 7.2, 4.5), ring(0.2, 5.6, 4.0));
  var torsoSkin = [].concat(ring(30.4, 2.9, 2.5, 6), ring(27.2, 8.8, 4.2), ring(24.2, 8.9, 5.1), ring(21.5, 8.2, 5.0));

  var wings = buildWingsLocal();
  var anchors = {
    backHair: [headPoint(-6.6, 3.4, -10.0), headPoint(-2.3, 4.8, -10.8), headPoint(2.3, 4.8, -10.8), headPoint(6.6, 3.4, -10.0)],
    sideL: headPoint(-9.4, 2.0, 3.0), sideR: headPoint(9.4, 2.0, 3.0),
    trainL: v3(-4.6, 8.2, -4.0), trainR: v3(4.6, 8.2, -4.0),
    wand1: wand.ribA, wand2: wand.ribB
  };
  RIG = {
    headC: HC, HR: HR, HU: HU, HF: HF, chestY: chestY,
    shR: shR, shL: shL, armR: { sh: shR, elbow: armR.elbow, hand: armR.hand }, armL: { sh: shL, elbow: armL.elbow, hand: armL.hand }, handR: handR, handL: handL,
    legR: legR, legL: legL, wand: wand, wings: wings,
    skirtWaist: waist, skirtHem: hem, skirtN: N,
    torsoBody: torsoBody, torsoSkin: torsoSkin, chainAnchors: anchors, breath: breath
  };
}
function updateWorldAnchors() {
  WANCH.head = project(HC.x, HC.y, HC.z);
  WANCH.chest = project(0, 17, 0);
  WANCH.body = project(0, 0, 0);
  WANCH.wandStar = project(RIG.wand.tip.x, RIG.wand.tip.y, RIG.wand.tip.z);
  var best = null;
  for (var i = 0; i < RIG.wings.length; i++) {
    var w = RIG.wings[i]; if (w.lower) continue;
    var p = project(w.tip.x, w.tip.y, w.tip.z);
    if (!best || p.z > best.z) best = p;
  }
  WANCH.wingTip = best || WANCH.chest;
}

// ---------------- part painters ----------------
function drawWingItem(i) {
  var w = RIG.wings[i], pts = [], spts = [], k;
  for (k = 0; k < w.pts.length; k++) { var q = w.pts[k]; spts.push(project(q.x, q.y, q.z)); }
  var rootP = project(w.root.x, w.root.y, w.root.z), tipP = project(w.tip.x, w.tip.y, w.tip.z);
  var grad = lin(rootP.x, rootP.y, tipP.x, tipP.y, [[0, rgba(C.wingA, 0.94)], [0.5, rgba(C.wingB, 0.82)], [1, rgba(C.wingC, 0.72)]]);
  fillShape(spts, grad, rgba(C.inkSoft, 0.78), lwPx(1.05), 0.96, true);
  // inner sheen
  if (LOD < 2) {
    var cs = project(w.anchor.x, w.anchor.y, w.anchor.z);
    glow(cs.x, cs.y, 8 * scale * cs.p, '#ffffff', 0.14);
  }
  if (LOD < 2) {
    for (k = 0; k < w.veins.length; k++) {
      var a = project(w.veins[k][0].x, w.veins[k][0].y, w.veins[k][0].z), b = project(w.veins[k][1].x, w.veins[k][1].y, w.veins[k][1].z);
      strokeShape([a, b], rgba('#ffffff', 0.66), lwPx(0.68 * scale * a.p), 1, false, false);
    }
  }
  if (LOD === 0) {
    var tw = 0.6 + 0.4 * Math.sin(time * 2.7 + i * 1.7 + wingPhase * 0.3);
    drawSparkle(tipP.x - 2 * scale, tipP.y - 2 * scale, (1.2 + 0.5 * tw) * scale * tipP.p, time * 0.5 + i, '#ffffff', 0.5 + 0.35 * tw, 0.18);
  }
}
function chainWidthsPx(ch, pts) {
  var arr = [];
  for (var i = 0; i < pts.length; i++) { var w = ch.widths[Math.min(i, ch.widths.length - 1)]; arr.push(w * scale * pts[i].p); }
  return arr;
}
function drawChainItem(ch, kind) {
  var n = ch.n, pts = [], local = [], i;
  for (i = 0; i < n; i++) {
    var j = i * 3, lp = { x: ch.pts[j], y: ch.pts[j + 1], z: ch.pts[j + 2] };
    local.push(lp); pts.push(project(lp.x, lp.y, lp.z));
  }
  var widths = chainWidthsPx(ch, pts), a = pts[0], b = pts[n - 1], mid = pts[(n >> 1)];
  var grad, edge = rgba(C.ink, 0.5);
  if (kind === 'back' || kind === 'side') {
    grad = lin(a.x, a.y, b.x, b.y, [[0, rgba(C.hairL, 0.98)], [0.4, rgba(C.hairM, 0.96)], [0.8, rgba(C.hairD, 0.94)], [1, rgba(C.hairS, 0.9)]]);
  } else if (kind === 'train') {
    grad = lin(a.x, a.y, b.x, b.y, [[0, rgba(C.dressB, 0.9)], [0.6, rgba(C.dressH, 0.8)], [1, rgba(C.inner, 0.72)]]);
    edge = rgba(C.inkSoft, 0.45);
  } else {
    grad = lin(a.x, a.y, b.x, b.y, [[0, rgba(C.pink, 0.96)], [0.55, rgba(C.blue, 0.92)], [1, rgba(C.gold, 0.85)]]);
    edge = rgba(C.inkSoft, 0.38);
  }
  screenRibbon(pts, widths, grad, edge, lwPx(0.85 * scale * mid.p), 0.98);
  if (LOD < 2) {
    // center highlight
    var hp = [], start = kind === 'back' || kind === 'side' ? 1 : 0;
    for (i = start; i < n - 1; i++) hp.push(pts[i]);
    if (hp.length >= 2) strokeShape(hp, rgba('#ffffff', kind === 'train' || kind === 'wand' ? 0.32 : 0.26), lwPx(0.55 * scale * mid.p), 1, false, true);
  }
  if (LOD === 0 && (kind === 'train' || kind === 'wand')) {
    var w = 0.55 + 0.4 * Math.sin(time * 2.4 + mid.x * 0.01);
    drawSparkle(b.x, b.y, widths[widths.length - 1] * 2.2 + 0.8 * scale, time * 0.7, kind === 'train' ? C.gold : C.pink, 0.55 + 0.3 * w, 0.18);
  }
}
function drawSkirtPanel(i) {
  var N = RIG.skirtN, k = (i + 1) % N;
  var lw0 = RIG.skirtWaist[i], lw1 = RIG.skirtWaist[k], lh0 = RIG.skirtHem[i], lh1 = RIG.skirtHem[k];
  var w0 = project(lw0.x, lw0.y, lw0.z), w1 = project(lw1.x, lw1.y, lw1.z), h1 = project(lh1.x, lh1.y, lh1.z), h0 = project(lh0.x, lh0.y, lh0.z);
  var pts = [w0, w1, h1, h0];
  if (polyArea2(pts) < 1.2) return;
  var topX = (w0.x + w1.x) * 0.5, topY = (w0.y + w1.y) * 0.5, botX = (h0.x + h1.x) * 0.5, botY = (h0.y + h1.y) * 0.5;
  var zc = (w0.z + w1.z + h0.z + h1.z) * 0.25;
  var bright = zc > 0 ? 1 : 0.84;
  var grad = lin(topX, topY, botX, botY, [
    [0, rgba(C.dressT, 0.98 * bright)], [0.34, rgba(C.dressM, 0.97 * bright)], [0.68, rgba(C.dressB, 0.95 * bright)],
    [0.86, rgba(C.innerD, 0.9 * bright)], [1, rgba(C.inner, 0.86 * bright)]
  ]);
  fillShape(pts, grad, rgba(C.ink, 0.46), lwPx(0.78 * scale * ((w0.p + h0.p) * 0.5)), 0.98, false);
  if (LOD < 2) {
    strokeShape([w0, h0], rgba('#ffffff', 0.13), lwPx(0.45 * scale * w0.p), 1, false, false);
    strokeShape([h0, h1], rgba(C.silver, 0.78), lwPx(0.75 * scale * h0.p), 1, false, false);
  }
  if (LOD === 0) {
    var tw = 0.5 + 0.5 * Math.sin(time * 2.1 + i * 1.7);
    var sx = lerp(h0.x, h1.x, 0.5), sy = lerp(h0.y, h1.y, 0.5) - 2 * scale * h0.p;
    drawSparkle(sx, sy, (0.9 + 0.55 * tw) * scale * h0.p, time * 0.3 + i, i % 3 === 0 ? C.gold : (i % 3 === 1 ? C.blue : C.pink), 0.35 + 0.4 * tw, 0.18);
  }
}
function drawLegItem(sideIdx) {
  var L = sideIdx === 0 ? RIG.legR : RIG.legL;
  var pts = [project(L.hip.x, L.hip.y, L.hip.z), project(L.knee.x, L.knee.y, L.knee.z), project(L.ankle.x, L.ankle.y, L.ankle.z), project(L.toe.x, L.toe.y, L.toe.z)];
  var pp = pts[2].p;
  var widths = [6.2 * scale * pts[0].p, 5.3 * scale * pts[1].p, 3.9 * scale * pts[2].p, 2.9 * scale * pts[3].p];
  var grad = lin(pts[0].x, pts[0].y, pts[3].x, pts[3].y, [[0, rgba(C.skinHi, 1)], [0.5, rgba(C.skinM, 1)], [1, rgba(C.skinD, 1)]]);
  screenRibbon(pts, widths, grad, rgba(C.ink, 0.5), lwPx(0.85 * scale * pp), 1);
  // foot
  drawCircle(pts[3].x, pts[3].y, 2.8 * scale * pts[3].p, C.skinM, 1);
  c.globalAlpha = 1; c.beginPath(); c.arc(pts[3].x, pts[3].y, 2.8 * scale * pts[3].p, 0, TAU); c.strokeStyle = rgba(C.ink, 0.45); c.lineWidth = lwPx(0.8 * scale * pp); c.stroke();
  if (LOD < 2) {
    var b = pts[2];
    strokeShape([{ x: b.x - 2.4 * scale * pp, y: b.y }, { x: b.x + 2.4 * scale * pp, y: b.y }], rgba(C.silver, 0.95), lwPx(1.0 * scale * pp), 1, false, false);
    if (LOD === 0) drawSparkle(b.x + 2.6 * scale * pp, b.y + 2.2 * scale * pp, 1.2 * scale * pp, Math.sin(time * 3.2 + L.side) * 0.5, C.gold, 0.9, 0.18);
  }
}
function drawArmItem(sideIdx) {
  var A = sideIdx === 0 ? RIG.armR : RIG.armL;
  var sh = project(A.sh.x, A.sh.y, A.sh.z), el = project(A.elbow.x, A.elbow.y, A.elbow.z), hd = project(A.hand.x, A.hand.y, A.hand.z);
  var pts = [sh, el, hd], pp = hd.p;
  // sheer upper drape
  if (LOD < 2) {
    var drape = lin(sh.x, sh.y, el.x, el.y, [[0, rgba(C.blue, 0.32)], [1, rgba(C.pink, 0.18)]]);
    screenRibbon([sh, el], [6.8 * scale * sh.p, 4.4 * scale * el.p], drape, rgba(C.inkSoft, 0.25), lwPx(0.65 * scale * pp), 0.9);
  }
  var widths = [5.3 * scale * sh.p, 4.4 * scale * el.p, 3.3 * scale * hd.p];
  var grad = lin(sh.x, sh.y, hd.x, hd.y, [[0, rgba(C.skinHi, 1)], [0.55, rgba(C.skinM, 1)], [1, rgba(C.skinD, 1)]]);
  screenRibbon(pts, widths, grad, rgba(C.ink, 0.5), lwPx(0.82 * scale * pp), 1);
  // hand
  var hr = 2.85 * scale * hd.p;
  drawCircle(hd.x, hd.y, hr, C.skinM, 1);
  c.beginPath(); c.arc(hd.x, hd.y, hr, 0, TAU); c.strokeStyle = rgba(C.ink, 0.45); c.lineWidth = lwPx(0.75 * scale * pp); c.stroke();
  if (LOD === 0) {
    // fingers tiny strokes
    var ang = Math.atan2(hd.y - el.y, hd.x - el.x);
    for (var f = -1; f <= 1; f++) {
      var fa = ang + f * 0.32;
      strokeShape([{ x: hd.x + Math.cos(fa) * hr * 0.7, y: hd.y + Math.sin(fa) * hr * 0.7 }, { x: hd.x + Math.cos(fa) * hr * 1.55, y: hd.y + Math.sin(fa) * hr * 1.55 }], rgba(C.skinD, 0.9), lwPx(0.7 * scale * pp), 1, false, false);
    }
  }
  if (LOD < 2) {
    var wx = lerp(sh.x, hd.x, 0.78), wy = lerp(sh.y, hd.y, 0.78);
    strokeShape([{ x: wx - 1.6 * scale * pp, y: wy - 0.8 * scale * pp }, { x: wx + 1.6 * scale * pp, y: wy + 0.8 * scale * pp }], rgba(C.silver, 0.95), lwPx(0.95 * scale * pp), 1, false, false);
  }
}
function drawWandItem() {
  var w = RIG.wand, bot = project(w.bot.x, w.bot.y, w.bot.z), top = project(w.top.x, w.top.y, w.top.z), cres = project(w.cres.x, w.cres.y, w.cres.z), tip = project(w.tip.x, w.tip.y, w.tip.z), bow = project(w.bow.x, w.bow.y, w.bow.z);
  var pp = top.p;
  // shaft as tapered ribbon
  var grad = lin(bot.x, bot.y, top.x, top.y, [[0, rgba(C.silverD, 1)], [0.45, rgba(C.silver, 1)], [1, rgba('#ffffff', 1)]]);
  screenRibbon([bot, top], [1.6 * scale * bot.p, 1.9 * scale * top.p], grad, rgba(C.ink, 0.48), lwPx(0.72 * scale * pp), 1);
  // bottom crystal
  if (LOD < 2) drawSparkle(bot.x, bot.y - 1.2 * scale * pp, 2.6 * scale * bot.p, 0.2, C.gem, 0.9, 0.3);
  // crescent
  var ang = Math.atan2(tip.y - cres.y, tip.x - cres.x), R = 8.6 * scale * pp, rIn = R * 0.6, i, t, pts = [];
  var a0 = ang + 0.86, a1 = ang + TAU - 0.86;
  for (i = 0; i <= 11; i++) { t = lerp(a0, a1, i / 11); pts.push({ x: cres.x + Math.cos(t) * R, y: cres.y + Math.sin(t) * R }); }
  for (i = 11; i >= 0; i--) { t = lerp(a0 + 0.3, a1 - 0.3, i / 11); pts.push({ x: cres.x + Math.cos(t) * rIn, y: cres.y + Math.sin(t) * rIn }); }
  var mg = lin(cres.x - R, cres.y - R, cres.x + R, cres.y + R, [[0, C.moonHi], [0.5, C.moonMid], [1, C.moonLo]]);
  fillShape(pts, mg, rgba(C.ink, 0.55), lwPx(0.8 * scale * pp), 1, false);
  // star at tip
  var tw = 0.5 + 0.5 * Math.sin(time * 2.6);
  var glowK = (stateName === 'twinkle' || stateName === 'cast' || FA.idleGlint > 0 || (play && play.name === 'minicast')) ? 1 : 0;
  if (glowK) glow(tip.x, tip.y, (11 + 3 * tw) * scale * pp, C.gold, 0.34);
  drawSparkle(tip.x, tip.y, 6.2 * scale * pp * (1 + 0.08 * tw), time * 0.6, C.gold, 1, 0.24);
  drawSparkle(tip.x, tip.y, 3.2 * scale * pp, -time * 0.4, '#ffffff', 0.95, 0.22);
  // bow
  if (LOD < 2) {
    var ba = ang + PI * 0.5;
    for (var sg = -1; sg <= 1; sg += 2) {
      c.save(); c.translate(bow.x, bow.y); c.rotate(ba + sg * 0.55); c.beginPath(); c.ellipse(0, sg * 3.1 * scale * pp, 2.2 * scale * pp, 1.25 * scale * pp, 0, 0, TAU); c.fillStyle = rgba(C.pink, 0.95); c.fill(); c.strokeStyle = rgba(C.ink, 0.4); c.lineWidth = lwPx(0.65 * scale * pp); c.stroke(); c.restore();
    }
    drawCircle(bow.x, bow.y, 1.15 * scale * pp, C.gold, 1);
  }
  // idle glint stars
  if (glowK && LOD < 2) {
    for (var q = 0; q < 2; q++) {
      var ga = time * 2.2 + q * PI, gr = (8 + q * 2) * scale * pp;
      drawSparkle(tip.x + Math.cos(ga) * gr, tip.y + Math.sin(ga) * gr * 0.7, (1.0 + 0.4 * tw) * scale * pp, ga, q ? C.pink : C.blue, 0.55 + 0.35 * tw, 0.18);
    }
  }
}
function ringProjected(y, rx, rz, cnt) {
  var arr = [];
  for (var j = 0; j < cnt; j++) { var an = j / cnt * TAU; var p = project(rx * Math.cos(an), y, rz * Math.sin(an)); arr.push(p); }
  return arr;
}
function drawTorsoItem() {
  // neck + upper chest skin hull
  var skinPts = [];
  for (var i = 0; i < RIG.torsoSkin.length; i++) { var q = RIG.torsoSkin[i]; skinPts.push(project(q.x, q.y, q.z)); }
  var hullS = convexHull(skinPts);
  var pTop = project(0, 30.5, 0), pBot = project(0, 3, 0), pp = pTop.p;
  var skinG = lin(pTop.x, pTop.y, pBot.x, pBot.y, [[0, rgba(C.skinHi, 1)], [0.55, rgba(C.skinM, 1)], [1, rgba(C.skinD, 1)]]);
  fillShape(hullS, skinG, rgba(C.ink, 0.42), lwPx(0.85 * scale * pp), 1, false);
  // bodice hull
  var bodyPts = [];
  for (i = 0; i < RIG.torsoBody.length; i++) { var b = RIG.torsoBody[i]; bodyPts.push(project(b.x, b.y, b.z)); }
  var hullB = convexHull(bodyPts);
  var chestP = project(0, 24, 0), hipP = project(0, 1, 0);
  var dressG = lin(chestP.x, chestP.y, hipP.x, hipP.y, [[0, C.dressT], [0.38, C.dressM], [0.74, C.dressB], [1, C.dressM]]);
  fillShape(hullB, dressG, rgba(C.ink, 0.62), lwPx(1.0 * scale * pp), 1, false);
  // facing weights in view space
  var fw = clamp(rotVec(0, 0, 1).z * 1.8, 0, 1), bw = clamp(-rotVec(0, 0, 1).z * 1.8, 0, 1);
  var yW = 30;
  if (fw > 0.04) {
    // sweetheart neckline (skin patch on front surface)
    var nl = [], nlAz = [-0.84, -0.62, -0.4, -0.21, 0, 0.21, 0.4, 0.62, 0.84], nlY = [26.6, 23.7, 21.9, 20.8, 20.2, 20.8, 21.9, 23.7, 26.6];
    for (i = 0; i < nlAz.length; i++) { var a = nlAz[i]; nl.push(project(8.7 * Math.sin(a), nlY[i], 4.9 * Math.cos(a) + 0.5)); }
    var nlG = lin(nl[4].x, nl[4].y - 10 * scale, nl[4].x, nl[4].y + 10 * scale, [[0, rgba(C.skinHi, 1)], [1, rgba(C.skinM, 1)]]);
    fillShape(nl, nlG, rgba(C.ink, 0.36), lwPx(0.75 * scale * pp), fw, true);
    // silver neckline trim
    if (LOD < 2) strokeShape(nl, rgba(C.silver, 0.92), lwPx(0.95 * scale * pp), fw, false, true);
    // brooch + chest star
    var bro = project(0, 18.8, 5.5);
    drawSparkle(bro.x, bro.y, 2.5 * scale * bro.p, 0.2, C.gold, fw, 0.26);
    drawCircle(bro.x, bro.y, 1.15 * scale * bro.p, C.gem, fw);
    if (LOD === 0) {
      for (i = -2; i <= 2; i++) { if (i === 0) continue; var st = project(i * 2.0, 17.8 + (Math.abs(i) === 1 ? 1.2 : 2.2), 4.4 * Math.cos(i * 0.38) + 0.6); drawSparkle(st.x, st.y, 0.95 * scale * st.p, time * 0.4 + i, i % 2 ? C.pink : C.blue, 0.7 * fw, 0.2); }
    }
    // waist belt
    var belt = [];
    for (i = -3; i <= 3; i++) { var a2 = i * 0.32; belt.push(project(5.6 * Math.sin(a2), 10.0, 3.8 * Math.cos(a2) + 0.4)); }
    strokeShape(belt, rgba(C.silver, 0.9), lwPx(1.3 * scale * pp), fw, false, true);
    drawCircle(project(0, 10.0, 4.4).x, project(0, 10.0, 4.4).y, 1.35 * scale * pp, C.gold, fw);
    // collar/choker at neck
    var ck = project(0, 29.3, 1.8);
    c.save(); c.translate(ck.x, ck.y); c.rotate(roll * 0.3); c.beginPath(); c.ellipse(0, 0, 4.1 * scale * ck.p, 1.25 * scale * ck.p, 0, 0, TAU); c.strokeStyle = rgba(C.silver, 0.95); c.lineWidth = lwPx(1.0 * scale * ck.p); c.stroke(); c.restore();
    drawSparkle(ck.x, ck.y + 1.4 * scale * ck.p, 1.5 * scale * ck.p, time * 0.5, C.gold, fw, 0.2);
  }
  if (bw > 0.05) {
    // back lacing + bow
    for (i = 0; i < 4; i++) {
      var yy = 14 + i * 2.6, a3 = project(-3.6, yy, -4.7), b3 = project(3.6, yy + 1.6, -4.7);
      strokeShape([a3, b3], rgba(C.silver, 0.7), lwPx(0.8 * scale * pp), bw, false, false);
    }
    var bwP = project(0, 9.6, -4.4);
    for (var bs = -1; bs <= 1; bs += 2) drawCircle(bwP.x + bs * 2.0 * scale * pp, bwP.y, 1.8 * scale * pp, rgba(C.dressH, 0.95), bw);
  }
  if (LOD < 2 && fw > 0.05) {
    // side shading curves on bodice
    strokeShape([project(-6.8, 22, 2.2), project(-5.4, 15, 3.2), project(-4.8, 10.2, 3.4)], rgba(C.ink, 0.28), lwPx(1.2 * scale * pp), fw, false, true);
    strokeShape([project(6.8, 22, 2.2), project(5.4, 15, 3.2), project(4.8, 10.2, 3.4)], rgba(C.ink, 0.28), lwPx(1.2 * scale * pp), fw, false, true);
  }
}

function eyeChart(az0, el0, u, v) { return hpj(az0 + u, el0 + v, 1.0); }
function drawEye(az0, el0, side, hpP, headFace) {
  if (headFace <= -0.16) return;
  var c3 = headSurf(az0, el0, 1.0), cp = project(c3.x, c3.y, c3.z);
  var vis = clamp((cp.z - hpP.z + 2.0) / 3.2, 0, 1) * clamp((headFace + 0.16) / 0.16, 0, 1);
  if (vis <= 0.04) return;
  var pp = cp.p, open = clamp(1 - P.sleepy * 0.94 - FA.blinkK * 0.96 + P.surprise * 0.1, 0.045, 1.22), happy = P.happy, aw = 0.29, ah = 0.215;
  var lashW = lwPx((LOD === 2 ? 1.05 : 1.25) * scale * pp);
  // smooth/m2 closed or smiling eye
  if (open < 0.2 || happy > 0.68) {
    var arc = [], closed = open < 0.2, n = 7, k, t, uu, vv;
    for (k = 0; k < n; k++) {
      t = k / (n - 1) * 2 - 1; uu = t * aw * 1.02;
      if (closed) vv = -0.02 - 0.075 * (1 - t * t) * (1 - P.sleepy * 0.2) + (P.happy - 0.2) * 0.02;
      else vv = 0.02 + 0.135 * (1 - t * t) - 0.025;
      arc.push(eyeChart(az0, el0, uu, vv));
    }
    strokeShape(arc, rgba(C.lash, 0.95 * vis), lashW, 1, false, true);
    if (!closed) {
      // smile eye lower lash + blush-like glow
      strokeShape([eyeChart(az0, el0, -aw * 0.6, 0.0), eyeChart(az0, el0, 0, 0.035), eyeChart(az0, el0, aw * 0.6, 0.0)], rgba(C.lash, 0.32 * vis), lwPx(0.7 * scale * pp), 1, false, true);
    }
    // lash flick
    var fl = eyeChart(az0, el0, side * aw * 0.95, closed ? 0.08 : 0.12), fl2 = eyeChart(az0, el0, side * aw * 1.32, closed ? 0.18 : 0.22);
    strokeShape([fl, fl2], rgba(C.lash, 0.9 * vis), lashW * 0.8, 1, false, false);
    return;
  }
  // eye white
  var white = [], k2, a, u2, v2;
  for (k2 = 0; k2 < 12; k2++) {
    a = k2 / 12 * TAU; u2 = Math.cos(a) * aw; v2 = Math.sin(a) * ah * open;
    if (Math.sin(a) > 0.35) u2 *= 1.05;
    white.push(eyeChart(az0, el0, u2, v2));
  }
  var whiteG = lin(cp.x, cp.y - ah * open * scale * pp, cp.x, cp.y + ah * open * scale * pp, [[0, rgba('#b9c5e8', 0.95 * vis)], [0.3, rgba('#ffffff', 0.98 * vis)], [1, rgba('#f4f8ff', 0.96 * vis)]]);
  fillShape(white, whiteG, rgba(C.lash, 0.42 * vis), lwPx(0.55 * scale * pp), 1, true);
  // iris (gaze offset)
  var gx = FA.gazeX * 0.105, gy = FA.gazeY * 0.085, irx = 0.155, iry = 0.175 * open, ip = [], k3;
  for (k3 = 0; k3 < 10; k3++) { a = k3 / 10 * TAU; ip.push(eyeChart(az0 + gx, el0 + gy, Math.cos(a) * irx, Math.sin(a) * iry)); }
  var ic = eyeChart(az0 + gx, el0 + gy, 0, 0);
  var irisG = lin(ic.x, ic.y - iry * scale * pp, ic.x, ic.y + iry * scale * pp, [[0, rgba('#242a86', 0.98 * vis)], [0.45, rgba('#3c5bd2', 0.98 * vis)], [0.8, rgba('#78c3ff', 0.98 * vis)], [1, rgba('#c7f2ff', 0.98 * vis)]]);
  fillShape(ip, irisG, rgba(C.lash, 0.55 * vis), lwPx(0.55 * scale * pp), 1, true);
  // pupil
  var pup = [], pr = 0.07 + 0.035 * P.surprise - 0.015 * P.sleepy;
  for (k3 = 0; k3 < 8; k3++) { a = k3 / 8 * TAU; pup.push(eyeChart(az0 + gx, el0 + gy, Math.cos(a) * pr, Math.sin(a) * pr * 1.1 * open)); }
  fillShape(pup, rgba('#161a4e', 0.96 * vis), null, 0, 1, true);
  // highlights
  var h1 = eyeChart(az0 + gx - 0.055, el0 + gy + 0.075 * open, 0, 0), h2 = eyeChart(az0 + gx + 0.06, el0 + gy - 0.085 * open, 0, 0);
  drawCircle(h1.x, h1.y, Math.max(0.8, 0.075 * scale * pp), rgba('#ffffff', 0.98 * vis), 1);
  drawCircle(h2.x, h2.y, Math.max(0.55, 0.037 * scale * pp), rgba('#e8fbff', 0.92 * vis), 1);
  // upper lash (heavy)
  var lash = [], k4;
  for (k4 = 0; k4 < 8; k4++) {
    var tt = k4 / 7 * 2 - 1; uu = tt * aw * (1.03 + 0.02 * tt); vv = ah * open * Math.sqrt(Math.max(0, 1 - tt * tt * 0.92)) + 0.012;
    lash.push(eyeChart(az0, el0, uu, vv));
  }
  strokeShape(lash, rgba(C.lash, 0.96 * vis), lashW, 1, false, true);
  var flick = eyeChart(az0, el0, side * aw * 1.0, ah * open * 0.35 + 0.02), flick2 = eyeChart(az0, el0, side * aw * 1.36, ah * open * 0.34 + 0.13);
  strokeShape([flick, flick2], rgba(C.lash, 0.92 * vis), lashW * 0.85, 1, false, false);
  // lower lash hint
  if (LOD < 2) strokeShape([eyeChart(az0, el0, -aw * 0.65, -ah * open * 0.92), eyeChart(az0, el0, 0, -ah * open * 1.02), eyeChart(az0, el0, aw * 0.65, -ah * open * 0.92)], rgba(C.lash, 0.32 * vis), lwPx(0.55 * scale * pp), 1, false, true);
  // brow
  var browY = 0.36 + 0.03 * P.surprise + 0.04 * P.happy;
  var brow = [eyeChart(az0, el0, -aw * 0.95, browY - 0.015), eyeChart(az0, el0, -aw * 0.15, browY + 0.035), eyeChart(az0, el0, aw * 0.95, browY + 0.01)];
  strokeShape(brow, rgba(C.brow, 0.85 * vis), lwPx(0.8 * scale * pp), 1, false, true);
}

function drawHeadItem() {
  var hp = project(HC.x, HC.y, HC.z), pp = hp.p, R = 14.5 * scale * pp;
  var faceZ = rotVec(HF.x, HF.y, HF.z).z, headFace = faceZ;
  // hair cap / sphere silhouette
  var hairG = rad(hp.x - R * 0.3, hp.y - R * 0.34, R * 0.12, hp.x, hp.y + R * 0.15, R * 1.16, [[0, C.hairHi], [0.34, C.hairL], [0.7, C.hairM], [1, C.hairD]]);
  c.beginPath(); c.arc(hp.x, hp.y, R, 0, TAU); c.fillStyle = hairG; c.fill();
  c.strokeStyle = rgba(C.ink, 0.58); c.lineWidth = lwPx(1.05 * scale * pp); c.stroke();
  // back hair inner strands when facing away
  if (headFace < -0.08 && LOD < 2) {
    var backStrand = [], k;
    for (k = 0; k < 4; k++) {
      var ox = (-0.42 + k * 0.28) * R;
      var p1 = headPoint(ox, 6, -9.6), p2 = headPoint(ox * 1.2, -6, -10.2);
      var sp1 = project(p1.x, p1.y, p1.z), sp2 = project(p2.x, p2.y, p2.z);
      strokeShape([sp1, sp2], rgba(C.hairHi, 0.55), lwPx(1.1 * scale * pp), 1, false, true);
    }
  }
  if (headFace > -0.16) {
    if (headFace > 0.001) {
    // face patch on ellipsoid
    var patch = [], k2, a;
    for (k2 = 0; k2 < 18; k2++) { a = k2 / 18 * TAU; patch.push(hpj(Math.sin(a) * 0.99, Math.cos(a) * 0.73 - 0.12, 1.0)); }
    var faceTop = hpj(0, 0.52, 1.0), faceBot = hpj(0, -0.82, 1.0);
    var skinG = lin(faceTop.x - R * 0.4, faceTop.y, faceBot.x + R * 0.3, faceBot.y, [[0, rgba(C.skinHi, 1)], [0.52, rgba(C.skinM, 1)], [1, rgba(C.skinD, 1)]]);
    fillShape(patch, skinG, rgba('#c88f92', 0.3), lwPx(0.55 * scale * pp), 1, true);
    // blush
    var blushA = clamp(P.blush + P.happy * 0.2, 0, 1) * 0.42;
    for (var bs = -1; bs <= 1; bs += 2) {
      var bl = [], k5;
      for (k5 = 0; k5 < 8; k5++) { a = k5 / 8 * TAU; bl.push(eyeChart(bs * 0.58, -0.3, bs * 0.16 * Math.cos(a) + 0.02, 0.075 * Math.sin(a))); }
      var bcp = eyeChart(bs * 0.58, -0.3, 0, 0);
      if ((bcp.z - hp.z + 2) > 0) fillShape(bl, rgba(C.blush, blushA), null, 0, 1, true);
    }
    }
    // eyes
    drawEye(-0.36, -0.02, -1, hp, headFace);
    drawEye(0.36, -0.02, 1, hp, headFace);
    if (headFace > 0.02) {
    // nose
    var np = hpj(0, -0.26, 1.0);
    drawCircle(np.x, np.y, Math.max(0.55, 0.032 * R), rgba('#d79f97', 0.75), 1);
    // mouth
    var mo = clamp(P.mouthOpen + P.yawn, 0, 1.4), mpC = hpj(0, -0.49, 1.0);
    if (mo > 0.16) {
      var mouth = [], k6, t, mu, mv;
      for (k6 = 0; k6 < 10; k6++) {
        a = k6 / 10 * TAU;
        mu = Math.cos(a) * (0.2 + 0.06 * P.yawn); mv = Math.sin(a) * (0.075 + 0.2 * mo);
        mouth.push(eyeChart(0, -0.49, mu, mv));
      }
      fillShape(mouth, rgba('#7b3551', 0.95), rgba(C.lip, 0.85), lwPx(0.75 * scale * pp), 1, true);
      var tongue = [];
      for (k6 = 0; k6 < 8; k6++) { a = PI + k6 / 8 * PI; tongue.push(eyeChart(0, -0.49, Math.cos(a) * 0.115, -0.02 + Math.sin(a) * (0.045 + 0.09 * mo))); }
      fillShape(tongue, rgba('#f08c9c', 0.9), null, 0, 1, true);
    } else {
      var smile = [], k7;
      for (k7 = 0; k7 < 7; k7++) { t = k7 / 6 * 2 - 1; smile.push(eyeChart(0, -0.48, t * 0.23, 0.035 + 0.085 * t * t * (0.35 + P.happy * 0.9))); }
      strokeShape(smile, rgba(C.lip, 0.95), lwPx(1.0 * scale * pp), 1, false, true);
    }
    // bangs (3D surface clumps) cover forehead
    if (headFace > 0.06) {
      var clumps = [[-1.0, -0.64, 0.0, 0.30], [-0.72, -0.28, -0.06, 0.12], [-0.38, 0.04, -0.02, 0.2], [0.02, 0.4, 0.07, 0.09], [0.38, 0.72, 0.02, 0.23], [0.7, 1.0, 0.08, 0.34]];
      for (var ci = 0; ci < clumps.length; ci++) {
        var cl = clumps[ci], azL = cl[0], azR = cl[1], sh = cl[2], tipEl = cl[3], pts = [];
        var kk = 1.025, midAz = (azL + azR) * 0.5;
        pts.push(hpj(azL, 0.86, kk)); pts.push(hpj(azR, 0.86, kk));
        pts.push(hpj(lerp(azR, midAz, 0.25), 0.55, kk)); pts.push(hpj(midAz + sh, tipEl, kk));
        pts.push(hpj(lerp(azL, midAz, 0.3), 0.52, kk));
        var gTop = hpj(midAz, 0.8, kk), gTip = hpj(midAz + sh, tipEl, kk);
        var bg = lin(gTop.x, gTop.y, gTip.x, gTip.y, [[0, rgba(C.hairHi, 1)], [0.55, rgba(C.hairL, 0.98)], [1, rgba(C.hairM, 0.97)]]);
        fillShape(pts, bg, rgba(C.inkSoft, 0.62), lwPx(0.7 * scale * pp), 0.98, true);
      }
      // center highlight streak
      if (LOD < 2) {
        var hpts = [hpj(-0.5, 0.7, 1.03), hpj(-0.15, 0.62, 1.03), hpj(0.22, 0.64, 1.03)];
        strokeShape(hpts, rgba('#ffffff', 0.62), lwPx(1.2 * scale * pp), 1, false, true);
      }
    }
    // hairpin star
    if (LOD < 2) {
      var pin = hpj(0.55, 0.52, 1.08);
      drawSparkle(pin.x, pin.y, 2.4 * scale * pin.p, 0.2, C.gold, 1, 0.24);
      drawSparkle(pin.x, pin.y, 1.2 * scale * pin.p, 0, '#ffffff', 0.95, 0.2);
    }
    }
  }
  // ears (3D side points)
  for (var es = -1; es <= 1; es += 2) {
    var ep3 = headPoint(es * HEAD_RX * 1.0, -0.4, -0.4), ep = project(ep3.x, ep3.y, ep3.z);
    var tw = (es < 0 ? FA.earTwL : FA.earTwR) * 0.45 + 0.12;
    var upP = project(ep3.x + HU.x * 5, ep3.y + HU.y * 5, ep3.z + HU.z * 5);
    var ux = upP.x - ep.x, uy = upP.y - ep.y, ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
    var nx = -uy, ny = ux, el = 4.4 * scale * ep.p, ew = 2.1 * scale * ep.p;
    var tipx = ep.x + ux * el * 0.85 + es * nx * ew * tw, tipy = ep.y + uy * el * 0.85 + es * ny * ew * tw;
    var earPts = [ep, { x: tipx, y: tipy }, { x: ep.x + es * nx * ew * 1.25 + ux * el * 0.35, y: ep.y + es * ny * ew * 1.25 + uy * el * 0.35 }];
    fillShape(earPts, rgba(C.skinM, 1), rgba(C.ink, 0.5), lwPx(0.8 * scale * ep.p), 1, true);
    if (LOD < 2) strokeShape([ep, { x: lerp(ep.x, tipx, 0.72), y: lerp(ep.y, tipy, 0.72) }], rgba(C.blush, 0.6), lwPx(0.8 * scale * ep.p), 1, false, false);
    // earring
    if (LOD < 2) {
      var sw = Math.sin(time * 2.6 + es) * 0.25 + clamp(vx / (900 * scale), -1, 1) * 0.2;
      var e0 = { x: tipx - ux * el * 0.4, y: tipy - uy * el * 0.4 }, e1 = { x: e0.x + sw * 5 * scale * ep.p, y: e0.y + 4.6 * scale * ep.p };
      strokeShape([e0, e1], rgba(C.silver, 0.95), lwPx(0.8 * scale * ep.p), 1, false, false);
      drawSparkle(e1.x, e1.y + 0.8 * scale * ep.p, 1.35 * scale * ep.p, sw, C.gold, 0.95, 0.22);
    }
  }
  // ahoge
  {
    var b3 = headPoint(0, HEAD_RY * 1.0, 0.2), bp = project(b3.x, b3.y, b3.z);
    var up2 = project(b3.x + HU.x * 6, b3.y + HU.y * 6, b3.z + HU.z * 6);
    var ax = up2.x - bp.x, ay = up2.y - bp.y, al = Math.hypot(ax, ay) || 1; ax /= al; ay /= al;
    var px2 = -ay, py2 = ax, sw2 = Math.sin(time * 2.1 + 0.4) * 2.4 + FA.ahoge * 6 + clamp(vx / (900 * scale), -1, 1) * 3.2;
    var c1 = { x: bp.x + ax * 3.4 * scale * pp + px2 * sw2 * 0.3 * scale, y: bp.y + ay * 3.4 * scale * pp + py2 * sw2 * 0.3 * scale };
    var c2 = { x: bp.x + ax * 7.2 * scale * pp + px2 * sw2 * 0.9 * scale, y: bp.y + ay * 7.2 * scale * pp + py2 * sw2 * 0.9 * scale };
    var tp = { x: bp.x + ax * 6.0 * scale * pp + px2 * sw2 * 1.5 * scale, y: bp.y + ay * 6.0 * scale * pp + py2 * sw2 * 1.5 * scale };
    strokeShape([bp, c1, c2, tp], rgba(C.ink, 0.5), lwPx(2.5 * scale * pp), 1, false, true);
    strokeShape([bp, c1, c2, tp], rgba(C.hairHi, 0.98), lwPx(1.65 * scale * pp), 1, false, true);
  }
  // soft rim light on head
  if (LOD < 2) {
    var rimA = Math.atan2(-1, -0.6);
    c.globalAlpha = 0.28; c.beginPath(); c.arc(hp.x, hp.y, R * 0.93, rimA - 0.5, rimA + 0.5); c.strokeStyle = '#ffffff'; c.lineWidth = lwPx(1.4 * scale * pp); c.lineCap = 'round'; c.stroke(); c.globalAlpha = 1;
  }
}

// ---------------- depth-sorted assemble + render ----------------
function drawFairyItems() {
  var items = [];
  function addItem(anchorLocal, bias, id, fn) {
    var p = project(anchorLocal.x, anchorLocal.y, anchorLocal.z);
    items.push({ k: p.z + bias, id: id, f: fn });
  }
  var i;
  for (i = 0; i < RIG.wings.length; i++) (function (idx) { addItem(RIG.wings[idx].anchor, 0.0, 'w' + idx, function () { drawWingItem(idx); }); })(i);
  for (i = 0; i < chains.backHair.length; i++) (function (idx) {
    var ch = chains.backHair[idx], mid = (ch.n >> 1) * 3;
    addItem({ x: ch.pts[mid], y: ch.pts[mid + 1], z: ch.pts[mid + 2] }, 0.55, 'bh' + idx, function () { drawChainItem(ch, 'back'); });
  })(i);
  (function () { var ch = chains.trainL, mid = (ch.n >> 1) * 3; addItem({ x: ch.pts[mid], y: ch.pts[mid + 1], z: ch.pts[mid + 2] }, 0.2, 'tl', function () { drawChainItem(ch, 'train'); }); })();
  (function () { var ch = chains.trainR, mid = (ch.n >> 1) * 3; addItem({ x: ch.pts[mid], y: ch.pts[mid + 1], z: ch.pts[mid + 2] }, 0.2, 'tr', function () { drawChainItem(ch, 'train'); }); })();
  for (i = 0; i < RIG.skirtN; i++) (function (idx) {
    var a = RIG.skirtWaist[idx], b = RIG.skirtHem[(idx + 1) % RIG.skirtN], c2 = RIG.skirtHem[idx];
    addItem({ x: (a.x + b.x + c2.x) / 3, y: (a.y + b.y + c2.y) / 3, z: (a.z + b.z + c2.z) / 3 }, 2.6, 'sk' + idx, function () { drawSkirtPanel(idx); });
  })(i);
  addItem({ x: (RIG.legR.hip.x + RIG.legR.ankle.x) * 0.5, y: (RIG.legR.hip.y + RIG.legR.ankle.y) * 0.5, z: (RIG.legR.hip.z + RIG.legR.ankle.z) * 0.5 }, 2.9, 'legR', function () { drawLegItem(0); });
  addItem({ x: (RIG.legL.hip.x + RIG.legL.ankle.x) * 0.5, y: (RIG.legL.hip.y + RIG.legL.ankle.y) * 0.5, z: (RIG.legL.hip.z + RIG.legL.ankle.z) * 0.5 }, 2.9, 'legL', function () { drawLegItem(1); });
  addItem({ x: 0, y: 14, z: 0 }, 3.0, 'torso', function () { drawTorsoItem(); });
  addItem({ x: RIG.armL.elbow.x, y: RIG.armL.elbow.y, z: RIG.armL.elbow.z }, 3.6, 'armL', function () { drawArmItem(1); });
  addItem({ x: RIG.armR.elbow.x, y: RIG.armR.elbow.y, z: RIG.armR.elbow.z }, 3.6, 'armR', function () { drawArmItem(0); });
  addItem(RIG.wand.tip, 3.55, 'wand', function () { drawWandItem(); });
  (function () { var ch = chains.wand1, mid = 3; addItem({ x: ch.pts[mid], y: ch.pts[mid + 1], z: ch.pts[mid + 2] }, 4.0, 'wr1', function () { drawChainItem(ch, 'wand'); }); })();
  (function () { var ch = chains.wand2, mid = 3; addItem({ x: ch.pts[mid], y: ch.pts[mid + 1], z: ch.pts[mid + 2] }, 4.0, 'wr2', function () { drawChainItem(ch, 'wand'); }); })();
  (function () { var ch = chains.sideL, mid = (ch.n >> 1) * 3; addItem({ x: ch.pts[mid], y: ch.pts[mid + 1], z: ch.pts[mid + 2] }, 4.2, 'sl', function () { drawChainItem(ch, 'side'); }); })();
  (function () { var ch = chains.sideR, mid = (ch.n >> 1) * 3; addItem({ x: ch.pts[mid], y: ch.pts[mid + 1], z: ch.pts[mid + 2] }, 4.2, 'sr', function () { drawChainItem(ch, 'side'); }); })();
  addItem({ x: HC.x, y: HC.y, z: HC.z }, 4.5, 'head', function () { drawHeadItem(); });
  items.sort(function (a, b) { return a.k - b.k; });
  lastOrder = [];
  var pT = PROFILE ? {} : null;
  for (i = 0; i < items.length; i++) {
    lastOrder.push(items[i].id);
    if (PROFILE) { var ts = nowIe(); items[i].f(); pT[items[i].id] = +(nowIe() - ts).toFixed(2); }
    else items[i].f();
  }
  if (PROFILE) lastItemProfile = pT;
}

// ---------------- world FX ----------------
function drawAuraWorld() {
  var cx = WANCH.chest ? WANCH.chest.x : x, cy = WANCH.chest ? WANCH.chest.y : y - 20 * scale;
  var pulse = 0.5 + 0.5 * Math.sin(time * 2.1), k = stateName === 'sleep' ? 0.5 : 1;
  glow(cx, cy - 4 * scale, (35 + 4 * pulse) * scale, '#BFD8FF', 0.058 * k);
  glow(cx, cy + 3 * scale, (21 + 3 * pulse) * scale, '#D8B8FF', 0.048 * k);
  if (P.wingOpen > 0.6) { glow(cx - 20 * scale, cy + 2 * scale, (14 + 3 * P.wingOpen) * scale, '#CFEBFF', 0.06 * P.wingOpen); glow(cx + 20 * scale, cy + 2 * scale, (14 + 3 * P.wingOpen) * scale, '#FFE4F6', 0.06 * P.wingOpen); }
}
function drawShadowWorld() {
  if (previewMode) return;
  var ground = project(0, -56, 0), a = stateName === 'sleep' || stateName === 'rest' ? 0.2 : 0.13;
  if (!isFinite(ground.x)) return;
  var r = (23 + 4 * P.spread) * scale * 0.78;
  c.save(); c.translate(ground.x, ground.y + 4 * scale); c.scale(1, 0.32); c.beginPath(); c.arc(0, 0, r, 0, TAU);
  c.fillStyle = rad(0, 0, 0, 0, 0, r, [[0, rgba('#4654b8', a)], [0.5, rgba('#4654b8', a * 0.55)], [1, rgba('#4654b8', 0)]]); c.fill(); c.restore();
}
function drawSleepCloud() {
  var a = clamp((P.sleepy - 0.35) / 0.55, 0, 1); if (a <= 0.01) return;
  var s = scale / 1.4375, cx = x, cy = y + 22 * s * scale;
  if (!fxOk(cx, cy, 46 * scale)) return;
  glow(cx, cy, 34 * scale, '#CFE0FF', 0.38 * a);
  var puffs = [[-22, -1, 10], [-10, -5, 12], [4, -6, 13], [17, -3, 11], [26, 0, 8], [-27, 2, 7]];
  for (var i = 0; i < puffs.length; i++) {
    var px = cx + puffs[i][0] * scale, py = cy + puffs[i][1] * scale + Math.sin(time * 1.2 + i) * 0.7 * scale, r = puffs[i][2] * scale * (0.92 + 0.06 * Math.sin(time * 1.4 + i * 1.3));
    c.beginPath(); c.arc(px, py, r, 0, TAU);
    c.fillStyle = rad(px, py - r * 0.3, 0, px, py, r, [[0, rgba('#ffffff', 0.58 * a)], [0.6, rgba('#CFE4FF', 0.4 * a)], [1, rgba('#B9C8FF', 0.14 * a)]]); c.fill();
  }
  for (var j = 0; j < 3; j++) drawSparkle(cx + (-16 + j * 16) * scale, cy - 4 * scale + Math.sin(time * 1.8 + j) * 2 * scale, (1.0 + 0.35 * Math.sin(time * 2.3 + j)) * scale, time * 0.3 + j, '#FFF7D6', 0.6 * a, 0.18);
}
function drawSleepBlanket() {
  var a = clamp((P.sleepy - 0.5) / 0.45, 0, 1); if (a <= 0.01) return;
  var cx = x, cy = y + 13 * scale, puffs = [[-16, 0, 8.5], [-6, 4, 9.5], [7, 4.5, 10], [18, 1.5, 8], [0, -1, 9]];
  if (!fxOk(cx, cy, 38 * scale)) return;
  for (var i = 0; i < puffs.length; i++) {
    var px = cx + puffs[i][0] * scale, py = cy + puffs[i][1] * scale + Math.sin(time * 1.3 + i * 0.8) * 0.6 * scale, r = puffs[i][2] * scale * (0.95 + 0.05 * Math.sin(time * 1.5 + i));
    c.beginPath(); c.arc(px, py, r, 0, TAU);
    c.fillStyle = rad(px, py - r * 0.35, 0, px, py, r, [[0, rgba('#ffffff', 0.74 * a)], [0.55, rgba('#D6E8FF', 0.58 * a)], [1, rgba('#B8C8FF', 0.2 * a)]]); c.fill();
  }
}
function drawAmbientOrbit() {
  if (stateName === 'sleep' || stateName === 'rest' || LOD >= 2) return;
  var s = scale / 1.4375;
  for (var k = 0; k < 3; k++) {
    var ang = time * (0.65 + k * 0.08) + k * TAU / 3, rr = (30 + k * 3.5) * scale;
    var ox = x + Math.cos(ang) * rr, oy = y - 12 * scale + Math.sin(ang) * rr * 0.42 + Math.sin(time * 1.7 + k) * 2.5 * scale;
    if (!fxOk(ox, oy, 6 * s * scale)) continue;
    var tw = 0.55 + 0.45 * Math.sin(time * 2.2 + k * 2.1);
    drawSparkle(ox, oy, (1.0 + 0.45 * tw) * s * scale, ang, k % 2 ? '#FFF7D6' : '#DCEBFF', 0.35 + 0.45 * tw, 0.18);
  }
}
function drawTrailWorld() {
  for (var i = 0; i < trail.length; i++) {
    var p = trail[i], k = p.age / p.life, a = Math.pow(1 - k, 1.45);
    if (!fxOk(p.x, p.y, p.r * 3.2 + 4)) continue;
    if (p.kind === 1) drawSparkle(p.x, p.y, p.r * 2.5 * (0.7 + 0.3 * (1 - k)), p.rot, p.col, a * 0.9, 0.17);
    else { drawCircle(p.x, p.y, p.r * 2.7, p.col, a * 0.28); drawCircle(p.x, p.y, p.r, p.col, a * 0.95); }
  }
}
function drawRingsWorld() {
  for (var i = 0; i < rings.length; i++) {
    var p = rings[i], k = p.age / p.life, e = 1 - Math.pow(1 - k, 2), a = (1 - k) * 0.75, r = lerp(p.r0, p.r1, e);
    if (!fxOk(p.x, p.y, r + p.lw * scale * 2 + 2)) continue;
    c.globalAlpha = a; c.beginPath(); c.arc(p.x, p.y, r, 0, TAU);
    c.strokeStyle = p.col; c.lineWidth = p.lw * scale * (0.5 + 0.5 * (1 - k)); c.stroke(); c.globalAlpha = 1;
  }
}
function drawSparksWorld() {
  for (var i = 0; i < sparks.length; i++) {
    var p = sparks[i], k = p.age / p.life, a = Math.pow(1 - k, 1.25);
    if (!fxOk(p.x, p.y, Math.max(14 * scale, p.r * p.sparkR * 3.2 + 3))) continue;
    if (p.kind === 1) drawSparkle(p.x, p.y, p.r * p.sparkR * (0.7 + 0.3 * (1 - k)), p.rot, p.col, a, 0.17);
    else { drawCircle(p.x, p.y, p.r * 2.5, p.col, a * 0.28); drawCircle(p.x, p.y, p.r, p.col, a * 0.95); }
  }
}
function drawZsWorld() {
  var s = scale / 1.4375;
  for (var i = 0; i < zs.length; i++) {
    var p = zs[i], k = p.age / p.life, a = Math.sin(PI * clamp(k, 0, 1)) * 0.85;
    if (a <= 0.01) continue;
    var sz = p.size * (0.75 + 0.45 * k);
    if (!fxOk(p.x, p.y, sz * 1.6)) continue;
    c.globalAlpha = a; c.strokeStyle = '#EAF2FF'; c.lineWidth = 1.5 * s; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(p.x - sz * 0.6, p.y - sz * 0.62); c.lineTo(p.x + sz * 0.6, p.y - sz * 0.62); c.lineTo(p.x - sz * 0.6, p.y + sz * 0.62); c.lineTo(p.x + sz * 0.6, p.y + sz * 0.62); c.stroke(); c.globalAlpha = 1;
  }
}
function drawDizzyWorld() {
  if (stateName !== 'dizzy' || !WANCH.head) return;
  var h = WANCH.head;
  for (var k = 0; k < 3; k++) {
    var ang = time * 6.5 + k * TAU / 3, px = h.x + Math.cos(ang) * 15 * scale, py = h.y - 13 * scale + Math.sin(ang) * 4.5 * scale;
    if (!fxOk(px, py, 6 * scale)) continue;
    drawSparkle(px, py, (1.9 + 0.4 * Math.sin(time * 9 + k)) * scale, ang, '#FFF7D6', 0.92, 0.18);
  }
}
function drawTwinkleWorld() {
  if (stateName !== 'twinkle' && stateName !== 'cast') return;
  var s = scale / 1.4375, n = stateName === 'twinkle' ? 6 : 4, rr = (stateName === 'twinkle' ? 24 : 18) * scale;
  for (var k = 0; k < n; k++) {
    var a = time * (stateName === 'twinkle' ? 3.8 : 5.2) + k * TAU / n;
    var px = x + Math.cos(a) * rr * (1 + 0.15 * Math.sin(time * 4 + k)), py = y - 18 * scale + Math.sin(a) * rr * 0.62;
    if (!fxOk(px, py, 7 * scale)) continue;
    var twk = 0.6 + 0.4 * Math.sin(time * 6.5 + k * 1.7);
    drawSparkle(px, py, (1.35 + 0.5 * twk) * s * scale, a, k % 2 ? C.pink : C.gold, 0.55 + 0.4 * twk, 0.17);
  }
}
function drawCastWorld() {
  if (!cast) return;
  var s = scale / 1.4375, cst = cast, cx0 = cst.x0, cy0 = cst.y0, cx1 = cst.x1, cy1 = cst.y1, c1x = cst.c1x, c1y = cst.c1y, c2x = cst.c2x, c2y = cst.c2y;
  var fadeAll = cast.t > cst.dur ? Math.max(0, 1 - (cast.t - cst.dur) / 0.35) : 1, uTravel = Math.min(1, cast.t / (cst.dur * 0.62));
  if (uTravel > 0.02) {
    c.globalAlpha = 0.22 * fadeAll; c.strokeStyle = C.gold; c.lineWidth = 1.6 * s * scale; c.lineCap = 'round'; c.beginPath();
    for (var q = 0; q <= 18; q++) { var gp0 = bezPt(cx0, cy0, c1x, c1y, c2x, c2y, cx1, cy1, uTravel * q / 18); if (q === 0) c.moveTo(gp0.x, gp0.y); else c.lineTo(gp0.x, gp0.y); }
    c.stroke(); c.globalAlpha = 1;
  }
  for (var g = 1; g <= 30; g++) {
    var gu = g / 30; if (gu > uTravel + 0.02) break;
    var gp = bezPt(cx0, cy0, c1x, c1y, c2x, c2y, cx1, cy1, gu), ga = (0.14 + 0.36 * (1 - Math.abs(uTravel - gu))) * fadeAll;
    drawCircle(gp.x, gp.y, 1.3 * s * scale, C.gold, ga); drawCircle(gp.x, gp.y, 2.9 * s * scale, C.pink, ga * 0.35);
  }
  var N = cst.combo ? 24 : 18;
  for (var i = 0; i < N; i++) {
    var delay = i * 0.046, tt = (cast.t - delay) / (cst.dur * 0.56);
    if (tt < 0 || tt > 1.6) continue;
    var u = Math.min(1, tt), ease = smooth(u), p = bezPt(cx0, cy0, c1x, c1y, c2x, c2y, cx1, cy1, ease);
    var perp = Math.sin(ease * PI * 3 + i * 1.37) * 13 * scale * (1 - ease * 0.82);
    p.x += cst.nx * perp; p.y += cst.ny * perp;
    var fade = (tt <= 1 ? 1 : Math.max(0, 1 - (tt - 1) / 0.22)) * fadeAll; if (fade <= 0.01) continue;
    var sz = (1.75 + (i % 3) * 0.6) * s * scale * (0.55 + 0.45 * fade);
    drawCircle(p.x, p.y, sz * 2.1, i % 2 ? C.pink : C.gold, 0.22 * fade); drawCircle(p.x, p.y, sz, i % 2 ? '#FFFFFF' : '#FFF7D6', 0.95 * fade);
    if (i % 3 === 0) drawSparkle(p.x, p.y, sz * 2.3, time * 4 + i, '#FFFFFF', 0.88 * fade, 0.17);
  }
  if (cast.t < 0.6) {
    var pr = (10 + cast.t * 95) * s * scale, pa = Math.max(0, 1 - cast.t / 0.6);
    c.globalAlpha = pa * 0.55; c.strokeStyle = C.gold; c.lineWidth = 1.7 * s * scale; c.lineCap = 'round'; c.beginPath(); c.arc(cx0, cy0, pr, 0, TAU); c.stroke();
    c.strokeStyle = C.pink; c.lineWidth = 1.1 * s * scale; c.beginPath(); c.arc(cx0, cy0, pr * 0.62, 0, TAU); c.stroke(); c.globalAlpha = 1;
  }
  if (cast.burst) {
    var bt = cast.t - cst.dur * 0.62;
    if (bt >= 0 && bt < 0.8) {
      var kk = bt / 0.8;
      glow(cx1, cy1, (22 + kk * 28) * scale, C.gold, (1 - kk) * 0.42);
      c.globalAlpha = (1 - kk) * 0.55; c.strokeStyle = C.pink; c.lineWidth = 1.9 * s * scale; c.lineCap = 'round'; c.beginPath(); c.arc(cx1, cy1, (8 + kk * 48) * s * scale, 0, TAU); c.stroke(); c.globalAlpha = 1;
    }
  }
}

var PROFILE = false, lastProfile = null, lastItemProfile = null, CORE_BB = null;
function renderFrame(ox, oy) {
  sink.reset();
  LOD = scale >= 1.35 ? 0 : (scale >= 0.78 ? 1 : 2);
  c.save();
  c.translate(-ox, -oy);
  var _p0 = PROFILE ? nowIe() : 0;
  drawAuraWorld();
  drawShadowWorld();
  drawSleepCloud();
  drawAmbientOrbit();
  drawTrailWorld();
  var _p1 = PROFILE ? nowIe() : 0;
  sink.resetBox();
  drawFairyItems();
  CORE_BB = sink.bbox();
  var _p2 = PROFILE ? nowIe() : 0;
  drawSleepBlanket();
  drawCastWorld();
  drawRingsWorld();
  drawSparksWorld();
  drawTwinkleWorld();
  drawDizzyWorld();
  drawZsWorld();
  c.restore();
  if (PROFILE) lastProfile = { world: +(_p1 - _p0).toFixed(2), items: +(_p2 - _p1).toFixed(2), post: +(nowIe() - _p2).toFixed(2), floats: sink.count() };
}

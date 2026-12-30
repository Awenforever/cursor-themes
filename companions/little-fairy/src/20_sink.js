// 20_sink.js — Canvas2D shim emitting tiny-skia opcodes 1..16 with atomic buffer reservation.
// 1=M 2=L 3=Q 4=C 5=Z 6=B 7=fill 8=stroke 9=clip 10=save 11=restore 13=linFill 14=radFill 15=linStroke 16=radStroke
function makeSink(opts) {
  var buf = new Float32Array(1 << 19);
  var cap = buf.length, n = 0, overflow = false, dropped = 0, peak = 0;
  var named = { black: [0, 0, 0, 1], white: [255, 255, 255, 1], red: [255, 0, 0, 1], transparent: [0, 0, 0, 0] };
  function parseColor(s) {
    if (typeof s !== 'string') return [0, 0, 0, 1];
    s = s.trim();
    if (s.charAt(0) === '#') {
      var h = s.slice(1);
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      if (h.length === 6) return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
      if (h.length === 8) return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), parseInt(h.slice(6, 8), 16) / 255];
    }
    var m = s.match(/^rgba?\(([^)]+)\)$/i);
    if (m) {
      var p = m[1].split(/[ ,\/]+/).filter(function (q) { return q.length; }).map(parseFloat);
      return [p[0] || 0, p[1] || 0, p[2] || 0, p.length > 3 ? p[3] : 1];
    }
    return named[s.toLowerCase()] || [0, 0, 0, 1];
  }
  function identity() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; }
  function baseState() { return { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'round', lineJoin: 'round', globalAlpha: 1 }; }
  var state = baseState(), ctm = identity(), stack = [];
  var curX = 0, curY = 0, hasCur = false, subX = 0, subY = 0, hasSub = false;
  var bbMinX = 0, bbMinY = 0, bbMaxX = 0, bbMaxY = 0, bbHas = false;
  function touch(x, y) {
    if (!isFinite(x) || !isFinite(y)) return;
    if (!bbHas) { bbMinX = bbMaxX = x; bbMinY = bbMaxY = y; bbHas = true; }
    else { if (x < bbMinX) bbMinX = x; if (x > bbMaxX) bbMaxX = x; if (y < bbMinY) bbMinY = y; if (y > bbMaxY) bbMaxY = y; }
  }
  function reserve(k) {
    if (n + k > cap) { overflow = true; dropped++; return false; }
    return true;
  }
  function emitMove(px, py) {
    var dx = ctm.a * px + ctm.c * py + ctm.e, dy = ctm.b * px + ctm.d * py + ctm.f;
    if (!reserve(3)) return;
    buf[n++] = 1; buf[n++] = dx; buf[n++] = dy; touch(dx, dy);
    curX = dx; curY = dy; hasCur = true; subX = dx; subY = dy; hasSub = true;
  }
  function arcDelta(a0, a1, ccw) {
    var delta;
    if (!ccw) { if (a1 - a0 >= TAU) delta = TAU; else { while (a1 < a0) a1 += TAU; delta = a1 - a0; } }
    else { if (a0 - a1 >= TAU) delta = -TAU; else { while (a1 > a0) a1 -= TAU; delta = a1 - a0; } }
    return delta;
  }
  function arcToCubics(cx, cy, r, a0, a1, ccw) {
    var delta = arcDelta(a0, a1, ccw), segs = [], cnt = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2))), step = delta / cnt, a = a0;
    for (var i = 0; i < cnt; i++) {
      var b = a + step, k = 4 / 3 * Math.tan(step / 4);
      var ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
      var x0 = cx + r * ca, y0 = cy + r * sa, x3 = cx + r * cb, y3 = cy + r * sb;
      segs.push([x0 - k * r * sa, y0 + k * r * ca, x3 + k * r * sb, y3 - k * r * cb, x3, y3]);
      a = b;
    }
    return { startX: cx + r * Math.cos(a0), startY: cy + r * Math.sin(a0), segs: segs };
  }
  function ellipseToCubics(cx, cy, rx, ry, rot, a0, a1, ccw) {
    var delta = arcDelta(a0, a1, ccw), cr = Math.cos(rot), sr = Math.sin(rot);
    function P(t) { var cc = Math.cos(t), ss = Math.sin(t), ex = rx * cc, ey = ry * ss; return [cx + ex * cr - ey * sr, cy + ex * sr + ey * cr]; }
    function T(t) { var cc = Math.cos(t), ss = Math.sin(t), dx = -rx * ss, dy = ry * cc; return [dx * cr - dy * sr, dx * sr + dy * cr]; }
    var segs = [], cnt = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2))), step = delta / cnt, a = a0;
    for (var i = 0; i < cnt; i++) {
      var b = a + step, k = 4 / 3 * Math.tan(step / 4), pa = P(a), pb = P(b), ta = T(a), tb = T(b);
      segs.push([pa[0] + k * ta[0], pa[1] + k * ta[1], pb[0] - k * tb[0], pb[1] - k * tb[1], pb[0], pb[1]]);
      a = b;
    }
    var st = P(a0);
    return { startX: st[0], startY: st[1], segs: segs };
  }
  function capCode(s) { return s === 'round' ? 1 : (s === 'square' ? 2 : 0); }
  function joinCode(s) { return s === 'round' ? 1 : (s === 'bevel' ? 2 : 0); }
  function isGrad(v) { return v && typeof v === 'object' && v.__grad; }
  function emitGradient(g, isStroke) {
    var st = g.stops;
    if (!st || !st.length) return false;
    var sc = Math.sqrt(Math.abs(ctm.a * ctm.d - ctm.b * ctm.c)) || 1;
    var p = g.coords;
    function tp(x, y) { return [ctm.a * x + ctm.c * y + ctm.e, ctm.b * x + ctm.d * y + ctm.f]; }
    var op, cc;
    if (g.type === 'linear') { var a0 = tp(p[0], p[1]), a1 = tp(p[2], p[3]); op = isStroke ? 15 : 13; cc = [a0[0], a0[1], a1[0], a1[1]]; }
    else { var b0 = tp(p[0], p[1]), b1 = tp(p[3], p[4]); op = isStroke ? 16 : 14; cc = [b0[0], b0[1], p[2] * sc, b1[0], b1[1], p[5] * sc]; }
    var total = 1 + cc.length + 1 + st.length * 5 + (isStroke ? 3 : 1);
    if (!reserve(total)) return true;
    buf[n++] = op; for (var q = 0; q < cc.length; q++) buf[n++] = cc[q]; buf[n++] = st.length;
    for (var i = 0; i < st.length; i++) {
      var col = parseColor(st[i][1]), al = (col[3] == null ? 1 : col[3]) * state.globalAlpha;
      buf[n++] = st[i][0]; buf[n++] = col[0]; buf[n++] = col[1]; buf[n++] = col[2]; buf[n++] = al;
    }
    if (isStroke) { buf[n++] = state.lineWidth * sc; buf[n++] = capCode(state.lineCap); buf[n++] = joinCode(state.lineJoin); }
    else buf[n++] = 0;
    return true;
  }
  function makeGrad(type, coords) { return { __grad: true, type: type, coords: coords, stops: [], addColorStop: function (off, col) { this.stops.push([clamp(off, 0, 1), col]); } }; }
  var ctx = {
    canvas: { width: W, height: H },
    getTransform: function () { return { a: ctm.a, b: ctm.b, c: ctm.c, d: ctm.d, e: ctm.e, f: ctm.f }; },
    createLinearGradient: function (x0, y0, x1, y1) { return makeGrad('linear', [x0, y0, x1, y1]); },
    createRadialGradient: function (x0, y0, r0, x1, y1, r1) { return makeGrad('radial', [x0, y0, r0, x1, y1, r1]); },
    save: function () {
      stack.push({ s: { fillStyle: state.fillStyle, strokeStyle: state.strokeStyle, lineWidth: state.lineWidth, lineCap: state.lineCap, lineJoin: state.lineJoin, globalAlpha: state.globalAlpha }, m: { a: ctm.a, b: ctm.b, c: ctm.c, d: ctm.d, e: ctm.e, f: ctm.f } });
      if (reserve(1)) buf[n++] = 10;
    },
    restore: function () { var st = stack.pop(); if (reserve(1)) buf[n++] = 11; if (!st) return; state = st.s; ctm = st.m; },
    translate: function (tx, ty) { ctm.e += ctm.a * tx + ctm.c * ty; ctm.f += ctm.b * tx + ctm.d * ty; },
    scale: function (sx, sy) { ctm.a *= sx; ctm.b *= sx; ctm.c *= sy; ctm.d *= sy; },
    rotate: function (ang) { var cc = Math.cos(ang), ss = Math.sin(ang), a = ctm.a, b = ctm.b, dc = ctm.c, dd = ctm.d; ctm.a = a * cc + dc * ss; ctm.c = -a * ss + dc * cc; ctm.b = b * cc + dd * ss; ctm.d = -b * ss + dd * cc; },
    beginPath: function () { if (reserve(1)) buf[n++] = 6; hasCur = false; hasSub = false; },
    closePath: function () { if (hasSub && reserve(1)) { buf[n++] = 5; curX = subX; curY = subY; hasCur = true; } },
    moveTo: function (px, py) { emitMove(px, py); },
    lineTo: function (px, py) {
      var dx = ctm.a * px + ctm.c * py + ctm.e, dy = ctm.b * px + ctm.d * py + ctm.f;
      if (!reserve(3)) return;
      buf[n++] = 2; buf[n++] = dx; buf[n++] = dy; touch(dx, dy); curX = dx; curY = dy; hasCur = true;
    },
    quadraticCurveTo: function (qx, qy, px, py) {
      var c1x = ctm.a * qx + ctm.c * qy + ctm.e, c1y = ctm.b * qx + ctm.d * qy + ctm.f;
      var dx = ctm.a * px + ctm.c * py + ctm.e, dy = ctm.b * px + ctm.d * py + ctm.f;
      if (!reserve(5)) return;
      buf[n++] = 3; buf[n++] = c1x; buf[n++] = c1y; buf[n++] = dx; buf[n++] = dy; touch(c1x, c1y); touch(dx, dy); curX = dx; curY = dy; hasCur = true;
    },
    bezierCurveTo: function (c1x, c1y, c2x, c2y, px, py) {
      var p1x = ctm.a * c1x + ctm.c * c1y + ctm.e, p1y = ctm.b * c1x + ctm.d * c1y + ctm.f;
      var p2x = ctm.a * c2x + ctm.c * c2y + ctm.e, p2y = ctm.b * c2x + ctm.d * c2y + ctm.f;
      var dx = ctm.a * px + ctm.c * py + ctm.e, dy = ctm.b * px + ctm.d * py + ctm.f;
      if (!reserve(7)) return;
      buf[n++] = 4; buf[n++] = p1x; buf[n++] = p1y; buf[n++] = p2x; buf[n++] = p2y; buf[n++] = dx; buf[n++] = dy;
      touch(p1x, p1y); touch(p2x, p2y); touch(dx, dy); curX = dx; curY = dy; hasCur = true;
    },
    arc: function (ax, ay, r, a0, a1, ccw) {
      var res = arcToCubics(ax, ay, r, a0, a1, !!ccw);
      if (hasSub && hasCur) ctx.lineTo(res.startX, res.startY); else emitMove(res.startX, res.startY);
      for (var i = 0; i < res.segs.length; i++) { var g = res.segs[i]; ctx.bezierCurveTo(g[0], g[1], g[2], g[3], g[4], g[5]); }
    },
    ellipse: function (ex, ey, rx, ry, rot, a0, a1, ccw) {
      var res = ellipseToCubics(ex, ey, rx, ry, rot || 0, a0 || 0, a1 == null ? TAU : a1, !!ccw);
      if (hasSub && hasCur) ctx.lineTo(res.startX, res.startY); else emitMove(res.startX, res.startY);
      for (var i = 0; i < res.segs.length; i++) { var g = res.segs[i]; ctx.bezierCurveTo(g[0], g[1], g[2], g[3], g[4], g[5]); }
    },
    fill: function () {
      if (isGrad(state.fillStyle)) { emitGradient(state.fillStyle, false); return; }
      var col = parseColor(state.fillStyle), al = (col[3] == null ? 1 : col[3]) * state.globalAlpha;
      if (!reserve(7)) return;
      buf[n++] = 7; buf[n++] = col[0]; buf[n++] = col[1]; buf[n++] = col[2]; buf[n++] = al; buf[n++] = 0;
    },
    stroke: function () {
      if (isGrad(state.strokeStyle)) { emitGradient(state.strokeStyle, true); return; }
      var col = parseColor(state.strokeStyle), al = (col[3] == null ? 1 : col[3]) * state.globalAlpha;
      var sc = Math.sqrt(Math.abs(ctm.a * ctm.d - ctm.b * ctm.c)) || 1;
      if (!reserve(8)) return;
      buf[n++] = 8; buf[n++] = col[0]; buf[n++] = col[1]; buf[n++] = col[2]; buf[n++] = al; buf[n++] = state.lineWidth * sc; buf[n++] = capCode(state.lineCap); buf[n++] = joinCode(state.lineJoin);
    },
    clip: function () { if (reserve(2)) { buf[n++] = 9; buf[n++] = 0; } }
  };
  ['fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'globalAlpha'].forEach(function (k) {
    Object.defineProperty(ctx, k, { get: function () { return state[k]; }, set: function (v) { state[k] = v; } });
  });
  return {
    ctx: ctx, buf: buf, cap: cap,
    count: function () { return n; },
    overflow: function () { return overflow; },
    dropped: function () { return dropped; },
    peak: function () { return peak; },
    bbox: function () { return bbHas ? [bbMinX, bbMinY, bbMaxX, bbMaxY] : null; },
    resetBox: function () { bbHas = false; },
    reset: function () {
      if (n > peak) peak = n;
      n = 0; overflow = false; dropped = 0; stack.length = 0; state = baseState(); ctm = identity();
      curX = curY = subX = subY = 0; hasCur = hasSub = false; bbHas = false;
    }
  };
}
var sink = makeSink();
var dummyBuf = new Float32Array(16);
var c = sink.ctx;

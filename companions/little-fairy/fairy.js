// fairy.js — Little Fairy companion runtime v2.0 (procedural 2.5D rig + full clip controller).
// Self-contained: exposes globalThis.__rt (Canvas2D shim -> command stream -> Rust/tiny-skia helper).
(function () {
  var W = 400, H = 400, WW = 1200, WH = 800, scale = 1.4375;
  var TAU = Math.PI * 2;
  var COLORS = ['#FFFFFF', '#FFE4F6', '#F0D9FF', '#CFEBFF', '#FFF1BE', '#FFC9E8', '#D8C2FF'];

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function angleDiff(target, cur) { var d = (target - cur) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
  function nowIe() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }

  // ---------------- Canvas2D shim (opcodes 1-16) ----------------
  // 1=M 2=L 3=Q 4=C 5=Z 6=B 7=F(r,g,b,a,rule) 8=K(r,g,b,a,width,cap,join) 9=clip 10=save 11=restore 12=sprite
  // 13=linearFill 14=radialFill 15=linearStroke 16=radialStroke
  function makeSink(buf) {
    var n = 0;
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
      var nm = named[s.toLowerCase()];
      return nm || [0, 0, 0, 1];
    }
    function identity() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; }
    function baseState() { return { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'round', lineJoin: 'round', globalAlpha: 1 }; }
    var state = baseState();
    var ctm = identity();
    var stack = [];
    var curX = 0, curY = 0, hasCur = false, subX = 0, subY = 0, hasSub = false;
    function put(v) { if (n < buf.length) buf[n++] = v; }
    function putAll(arr) { for (var i = 0; i < arr.length; i++) put(arr[i]); }
    function emitMove(px, py) {
      var dx = ctm.a * px + ctm.c * py + ctm.e, dy = ctm.b * px + ctm.d * py + ctm.f;
      put(1); put(dx); put(dy);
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
      if (g.type === 'linear') {
        var a0 = tp(p[0], p[1]), a1 = tp(p[2], p[3]);
        op = isStroke ? 15 : 13;
        cc = [a0[0], a0[1], a1[0], a1[1]];
      } else {
        var b0 = tp(p[0], p[1]), b1 = tp(p[3], p[4]);
        op = isStroke ? 16 : 14;
        cc = [b0[0], b0[1], p[2] * sc, b1[0], b1[1], p[5] * sc];
      }
      put(op); putAll(cc); put(st.length);
      for (var i = 0; i < st.length; i++) {
        var col = parseColor(st[i][1]);
        var al = (col[3] == null ? 1 : col[3]) * state.globalAlpha;
        put(st[i][0]); put(col[0]); put(col[1]); put(col[2]); put(al);
      }
      if (isStroke) { put(state.lineWidth * sc); put(capCode(state.lineCap)); put(joinCode(state.lineJoin)); }
      else put(0);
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
        put(10);
      },
      restore: function () { var st = stack.pop(); put(11); if (!st) return; state = st.s; ctm = st.m; },
      translate: function (tx, ty) { ctm.e += ctm.a * tx + ctm.c * ty; ctm.f += ctm.b * tx + ctm.d * ty; },
      scale: function (sx, sy) { ctm.a *= sx; ctm.b *= sx; ctm.c *= sy; ctm.d *= sy; },
      rotate: function (ang) { var cc = Math.cos(ang), ss = Math.sin(ang), a = ctm.a, b = ctm.b, dc = ctm.c, dd = ctm.d; ctm.a = a * cc + dc * ss; ctm.c = -a * ss + dc * cc; ctm.b = b * cc + dd * ss; ctm.d = -b * ss + dd * cc; },
      beginPath: function () { put(6); hasCur = false; hasSub = false; },
      closePath: function () { if (hasSub) { put(5); curX = subX; curY = subY; hasCur = true; } },
      moveTo: function (px, py) { emitMove(px, py); },
      lineTo: function (px, py) { var dx = ctm.a * px + ctm.c * py + ctm.e, dy = ctm.b * px + ctm.d * py + ctm.f; put(2); put(dx); put(dy); curX = dx; curY = dy; hasCur = true; },
      quadraticCurveTo: function (qx, qy, px, py) {
        var c1x = ctm.a * qx + ctm.c * qy + ctm.e, c1y = ctm.b * qx + ctm.d * qy + ctm.f;
        var dx = ctm.a * px + ctm.c * py + ctm.e, dy = ctm.b * px + ctm.d * py + ctm.f;
        put(3); put(c1x); put(c1y); put(dx); put(dy); curX = dx; curY = dy; hasCur = true;
      },
      bezierCurveTo: function (c1x, c1y, c2x, c2y, px, py) {
        var p1x = ctm.a * c1x + ctm.c * c1y + ctm.e, p1y = ctm.b * c1x + ctm.d * c1y + ctm.f;
        var p2x = ctm.a * c2x + ctm.c * c2y + ctm.e, p2y = ctm.b * c2x + ctm.d * c2y + ctm.f;
        var dx = ctm.a * px + ctm.c * py + ctm.e, dy = ctm.b * px + ctm.d * py + ctm.f;
        put(4); put(p1x); put(p1y); put(p2x); put(p2y); put(dx); put(dy); curX = dx; curY = dy; hasCur = true;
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
        if (isGrad(state.fillStyle)) { if (emitGradient(state.fillStyle, false)) return; }
        var col = parseColor(state.fillStyle); var al = (col[3] == null ? 1 : col[3]) * state.globalAlpha;
        put(7); put(col[0]); put(col[1]); put(col[2]); put(al); put(0);
      },
      stroke: function () {
        if (isGrad(state.strokeStyle)) { if (emitGradient(state.strokeStyle, true)) return; }
        var col = parseColor(state.strokeStyle); var al = (col[3] == null ? 1 : col[3]) * state.globalAlpha;
        var sc = Math.sqrt(Math.abs(ctm.a * ctm.d - ctm.b * ctm.c)) || 1;
        put(8); put(col[0]); put(col[1]); put(col[2]); put(al); put(state.lineWidth * sc); put(capCode(state.lineCap)); put(joinCode(state.lineJoin));
      },
      clip: function () { put(9); put(0); }
    };
    ['fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'globalAlpha'].forEach(function (k) {
      Object.defineProperty(ctx, k, { get: function () { return state[k]; }, set: function (v) { state[k] = v; } });
    });
    return {
      ctx: ctx, buf: buf, count: function () { return n; },
      sprite: function (idx, cx, cy, w, h, alpha, rot) { put(12); put(idx); put(cx); put(cy); put(w); put(h); put(alpha); put(rot); },
      reset: function () { n = 0; stack.length = 0; state = baseState(); ctm = identity(); curX = curY = subX = subY = 0; hasCur = hasSub = false; }
    };
  }
  var sink = makeSink(new Float32Array(1 << 19));
  var dummyBuf = new Float32Array(16);
  var c = sink.ctx;

  // ---------------- low-level drawing helpers (all in world coords) ----------------
  function rgba(hex, a) {
    var s = hex.replace('#', '');
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    return 'rgba(' + parseInt(s.slice(0, 2), 16) + ',' + parseInt(s.slice(2, 4), 16) + ',' + parseInt(s.slice(4, 6), 16) + ',' + a + ')';
  }
  function lin(x0, y0, x1, y1, stops) {
    var g = c.createLinearGradient(x0, y0, x1, y1);
    for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    return g;
  }
  function rad(x0, y0, r0, x1, y1, r1, stops) {
    var g = c.createRadialGradient(x0, y0, r0, x1, y1, r1);
    for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    return g;
  }
  function polyPath(pts, close) {
    if (!pts || !pts.length) return;
    c.beginPath(); c.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
    if (close) c.closePath();
  }
  function curvePath(pts, close) {
    if (!pts || !pts.length) return;
    c.beginPath(); c.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length - 1; i++) {
      var mx = (pts[i].x + pts[i + 1].x) * 0.5, my = (pts[i].y + pts[i + 1].y) * 0.5;
      c.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    var last = pts[pts.length - 1];
    c.lineTo(last.x, last.y);
    if (close) {
      var f = pts[0], la = pts[pts.length - 1];
      c.quadraticCurveTo((f.x + f.x) * 0.5, (f.y + f.y) * 0.5, f.x, f.y);
      c.closePath();
    }
  }
  function fillPts(pts, style, alpha) {
    c.globalAlpha = alpha == null ? 1 : alpha;
    polyPath(pts, true); c.fillStyle = style; c.fill(); c.globalAlpha = 1;
  }
  function strokePts(pts, style, lw, close, alpha) {
    c.globalAlpha = alpha == null ? 1 : alpha;
    polyPath(pts, !!close); c.strokeStyle = style; c.lineWidth = lw; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(); c.globalAlpha = 1;
  }
  function drawCircle(x, y, r, style, alpha) {
    c.globalAlpha = alpha == null ? 1 : alpha;
    c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = style; c.fill(); c.globalAlpha = 1;
  }
  function drawEllipse(x, y, rx, ry, rot, style, alpha) {
    c.globalAlpha = alpha == null ? 1 : alpha;
    c.beginPath(); c.ellipse(x, y, rx, ry, rot || 0, 0, TAU); c.fillStyle = style; c.fill(); c.globalAlpha = 1;
  }
  function glow(x, y, r, hex, alpha) {
    c.globalAlpha = 1;
    c.beginPath(); c.arc(x, y, r, 0, TAU);
    c.fillStyle = rad(x, y, 0, x, y, r, [[0, rgba(hex, alpha)], [0.42, rgba(hex, alpha * 0.42)], [1, rgba(hex, 0)]]);
    c.fill();
  }
  function sparklePath(x, y, R, rot, innerRatio) {
    var ir = R * (innerRatio == null ? 0.16 : innerRatio);
    c.beginPath();
    for (var k = 0; k < 4; k++) {
      var a0 = (rot || 0) + k * Math.PI * 0.5 - Math.PI * 0.5;
      var ox = x + Math.cos(a0) * R, oy = y + Math.sin(a0) * R;
      if (k === 0) c.moveTo(ox, oy);
      var am = a0 + Math.PI * 0.25;
      var ix = x + Math.cos(am) * ir, iy = y + Math.sin(am) * ir;
      var a1 = a0 + Math.PI * 0.5;
      c.quadraticCurveTo(ix, iy, x + Math.cos(a1) * R, y + Math.sin(a1) * R);
    }
    c.closePath();
  }
  function drawSparkle(x, y, R, rot, style, alpha, innerRatio) {
    if (R <= 0.05) return;
    c.globalAlpha = alpha == null ? 1 : alpha;
    sparklePath(x, y, R, rot, innerRatio); c.fillStyle = style; c.fill(); c.globalAlpha = 1;
  }
  function drawSparkleGlow(x, y, R, rot, style, alpha) {
    glow(x, y, R * 2.1, '#FFF1BE', alpha * 0.35);
    drawSparkle(x, y, R, rot, style, alpha, 0.17);
  }
  // tapered ribbon through world points, widths given in local units
  function drawTaper(pts, widths, style, alpha, edgeStyle, edgeW) {
    var n = pts.length; if (n < 2) return;
    var L = [], Rr = [];
    for (var i = 0; i < n; i++) {
      var p = pts[i], prev = pts[i - 1] || p, next = pts[i + 1] || p;
      var tx = next.x - prev.x, ty = next.y - prev.y, len = Math.hypot(tx, ty) || 1;
      var nx = -ty / len, ny = tx / len, w = widths[Math.min(i, widths.length - 1)] * scale * 0.5;
      L.push({ x: p.x + nx * w, y: p.y + ny * w });
      Rr.push({ x: p.x - nx * w, y: p.y - ny * w });
    }
    c.globalAlpha = alpha == null ? 1 : alpha;
    c.beginPath(); c.moveTo(L[0].x, L[0].y);
    for (i = 1; i < n - 1; i++) c.quadraticCurveTo(L[i].x, L[i].y, (L[i].x + L[i + 1].x) * 0.5, (L[i].y + L[i + 1].y) * 0.5);
    c.lineTo(L[n - 1].x, L[n - 1].y);
    for (i = n - 1; i > 0; i--) c.lineTo(Rr[i].x, Rr[i].y);
    c.closePath();
    c.fillStyle = style; c.fill();
    if (edgeStyle) { c.strokeStyle = edgeStyle; c.lineWidth = edgeW * scale; c.lineJoin = 'round'; c.stroke(); }
    c.globalAlpha = 1;
  }
  function bezPt(ax, ay, bx, by, cx2, cy2, dx, dy, t) {
    var u = 1 - t, k0 = u * u * u, k1 = 3 * u * u * t, k2 = 3 * u * t * t, k3 = t * t * t;
    return { x: k0 * ax + k1 * bx + k2 * cx2 + k3 * dx, y: k0 * ay + k1 * by + k2 * cy2 + k3 * dy };
  }
  // Verlet ribbon chain in world pixels
  function makeChain(n, widths) { return { pts: [], n: n, widths: widths, phase: Math.random() * TAU }; }
  function resetChain(ch, ax, ay, seg, dx, dy) {
    ch.pts = [];
    var dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
    for (var i = 0; i < ch.n; i++) ch.pts.push({ x: ax + dx * seg * i, y: ay + dy * seg * i, px: ax + dx * seg * i, py: ay + dy * seg * i });
  }
  function stepChain(ch, ax, ay, seg, grav, windAmp, windX, windY, dt, damp) {
    if (!ch.pts || ch.pts.length !== ch.n) resetChain(ch, ax, ay, seg, 0.2, 1);
    var p0 = ch.pts[0];
    if (Math.hypot(p0.x - ax, p0.y - ay) > 260 * scale) resetChain(ch, ax, ay, seg, 0.2, 1);
    p0.x = ax; p0.y = ay; p0.px = ax; p0.py = ay;
    var dt2 = dt * dt;
    for (var i = 1; i < ch.n; i++) {
      var p = ch.pts[i];
      var vx = (p.x - p.px) * damp, vy = (p.y - p.py) * damp;
      p.px = p.x; p.py = p.y;
      var w = Math.sin(time * 1.9 + i * 0.62 + ch.phase) * windAmp;
      p.x += vx + (windX + w) * dt2;
      p.y += vy + (grav + windY + Math.cos(time * 1.4 + i * 0.5 + ch.phase) * windAmp * 0.4) * dt2;
    }
    for (var it = 0; it < 3; it++) {
      for (i = 1; i < ch.n; i++) {
        var a = ch.pts[i - 1], b = ch.pts[i];
        var dx = b.x - a.x, dy = b.y - a.y;
        if (dx === 0 && dy === 0) { dx = 0.01; dy = 0.1; }
        var d = Math.hypot(dx, dy), diff = (d - seg) / d;
        if (i === 1) { b.x -= dx * diff; b.y -= dy * diff; }
        else { a.x += dx * diff * 0.35; a.y += dy * diff * 0.35; b.x -= dx * diff * 0.65; b.y -= dy * diff * 0.65; }
      }
      ch.pts[0].x = ax; ch.pts[0].y = ay;
    }
  }
  function chainPts(ch) { return ch.pts; }
  // ---------------- simulation state ----------------
  var x = 600, y = 400, vx = 0, vy = 0;
  var pointerX = 600, pointerY = 400, hasPtr = false;
  var lastPtrX = 600, lastPtrY = 400, ptrVX = 0, ptrVY = 0;
  var time = 0, orbitT = 0, yaw = 0, headYaw = 0, roll = 0, bobPx = 0;
  var stateName = 'idle', stateT = 0, lastActivity = 0;
  var previewMode = false, useAtlas = false, trailMode = 'normal';
  var grabbed = false, grabPrevX = 0, grabPrevY = 0, dragVX = 0, dragVY = 0, grabWobble = 0;
  var spinVel = 0, twirlCount = 0, twirlTimes = [], twinkleT = 0, castCount = 0, lastCastTime = -99;
  var trail = [], sparks = [], zs = [], rings = [];
  var trailAcc = 0, zAcc = 0, evLog = [];
  var baseX = 0, baseY = 0, cosRoll = 1, sinRoll = 0;
  var rig = null;

  var P = { raiseWand: 0.16, raiseFree: 0.05, wingOpen: 0.9, wingSpeed: 2.0, trail: 0, tuck: 0, curl: 0, spread: 0.08, dangle: 0, stretch: 0, surprise: 0, happy: 0.2, sleepy: 0, mouthOpen: 0, yawn: 0, blush: 0.4, legKick: 0 };
  var PTarget = {};

  var chains = {
    backHair: [makeChain(6, [4.2, 4.0, 3.5, 2.8, 1.8, 0.55]), makeChain(6, [4.4, 4.2, 3.7, 3.0, 1.9, 0.55]), makeChain(6, [4.4, 4.2, 3.7, 3.0, 1.9, 0.55]), makeChain(6, [4.1, 3.9, 3.4, 2.7, 1.7, 0.5])],
    sideL: makeChain(5, [2.8, 2.5, 1.9, 1.25, 0.45]),
    sideR: makeChain(5, [2.8, 2.5, 1.9, 1.25, 0.45]),
    trainL: makeChain(6, [2.8, 2.7, 2.4, 2.0, 1.4, 0.5]),
    trainR: makeChain(6, [2.8, 2.7, 2.4, 2.0, 1.4, 0.5]),
    wand1: makeChain(4, [1.6, 1.4, 1.1, 0.4]),
    wand2: makeChain(4, [1.5, 1.3, 1.0, 0.4])
  };
  var cast = null;

  function setState(s) { if (stateName === s) return; stateName = s; stateT = 0; }
  function trailLimit() { return trailMode === 'short' ? 14 : trailMode === 'long' ? 44 : 26; }
  function trailRateMul() { return trailMode === 'short' ? 0.62 : trailMode === 'long' ? 1.38 : 1.0; }

  function spawnRing(px, py, r0, r1, col, life, lw) {
    rings.push({ x: px, y: py, r0: r0, r1: r1, age: 0, life: life || 0.5, col: col || '#FFF1BE', lw: lw || 1.4 });
    if (rings.length > 34) rings.shift();
  }
  function spawnSpark(px, py, opt) {
    var a = Math.random() * TAU, sp = (opt.sp || 0);
    sparks.push({
      x: px + (Math.random() - 0.5) * 2, y: py + (Math.random() - 0.5) * 2,
      vx: (opt.vx != null ? opt.vx : Math.cos(a) * sp), vy: (opt.vy != null ? opt.vy : Math.sin(a) * sp),
      age: 0, life: opt.life || (0.45 + Math.random() * 0.5), r: opt.r || (1.0 + Math.random() * 1.6),
      col: opt.col || COLORS[(Math.random() * COLORS.length) | 0], kind: opt.kind || (Math.random() < 0.45 ? 1 : 0),
      rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 7, grav: opt.grav == null ? 24 : opt.grav, drag: opt.drag == null ? 2.2 : opt.drag,
      sparkR: opt.sparkR || 2.2
    });
    if (sparks.length > 420) sparks.shift();
  }
  function spawnBurst(px, py, count, power, col) {
    var s = scale / 1.4375;
    for (var i = 0; i < count; i++) {
      var a = Math.random() * TAU, sp = (35 + Math.random() * 190) * power * s;
      spawnSpark(px, py, { vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 16 * s, col: col || COLORS[(Math.random() * COLORS.length) | 0], r: (1.0 + Math.random() * 1.8) * s, kind: Math.random() < 0.5 ? 1 : 0, sparkR: 2.0 + Math.random() * 1.3 });
    }
  }
  function spawnStarRing(px, py, count, radius, power, col) {
    var s = scale / 1.4375, spin = Math.random() * TAU;
    for (var i = 0; i < count; i++) {
      var a = spin + i / count * TAU + (Math.random() - 0.5) * 0.14;
      var sp = radius * (0.75 + Math.random() * 0.45) * power * s;
      spawnSpark(px, py, { vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, col: col || (i % 3 === 0 ? '#FFF1BE' : (i % 3 === 1 ? '#CFEBFF' : '#FFE4F6')), r: (1.2 + Math.random() * 1.2) * s, kind: 1, life: 0.55 + Math.random() * 0.45, grav: 8, drag: 2.6, sparkR: 2.6 + Math.random() * 1.2 });
    }
    spawnRing(px, py, 6 * s, radius * 1.25 * power * s, col || '#FFE4F6', 0.55, 1.6);
  }
  function spawnTrailAt(px, py, mx, my, kindOverride) {
    var s = scale / 1.4375;
    var kind = kindOverride != null ? kindOverride : (Math.random() < 0.32 ? 1 : 0);
    trail.push({
      x: px + (Math.random() - 0.5) * 6 * s, y: py + (Math.random() - 0.5) * 6 * s,
      vx: (mx || 0) * 0.45 + (Math.random() - 0.5) * 14 * s, vy: (my || 0) * 0.45 - (6 + Math.random() * 11) * s,
      age: 0, life: 0.55 + Math.random() * 0.8, r: (0.85 + Math.random() * 1.75) * s,
      kind: kind, col: COLORS[(Math.random() * COLORS.length) | 0], rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 3.2
    });
    var lim = trailLimit();
    if (trail.length > lim) trail.splice(0, trail.length - lim);
  }

  function startCast(px, py) {
    var s = scale / 1.4375;
    var combo = (time - lastCastTime < 0.95);
    lastCastTime = time;
    cast = { t: 0, dur: 1.72, x0: px, y0: py, x1: x, y1: y - 10 * s, nx: 0, ny: 1, dl: 1, c1x: px, c1y: py, c2x: px, c2y: py, burst: false, combo: combo, side: Math.random() < 0.5 ? -1 : 1, tick: 0 };
    castCount++;
    setState('cast');
    lastActivity = 0;
    evLog.push(combo ? 'cast-combo' : 'cast');
    if (evLog.length > 40) evLog.shift();
    spawnBurst(px, py, combo ? 16 : 10, combo ? 1.15 : 0.85, '#FFF1BE');
    spawnRing(px, py, 8 * s, (combo ? 62 : 48) * s, '#FFF1BE', 0.6, 1.7);
  }
  function startTwinkle() {
    var s = scale / 1.4375;
    var wp = rig && rig.wandStar ? rig.wandStar : { x: x, y: y - 12 * s };
    twinkleT = 0;
    setState('twinkle');
    lastActivity = 0;
    evLog.push('twinkle');
    spawnStarRing(wp.x, wp.y, 13, 42, 1.0, '#FFF1BE');
    spawnRing(wp.x, wp.y, 5 * s, 58 * s, '#FFE4F6', 0.7, 1.5);
    spawnRing(x, y - 4 * s, 18 * s, 74 * s, '#CFEBFF', 0.8, 1.3);
    spawnBurst(wp.x, wp.y, 14, 0.8, '#FFE4F6');
  }
  function startDizzy() {
    var s = scale / 1.4375;
    setState('dizzy');
    spinVel = 0;
    twirlCount = 0;
    twirlTimes = [];
    lastActivity = 0;
    evLog.push('dizzy');
    spawnRing(x, y - 34 * s, 10 * s, 48 * s, '#D8C2FF', 0.6, 1.4);
    spawnBurst(x, y - 32 * s, 10, 0.6, '#D8C2FF');
  }
  function startWake() {
    if (stateName !== 'sleep' && stateName !== 'rest') return;
    var s = scale / 1.4375;
    setState('wake');
    lastActivity = 0;
    evLog.push('wake');
    zs.length = 0;
    spawnBurst(x, y - 20 * s, 12, 0.65, '#CFEBFF');
    spawnRing(x, y - 20 * s, 12 * s, 50 * s, '#FFE4F6', 0.6, 1.3);
  }
  function wakeForInput() { if (stateName === 'sleep' || stateName === 'rest') startWake(); lastActivity = 0; }

  function updateSim(dt) {
    var dtc = clamp(dt, 0.001, 0.05);
    time += dtc; stateT += dtc;
    wingPhase += dtc * P.wingSpeed * TAU;
    var s1 = scale / 1.4375;

    // pointer velocity
    if (hasPtr) {
      var rawVX = (pointerX - lastPtrX) / dtc, rawVY = (pointerY - lastPtrY) / dtc;
      ptrVX = lerp(ptrVX, rawVX, 0.35); ptrVY = lerp(ptrVY, rawVY, 0.35);
      lastPtrX = pointerX; lastPtrY = pointerY;
    } else { ptrVX *= Math.exp(-4 * dtc); ptrVY *= Math.exp(-4 * dtc); }
    lastActivity += dtc;

    // spin (twirl)
    if (Math.abs(spinVel) > 0.02) {
      yaw += spinVel * dtc;
      spinVel *= Math.exp(-1.5 * dtc);
      if (Math.abs(spinVel) < 0.35) spinVel = 0;
    }

    // acquire target pose
    PTarget.raiseWand = 0.16; PTarget.raiseFree = 0.05; PTarget.wingOpen = 0.9; PTarget.wingSpeed = 2.0;
    PTarget.trail = 0; PTarget.tuck = 0; PTarget.curl = 0; PTarget.spread = 0.08; PTarget.dangle = 0;
    PTarget.stretch = 0; PTarget.surprise = 0; PTarget.happy = 0.2; PTarget.sleepy = 0; PTarget.mouthOpen = 0; PTarget.yawn = 0; PTarget.blush = 0.4;

    if (stateName === 'fly') {
      var spd = Math.hypot(vx, vy);
      var sf = clamp(spd / (900 * s1), 0, 1);
      PTarget.trail = 0.65 + 0.35 * sf; PTarget.wingOpen = 1.0; PTarget.wingSpeed = 4.4 + 2.8 * sf;
      PTarget.raiseWand = 0.12; PTarget.raiseFree = 0.0; PTarget.happy = 0.35; PTarget.spread = 0.16;
    } else if (stateName === 'cast') {
      var ct = cast ? cast.t / cast.dur : 0;
      PTarget.raiseWand = 1.0; PTarget.raiseFree = 0.35; PTarget.wingOpen = 1.0; PTarget.wingSpeed = 6.4;
      PTarget.trail = 0.35; PTarget.happy = ct > 0.6 ? 0.75 : 0.3; PTarget.mouthOpen = ct > 0.58 ? 0.65 : 0.12; PTarget.spread = 0.22;
    } else if (stateName === 'twinkle') {
      PTarget.raiseWand = 0.95; PTarget.raiseFree = 0.95; PTarget.wingOpen = 1.0; PTarget.wingSpeed = 6.8;
      PTarget.happy = 0.9; PTarget.mouthOpen = 0.55; PTarget.spread = 0.45;
    } else if (stateName === 'twirl') {
      PTarget.spread = 0.85; PTarget.raiseWand = 0.55; PTarget.raiseFree = 0.75; PTarget.happy = 0.6;
      PTarget.wingOpen = 1.0; PTarget.wingSpeed = 8.0; PTarget.mouthOpen = 0.35; PTarget.trail = 0.4;
    } else if (stateName === 'dizzy') {
      PTarget.spread = 0.45; PTarget.dangle = 0.35; PTarget.wingOpen = 0.62; PTarget.wingSpeed = 4.2;
      PTarget.sleepy = 0.42; PTarget.surprise = 0.25; PTarget.mouthOpen = 0.45; PTarget.raiseWand = 0.25; PTarget.raiseFree = 0.4;
    } else if (stateName === 'grabbed') {
      PTarget.dangle = 1.0; PTarget.raiseWand = 0.4; PTarget.raiseFree = 0.55; PTarget.wingOpen = 0.55; PTarget.wingSpeed = 10.0;
      PTarget.surprise = 1.0; PTarget.mouthOpen = 0.75; PTarget.blush = 0.55; PTarget.trail = 0; PTarget.spread = 0.3;
    } else if (stateName === 'tossed') {
      PTarget.dangle = 1.0; PTarget.raiseWand = 0.5; PTarget.raiseFree = 0.65; PTarget.wingOpen = 0.75; PTarget.wingSpeed = 8.5;
      PTarget.surprise = 0.8; PTarget.mouthOpen = 0.55; PTarget.spread = 0.4;
    } else if (stateName === 'rest') {
      PTarget.tuck = 0.78; PTarget.curl = 0.85; PTarget.wingOpen = 0.32; PTarget.wingSpeed = 0.9;
      PTarget.sleepy = 0.8; PTarget.raiseWand = 0.15; PTarget.raiseFree = 0.25; PTarget.happy = 0.1; PTarget.spread = 0;
    } else if (stateName === 'sleep') {
      PTarget.tuck = 1.0; PTarget.curl = 1.0; PTarget.wingOpen = 0.18; PTarget.wingSpeed = 0.65;
      PTarget.sleepy = 1.0; PTarget.raiseWand = 0.1; PTarget.raiseFree = 0.22; PTarget.happy = 0.05; PTarget.spread = 0;
    } else if (stateName === 'wake') {
      var wt = stateT;
      PTarget.stretch = wt < 0.85 ? 1.0 : 0.35; PTarget.wingOpen = 1.08; PTarget.wingSpeed = 5.0;
      PTarget.raiseWand = 0.85; PTarget.raiseFree = 0.9; PTarget.yawn = wt < 0.7 ? 1.0 : 0.15; PTarget.mouthOpen = wt < 0.7 ? 0.9 : 0.2;
      PTarget.sleepy = wt < 0.35 ? 0.6 : 0.05; PTarget.happy = 0.4; PTarget.trail = 0.2;
    }
    var pRate = 11;
    for (var k in P) {
      var rate = k === 'wingOpen' ? 8 : (k === 'sleepy' ? 4.8 : (k === 'wingSpeed' ? 6 : pRate));
      P[k] += ((PTarget[k] || 0) - P[k]) * (1 - Math.exp(-rate * dtc));
    }

    // state timers / transitions
    if (stateName === 'twinkle') { twinkleT += dtc; if (twinkleT > 1.1) setState('idle'); }
    else if (stateName === 'dizzy') { if (stateT > 1.35) setState('idle'); }
    else if (stateName === 'wake') { if (stateT > 1.15) setState('idle'); }
    else if (stateName === 'tossed') { if (stateT > 1.0) { setState('idle'); lastActivity = 0.3; } }
    else if (stateName === 'rest') { if (stateT > 1.25) setState('sleep'); }
    else if (stateName === 'twirl') {
      if (Math.abs(spinVel) < 0.7 && stateT > 0.2) {
        if (twirlCount >= 3) startDizzy(); else setState('idle');
      }
    } else if (stateName === 'cast') {
      if (!cast) setState('idle');
    } else if (stateName === 'idle' || stateName === 'fly') {
      var spNow = Math.hypot(vx, vy);
      if (spNow > 62 * s1) { if (stateName !== 'fly') setState('fly'); }
      else if (stateName === 'fly' && spNow < 28 * s1) setState('idle');
      if (stateName === 'idle' && lastActivity > 4.4 && spNow < 24 * s1) setState('rest');
    }

    // movement target
    var gx = x, gy = y;
    if (grabbed) {
      gx = pointerX; gy = pointerY + 8 * s1;
      vx += ((gx - x) * 150 - vx * 19) * dtc;
      vy += ((gy - y) * 150 - vy * 19) * dtc;
      var pdx = (pointerX - grabPrevX) / dtc, pdy = (pointerY - grabPrevY) / dtc;
      dragVX = lerp(dragVX, pdx, 0.4); dragVY = lerp(dragVY, pdy, 0.4);
      grabPrevX = pointerX; grabPrevY = pointerY;
      grabWobble += dtc * 9;
    } else if (stateName === 'sleep' || stateName === 'rest') {
      vx *= Math.exp(-6 * dtc); vy *= Math.exp(-6 * dtc);
    } else {
      orbitT += dtc * (stateName === 'fly' ? 2.1 : 0.85);
      var ox0 = 42 * s1, oy0 = 23 * s1;
      var ptrSp = Math.hypot(ptrVX, ptrVY);
      var of = 1 / (1 + ptrSp / (430 * s1));
      var tx = pointerX + Math.cos(orbitT) * ox0 * of;
      var ty = pointerY + Math.sin(orbitT * 1.27) * oy0 * of - 16 * s1;
      if (!hasPtr) { tx = x; ty = y; }
      if (stateName === 'tossed') {
        vx += ((tx - x) * 7 - vx * 2.4) * dtc; vy += ((ty - y) * 7 - vy * 2.4) * dtc;
      } else {
        var kk = (stateName === 'fly') ? 34 : 26, dd = (stateName === 'fly') ? 8.5 : 8.2;
        if (stateName === 'twirl' || stateName === 'dizzy') { kk = 18; dd = 6.4; }
        vx += ((tx - x) * kk - vx * dd) * dtc;
        vy += ((ty - y) * kk - vy * dd) * dtc;
      }
    }
    var maxSp = 1550 * s1;
    var spv = Math.hypot(vx, vy);
    if (spv > maxSp) { vx *= maxSp / spv; vy *= maxSp / spv; spv = maxSp; }
    x += vx * dtc; y += vy * dtc;
    var mx = 54 * s1, mTop = 56 * s1, mBot = 42 * s1;
    if (x < mx) { x = mx; vx = Math.abs(vx) * 0.35; }
    if (x > WW - mx) { x = WW - mx; vx = -Math.abs(vx) * 0.35; }
    if (y < mTop) { y = mTop; vy = Math.abs(vy) * 0.35; }
    if (y > WH - mBot) { y = WH - mBot; vy = -Math.abs(vy) * 0.35; }

    // yaw / head / roll / bob
    if (Math.abs(spinVel) < 0.05) {
      var yt;
      if (stateName === 'sleep' || stateName === 'rest') yt = 0.5;
      else if (grabbed || stateName === 'tossed') yt = clamp(vx / (1800 * s1), -0.6, 0.6);
      else if (stateName === 'dizzy') yt = 0.15 + Math.sin(time * 9) * 0.35;
      else if (stateName === 'fly' && spv > 80 * s1) yt = Math.atan2(vx, vy);
      else if (stateName === 'cast' && cast) {
        var cdx = cast.x0 - x, cdy = cast.y0 - y;
        yt = Math.abs(cdx) > 20 ? clamp(cdx / (170 * s1), -1, 1) * 0.95 : 0.25;
      } else if (hasPtr) {
        var ldx = pointerX - x, ldy = pointerY - y;
        yt = clamp(ldx / (160 * s1), -1, 1) * 0.95;
        if (Math.abs(ldx) < 8 && ldy < -20) yt = 0;
      } else yt = 0;
      yaw += angleDiff(yt, yaw) * Math.min(1, dtc * (stateName === 'fly' ? 10.5 : (stateName === 'grabbed' ? 15 : 8)));
    }
    if (stateName === 'sleep' || stateName === 'rest') {
      headYaw += (0.06 - headYaw) * Math.min(1, dtc * 5);
    } else if (stateName === 'grabbed' || stateName === 'tossed' || stateName === 'dizzy') {
      headYaw += ((stateName === 'dizzy' ? Math.sin(time * 7) * 0.35 : 0) - headYaw) * Math.min(1, dtc * 8);
    } else {
      var hAbs;
      if (stateName === 'fly' && spv > 80 * s1) hAbs = clamp(yaw, -1.42, 1.42);
      else if (stateName === 'cast' && cast) hAbs = clamp((cast.x0 - x) / (130 * s1), -1, 1) * 1.02;
      else if (hasPtr) {
        var hdx = pointerX - x, hdy = pointerY - y;
        hAbs = clamp(hdx / (115 * s1), -1, 1) * 1.02;
        if (Math.abs(hdx) < 8 && hdy < -20) hAbs = 0;
      } else hAbs = 0;
      hAbs = clamp(hAbs, -1.32, 1.32);
      headYaw += (hAbs - (yaw + headYaw)) * Math.min(1, dtc * 9);
    }
    var rollT = clamp(vx / (1150 * s1), -0.3, 0.3) + Math.sin(time * 1.2) * 0.02;
    if (stateName === 'grabbed') rollT = clamp(vx / (720 * s1), -0.5, 0.5) + Math.sin(grabWobble) * 0.1;
    else if (stateName === 'dizzy') rollT = Math.sin(time * 8.5) * 0.15;
    else if (stateName === 'tossed') rollT = Math.sin(stateT * 11) * 0.35;
    else if (stateName === 'sleep' || stateName === 'rest') rollT = 0.12;
    else if (stateName === 'twirl') rollT = Math.sin(time * 3.2) * 0.06;
    roll += (rollT - roll) * Math.min(1, dtc * 7.5);

    var bobTarget = Math.sin(time * 2.05) * (2.1 * s1) * (1 - 0.72 * P.sleepy) + Math.sin(time * 1.15) * 1.2 * s1 * P.sleepy;
    if (stateName === 'fly') bobTarget += Math.sin(time * 6.2) * 1.1 * s1;
    if (stateName === 'grabbed') bobTarget = Math.sin(grabWobble) * 1.4 * s1;
    bobPx = bobTarget;

    // base transform + geometry
    cosRoll = Math.cos(roll); sinRoll = Math.sin(roll);
    baseX = x; baseY = y + bobPx;
    rig = computeRig();

    // chains (secondary motion)
    updateChains(dtc, s1);

    // cast tracking
    if (cast) {
      cast.t += dtc;
      var ep = rig.wandStar || { x: x, y: y - 10 * s1 };
      cast.x1 = ep.x; cast.y1 = ep.y;
      var cdx2 = cast.x1 - cast.x0, cdy2 = cast.y1 - cast.y0, dl = Math.hypot(cdx2, cdy2) || 1;
      cast.dl = dl; cast.nx = -cdy2 / dl; cast.ny = cdx2 / dl;
      var bend = Math.min(260 * s1, Math.max(84 * s1, dl * 0.62)) * (cast.combo ? 1.2 : 1);
      var dir = cast.side;
      cast.c1x = cast.x0 + cdx2 * 0.2 + cast.nx * bend * dir; cast.c1y = cast.y0 + cdy2 * 0.2 + cast.ny * bend * dir;
      cast.c2x = cast.x0 + cdx2 * 0.74 - cast.nx * bend * 0.62 * dir; cast.c2y = cast.y0 + cdy2 * 0.74 - cast.ny * bend * 0.62 * dir;
      if (!cast.burst && cast.t >= cast.dur * 0.62) {
        cast.burst = true;
        spawnStarRing(cast.x1, cast.y1, cast.combo ? 22 : 16, 46, 1.08, '#FFE4F6');
        spawnBurst(cast.x1, cast.y1, cast.combo ? 28 : 20, 1.15, '#FFF1BE');
        spawnRing(cast.x1, cast.y1, 8 * s1, 56 * s1, '#FFE4F6', 0.62, 2.0);
        spawnRing(cast.x1, cast.y1, 4 * s1, 38 * s1, '#CFEBFF', 0.52, 1.5);
      }
      if (cast.t > cast.dur + 0.35) { cast = null; if (stateName === 'cast') setState('idle'); }
    }
    if (stateName === 'twinkle' && twinkleT > 0.28 && !rig.twinkleDone) {
      rig.twinkleDone = true;
    }

    // emission
    var rate = 5 * trailRateMul();
    if (stateName === 'fly') rate += Math.min(85, spv * 0.072);
    if (stateName === 'twirl') rate += 62;
    if (stateName === 'tossed') rate += 38;
    if (stateName === 'cast') rate += 26;
    if (stateName === 'twinkle') rate += 34;
    if (stateName === 'sleep' || stateName === 'rest') rate = 0;
    trailAcc += dtc * rate;
    while (trailAcc >= 1) {
      trailAcc -= 1;
      if (stateName === 'fly' || stateName === 'tossed') {
        spawnTrailAt(x - vx * 0.035 + (Math.random() - 0.5) * 22 * s1, y + bobPx - vx * 0.0 - 16 * s1 + (Math.random() - 0.5) * 24 * s1, -vx * 0.14, -vy * 0.14);
      } else if (rig.wingTip && Math.random() < 0.55) {
        var wtp = rig.wingTip; spawnTrailAt(wtp.x, wtp.y, (Math.random() - 0.5) * 8, -4);
      } else {
        spawnTrailAt(x + (Math.random() - 0.5) * 34 * s1, y + bobPx - 8 * s1 + (Math.random() - 0.5) * 30 * s1, 0, 0);
      }
    }
    // ambient sparkles / sleep Zs
    if (stateName === 'sleep') {
      zAcc += dtc;
      if (zAcc > 0.46) {
        zAcc = 0;
        zs.push({ x: (rig.head ? rig.head.x : x) + (18 + Math.random() * 8) * s1, y: (rig.head ? rig.head.y : y) - 10 * s1, vx: (10 + Math.random() * 9) * s1, vy: (-15 - Math.random() * 8) * s1, age: 0, life: 2.0 + Math.random() * 0.5, size: (5.5 + Math.random() * 3.2) * s1 });
      }
    } else zAcc = 0;
    if (stateName === 'idle' && Math.random() < dtc * 2.0) {
      spawnSpark(x + (Math.random() - 0.5) * 38 * s1, y + bobPx + (Math.random() - 0.5) * 34 * s1, { vx: (Math.random() - 0.5) * 9 * s1, vy: -10 * s1, life: 0.5 + Math.random() * 0.4, r: (0.8 + Math.random() * 1.0) * s1, kind: Math.random() < 0.7 ? 1 : 0, sparkR: 1.7 });
    }

    // update particles
    var i, p;
    for (i = trail.length - 1; i >= 0; i--) {
      p = trail[i]; p.age += dtc; if (p.age >= p.life) { trail.splice(i, 1); continue; }
      p.x += p.vx * dtc; p.y += p.vy * dtc; p.vx *= Math.exp(-1.1 * dtc); p.vy *= Math.exp(-0.9 * dtc); p.rot += p.vr * dtc;
    }
    for (i = sparks.length - 1; i >= 0; i--) {
      p = sparks[i]; p.age += dtc; if (p.age >= p.life) { sparks.splice(i, 1); continue; }
      p.x += p.vx * dtc; p.y += p.vy * dtc; p.vx *= Math.exp(-p.drag * dtc); p.vy = p.vy * Math.exp(-p.drag * dtc) + p.grav * dtc; p.rot += p.vr * dtc;
    }
    for (i = rings.length - 1; i >= 0; i--) {
      p = rings[i]; p.age += dtc; if (p.age >= p.life) { rings.splice(i, 1); }
    }
    for (i = zs.length - 1; i >= 0; i--) {
      p = zs[i]; p.age += dtc; if (p.age >= p.life || zs.length > 14) { if (p.age >= p.life) zs.splice(i, 1); continue; }
      p.x += p.vx * dtc; p.y += p.vy * dtc; p.vx *= Math.exp(-0.5 * dtc);
    }
  }

  function updateChains(dtc, s1) {
    if (!rig || !rig.anchors) return;
    var A = rig.anchors;
    var wind = 120 * s1, grav = 280 * s1;
    var vx2 = Math.hypot(vx, vy);
    var wx = -vx * 0.02, wy = -vy * 0.02;
    for (var i = 0; i < chains.backHair.length; i++) {
      var ch = chains.backHair[i], an = A.backHair[i];
      stepChain(ch, an.x, an.y, 6.9 * s1, grav * 0.78, wind * 0.75, wx, wy, dtc, 0.9);
    }
    stepChain(chains.sideL, A.sideL.x, A.sideL.y, 5.5 * s1, grav * 0.72, wind * 0.55, wx, wy, dtc, 0.9);
    stepChain(chains.sideR, A.sideR.x, A.sideR.y, 5.5 * s1, grav * 0.72, wind * 0.55, wx, wy, dtc, 0.9);
    stepChain(chains.trainL, A.trainL.x, A.trainL.y, 5.8 * s1, grav * 0.42, wind * 1.0, wx, wy, dtc, 0.89);
    stepChain(chains.trainR, A.trainR.x, A.trainR.y, 5.8 * s1, grav * 0.42, wind * 1.0, wx, wy, dtc, 0.89);
    stepChain(chains.wand1, A.wand1.x, A.wand1.y, 3.6 * s1, grav * 0.55, wind * 0.9, wx, wy, dtc, 0.9);
    stepChain(chains.wand2, A.wand2.x, A.wand2.y, 3.6 * s1, grav * 0.55, wind * 0.9, wx, wy, dtc, 0.9);
  }
  // ---------------- 2.5D rig geometry ----------------
  var wingPhase = 0;
  function pt3(lx, ly, lz, yv) {
    var a = (yv == null) ? yaw : yv;
    var s = Math.sin(a), co = Math.cos(a);
    var px = (lx * co + lz * s) * scale, py = ly * scale;
    return {
      x: baseX + px * cosRoll - py * sinRoll,
      y: baseY + px * sinRoll + py * cosRoll,
      z: -lx * s + lz * co
    };
  }
  function handTargetsLocal() {
    var k = Math.sin(time * 15);
    var curl = P.curl, dangle = P.dangle;
    return {
      wand: {
        x: 15.6 + P.raiseWand * 1.8 + P.spread * 4.4 - curl * 5.4 + dangle * 0.8,
        y: -8.6 - P.raiseWand * 18.5 - P.raiseFree * 4.0 + curl * 4.2 + dangle * 9.2 + (dangle ? k * 1.1 * dangle : 0) + P.stretch * 3.0,
        z: 5.2 + P.raiseWand * 4.0 + curl * 1.8 - P.trail * 6.5 + P.stretch * 1.5
      },
      free: {
        x: -15.4 - P.spread * 4.4 + curl * 3.8 - dangle * 0.8,
        y: -8.6 - P.raiseFree * 18.0 + P.raiseWand * 0.5 + curl * 4.2 + dangle * 9.2 + (dangle ? -k * 1.1 * dangle : 0) + P.stretch * 3.2,
        z: 3.2 + P.raiseFree * 3.0 + curl * 1.8 - P.trail * 4.7 + P.stretch * 1.0
      }
    };
  }
  function solveArm(side, tgt) {
    var S = { x: side * 10.2, y: -24.6, z: 0 };
    var D = { x: tgt.x - S.x, y: tgt.y - S.y, z: tgt.z - S.z };
    var d = Math.hypot(D.x, D.y, D.z) || 0.001;
    var L1 = 10.2, L2 = 9.2;
    var dc = clamp(d, Math.abs(L1 - L2) + 0.5, L1 + L2 - 0.35);
    var ux = D.x / d, uy = D.y / d, uz = D.z / d;
    var H = { x: S.x + ux * dc, y: S.y + uy * dc, z: S.z + uz * dc };
    var a = (L1 * L1 - L2 * L2 + dc * dc) / (2 * dc);
    var h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    var bx = side * 0.85, by = 0.55, bz = 0.35 + P.dangle * 0.5 - (P.raiseWand + P.raiseFree) * 0.25;
    var dot = bx * ux + by * uy + bz * uz;
    bx -= ux * dot; by -= uy * dot; bz -= uz * dot;
    var bl = Math.hypot(bx, by, bz) || 1; bx /= bl; by /= bl; bz /= bl;
    var E = { x: S.x + ux * a + bx * h, y: S.y + uy * a + by * h, z: S.z + uz * a + bz * h };
    return { S: S, E: E, H: H };
  }
  function legJoints(side, kickPhase) {
    var tuck = P.tuck, trail = P.trail, spread = P.spread;
    var kick = Math.sin(kickPhase + (side > 0 ? 0 : 1.7)) * (P.dangle * 3.4) + P.legKick * Math.sin(time * 10 + side);
    var hip = { x: side * 4.1, y: 2.0, z: 0 };
    var knee = {
      x: hip.x + side * (0.9 + spread * 1.7) + kick * 0.22 * P.dangle,
      y: hip.y + 13.0 * (1 - 0.5 * tuck) - kick * 0.28 * P.dangle,
      z: 1.6 * P.dangle * Math.sin(kickPhase + side * 1.2) - 3.2 * trail + 5.2 * tuck + (side < 0 ? 0.6 : 0)
    };
    var ankle = {
      x: knee.x + side * (0.25 + spread * 0.8) + kick * 0.35 * P.dangle,
      y: knee.y + 12.6 * (1 - 0.62 * tuck) + kick * 0.6 * P.dangle * (1 - 0.5 * tuck),
      z: knee.z - 6.0 * trail + 3.4 * tuck - 1.8 * P.dangle * Math.cos(kickPhase + side) + (side < 0 ? -2.1 : 0)
    };
    var toe = { x: ankle.x + side * 0.25, y: ankle.y + 3.2 * (1 - 0.6 * tuck), z: ankle.z + 4.5 - 2.2 * tuck };
    return [hip, knee, ankle, toe];
  }
  function computeRig() {
    var hY = yaw + headYaw;
    var hc = pt3(0, -40, 0);
    var ht = handTargetsLocal();
    var aw = solveArm(1, ht.wand);
    var af = solveArm(-1, ht.free);
    var wHand = aw.H;
    var topL = {
      x: wHand.x + 1.2 + P.raiseWand * 2.2 + P.spread * 1.4 + Math.sin(time * 1.4) * 0.15,
      y: wHand.y - 25.5 + P.curl * 3.0,
      z: wHand.z + 1.2 - P.trail * 1.0
    };
    var botL = { x: wHand.x + 0.2 - P.raiseWand * 0.5, y: wHand.y + 10.5 - P.curl * 3.0, z: wHand.z - 0.4 };
    var starL = { x: topL.x + 0.2, y: topL.y + 1.4, z: topL.z + 0.2 };
    var bowL = { x: topL.x + 0.6, y: topL.y + 4.2, z: topL.z + 0.2 };
    var legL = legJoints(-1, time * 9);
    var legR = legJoints(1, time * 9 + 0.6);
    var cr = Math.cos(yaw), sr = Math.sin(yaw);
    var rigOut = {
      head: { x: hc.x, y: hc.y, yawH: hY, cosH: Math.cos(hY), sinH: Math.sin(hY) },
      armWand: aw, armFree: af,
      wand: { topL: topL, botL: botL, starL: starL, bowL: bowL, top: pt3(topL.x, topL.y, topL.z), bot: pt3(botL.x, botL.y, botL.z), star: pt3(starL.x, starL.y, starL.z), bow: pt3(bowL.x, bowL.y, bowL.z) },
      wandStar: pt3(starL.x, starL.y, starL.z),
      legs: [legL, legR],
      anchors: {
        backHair: [pt3(-6.2, -37, -6.2, hY), pt3(-2.2, -36, -7.2, hY), pt3(2.0, -36, -7.2, hY), pt3(6.0, -37, -6.2, hY)],
        sideL: pt3(-10.2, -41.5, 2.4, hY),
        sideR: pt3(10.2, -41.5, 2.4, hY),
        trainL: pt3(-3.6, -4.8, -5.4),
        trainR: pt3(3.4, -4.8, -5.4),
        wand1: pt3(bowL.x - 1.3, bowL.y + 1.1, bowL.z),
        wand2: pt3(bowL.x + 1.3, bowL.y + 1.1, bowL.z)
      },
      wingTip: null
    };
    // outer right wing tip world (used for trail emission)
    var wtL = wingLocal(1, false, 34, 17);
    rigOut.wingTip = pt3(wtL.x, wtL.y, wtL.z);
    rigOut.wingTipL = pt3(wingLocal(-1, false, 34, 17));
    _ = cr + sr;
    return rigOut;
  }
  var _ = 0;

  // wing local shape generator: returns local 3D point for wing-plane coords (u outward, v upward)
  function wingLocal(side, lower, u, v) {
    var open = clamp(P.wingOpen, 0, 1.2);
    var sp = P.wingSpeed;
    var fl = Math.sin(wingPhase + (lower ? 1.05 : 0) + (side < 0 ? 0.18 : 0)) * (0.5 + 0.3 * clamp(sp / 6, 0, 1.4)) * P.wingOpen;
    if (stateName === 'sleep') fl = Math.sin(time * 0.9 + side) * 0.06;
    var scO = 0.34 + 0.66 * open;
    var uu = u * scO, vv = v * scO;
    var lift = fl * (u / 46) * (lower ? 4.2 : 7.0);
    return {
      x: side * (3.8 + uu * 0.98),
      y: -18.5 - vv * (lower ? 0.66 : 0.84) + lift - (1 - open) * 2.4,
      z: -5.0 - uu * 0.22 - fl * 0.7
    };
  }
  var WING_UPPER = [[0, 0], [3, 8], [9, 16], [18, 22], [27, 25], [36, 23], [43, 17], [46, 10], [44, 4], [38, -1], [29, -4], [19, -5], [9, -4], [3, -2]];
  var WING_LOWER = [[0, 0], [4, 6], [11, 11], [19, 13], [25, 11], [28, 6], [27, 1], [22, -3], [14, -4.5], [6, -3]];
  function wingWorld(side, lower, u, v) {
    var l = wingLocal(side, lower, u, v);
    return pt3(l.x, l.y, l.z);
  }
  // ---------------- body part drawing ----------------
  function skinGrad(p0, p1) {
    return lin(p0.x, p0.y, p1.x, p1.y, [[0, '#FFF3EC'], [0.5, '#FFE3D6'], [1, '#F5C5B4']]);
  }
  function getP(side, arm) { return { S: pt3(arm.S.x, arm.S.y, arm.S.z), E: pt3(arm.E.x, arm.E.y, arm.E.z), H: pt3(arm.H.x, arm.H.y, arm.H.z) }; }

  function drawWingPart(side, lower) {
    var outline = lower ? WING_LOWER : WING_UPPER;
    var pts = [];
    for (var i = 0; i < outline.length; i++) pts.push(wingWorld(side, lower, outline[i][0], outline[i][1]));
    var base = wingWorld(side, lower, 0, 0), tip = wingWorld(side, lower, lower ? 18 : 30, lower ? 6 : 12);
    var grad = lower
      ? lin(base.x, base.y, tip.x, tip.y, [[0, 'rgba(215,246,255,0.72)'], [0.5, 'rgba(120,222,255,0.56)'], [1, 'rgba(205,168,255,0.52)']])
      : lin(base.x, base.y, tip.x, tip.y, [[0, 'rgba(240,252,255,0.86)'], [0.3, 'rgba(128,232,255,0.72)'], [0.62, 'rgba(166,170,255,0.66)'], [0.86, 'rgba(232,168,255,0.58)'], [1, 'rgba(255,202,236,0.52)']]);
    // soft outer glow
    var cx = (base.x + tip.x) * 0.5, cy = (base.y + tip.y) * 0.5;
    glow(cx, cy, 32 * scale, '#BFE6FF', 0.12);
    c.globalAlpha = 1;
    curvePath(pts, true); c.fillStyle = grad; c.fill();
    var inner = [];
    for (i = 0; i < outline.length; i++) inner.push(wingWorld(side, lower, outline[i][0] * 0.7 + 1.2, outline[i][1] * 0.7 + 0.4));
    curvePath(inner, true); c.fillStyle = 'rgba(255,255,255,0.22)'; c.fill();
    curvePath(pts, true); c.strokeStyle = 'rgba(245,252,255,0.95)'; c.lineWidth = 0.72 * scale; c.lineJoin = 'round'; c.stroke();
    var veins = lower ? [[22, 6], [15, 8.8], [8, 6.8]] : [[41, 11], [37, 3], [28, -2.2], [19, 18], [31, 15]];
    for (i = 0; i < veins.length; i++) {
      var vp = wingWorld(side, lower, veins[i][0], veins[i][1]);
      strokePts([base, vp], 'rgba(255,255,255,0.68)', 0.5 * scale, false);
      var q1 = wingWorld(side, lower, veins[i][0] * 0.55, veins[i][1] * 0.55);
      var q2 = wingWorld(side, lower, veins[i][0] * 0.55 + (side * 4), veins[i][1] * 0.55 + 4);
      strokePts([q1, q2], 'rgba(255,255,255,0.38)', 0.36 * scale, false);
    }
    var sp = lower ? [[14, 4], [20, 7], [10, 7]] : [[28, 12], [36, 8], [22, 16], [16, 5], [40, 13], [32, 17]];
    for (i = 0; i < sp.length; i++) {
      var sw = wingWorld(side, lower, sp[i][0], sp[i][1]);
      var tw = 0.5 + 0.5 * Math.sin(time * 3.1 + i * 1.7 + side * 0.9);
      drawSparkle(sw.x, sw.y, (0.85 + 0.5 * tw) * scale, time * 0.25 + i, '#FFFFFF', 0.5 + 0.38 * tw, 0.17);
    }
  }

  function addSkirtPanel(parts, layer, k, phiC, w, topW, hemW, grad, isOuter) {
    var pts = topW.concat(hemW.slice().reverse());
    var depth = pt3(Math.sin(phiC) * 10.5, 0, Math.cos(phiC) * 10.5).z + layer * 0.25;
    // use exact panel depth
    var pMid = pt3(Math.sin(phiC) * 10.5, 4, Math.cos(phiC) * 10.5);
    parts.push({
      z: pMid.z + layer * 0.25, draw: function () {
        curvePath(pts, true); c.fillStyle = grad; c.fill();
        if (isOuter && (k % 2 === 0)) { c.fillStyle = 'rgba(190,205,255,0.055)'; c.fill(); }
        c.strokeStyle = isOuter ? 'rgba(198,214,255,0.26)' : 'rgba(232,238,255,0.2)';
        c.lineWidth = 0.4 * scale; c.lineJoin = 'round'; c.stroke();
        if (isOuter) {
          strokePts(hemW, 'rgba(242,246,255,0.58)', 0.55 * scale, false);
          // constellation specks + linked lines
          var pA = null, pB = null;
          for (var s = 0; s < 3; s++) {
            var ph = phiC + (s - 1) * 0.2 * w;
            var u = s === 1 ? 0.72 : (s === 0 ? 0.42 : 0.56);
            var r = 6.15 + (13.4 - 6.15) * u;
            var y = -5.4 + (13.0 + 11.0 * 0.45) * u * 0.62 + (s === 1 ? 2.2 : 0.8);
            var star = pt3(Math.sin(ph) * r, y, Math.cos(ph) * r);
            var tw = 0.55 + 0.45 * Math.sin(time * 2.6 + k * 1.3 + s * 2.1);
            if (s === 0) pA = star; else if (s === 1) pB = star;
            drawSparkle(star.x, star.y, (s === 1 ? 1.18 : 0.82) * scale * (0.78 + 0.28 * tw), time * 0.2 + k + s, '#FFF7D6', 0.42 + 0.45 * tw, 0.17);
            if (s === 1 && pA) strokePts([pA, star], 'rgba(226,236,255,0.34)', 0.28 * scale, false);
          }
          if (pB) strokePts([pB, pt3(Math.sin(phiC + 0.2 * w) * 11.5, 1.5, Math.cos(phiC + 0.2 * w) * 11.5)], 'rgba(226,236,255,0.26)', 0.26 * scale, false);
        }
      }
    });
    _ = depth;
  }
  function addSkirtPanels(parts) {
    var N = 10;
    for (var layer = 0; layer < 2; layer++) {
      for (var k = 0; k < N; k++) {
        var phiC = (k + (layer ? 0.5 : 0)) / N * TAU;
        var w = (TAU / N) * (layer ? 0.9 : 1.08);
        var backness = (1 - Math.cos(phiC)) / 2;
        var topY = -5.4;
        var hemBase = layer === 0 ? (11.5 + 23.0 * Math.pow(backness, 1.2)) : (8.8 + 17.0 * Math.pow(backness, 1.18));
        var rHem = layer === 0 ? (13.4 + 6.4 * backness) : (10.3 + 3.2 * backness);
        var topW = [], hemW = [];
        var j;
        for (j = 0; j < 4; j++) {
          var ph = phiC - w * 0.5 + w * j / 3;
          topW.push(pt3(Math.sin(ph) * 6.15, topY, Math.cos(ph) * 6.15));
        }
        for (j = 0; j < 5; j++) {
          var ph2 = phiC - w * 0.5 + w * j / 4;
          var wob = Math.sin(time * 2.1 + ph2 * 2.4 + layer * 1.1) * 0.85 * (1 - P.curl * 0.55) + Math.sin(time * 1.25 + k) * 0.28;
          hemW.push(pt3(Math.sin(ph2) * rHem, hemBase + wob - P.curl * 2.2, Math.cos(ph2) * rHem));
        }
        var pTop = pt3(Math.sin(phiC) * 6.15, topY, Math.cos(phiC) * 6.15);
        var pHem = pt3(Math.sin(phiC) * rHem, hemBase, Math.cos(phiC) * rHem);
        var grad;
        if (layer === 0) {
          grad = lin(pTop.x, pTop.y, pHem.x, pHem.y, [[0, '#151b4b'], [0.42, '#2c2f80'], [0.74, 'rgba(86,70,190,0.96)'], [0.92, 'rgba(146,118,236,0.9)'], [1, 'rgba(198,168,255,0.84)']]);
        } else {
          grad = lin(pTop.x, pTop.y, pHem.x, pHem.y, [[0, 'rgba(92,120,226,0.5)'], [0.5, 'rgba(142,154,255,0.38)'], [1, 'rgba(232,216,255,0.28)']]);
        }
        addSkirtPanel(parts, layer, k, phiC, w, topW, hemW, grad, layer === 0);
      }
    }
  }

  function drawLegPart(side) {
    var lj = rig.legs[side > 0 ? 1 : 0];
    var w = [];
    for (var i = 0; i < lj.length; i++) w.push(pt3(lj[i].x, lj[i].y, lj[i].z));
    var hip = w[0], knee = w[1], ankle = w[2], toe = w[3];
    var g1 = skinGrad(hip, knee);
    drawTaper([hip, knee], [3.5, 2.75], g1, 1, 'rgba(196,126,116,0.38)', 0.28);
    drawTaper([knee, ankle], [2.75, 1.8], skinGrad(knee, ankle), 1, 'rgba(196,126,116,0.38)', 0.28);
    drawTaper([ankle, toe], [1.8, 1.15], skinGrad(ankle, toe), 1, 'rgba(196,126,116,0.38)', 0.24);
    drawCircle(ankle.x, ankle.y, 1.28 * scale, '#FFE7DA', 1);
    // anklet ring (horizontal circle around ankle)
    var ringPts = [];
    for (var a = 0; a <= 10; a++) {
      var ang = a / 10 * TAU;
      ringPts.push(pt3(lj[2].x + Math.cos(ang) * 2.05, lj[2].y - 0.6 + Math.sin(ang) * 0.45, lj[2].z + Math.sin(ang) * 2.05));
    }
    strokePts(ringPts, 'rgba(220,236,255,0.9)', 0.42 * scale, false);
    var sp = pt3(lj[2].x + 1.6, lj[2].y - 0.7, lj[2].z + 1.4);
    drawSparkle(sp.x, sp.y, 1.15 * scale, time * 0.5 + side, '#EAF4FF', 0.95, 0.2);
  }

  function torsoSide(y, rx, rz, side, yv) {
    var s = Math.sin(yv), co = Math.cos(yv);
    var amp = Math.sqrt(rx * rx * co * co + rz * rz * s * s) * scale;
    var p = pt3(0, y, 0, yv);
    return { x: p.x + side * amp * cosRoll, y: p.y + side * amp * sinRoll };
  }
  function drawTorsoPart(parts) {
    var torsoZ = pt3(0, -16, 3).z;
    parts.push({
      z: torsoZ, draw: function () {
        var cv = Math.cos(yaw), sv = Math.sin(yaw);
        var ys = [-27.2, -23.5, -18.5, -12.5, -7.8, -5.2];
        var rxs = [7.2, 10.0, 9.2, 7.7, 6.7, 6.25];
        var rzs = [4.8, 5.8, 5.7, 5.0, 4.5, 4.15];
        var L = [], Rr = [];
        for (var i = 0; i < ys.length; i++) { L.push(torsoSide(ys[i], rxs[i], rzs[i], -1, yaw)); Rr.push(torsoSide(ys[i], rxs[i], rzs[i], 1, yaw)); }
        var skinPath = L.concat(Rr.slice().reverse());
        var pTop = pt3(0, -27, 0), pBot = pt3(0, -5, 0);
        curvePath(skinPath, true); c.fillStyle = skinGrad(pTop, pBot); c.fill();
        // neck
        var nA = pt3(0, -28.5, 0), nB = pt3(0, -35.5, 0);
        drawTaper([nB, nA], [3.7, 4.2], skinGrad(nB, nA), 1, 'rgba(205,140,130,0.28)', 0.22);
        // choker ring
        var ch = [];
        for (var a = 0; a <= 10; a++) { var ang = a / 10 * TAU; ch.push(pt3(Math.cos(ang) * 4.05, -30.8 + Math.sin(ang) * 0.45, Math.sin(ang) * 3.5, yaw + headYaw)); }
        strokePts(ch, 'rgba(222,236,255,0.92)', 0.55 * scale, false);
        var pend = pt3(0, -29.8, 4.0, yaw + headYaw);
        if (Math.cos(yaw + headYaw) > 0.08) drawSparkle(pend.x, pend.y, 1.3 * scale, time * 0.4, '#FFF7D6', 0.95, 0.2);
        // bodice overlay
        var bYs = [-23.8, -18.5, -12.5, -7.8, -5.2], brx = [9.8, 9.2, 7.7, 6.7, 6.25], brz = [5.75, 5.7, 5.0, 4.5, 4.15];
        var BL = [], BR = [];
        for (i = 0; i < bYs.length; i++) { BL.push(torsoSide(bYs[i], brx[i], brz[i], -1, yaw)); BR.push(torsoSide(bYs[i], brx[i], brz[i], 1, yaw)); }
        var bPath = BL.concat(BR.slice().reverse());
        var bTop = pt3(0, -24, 0);
        curvePath(bPath, true);
        c.fillStyle = lin(bTop.x, bTop.y, pBot.x, pBot.y, [[0, '#12173f'], [0.42, '#20276a'], [0.78, '#333b93'], [1, '#1c2158']]);
        c.fill();
        c.strokeStyle = 'rgba(130,150,235,0.35)'; c.lineWidth = 0.35 * scale; c.stroke();
        // front sweetheart cutout + jewel
        if (cv > 0.06) {
          var cut = [pt3(-6.5, -25.6, 2.8), pt3(-4.5, -22.6, 5.4), pt3(-1.7, -21.3, 5.9), pt3(0, -22.5, 6.05), pt3(1.7, -21.3, 5.9), pt3(4.5, -22.6, 5.4), pt3(6.5, -25.6, 2.8), pt3(4.2, -27.2, 2.4), pt3(0, -27.8, 2.6), pt3(-4.2, -27.2, 2.4)];
          curvePath(cut, true); c.fillStyle = skinGrad(pTop, pBot); c.fill();
          strokePts(cut, 'rgba(205,224,255,0.85)', 0.55 * scale, true);
          // corset stitching
          var gem = pt3(0, -21.7, 6.35);
          strokePts([pt3(-6.4, -18.4, 4.6), pt3(0, -16.2, 5.6), pt3(6.4, -18.4, 4.6)], 'rgba(205,218,255,0.5)', 0.38 * scale, false);
          strokePts([pt3(0, -20.4, 5.9), pt3(0, -6.4, 4.35)], 'rgba(205,218,255,0.42)', 0.38 * scale, false);
          strokePts([pt3(-4.4, -19.6, 4.9), pt3(-3.2, -6.8, 4.2)], 'rgba(205,218,255,0.3)', 0.32 * scale, false);
          strokePts([pt3(4.4, -19.6, 4.9), pt3(3.2, -6.8, 4.2)], 'rgba(205,218,255,0.3)', 0.32 * scale, false);
          glow(gem.x, gem.y, 8.5 * scale, '#FFF1BE', 0.45);
          drawSparkle(gem.x, gem.y, 2.6 * scale, 0.1, '#FFF7D6', 0.98, 0.18);
          drawSparkle(gem.x, gem.y, 1.55 * scale, 0.6, '#FFFFFF', 0.95, 0.18);
        } else if (cv < -0.06) {
          // V-back cutout + lacing
          var vb = [pt3(-6.0, -25.6, -3.2), pt3(6.0, -25.6, -3.2), pt3(2.6, -15.2, -4.8), pt3(0, -12.6, -4.8), pt3(-2.6, -15.2, -4.8)];
          fillPts(vb, skinGrad(pTop, pBot), 1);
          strokePts(vb, 'rgba(235,238,255,0.35)', 0.35 * scale, true);
          for (var j = 0; j < 3; j++) {
            var yy = -24 + j * 3.0;
            strokePts([pt3(-3.2, yy, -3.8), pt3(3.2, yy + 1.2, -3.8)], 'rgba(215,225,255,0.6)', 0.38 * scale, false);
            strokePts([pt3(3.2, yy, -3.8), pt3(-3.2, yy + 1.2, -3.8)], 'rgba(215,225,255,0.45)', 0.34 * scale, false);
          }
        }
        // subtle shoulder/upper body glow
        if (cv > 0.15) {
          var hl = pt3(-3.6, -19, 5.2);
          glow(hl.x, hl.y, 10 * scale, '#9FB4FF', 0.14);
        }
        _ = sv;
      }
    });
    // waist belt
    var beltZ = torsoZ + 0.5;
    parts.push({
      z: beltZ, draw: function () {
        var ring = [];
        for (var a = 0; a <= 14; a++) { var ang = a / 14 * TAU; ring.push(pt3(Math.sin(ang) * 6.45, -5.55 + Math.sin(ang * 2 + time * 1.4) * 0.25, Math.cos(ang) * 4.35)); }
        var p0 = pt3(-6.5, -5.5, 0), p1 = pt3(6.5, -5.5, 0);
        c.globalAlpha = 1;
        c.beginPath(); c.moveTo(ring[0].x, ring[0].y);
        for (var i = 1; i < ring.length - 1; i++) c.quadraticCurveTo(ring[i].x, ring[i].y, (ring[i].x + ring[i + 1].x) * 0.5, (ring[i].y + ring[i + 1].y) * 0.5);
        c.lineTo(ring[ring.length - 1].x, ring[ring.length - 1].y);
        c.strokeStyle = lin(p0.x, p0.y, p1.x, p1.y, [[0, '#9db8ff'], [0.45, '#f2f7ff'], [1, '#8ea6f5']]);
        c.lineWidth = 1.15 * scale; c.lineCap = 'round'; c.stroke();
        if (Math.cos(yaw) > 0.05) {
          var fr = pt3(0, -5.2, 4.5);
          drawSparkle(fr.x, fr.y, 1.55 * scale, time * 0.3, '#FFF7D6', 0.96, 0.18);
        }
      }
    });
  }

  function drawArmPart(side, isWand) {
    var arm = isWand ? rig.armWand : rig.armFree;
    var p = getP(side, arm);
    var S = p.S, E = p.E, H = p.H;
    var alpha = 1;
    // sleeve puff (sheer lavender)
    var sp = pt3(lerp(arm.S.x, arm.E.x, 0.32), lerp(arm.S.y, arm.E.y, 0.32), lerp(arm.S.z, arm.E.z, 0.32));
    drawEllipse(sp.x, sp.y, 3.2 * scale, 2.6 * scale, roll + side * 0.25, 'rgba(168,150,255,0.5)', 0.95);
    drawEllipse(sp.x, sp.y - 0.4 * scale, 2.1 * scale, 1.6 * scale, roll, 'rgba(240,236,255,0.36)', 0.9);
    // skin arm
    drawTaper([S, E, H], [2.15, 1.62, 1.3], skinGrad(S, H), alpha, 'rgba(200,132,122,0.32)', 0.25);
    drawCircle(E.x, E.y, 1.22 * scale, '#FFE8DC', 0.98);
    // wrist bracelet
    var bp = { x: lerp(E.x, H.x, 0.88), y: lerp(E.y, H.y, 0.88) };
    c.globalAlpha = 0.95; c.beginPath(); c.arc(bp.x, bp.y, 1.65 * scale, 0, TAU); c.strokeStyle = 'rgba(224,238,255,0.9)'; c.lineWidth = 0.5 * scale; c.stroke(); c.globalAlpha = 1;
    // hand
    drawCircle(H.x, H.y, 1.55 * scale, '#FFE6D9', 1);
    if (isWand) drawCircle(H.x + 0.3 * scale, H.y - 0.3 * scale, 0.75 * scale, 'rgba(255,247,240,0.8)', 0.9);
    else drawSparkle(bp.x, bp.y, 1.0 * scale, time * 0.4, '#DCEBFF', 0.9, 0.2);
  }

  function drawBowAt(bw) {
    c.save(); c.translate(bw.x, bw.y); c.rotate(roll + Math.sin(time * 1.5) * 0.08); c.scale(scale, scale);
    var g = lin(-5, 0, 5, 0, [[0, '#c9b5ff'], [0.5, '#f2e9ff'], [1, '#b49cff']]);
    c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(-4.8, -2.8, -5.4, 2.2, -0.3, 1.2); c.closePath(); c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = 0.35; c.stroke();
    c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(4.8, -2.8, 5.4, 2.2, 0.3, 1.2); c.closePath(); c.fillStyle = g; c.fill(); c.stroke();
    c.beginPath(); c.arc(0, 0.4, 1.25, 0, TAU); c.fillStyle = '#e6dbff'; c.fill(); c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 0.3; c.stroke();
    c.restore();
  }
  function drawWandPart() {
    var w = rig.wand;
    var bot = w.bot, top = w.top, star = w.star, bow = w.bow;
    // staff
    strokePts([bot, top], 'rgba(54,74,136,0.9)', 2.25 * scale, false);
    c.globalAlpha = 1; c.lineCap = 'round';
    c.beginPath(); c.moveTo(bot.x, bot.y); c.lineTo(top.x, top.y);
    c.strokeStyle = lin(bot.x, bot.y, top.x, top.y, [[0, '#d7e9ff'], [0.45, '#a6c0ff'], [0.8, '#f6fbff'], [1, '#c6d9ff']]);
    c.lineWidth = 1.05 * scale; c.stroke();
    // shaft nodes
    for (var i = 0; i < 2; i++) {
      var t = i === 0 ? 0.42 : 0.7;
      var nx = lerp(bot.x, top.x, t), ny = lerp(bot.y, top.y, t);
      drawSparkle(nx, ny, 1.25 * scale, 0.2 + i * 0.6, '#EAF4FF', 0.9, 0.22);
    }
    // crescent
    c.save(); c.translate(top.x, top.y); c.rotate(roll + Math.sin(time * 1.2) * 0.05 + 0.15); c.scale(scale, scale);
    c.beginPath(); c.moveTo(0.5, -6.0); c.bezierCurveTo(-6.3, -5.5, -6.6, 4.0, -0.2, 6.0); c.bezierCurveTo(-3.2, 3.4, -3.3, -3.4, 0.5, -6.0); c.closePath();
    c.fillStyle = lin(-5, -5, 3, 5, [[0, '#ffffff'], [0.45, '#c8dcff'], [0.82, '#9eb6ff'], [1, '#e8f2ff']]);
    c.fill(); c.strokeStyle = 'rgba(245,250,255,0.92)'; c.lineWidth = 0.55; c.stroke();
    c.beginPath(); c.moveTo(-1.2, -4.7); c.quadraticCurveTo(-4.7, -1.3, -2.8, 2.9); c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = 0.5; c.stroke();
    c.restore();
    // glowing star
    var pulse = 0.5 + 0.5 * Math.sin(time * 2.6);
    var glowA = 0.35 + 0.18 * pulse + 0.35 * P.raiseWand;
    glow(star.x, star.y, (10 + 5 * pulse + 8 * P.raiseWand) * scale, '#FFF1BE', glowA);
    var sr = (3.5 + 0.45 * pulse + 0.8 * P.raiseWand) * scale;
    drawSparkle(star.x, star.y, sr, time * 0.35 + roll, '#FFF7D6', 0.98, 0.17);
    drawSparkle(star.x, star.y, sr * 0.6, -time * 0.45 + roll + Math.PI * 0.25, '#FFFFFF', 0.95, 0.17);
    // bow
    drawBowAt(bow);
    // tiny orbiting star bits while casting
    if (stateName === 'cast') {
      for (var k = 0; k < 3; k++) {
        var an = time * 5.5 + k * TAU / 3;
        var ox = star.x + Math.cos(an) * 7 * scale, oy = star.y + Math.sin(an) * 4.5 * scale;
        drawSparkle(ox, oy, 1.35 * scale, an, '#FFFFFF', 0.85, 0.18);
      }
    }
  }
  function drawHairCapPart() {
    var h = rig.head, cv = h.cosH;
    c.save(); c.translate(h.x, h.y); c.rotate(roll);
    var rx = 10.45 * scale * (0.87 + 0.13 * Math.abs(cv)), ry = 11.0 * scale;
    c.beginPath(); c.ellipse(0, -1.1 * scale, rx, ry, 0, 0, TAU);
    c.fillStyle = lin(0, -ry, 0, ry, [[0, '#E8F1FF'], [0.34, '#B4CDF8'], [0.7, '#8FA5EA'], [1, '#8078D8']]);
    c.fill();
    c.beginPath(); c.ellipse(-rx * 0.24, -ry * 0.4, rx * 0.46, ry * 0.36, -0.4, 0, TAU);
    c.fillStyle = 'rgba(255,255,255,0.26)'; c.fill();
    c.strokeStyle = 'rgba(92,108,180,0.45)'; c.lineWidth = 0.5 * scale; c.stroke();
    // hair flow strands
    c.strokeStyle = 'rgba(102,122,194,0.48)'; c.lineWidth = 0.38 * scale; c.lineCap = 'round';
    for (var s = 0; s < 5; s++) {
      var sx = (s - 2) * 1.9 * scale;
      c.beginPath(); c.moveTo(sx * 0.35, -ry * 0.92); c.quadraticCurveTo(sx * 1.35, -ry * 0.35, sx * 1.7, ry * 0.55); c.stroke();
    }
    c.restore();
  }
  function drawEar(side, hY, cv, sv) {
    var depth = pt3(side * 12, -42, 0, hY).z;
    if (Math.abs(sv) > 0.78 && depth < -1.0) return;
    var b1 = pt3(side * 8.6, -44.0, 0.8, hY), b2 = pt3(side * 8.1, -39.8, 0.8, hY), tip = pt3(side * 15.0, -46.0, -1.0, hY);
    var c1 = { x: lerp(b1.x, tip.x, 0.5) + side * 0.4 * scale * cv, y: lerp(b1.y, tip.y, 0.5) - 1.4 * scale };
    var c2 = { x: lerp(b2.x, tip.x, 0.42), y: lerp(b2.y, tip.y, 0.42) + 1.0 * scale };
    c.beginPath(); c.moveTo(b1.x, b1.y); c.quadraticCurveTo(c1.x, c1.y, tip.x, tip.y); c.quadraticCurveTo(c2.x, c2.y, b2.x, b2.y); c.closePath();
    c.fillStyle = lin(b1.x, b1.y, tip.x, tip.y, [[0, '#FFEDE4'], [0.6, '#FFD9CB'], [1, '#F4BBA9']]);
    c.fill(); c.strokeStyle = 'rgba(210,142,132,0.55)'; c.lineWidth = 0.42 * scale; c.stroke();
    var i1 = { x: lerp(b1.x, tip.x, 0.25), y: lerp(b1.y, tip.y, 0.25) }, i2 = { x: lerp(b2.x, tip.x, 0.25), y: lerp(b2.y, tip.y, 0.25) }, it = { x: lerp(tip.x, b1.x, 0.28), y: lerp(tip.y, b2.y, 0.28) };
    c.beginPath(); c.moveTo(i1.x, i1.y); c.lineTo(it.x, it.y); c.lineTo(i2.x, i2.y); c.closePath();
    c.fillStyle = 'rgba(246,176,164,0.82)'; c.fill();
  }
  function drawEye(pe, side, cv, lookX, lookY) {
    var absCv = Math.abs(cv);
    var wScale = 0.52 + 0.48 * absCv;
    var blink = (((time + 1.3) % 3.7) < 0.105 || ((time + 3.1) % 8.9) < 0.085);
    var lx = pe.x, ly = pe.y;
    if (stateName === 'dizzy') {
      c.strokeStyle = '#3b2d63'; c.lineWidth = 0.62 * scale; c.lineCap = 'round';
      c.beginPath();
      for (var t = 0; t < 16; t++) {
        var a = t * 0.55, rr = 0.18 * scale + t * 0.11 * scale;
        var xx = lx + Math.cos(a) * rr * wScale, yy = ly + Math.sin(a) * rr;
        if (t === 0) c.moveTo(xx, yy); else c.lineTo(xx, yy);
      }
      c.stroke(); return;
    }
    var sleepy = P.sleepy;
    if (sleepy > 0.72 || blink) {
      c.strokeStyle = '#3c2f61'; c.lineWidth = 0.72 * scale; c.lineCap = 'round';
      c.beginPath();
      var y0 = ly + (sleepy > 0.72 ? 0.15 : 0) * scale;
      c.moveTo(lx - 2.1 * scale * wScale, y0 - 0.15 * scale);
      c.quadraticCurveTo(lx, y0 + (sleepy > 0.72 ? 0.85 : 0.4) * scale, lx + 2.1 * scale * wScale, y0 - 0.15 * scale);
      c.stroke();
      // brow
      c.strokeStyle = 'rgba(150,166,208,0.8)'; c.lineWidth = 0.45 * scale;
      c.beginPath(); c.moveTo(lx - 1.8 * scale * wScale, ly - 2.7 * scale); c.quadraticCurveTo(lx, ly - 3.1 * scale, lx + 1.8 * scale * wScale, ly - 2.75 * scale); c.stroke();
      return;
    }
    if (P.happy > 0.62 && stateName !== 'wake') {
      c.strokeStyle = '#3c2f61'; c.lineWidth = 0.78 * scale; c.lineCap = 'round';
      c.beginPath(); c.moveTo(lx - 2.25 * scale * wScale, ly + 0.55 * scale);
      c.quadraticCurveTo(lx, ly - 1.7 * scale, lx + 2.25 * scale * wScale, ly + 0.55 * scale); c.stroke();
      c.strokeStyle = 'rgba(150,166,208,0.82)'; c.lineWidth = 0.45 * scale;
      c.beginPath(); c.moveTo(lx - 1.8 * scale * wScale, ly - 2.5 * scale); c.quadraticCurveTo(lx, ly - 3.15 * scale, lx + 1.8 * scale * wScale, ly - 2.55 * scale); c.stroke();
      return;
    }
    var eo = clamp(1 - sleepy * 0.75 + P.surprise * 0.22 + P.yawn * 0.05, 0.18, 1.22);
    var hw = 2.56 * scale * wScale * (stateName === 'grabbed' || stateName === 'tossed' ? 1.08 : 1);
    var hh = 3.12 * scale * eo * (stateName === 'grabbed' || stateName === 'tossed' ? 1.12 : 1);
    var shx = lookX * 0.42 * scale, shy = lookY * 0.38 * scale;
    // sclera
    c.save(); c.translate(lx, ly); c.rotate(roll);
    c.beginPath(); c.ellipse(0, 0, hw * 1.05, hh * 1.04, 0, 0, TAU);
    c.fillStyle = 'rgba(255,252,255,0.97)'; c.fill();
    c.beginPath(); c.ellipse(0, 0, hw, hh, 0, 0, TAU); c.clip();
    // iris
    var gx = shx, gy = shy;
    c.beginPath(); c.ellipse(gx, gy + 0.25 * scale, hw * 0.8, hh * 0.9, 0, 0, TAU);
    c.fillStyle = lin(0, gy - hh, 0, gy + hh, [[0, '#211d4e'], [0.36, '#383f9f'], [0.68, '#5d7cf0'], [0.9, '#9edcff'], [1, '#d8f6ff']]);
    c.fill();
    c.beginPath(); c.ellipse(gx, gy + 0.05 * scale, hw * 0.34, hh * 0.42, 0, 0, TAU);
    c.fillStyle = 'rgba(18,15,44,0.9)'; c.fill();
    c.beginPath(); c.ellipse(gx, gy - hh * 0.12, hw * 0.5, hh * 0.28, 0, 0, TAU);
    c.fillStyle = 'rgba(90,120,230,0.45)'; c.fill();
    c.beginPath(); c.ellipse(gx, gy + hh * 0.5, hw * 0.5, hh * 0.2, 0, 0, TAU);
    c.fillStyle = 'rgba(194,238,255,0.55)'; c.fill();
    c.restore();
    // highlights
    drawCircle(lx - hw * 0.36 + shx, ly - hh * 0.46 + shy, 0.86 * scale, '#FFFFFF', 1);
    drawCircle(lx + hw * 0.36 + shx, ly + hh * 0.36 + shy, 0.4 * scale, 'rgba(255,255,255,0.88)', 1);
    drawCircle(lx - hw * 0.1 + shx, ly + hh * 0.22 + shy, 0.28 * scale, 'rgba(255,255,255,0.65)', 1);
    // upper lash
    c.strokeStyle = '#2c234b'; c.lineWidth = 0.95 * scale; c.lineCap = 'round';
    c.beginPath(); c.moveTo(lx - hw * 1.08, ly - 0.15 * scale);
    c.quadraticCurveTo(lx - hw * 0.25, ly - hh * 1.26, lx + hw * 1.08, ly - 0.3 * scale); c.stroke();
    if (side < 0) { c.beginPath(); c.moveTo(lx - hw * 1.08, ly - 0.15 * scale); c.lineTo(lx - hw * 1.3, ly - 0.52 * scale); c.stroke(); }
    else { c.beginPath(); c.moveTo(lx + hw * 1.08, ly - 0.3 * scale); c.lineTo(lx + hw * 1.3, ly - 0.68 * scale); c.stroke(); }
    // eyelid crease
    c.strokeStyle = 'rgba(178,142,150,0.55)'; c.lineWidth = 0.38 * scale;
    c.beginPath(); c.moveTo(lx - hw * 0.82, ly - hh * 1.32); c.quadraticCurveTo(lx, ly - hh * 1.55, lx + hw * 0.82, ly - hh * 1.32); c.stroke();
    // brow
    var by = P.surprise > 0.4 ? -0.35 * scale : 0;
    c.strokeStyle = 'rgba(150,166,208,0.85)'; c.lineWidth = 0.46 * scale;
    c.beginPath(); c.moveTo(lx - hw * 0.92, ly - hh * 1.78 + by); c.quadraticCurveTo(lx, ly - hh * 2.05 - 0.3 * scale + by, lx + hw * 0.92, ly - hh * 1.72 + by); c.stroke();
  }
  function drawHeadPart() {
    var h = rig.head, hY = h.yawH, cv = h.cosH, sv = h.sinH;
    c.save(); c.translate(h.x, h.y); c.rotate(roll);
    var hw = 10.1 * scale * (0.86 + 0.14 * Math.abs(cv)), hh = 10.9 * scale;
    c.beginPath(); c.ellipse(0, -0.35 * scale, hw, hh, 0, 0, TAU);
    c.fillStyle = lin(0, -hh, 0, hh, [[0, '#FFF4ED'], [0.55, '#FFE5D9'], [1, '#F3C4B4']]);
    c.fill();
    c.globalAlpha = 0.32; c.beginPath(); c.ellipse(0, 5.1 * scale, hw * 0.74, hh * 0.4, 0, 0, TAU); c.fillStyle = '#EFB2A2'; c.fill(); c.globalAlpha = 1;
    c.restore();
    drawEar(-1, hY, cv, sv); drawEar(1, hY, cv, sv);
    if (cv > -0.2) {
      for (var es = -1; es <= 1; es += 2) {
        var eg = pt3(es * 8.5, -40.3, 1.6, hY);
        drawSparkle(eg.x, eg.y, 1.05 * scale, time * 0.3 + es, '#FFF7D6', 0.9, 0.18);
      }
    }
    if (cv > 0.06) {
      var lookX = 0, lookY = 0;
      if (hasPtr) {
        lookX = clamp((pointerX - rig.head.x) / (130 * scale), -0.55, 0.55);
        lookY = clamp((pointerY - rig.head.y) / (130 * scale), -0.55, 0.55);
      }
      // blush
      for (var sd = -1; sd <= 1; sd += 2) {
        var bp = pt3(sd * 6.3, -36.2, 8.3, hY);
        drawEllipse(bp.x, bp.y, 2.15 * scale * (0.55 + 0.45 * Math.abs(cv)), 1.15 * scale, roll, 'rgba(255,150,178,0.34)', 1);
      }
      // eyes
      var showBoth = Math.abs(sv) < 0.54;
      if (showBoth) {
        drawEye(pt3(-4.15, -40.55, 9.1, hY), -1, cv, lookX, lookY);
        drawEye(pt3(4.15, -40.55, 9.1, hY), 1, cv, lookX, lookY);
      } else {
        var nearX = sv > 0 ? -4.15 : 4.15;
        drawEye(pt3(nearX, -40.55, 9.1, hY), sv > 0 ? -1 : 1, cv * 0.9, lookX, lookY);
      }
      // nose
      var np = pt3(0, -37.3, 10.0, hY);
      drawEllipse(np.x, np.y, 0.36 * scale, 0.28 * scale, roll, 'rgba(208,136,124,0.55)', 1);
      // mouth
      var mp = pt3(0, -34.5, 9.4, hY);
      var mw = (0.5 + 0.5 * Math.abs(cv)) * scale;
      var lineC = '#A85A6C';
      if (stateName === 'sleep' || (P.sleepy > 0.7)) {
        c.strokeStyle = lineC; c.lineWidth = 0.5 * scale; c.lineCap = 'round';
        c.beginPath(); c.moveTo(mp.x - 0.7 * mw, mp.y); c.quadraticCurveTo(mp.x, mp.y + 0.35 * scale, mp.x + 0.7 * mw, mp.y); c.stroke();
      } else if (P.yawn > 0.42) {
        drawEllipse(mp.x, mp.y + 0.7 * scale, 1.45 * mw, (1.7 + 0.9 * P.yawn) * scale, roll, '#7E3450', 1);
        drawEllipse(mp.x, mp.y + (1.2 + 0.55 * P.yawn) * scale, 0.85 * mw, 0.55 * scale, roll, '#E58AA0', 0.95);
        c.strokeStyle = 'rgba(120,50,76,0.9)'; c.lineWidth = 0.45 * scale;
        c.beginPath(); c.ellipse(mp.x, mp.y + 0.7 * scale, 1.45 * mw, (1.7 + 0.9 * P.yawn) * scale, roll, 0, TAU); c.stroke();
      } else if (P.surprise > 0.5) {
        drawEllipse(mp.x, mp.y + 0.25 * scale, 0.85 * mw, 1.1 * scale, roll, '#7E3450', 1);
        c.strokeStyle = 'rgba(110,44,68,0.8)'; c.lineWidth = 0.35 * scale;
        c.beginPath(); c.ellipse(mp.x, mp.y + 0.25 * scale, 0.85 * mw, 1.1 * scale, roll, 0, TAU); c.stroke();
      } else if (P.mouthOpen > 0.24 || P.happy > 0.62) {
        var mo = clamp(0.35 + P.mouthOpen * 0.9, 0.35, 1.2);
        drawEllipse(mp.x, mp.y + 0.45 * scale, 1.35 * mw, 1.25 * mo * scale, roll, '#803550', 1);
        drawEllipse(mp.x, mp.y + (0.85 * mo + 0.1) * scale, 0.78 * mw, 0.45 * mo * scale, roll, '#E78FA4', 0.95);
        c.strokeStyle = 'rgba(112,44,68,0.85)'; c.lineWidth = 0.4 * scale;
        c.beginPath(); c.ellipse(mp.x, mp.y + 0.45 * scale, 1.35 * mw, 1.25 * mo * scale, roll, 0, TAU); c.stroke();
      } else {
        c.strokeStyle = lineC; c.lineWidth = 0.55 * scale; c.lineCap = 'round';
        c.beginPath(); c.moveTo(mp.x - 1.0 * mw, mp.y - 0.05 * scale); c.quadraticCurveTo(mp.x, mp.y + 0.85 * scale, mp.x + 1.0 * mw, mp.y - 0.05 * scale); c.stroke();
      }
    }
  }
  var ox0 = function () { return previewMode ? 0 : Math.round(x - W * 0.5); };
  var oy0 = function () { return previewMode ? 0 : Math.round(y - H * 0.55); };

  function drawBangsPart() {
    var hY = rig.head.yawH, cv = rig.head.cosH;
    if (cv <= 0.05) return;
    var locks = [
      { r: [-9.2, -46.8, 0.2], m: [-10.6, -42.4, 5.0], t: [-9.9, -36.0, 6.6], w: [2.3, 2.5, 0.55] },
      { r: [9.2, -46.8, 0.2], m: [10.6, -42.6, 5.1], t: [10.0, -36.4, 6.7], w: [2.3, 2.5, 0.55] },
      { r: [-6.0, -48.8, 1.6], m: [-7.6, -44.6, 7.0], t: [-6.7, -37.4, 9.0], w: [2.5, 2.9, 0.6] },
      { r: [6.0, -48.8, 1.6], m: [7.7, -44.8, 7.2], t: [6.9, -37.8, 9.1], w: [2.5, 2.9, 0.6] },
      { r: [-3.4, -49.8, 2.4], m: [-4.8, -45.2, 8.0], t: [-4.4, -38.2, 9.7], w: [2.2, 2.6, 0.5] },
      { r: [3.6, -49.8, 2.4], m: [5.0, -45.4, 8.1], t: [4.5, -38.6, 9.8], w: [2.2, 2.6, 0.5] },
      { r: [-1.2, -50.4, 3.0], m: [-2.4, -45.6, 8.4], t: [-3.0, -38.8, 10.2], w: [2.4, 3.0, 0.6] },
      { r: [1.8, -50.4, 3.0], m: [3.1, -45.8, 8.5], t: [2.7, -39.4, 10.3], w: [2.4, 2.9, 0.6] },
      { r: [0.2, -50.9, 3.2], m: [0.8, -46.4, 8.8], t: [0.2, -41.2, 10.6], w: [1.9, 2.2, 0.45] }
    ];
    for (var i = 0; i < locks.length; i++) {
      var L = locks[i];
      var p0 = pt3(L.r[0], L.r[1], L.r[2], hY), p1 = pt3(L.m[0], L.m[1], L.m[2], hY), p2 = pt3(L.t[0], L.t[1], L.t[2], hY);
      var pm = { x: (p1.x + p2.x) * 0.5 + (i % 2 ? 0.3 : -0.3) * scale, y: (p1.y + p2.y) * 0.5 };
      var grad = lin(p0.x, p0.y, p2.x, p2.y, [[0, '#E6F0FF'], [0.4, '#ADC7F9'], [0.76, '#9AA0F0'], [1, '#8B7BE2']]);
      drawTaper([p0, p1, pm, p2], L.w, grad, 0.99, 'rgba(82,98,172,0.52)', 0.32);
      strokePts([p0, p1, pm], 'rgba(255,255,255,0.42)', 0.36 * scale, false, 0.7);
    }
  }
  function drawHairpinPart() {
    var hY = rig.head.yawH, cv = rig.head.cosH;
    if (cv < -0.3) return;
    var p = pt3(8.7, -46.5, 6.4, hY);
    glow(p.x, p.y, 5.5 * scale, '#FFF1BE', 0.35);
    drawSparkle(p.x, p.y, 2.1 * scale, time * 0.25, '#FFF7D6', 0.98, 0.18);
    drawSparkle(p.x, p.y, 1.15 * scale, time * 0.25 + 0.6, '#FFFFFF', 0.95, 0.18);
  }
  function drawChainPart(pts, widths, stops, alpha, edge) {
    var n = pts.length;
    if (n < 2) return;
    var grad = lin(pts[0].x, pts[0].y, pts[n - 1].x, pts[n - 1].y, stops);
    drawTaper(pts, widths, grad, alpha, edge, 0.24);
    strokePts(pts, 'rgba(255,255,255,0.24)', 0.32 * scale, false, 0.75 * alpha);
  }
  function drawTrainChain(ch) {
    drawTaper(ch.pts, ch.widths, lin(ch.pts[0].x, ch.pts[0].y, ch.pts[ch.n - 1].x, ch.pts[ch.n - 1].y, [[0, 'rgba(206,192,255,0.72)'], [0.5, 'rgba(168,160,255,0.52)'], [1, 'rgba(150,160,255,0.22)']]), 1, 'rgba(236,232,255,0.42)', 0.24);
  }
  function drawWandRibbon(ch) {
    drawTaper(ch.pts, ch.widths, lin(ch.pts[0].x, ch.pts[0].y, ch.pts[ch.n - 1].x, ch.pts[ch.n - 1].y, [[0, 'rgba(228,214,255,0.95)'], [0.55, 'rgba(190,168,255,0.85)'], [1, 'rgba(230,196,255,0.5)']]), 1, 'rgba(255,255,255,0.5)', 0.2);
  }

  function buildParts(parts) {
    var hY = rig.head.yawH;
    // back train ribbons
    parts.push({ z: rig.anchors.trainL.z - 0.3, draw: function () { drawTrainChain(chains.trainL); } });
    parts.push({ z: rig.anchors.trainR.z - 0.25, draw: function () { drawTrainChain(chains.trainR); } });
    // back hair strands
    for (var i = 0; i < 4; i++) {
      (function (idx) {
        var z = rig.anchors.backHair[idx].z + 3.0 + idx * 0.02;
        parts.push({
          z: z, draw: function () {
            drawChainPart(chains.backHair[idx].pts, chains.backHair[idx].widths, [[0, '#E8F1FF'], [0.32, '#B5CEF9'], [0.68, '#9A9EEF'], [1, '#8A78E0']], 0.98, 'rgba(255,255,255,0.32)');
          }
        });
      })(i);
    }
    // wings
    var sides = [-1, 1], lowers = [true, false];
    for (var si = 0; si < 2; si++) {
      for (var li = 0; li < 2; li++) {
        (function (side, lower) {
          var wc = wingLocal(side, lower, 16, 8);
          var wp = pt3(wc.x, wc.y, wc.z);
          var z = wp.z < 0 ? wp.z : Math.min(wp.z * 0.28, 2.8);
          parts.push({ z: z, draw: function () { drawWingPart(side, lower); } });
        })(sides[si], lowers[li]);
      }
    }
    addSkirtPanels(parts);
    // legs
    for (var ls = 0; ls < 2; ls++) {
      (function (idx) {
        var lj = rig.legs[idx];
        var z = pt3(lj[1].x, lj[1].y, lj[1].z).z + 0.1;
        parts.push({ z: z, draw: function () { drawLegPart(idx === 1 ? 1 : -1); } });
      })(ls);
    }
    drawTorsoPart(parts);
    // arms + wand
    var armFreeZ = pt3(rig.armFree.E.x, rig.armFree.E.y, rig.armFree.E.z).z + 1.0;
    var armWandZ = pt3(rig.armWand.E.x, rig.armWand.E.y, rig.armWand.E.z).z + 1.1;
    parts.push({ z: armFreeZ, draw: function () { drawArmPart(-1, false); } });
    parts.push({ z: armWandZ, draw: function () { drawArmPart(1, true); } });
    parts.push({ z: armWandZ + 0.35, draw: drawWandPart });
    parts.push({ z: armWandZ + 0.2, draw: function () { drawWandRibbon(chains.wand1); drawWandRibbon(chains.wand2); } });
    // head group
    parts.push({ z: pt3(0, -42, -5, hY).z + 3.6, draw: drawHairCapPart });
    parts.push({ z: pt3(0, -40, 0, hY).z + 3.6, draw: drawHeadPart });
    parts.push({ z: pt3(0, -44, 8, hY).z + 3.4, draw: drawBangsPart });
    parts.push({ z: rig.anchors.sideL.z + 11.5, draw: function () { drawChainPart(chains.sideL.pts, chains.sideL.widths, [[0, '#E8F1FF'], [0.36, '#B4CDF9'], [0.74, '#9B9AEF'], [1, 'rgba(137,116,232,0.94)']], 0.98, 'rgba(255,255,255,0.34)'); } });
    parts.push({ z: rig.anchors.sideR.z + 11.5, draw: function () { drawChainPart(chains.sideR.pts, chains.sideR.widths, [[0, '#E8F1FF'], [0.36, '#B4CDF9'], [0.74, '#9B9AEF'], [1, 'rgba(137,116,232,0.94)']], 0.98, 'rgba(255,255,255,0.34)'); } });
    parts.push({ z: pt3(8.7, -46.5, 6.4, hY).z + 3.6, draw: drawHairpinPart });
  }
  // ---------------- FX + frame render + runtime API ----------------
  function drawAuraWorld() {
    var s = scale / 1.4375;
    var cx = baseX, cy = baseY - 16 * scale;
    var pulse = 0.5 + 0.5 * Math.sin(time * 2.1);
    var k = stateName === 'sleep' ? 0.55 : 1;
    glow(cx, cy, (42 + 4 * pulse) * scale, '#BFD8FF', 0.085 * k);
    glow(cx, cy + 2 * scale, (24 + 3 * pulse) * scale, '#D8B8FF', 0.075 * k);
    if (P.wingOpen > 0.6) {
      glow(cx - 18 * scale, cy - 4 * scale, 16 * scale, '#CFEBFF', 0.09 * P.wingOpen);
      glow(cx + 18 * scale, cy - 4 * scale, 16 * scale, '#FFE4F6', 0.09 * P.wingOpen);
    }
    _ = s;
  }
  function drawSleepCloud() {
    var a = clamp((P.sleepy - 0.35) / 0.55, 0, 1);
    if (a <= 0.01) return;
    var s = scale / 1.4375;
    var cx = baseX, cy = baseY + 22 * s * scale;
    glow(cx, cy, 34 * scale, '#CFE0FF', 0.42 * a);
    var puffs = [[-22, -1, 10], [-10, -5, 12], [4, -6, 13], [17, -3, 11], [26, 0, 8], [-27, 2, 7]];
    for (var i = 0; i < puffs.length; i++) {
      var px = cx + puffs[i][0] * scale, py = cy + puffs[i][1] * scale + Math.sin(time * 1.2 + i) * 0.7 * scale;
      var r = puffs[i][2] * scale * (0.92 + 0.06 * Math.sin(time * 1.4 + i * 1.3));
      c.beginPath(); c.arc(px, py, r, 0, TAU);
      c.fillStyle = rad(px, py - r * 0.3, 0, px, py, r, [[0, rgba('#FFFFFF', 0.62 * a)], [0.6, rgba('#CFE4FF', 0.42 * a)], [1, rgba('#B9C8FF', 0.16 * a)]]);
      c.fill();
    }
    for (var j = 0; j < 3; j++) {
      var sx = cx + (-16 + j * 16) * scale, sy = cy - 4 * scale + Math.sin(time * 1.8 + j) * 2 * scale;
      drawSparkle(sx, sy, (1.0 + 0.35 * Math.sin(time * 2.3 + j)) * scale, time * 0.3 + j, '#FFF7D6', 0.65 * a, 0.18);
    }
  }
  function drawAmbientOrbit() {
    if (stateName === 'sleep' || stateName === 'rest') return;
    var s = scale / 1.4375;
    for (var k = 0; k < 3; k++) {
      var ang = time * (0.65 + k * 0.08) + k * TAU / 3;
      var rr = (30 + k * 3.5) * scale;
      var ox = baseX + Math.cos(ang) * rr, oy = baseY - 12 * scale + Math.sin(ang) * rr * 0.42 + Math.sin(time * 1.7 + k) * 2.5 * scale;
      var tw = 0.55 + 0.45 * Math.sin(time * 2.2 + k * 2.1);
      drawSparkle(ox, oy, (1.0 + 0.45 * tw) * s * scale, ang, k % 2 ? '#FFF7D6' : '#DCEBFF', 0.35 + 0.45 * tw, 0.18);
    }
  }
  function drawTrailWorld() {
    for (var i = 0; i < trail.length; i++) {
      var p = trail[i], k = p.age / p.life, a = Math.pow(1 - k, 1.45);
      if (p.kind === 1) {
        drawSparkle(p.x, p.y, p.r * 2.5 * (0.7 + 0.3 * (1 - k)), p.rot, p.col, a * 0.9, 0.17);
      } else {
        drawCircle(p.x, p.y, p.r * 2.7, p.col, a * 0.28);
        drawCircle(p.x, p.y, p.r, p.col, a * 0.95);
      }
    }
  }
  function drawRingsWorld() {
    for (var i = 0; i < rings.length; i++) {
      var p = rings[i], k = p.age / p.life, e = 1 - Math.pow(1 - k, 2), a = (1 - k) * 0.75;
      var r = lerp(p.r0, p.r1, e);
      c.globalAlpha = a; c.beginPath(); c.arc(p.x, p.y, r, 0, TAU);
      c.strokeStyle = p.col; c.lineWidth = p.lw * scale * (0.5 + 0.5 * (1 - k)); c.stroke(); c.globalAlpha = 1;
    }
  }
  function drawSparksWorld() {
    for (var i = 0; i < sparks.length; i++) {
      var p = sparks[i], k = p.age / p.life, a = Math.pow(1 - k, 1.25);
      if (p.kind === 1) {
        drawSparkle(p.x, p.y, p.r * p.sparkR * (0.7 + 0.3 * (1 - k)), p.rot, p.col, a, 0.17);
      } else {
        drawCircle(p.x, p.y, p.r * 2.5, p.col, a * 0.28);
        drawCircle(p.x, p.y, p.r, p.col, a * 0.95);
      }
    }
  }
  function drawZsWorld() {
    for (var i = 0; i < zs.length; i++) {
      var p = zs[i], k = p.age / p.life, a = Math.sin(Math.PI * clamp(k, 0, 1)) * 0.85;
      if (a <= 0.01) continue;
      var sz = p.size * (0.75 + 0.45 * k);
      c.globalAlpha = a; c.strokeStyle = '#EAF2FF'; c.lineWidth = 1.5 * scale; c.lineCap = 'round'; c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(p.x - sz * 0.6, p.y - sz * 0.62); c.lineTo(p.x + sz * 0.6, p.y - sz * 0.62);
      c.lineTo(p.x - sz * 0.6, p.y + sz * 0.62); c.lineTo(p.x + sz * 0.6, p.y + sz * 0.62);
      c.stroke(); c.globalAlpha = 1;
    }
  }
  function drawDizzyWorld() {
    if (stateName !== 'dizzy') return;
    var h = rig.head;
    for (var k = 0; k < 3; k++) {
      var ang = time * 6.5 + k * TAU / 3;
      var px = h.x + Math.cos(ang) * 15 * scale;
      var py = h.y - 13 * scale + Math.sin(ang) * 4.5 * scale;
      drawSparkle(px, py, (1.9 + 0.4 * Math.sin(time * 9 + k)) * scale, ang, '#FFF7D6', 0.92, 0.18);
    }
  }
  function drawTwinkleWorld() {
    if (stateName !== 'twinkle' && stateName !== 'cast') return;
    var tw = stateName === 'twinkle' ? twinkleT : (cast ? cast.t : 0);
    var s = scale / 1.4375;
    var n = stateName === 'twinkle' ? 6 : 4;
    var rr = (stateName === 'twinkle' ? 24 : 18) * scale;
    for (var k = 0; k < n; k++) {
      var a = time * (stateName === 'twinkle' ? 3.8 : 5.2) + k * TAU / n;
      var px = baseX + Math.cos(a) * rr * (1 + 0.15 * Math.sin(time * 4 + k));
      var py = baseY - 18 * scale + Math.sin(a) * rr * 0.62;
      var twk = 0.6 + 0.4 * Math.sin(time * 6.5 + k * 1.7);
      drawSparkle(px, py, (1.35 + 0.5 * twk) * s * scale, a, k % 2 ? '#FFE4F6' : '#FFF7D6', 0.55 + 0.4 * twk, 0.17);
    }
    _ = tw;
  }
  function drawCastWorld() {
    if (!cast) return;
    var s = scale / 1.4375;
    var cst = cast;
    var cx0 = cst.x0, cy0 = cst.y0, cx1 = cst.x1, cy1 = cst.y1;
    var c1x = cst.c1x, c1y = cst.c1y, c2x = cst.c2x, c2y = cst.c2y;
    var fadeAll = cast.t > cst.dur ? Math.max(0, 1 - (cast.t - cst.dur) / 0.35) : 1;
    var uTravel = Math.min(1, cast.t / (cst.dur * 0.62));
    // soft guide line
    if (uTravel > 0.02) {
      c.globalAlpha = 0.22 * fadeAll; c.strokeStyle = '#FFF1BE'; c.lineWidth = 1.6 * s * scale; c.lineCap = 'round';
      c.beginPath();
      for (var q = 0; q <= 18; q++) {
        var uu = uTravel * q / 18;
        var gp0 = bezPt(cx0, cy0, c1x, c1y, c2x, c2y, cx1, cy1, uu);
        if (q === 0) c.moveTo(gp0.x, gp0.y); else c.lineTo(gp0.x, gp0.y);
      }
      c.stroke(); c.globalAlpha = 1;
    }
    // dotted guide
    for (var g = 1; g <= 30; g++) {
      var gu = g / 30;
      if (gu > uTravel + 0.02) break;
      var gp = bezPt(cx0, cy0, c1x, c1y, c2x, c2y, cx1, cy1, gu);
      var ga = (0.14 + 0.36 * (1 - Math.abs(uTravel - gu))) * fadeAll;
      drawCircle(gp.x, gp.y, 1.3 * s * scale, '#FFF1BE', ga);
      drawCircle(gp.x, gp.y, 2.9 * s * scale, '#FFE4F6', ga * 0.35);
    }
    // travelling motes
    var N = cst.combo ? 24 : 18;
    for (var i = 0; i < N; i++) {
      var delay = i * 0.046;
      var tt = (cast.t - delay) / (cst.dur * 0.56);
      if (tt < 0 || tt > 1.6) continue;
      var u = Math.min(1, tt), ease = smooth(u);
      var p = bezPt(cx0, cy0, c1x, c1y, c2x, c2y, cx1, cy1, ease);
      var perp = Math.sin(ease * Math.PI * 3.0 + i * 1.37) * 13 * scale * (1 - ease * 0.82);
      p.x += cst.nx * perp; p.y += cst.ny * perp;
      var fade = (tt <= 1 ? 1 : Math.max(0, 1 - (tt - 1) / 0.22)) * fadeAll;
      if (fade <= 0.01) continue;
      var sz = (1.75 + (i % 3) * 0.6) * s * scale * (0.55 + 0.45 * fade);
      drawCircle(p.x, p.y, sz * 2.1, i % 2 ? '#FFE4F6' : '#FFF1BE', 0.22 * fade);
      drawCircle(p.x, p.y, sz, i % 2 ? '#FFFFFF' : '#FFF7D6', 0.95 * fade);
      if (i % 3 === 0) drawSparkle(p.x, p.y, sz * 2.3, time * 4 + i, '#FFFFFF', 0.88 * fade, 0.17);
    }
    // pulse ring at click point
    if (cast.t < 0.6) {
      var pr = (10 + cast.t * 95) * s * scale, pa = Math.max(0, 1 - cast.t / 0.6);
      c.globalAlpha = pa * 0.55; c.strokeStyle = '#FFF1BE'; c.lineWidth = 1.7 * s * scale; c.lineCap = 'round';
      c.beginPath(); c.arc(cx0, cy0, pr, 0, TAU); c.stroke();
      c.strokeStyle = '#FFE4F6'; c.lineWidth = 1.1 * s * scale;
      c.beginPath(); c.arc(cx0, cy0, pr * 0.62, 0, TAU); c.stroke();
      c.globalAlpha = 1;
    }
    // arrival glow
    if (cast.burst) {
      var bt = cast.t - cst.dur * 0.62;
      if (bt >= 0 && bt < 0.8) {
        var kk = bt / 0.8;
        glow(cx1, cy1, (22 + kk * 28) * scale, '#FFF1BE', (1 - kk) * 0.42);
        c.globalAlpha = (1 - kk) * 0.55; c.strokeStyle = '#FFE4F6'; c.lineWidth = 1.9 * s * scale; c.lineCap = 'round';
        c.beginPath(); c.arc(cx1, cy1, (8 + kk * 48) * s * scale, 0, TAU); c.stroke(); c.globalAlpha = 1;
      }
    }
  }
  function drawSleepBlanket() {
    var a = clamp((P.sleepy - 0.5) / 0.45, 0, 1);
    if (a <= 0.01) return;
    var cx = baseX, cy = baseY + 13 * scale;
    var puffs = [[-16, 0, 8.5], [-6, 4, 9.5], [7, 4.5, 10], [18, 1.5, 8], [0, -1, 9]];
    for (var i = 0; i < puffs.length; i++) {
      var px = cx + puffs[i][0] * scale, py = cy + puffs[i][1] * scale + Math.sin(time * 1.3 + i * 0.8) * 0.6 * scale;
      var r = puffs[i][2] * scale * (0.95 + 0.05 * Math.sin(time * 1.5 + i));
      c.beginPath(); c.arc(px, py, r, 0, TAU);
      c.fillStyle = rad(px, py - r * 0.35, 0, px, py, r, [[0, rgba('#FFFFFF', 0.78 * a)], [0.55, rgba('#D6E8FF', 0.62 * a)], [1, rgba('#B8C8FF', 0.22 * a)]]);
      c.fill();
    }
  }
  function renderFrame(ox, oy) {
    sink.reset();
    c.translate(-ox, -oy);
    drawAuraWorld();
    drawSleepCloud();
    drawAmbientOrbit();
    drawTrailWorld();
    var parts = [];
    buildParts(parts);
    parts.sort(function (a, b) { return a.z - b.z; });
    for (var i = 0; i < parts.length; i++) parts[i].draw();
    drawSleepBlanket();
    drawCastWorld();
    drawRingsWorld();
    drawSparksWorld();
    drawTwinkleWorld();
    drawDizzyWorld();
    drawZsWorld();
  }
  function next(dt, draw) {
    updateSim(dt);
    if (draw === false) return 'skip';
    var ox = previewMode ? 0 : Math.round(x - W * 0.5);
    var oy = previewMode ? 0 : Math.round(y - H * 0.55);
    renderFrame(ox, oy);
    var n = sink.count();
    return stateName + '|' + Math.round(x) + '|' + Math.round(y) + '|' + Math.round(scale * 1000) / 1000 + '|0|0|' + ox + '|' + oy + '|' + W + '|' + H + '|' + n + '|none,0,0,0,0,0,0';
  }

  function init(opt) {
    opt = opt || {};
    previewMode = !!opt.preview;
    W = opt.w || 400; H = opt.h || 400;
    WW = opt.bw || W; WH = opt.bh || H;
    scale = (opt.scale > 0 ? opt.scale : 1.4375) * 1.12;
    sink.ctx.canvas.width = W; sink.ctx.canvas.height = H;
    x = opt.x != null ? opt.x : WW * 0.5;
    y = opt.y != null ? opt.y : WH * 0.55;
    pointerX = x; pointerY = y; lastPtrX = x; lastPtrY = y; hasPtr = false;
    vx = vy = ptrVX = ptrVY = 0; time = 0; orbitT = 0; yaw = 0; headYaw = 0; roll = 0; bobPx = 0;
    stateName = 'idle'; stateT = 0; lastActivity = 0;
    grabbed = false; grabPrevX = x; grabPrevY = y; dragVX = dragVY = 0; grabWobble = 0;
    spinVel = 0; twirlCount = 0; twirlTimes = []; twinkleT = 0; castCount = 0; lastCastTime = -99;
    trail = []; sparks = []; zs = []; rings = []; trailAcc = 0; zAcc = 0; evLog = []; cast = null;
    trailMode = 'normal'; previewMode = !!opt.preview;
    var keys = ['raiseWand', 'raiseFree', 'wingOpen', 'wingSpeed', 'trail', 'tuck', 'curl', 'spread', 'dangle', 'stretch', 'surprise', 'happy', 'sleepy', 'mouthOpen', 'yawn', 'blush'];
    for (var i = 0; i < keys.length; i++) P[keys[i]] = 0;
    P.raiseWand = 0.16; P.raiseFree = 0.05; P.wingOpen = 0.9; P.wingSpeed = 2.0; P.spread = 0.08; P.happy = 0.2; P.blush = 0.4;
    for (var kk in chains) { var ch = chains[kk]; if (ch instanceof Array) { for (var j = 0; j < ch.length; j++) ch[j].pts = []; } else ch.pts = []; }
    wingPhase = 0; rig = null; baseX = x; baseY = y;
    return 'init-ok';
  }
  function resize(w, h, sc) {
    W = w; H = h;
    sink.ctx.canvas.width = W; sink.ctx.canvas.height = H;
    if (sc > 0) scale = sc * 1.12;
    return 'ok';
  }
  function setSetting(k, v) {
    if (k === 'trail' && (v === 'short' || v === 'normal' || v === 'long')) trailMode = v;
    if (k === 'atlas') useAtlas = (String(v) === '1');
  }
  function move(px, py, t) {
    if (hasPtr) {
      var d = Math.hypot(px - pointerX, py - pointerY);
      if ((stateName === 'sleep' || stateName === 'rest') && d > 2.2 * (scale / 1.4375)) startWake();
      if (d > 1.0) lastActivity = 0;
    }
    pointerX = px; pointerY = py; hasPtr = true;
  }
  function press(side, px, py, t) {
    if (stateName === 'sleep' || stateName === 'rest') wakeForInput();
    lastActivity = 0;
    if (side === 'left') { startCast(px, py); return true; }
    if (side === 'right') { startTwinkle(); return true; }
    return false;
  }
  function scroll(dx, dy, t) {
    wakeForInput();
    var s = scale / 1.4375;
    var dir = (dy !== 0) ? (dy < 0 ? -1 : 1) : (dx < 0 ? -1 : 1);
    spinVel = clamp(spinVel + dir * 13.5, -21, 21);
    twirlTimes.push(time);
    while (twirlTimes.length && time - twirlTimes[0] > 1.6) twirlTimes.shift();
    twirlCount = twirlTimes.length;
    if (stateName !== 'grabbed' && stateName !== 'tossed') setState('twirl');
    evLog.push('twirl');
    if (evLog.length > 40) evLog.shift();
    spawnStarRing(x, y - 6 * s * scale, 8, 28, 0.75, dir > 0 ? '#CFEBFF' : '#FFE4F6');
    spawnRing(x, y - 10 * s * scale, 10 * s * scale, 52 * s * scale, '#FFE4F6', 0.5, 1.3);
    return true;
  }
  globalThis.__rt = {
    f32buf: sink.buf.buffer,
    btoybuf: dummyBuf.buffer,
    init: init, resize: resize, next: next,
    setToy: function () { return 'none'; },
    setSetting: setSetting,
    move: move,
    press: press,
    scroll: scroll,
    grabH: function (h, dy) {
      if (stateName === 'sleep' || stateName === 'rest') wakeForInput();
      grabbed = true; grabPrevX = pointerX; grabPrevY = pointerY; dragVX = 0; dragVY = 0; grabWobble = 0;
      spinVel = 0; twirlCount = 0; twirlTimes = []; cast = null; yaw = angleDiff(0, yaw) > 0 ? yaw : yaw; headYaw = 0; roll *= 0.25;
      vx *= 0.2; vy *= 0.2; lastActivity = 0;
      setState('grabbed');
      evLog.push('grab');
      spawnBurst(x, y - 10 * scale, 8, 0.65, '#CFEBFF');
      return true;
    },
    drop: function () {
      if (!grabbed) return false;
      grabbed = false;
      setState('tossed');
      var s = scale / 1.4375;
      vx = clamp(dragVX, -1200 * s, 1200 * s) * 0.82;
      vy = clamp(dragVY, -1200 * s, 1200 * s) * 0.82 - 35 * s;
      lastActivity = 0;
      evLog.push('drop');
      spawnBurst(x, y, 10, 0.7, '#FFE4F6');
      spawnRing(x, y, 8 * s, 44 * s, '#CFEBFF', 0.45, 1.3);
      return true;
    },
    pointerDown: function () { return ''; },
    pointerUp: function () { return ''; },
    meow: function () { return false; },
    trigger: function () { return false; },
    state: function () { return stateName; },
    events: function () { var s = evLog.join(','); evLog.length = 0; return s; },
    size: function () { return [W, H]; },
    toyInfo: function () { return JSON.stringify({ toy: 'none', cast: castCount, state: stateName }); }
  };
})();

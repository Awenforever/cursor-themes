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
    var bbMinX = 0, bbMinY = 0, bbMaxX = 0, bbMaxY = 0, bbHas = false;
    function touch(x, y) {
      if (!isFinite(x) || !isFinite(y)) return;
      if (!bbHas) { bbMinX = bbMaxX = x; bbMinY = bbMaxY = y; bbHas = true; }
      else { if (x < bbMinX) bbMinX = x; if (x > bbMaxX) bbMaxX = x; if (y < bbMinY) bbMinY = y; if (y > bbMaxY) bbMaxY = y; }
    }
    function put(v) { if (n < buf.length) buf[n++] = v; }
    function putAll(arr) { for (var i = 0; i < arr.length; i++) put(arr[i]); }
    function emitMove(px, py) {
      var dx = ctm.a * px + ctm.c * py + ctm.e, dy = ctm.b * px + ctm.d * py + ctm.f;
      put(1); put(dx); put(dy); touch(dx, dy);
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
      lineTo: function (px, py) { var dx = ctm.a * px + ctm.c * py + ctm.e, dy = ctm.b * px + ctm.d * py + ctm.f; put(2); put(dx); put(dy); touch(dx, dy); curX = dx; curY = dy; hasCur = true; },
      quadraticCurveTo: function (qx, qy, px, py) {
        var c1x = ctm.a * qx + ctm.c * qy + ctm.e, c1y = ctm.b * qx + ctm.d * qy + ctm.f;
        var dx = ctm.a * px + ctm.c * py + ctm.e, dy = ctm.b * px + ctm.d * py + ctm.f;
        put(3); put(c1x); put(c1y); put(dx); put(dy); touch(c1x, c1y); touch(dx, dy); curX = dx; curY = dy; hasCur = true;
      },
      bezierCurveTo: function (c1x, c1y, c2x, c2y, px, py) {
        var p1x = ctm.a * c1x + ctm.c * c1y + ctm.e, p1y = ctm.b * c1x + ctm.d * c1y + ctm.f;
        var p2x = ctm.a * c2x + ctm.c * c2y + ctm.e, p2y = ctm.b * c2x + ctm.d * c2y + ctm.f;
        var dx = ctm.a * px + ctm.c * py + ctm.e, dy = ctm.b * px + ctm.d * py + ctm.f;
        put(4); put(p1x); put(p1y); put(p2x); put(p2y); put(dx); put(dy); touch(p1x, p1y); touch(p2x, p2y); touch(dx, dy); curX = dx; curY = dy; hasCur = true;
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
      warp: function (idx, cx, cy, w, h, alpha, rot, flap, sweep, wingOpen, sway, swayPhase, skirt, skirtPhase, bend) {
        put(17); put(idx); put(cx); put(cy); put(w); put(h); put(alpha); put(rot);
        put(flap); put(sweep); put(wingOpen); put(sway); put(swayPhase); put(skirt); put(skirtPhase); put(bend);
      },
      warpParts: function (idx, cx, cy, w, h, alpha, rot, flap, sweep, wingOpen, sway, swayPhase, skirt, skirtPhase, bend, parts) {
        if (!parts || !parts.length) {
          put(17); put(idx); put(cx); put(cy); put(w); put(h); put(alpha); put(rot);
          put(flap); put(sweep); put(wingOpen); put(sway); put(swayPhase); put(skirt); put(skirtPhase); put(bend);
          return;
        }
        put(18); put(idx); put(cx); put(cy); put(w); put(h); put(alpha); put(rot);
        put(flap); put(sweep); put(wingOpen); put(sway); put(swayPhase); put(skirt); put(skirtPhase); put(bend);
        var np = Math.min(4, Math.floor(parts.length / 9));
        put(np);
        for (var i = 0; i < np * 9; i++) put(parts[i]);
      },
      meshTex: function (tris, flags) {
        var nt = (tris.length / 30) | 0; if (nt <= 0) return;
        put(21); put(nt); put(flags || 3);
        for (var i = 0; i < nt * 30; i++) put(tris[i]);
      },
      mesh: function (tris, flags) {
        var nt = (tris.length / 21) | 0; if (nt <= 0) return;
        put(20); put(nt); put(flags || 3);
        for (var i = 0; i < nt * 21; i++) put(tris[i]);
      },
      bbox: function () { return bbHas ? [bbMinX, bbMinY, bbMaxX, bbMaxY] : null; },
      reset: function () { n = 0; stack.length = 0; state = baseState(); ctm = identity(); curX = curY = subX = subY = 0; hasCur = hasSub = false; bbHas = false; }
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
    var mx = 62 * scale, mTop = 66 * scale, mBot = 64 * scale;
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
  // ---------------- N2 vector fairy rig (v8): cat-style outline/gradient redraw every frame ----------------
  // Local design space: x right, y up, origin at body anchor (scaled by `scale`, rotated by `roll`).
  // All shapes are procedurally redrawn each frame from pose parameters + Verlet chains (same spirit as cat engine).

  var FA = {
    K: null, blinkNext: 1.8, blinkStart: -9, blink2Start: -9, earTwL: 0, earTwR: 0, earNext: 3.2, idleNext: 1.6, idleStart: -9, idleKind: 0,
    lookX: 0, lookY: 0, squash: 1, squashV: 0, prevState: 'idle', ahoge: 0, ahogeV: 0,
    glowA: 0, sparkPhase: 0
  };

  var FA_C = {
    hairHi: '#f4f8ff', hairL: '#cfdcf8', hairM: '#a3b6ea', hairD: '#7488d8', hairS: '#5b6cc4',
    skinHi: '#fff4ed', skinM: '#f9dfd2', skinD: '#eec4b6',
    dressT: '#2b2f86', dressM: '#4745bd', dressB: '#7c68e8', dressH: '#c3abff',
    innerT: '#b7a4f2', innerB: '#e3d6ff',
    silver: '#e2edff', silverD: '#a9bce2', gem: '#7cc0ff',
    lash: '#2a2456', brow: '#8a97c8', lip: '#c25f7e', lipD: '#8e3f5e', blush: '#ff9fb4',
    wingIn: '#f2f9ff', wingM: '#c8e8ff', wingT: '#e2d2ff', vein: '#ffffff',
    wandL: '#f4f8ff', wandM: '#c4d6f4', wandD: '#8ea3d2', moon: '#eef4ff', moonB: '#b9cbf2'
  };

  // ---------- tiny 2D helpers ----------
  function ik2d(sx, sy, tx, ty, l1, l2, bend) {
    var dx = tx - sx, dy = ty - sy, dl = Math.hypot(dx, dy) || 1e-6;
    var d = dl, maxd = l1 + l2 - 0.01, mind = Math.abs(l1 - l2) + 0.01;
    if (d > maxd) d = maxd; if (d < mind) d = mind;
    var ux = dx / dl, uy = dy / dl;
    var hx = sx + ux * d, hy = sy + uy * d;
    var a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    var h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    var px = -uy * bend, py = ux * bend;
    return { ex: sx + ux * a + px * h, ey: sy + uy * a + py * h, hx: hx, hy: hy };
  }
  function faPath(pts, close) {
    var n = pts.length; if (!n) return;
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < n - 1; i++) {
      var mx = (pts[i][0] + pts[i + 1][0]) * 0.5, my = (pts[i][1] + pts[i + 1][1]) * 0.5;
      c.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    if (n > 1) c.lineTo(pts[n - 1][0], pts[n - 1][1]);
    if (close) c.closePath();
  }
  function faFill(pts, style, alpha) {
    c.globalAlpha = alpha == null ? 1 : alpha;
    faPath(pts, true); c.fillStyle = style; c.fill(); c.globalAlpha = 1;
  }
  function faLine(pts, style, lw, alpha, close) {
    c.globalAlpha = alpha == null ? 1 : alpha;
    faPath(pts, !!close); c.strokeStyle = style; c.lineWidth = lw; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke();
    c.globalAlpha = 1;
  }
  function faEll(x, y, rx, ry, rot, style, alpha) {
    c.globalAlpha = alpha == null ? 1 : alpha;
    c.beginPath(); c.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot || 0, 0, TAU);
    c.fillStyle = style; c.fill(); c.globalAlpha = 1;
  }
  function faStar(x, y, R, rot, style, alpha, ir) {
    if (R <= 0.02) return;
    c.globalAlpha = alpha == null ? 1 : alpha;
    sparklePath(x, y, R, rot || 0, ir == null ? 0.18 : ir);
    c.fillStyle = style; c.fill(); c.globalAlpha = 1;
  }
  function faRibbon(pts, widths, style, alpha, edgeStyle, edgeW) {
    var n = pts.length; if (n < 2) return;
    var L = [], R = [];
    for (var i = 0; i < n; i++) {
      var a = pts[i - 1] || pts[i], b = pts[i + 1] || pts[i];
      var tx = b[0] - a[0], ty = b[1] - a[1], len = Math.hypot(tx, ty) || 1;
      var nx = -ty / len, ny = tx / len, w = widths[Math.min(i, widths.length - 1)] * 0.5;
      L.push([pts[i][0] + nx * w, pts[i][1] + ny * w]);
      R.push([pts[i][0] - nx * w, pts[i][1] - ny * w]);
    }
    c.globalAlpha = alpha == null ? 1 : alpha;
    c.beginPath();
    c.moveTo(L[0][0], L[0][1]);
    for (var j = 1; j < n - 1; j++) {
      var mx = (L[j][0] + L[j + 1][0]) * 0.5, my = (L[j][1] + L[j + 1][1]) * 0.5;
      c.quadraticCurveTo(L[j][0], L[j][1], mx, my);
    }
    c.lineTo(L[n - 1][0], L[n - 1][1]);
    for (var k = n - 1; k >= 0; k--) c.lineTo(R[k][0], R[k][1]);
    c.closePath();
    c.fillStyle = style; c.fill();
    if (edgeStyle) { c.strokeStyle = edgeStyle; c.lineWidth = edgeW || 0.5; c.lineJoin = 'round'; c.stroke(); }
    c.globalAlpha = 1;
  }
  function faW(lx, ly) {
    var cr = cosRoll, sr = sinRoll;
    return { x: baseX + (lx * cr + ly * sr) * scale, y: baseY + (lx * sr - ly * cr) * scale };
  }
  function faWInv(wx, wy) {
    var dx = (wx - baseX) / scale, dy = (wy - baseY) / scale, cr = cosRoll, sr = sinRoll;
    return [dx * cr + dy * sr, dx * sr - dy * cr];
  }
  function faChainLocal(ch) {
    var out = [], pts = ch.pts || [];
    for (var i = 0; i < pts.length; i++) out.push(faWInv(pts[i].x, pts[i].y));
    return out;
  }

  // ---------- pose calculation (local units) ----------
  function faPose() {
    var t = time, s = stateName, p = P;
    var breath = Math.sin(t * 1.35);
    var sway = Math.sin(t * 0.8 + 0.3);
    var s1 = scale / 1.4375;
    var spin = clamp(Math.abs(spinVel) / 16, 0, 1);
    var K = { t: t, s: s, p: p, spin: spin, spinDir: spinVel >= 0 ? 1 : -1 };
    var idleAge = t - FA.idleStart, ia = (s === 'idle' && idleAge >= 0 && idleAge < 0.9) ? Math.sin(Math.PI * idleAge / 0.9) : 0;
    K.idleA = ia; K.idleK = FA.idleKind;
    K.idleFlap = (ia > 0 && FA.idleKind === 0) ? Math.sin(idleAge * 15) * 0.40 * ia : 0;
    K.idleSmile = (ia > 0 && FA.idleKind === 5) ? ia : 0;
    K.idleGlint = (ia > 0 && FA.idleKind === 7) ? ia : 0;
    K.breath = breath;
    K.chestY = 0.35 * breath;
    K.curl = p.curl; K.tuck = p.tuck; K.spread = p.spread; K.dangle = p.dangle; K.stretch = p.stretch;
    K.wx = clamp(vx / (900 * s1), -1, 1); K.wy = clamp(vy / (900 * s1), -1, 1);
    // head
    var lookAbs = clamp(yaw + headYaw, -1.3, 1.3);
    if (spin > 0.2) lookAbs *= (1 - 0.75 * spin);
    K.lookAbs = lookAbs; K.bodyYaw = yaw;
    K.backView = (spin > 0.22 && Math.cos(yaw) < -0.1) ? clamp((-Math.cos(yaw) - 0.1) / 0.45, 0, 1) : 0;
    K.headX = 0.7 * lookAbs + sway * 0.45 + 0.5 * spin * K.spinDir + ((FA.idleKind === 2 && ia > 0) ? 1.7 * ia : ((FA.idleKind === 4 && ia > 0) ? -0.9 * ia : 0));
    K.headY = 41.9 + 0.35 * breath - 2.0 * K.tuck - 1.0 * K.curl + 0.9 * K.stretch;
    K.headTilt = 0.09 * lookAbs - 0.45 * roll + 0.045 * Math.sin(t * 0.7 + 1.2) + 0.20 * K.tuck
      + (s === 'dizzy' ? Math.sin(t * 7.5) * 0.16 : 0) + (K.dangle > 0.1 ? Math.sin(t * 10) * 0.06 * K.dangle : 0)
      + ((FA.idleKind === 2 && ia > 0) ? 0.15 * ia : ((FA.idleKind === 4 && ia > 0) ? -0.14 * ia : ((FA.idleKind === 5 && ia > 0) ? 0.08 * ia : 0)));
    // arms
    var shY = 25.6 + K.chestY;
    var shR = [8.4, shY], shL = [-8.4, shY];
    var wTx = 13.6 + 0.5 * Math.sin(t * 1.5) + 1.0 * p.raiseWand + 0.8 * K.spread + ((FA.idleKind === 1 && ia > 0) ? 0.8 * ia : 0);
    var wTy = 10.6 + 0.45 * Math.sin(t * 1.5 + 0.6) + 22.5 * p.raiseWand + ((FA.idleKind === 1 && ia > 0) ? 2.0 * ia : 0);
    if (K.dangle > 0.02) { wTx = lerp(wTx, 11.6, K.dangle); wTy = lerp(wTy, 29.5 + 1.6 * Math.sin(grabWobble), K.dangle); }
    if (K.tuck > 0.02) { wTx = lerp(wTx, 5.2, K.tuck); wTy = lerp(wTy, 15.2, K.tuck); }
    var armR = ik2d(shR[0], shR[1], wTx, wTy, 9.2, 8.8, 1);
    var hTx = -13.0 - 0.6 * Math.sin(t * 1.2) - 5.2 * p.raiseFree;
    var hTy = 2.6 + 0.5 * Math.sin(t * 1.2 + 0.9) + 22.0 * p.raiseFree;
    if (K.dangle > 0.02) { hTx = lerp(hTx, -10.4, K.dangle); hTy = lerp(hTy, 28.5 + 1.6 * Math.sin(grabWobble + 1), K.dangle); }
    if (K.tuck > 0.02) { hTx = lerp(hTx, -6.0, K.tuck); hTy = lerp(hTy, 12.8, K.tuck); }
    var armL = ik2d(shL[0], shL[1], hTx, hTy, 9.2, 8.8, -1);
    K.shR = shR; K.shL = shL; K.armR = armR; K.armL = armL;
    // wand geometry from right hand
    var handR = [armR.hx, armR.hy];
    var wa = 0.05 + 0.035 * Math.sin(t * 1.35) - 0.17 * p.raiseWand - 0.34 * p.tuck + ((FA.idleKind === 1 && ia > 0) ? 0.16 * ia : 0) + (K.dangle > 0.1 ? K.dangle * 0.35 : 0);
    var d = [Math.sin(wa), Math.cos(wa)];
    K.wandDir = d; K.handR = handR;
    K.wandTop = [handR[0] + d[0] * 47.5, handR[1] + d[1] * 47.5];
    K.wandBot = [handR[0] - d[0] * 55.0, handR[1] - d[1] * 55.0];
    K.cres = [K.wandTop[0] + d[0] * 7.4, K.wandTop[1] + d[1] * 7.4];
    K.wandTip = [K.cres[0] + d[0] * 6.0, K.cres[1] + d[1] * 6.0];
    K.bow = [K.cres[0] - d[0] * 10.8, K.cres[1] - d[1] * 10.8];
    K.wandRib = [K.bow[0] - d[0] * 1.5, K.bow[1] - d[1] * 1.5];
    // legs (IK)
    var fold = Math.max(K.curl * 0.9, K.tuck);
    function legPose(side, free) {
      var hip = [side * 3.3, 2.2];
      var ax = side * (free ? 3.7 : 3.0), ay = free ? -47.0 + 0.7 * Math.sin(t * 1.4) : -49.4 + 0.4 * breath;
      if (s === 'fly') { ay += 2.4 + 1.2 * Math.sin(t * 5.2 + side); ax += -0.6 * side + 0.5 * K.wx; }
      if (K.dangle > 0.02) { ax += Math.sin(time * 10 + side * 1.4) * 2.6 * K.dangle; ay += (2.0 + 1.4 * Math.sin(time * 8.2 + side * 2.1)) * K.dangle; }
      if (fold > 0.02) { ax = lerp(ax, side * 3.0, fold * 0.8); ay = lerp(ay, free ? -31.5 : -33.5, fold); }
      if (K.stretch > 0.02) { ay -= 1.2 * K.stretch; }
      var r = ik2d(hip[0], hip[1], ax, ay, 26.8, 24.6, side > 0 ? 1 : -1);
      return { hip: hip, knee: [r.ex, r.ey], ankle: [r.hx, r.hy], free: free, side: side };
    }
    K.legR = legPose(-1, false);
    K.legL = legPose(1, true);
    // wings params
    K.wingOpen = clamp((p.wingOpen - 0.10) / 0.98, 0.06, 1.16);
    K.wingPhase = wingPhase;
    // squash spring
    K.squash = FA.squash;
    K.bx = 0.4 * sway + 0.6 * K.wx + ((FA.idleKind === 4 && ia > 0) ? 1.8 * ia : 0);
    K.by = 0.35 * breath;
    return K;
  }

  function computeRig() {
    FA.K = faPose();
    var K = FA.K;
    var head = faW(K.headX, K.headY);
    var star = faW(K.wandTip[0], K.wandTip[1]);
    var wTip = faW(10.5 + 9.5 * K.wingOpen, 25.5 + 12.5 * K.wingOpen);
    var aBack = [faW(-6.0, 42), faW(-2.2, 45), faW(2.2, 45), faW(6.0, 42)];
    return {
      head: head, wandStar: star, wingTip: wTip,
      anchors: {
        backHair: aBack,
        sideL: faW(-7.6, 37.5), sideR: faW(7.6, 37.5),
        trainL: faW(-4.8, 6.5), trainR: faW(4.8, 6.5),
        wand1: faW(K.bow[0] - 2.2, K.bow[1] - 1.0), wand2: faW(K.bow[0] + 2.2, K.bow[1] - 1.0)
      }
    };
  }

  function updateChains(dtc, s1) {
    // pose for anchors (computeRig already stored FA.K; recompute anchors here to be safe)
    var K = FA.K || faPose();
    var A = {
      backHair: [faW(-6.0, 42), faW(-2.2, 45), faW(2.2, 45), faW(6.0, 42)],
      sideL: faW(-7.6, 37.5), sideR: faW(7.6, 37.5),
      trainL: faW(-4.8, 6.5), trainR: faW(4.8, 6.5),
      wand1: faW(K.bow[0] - 2.2, K.bow[1] - 1.0), wand2: faW(K.bow[0] + 2.2, K.bow[1] - 1.0)
    };
    var wind = 120 * s1, grav = 280 * s1;
    var wx = -vx * 0.02, wy = -vy * 0.02;
    if (stateName === 'sleep' || stateName === 'rest') { grav *= 0.45; wind *= 0.35; }
    for (var i = 0; i < chains.backHair.length; i++) {
      stepChain(chains.backHair[i], A.backHair[i].x, A.backHair[i].y, 6.4 * s1, grav * 0.78, wind * 0.75, wx, wy, dtc, 0.9);
    }
    stepChain(chains.sideL, A.sideL.x, A.sideL.y, 5.2 * s1, grav * 0.72, wind * 0.55, wx, wy, dtc, 0.9);
    stepChain(chains.sideR, A.sideR.x, A.sideR.y, 5.2 * s1, grav * 0.72, wind * 0.55, wx, wy, dtc, 0.9);
    stepChain(chains.trainL, A.trainL.x, A.trainL.y, 5.8 * s1, grav * 0.42, wind * 1.0, wx, wy, dtc, 0.89);
    stepChain(chains.trainR, A.trainR.x, A.trainR.y, 5.8 * s1, grav * 0.42, wind * 1.0, wx, wy, dtc, 0.89);
    stepChain(chains.wand1, A.wand1.x, A.wand1.y, 3.4 * s1, grav * 0.50, wind * 0.9, wx, wy, dtc, 0.9);
    stepChain(chains.wand2, A.wand2.x, A.wand2.y, 3.4 * s1, grav * 0.50, wind * 0.9, wx, wy, dtc, 0.9);

    // ---- micro-animation timers ----
    if (time > FA.blinkNext) { FA.blinkStart = time; FA.blinkNext = time + 2.2 + Math.random() * 3.2; if (Math.random() < 0.30) FA.blink2Start = time + 0.24; }
    if (stateName === 'idle' && time > FA.idleNext) { FA.idleNext = time + 2.0 + Math.random() * 3.2; FA.idleStart = time; FA.idleKind = (Math.random() * 8) | 0; if (FA.idleKind === 3) { FA.earTwL = 1; FA.earTwR = 0.75; FA.ahogeV += 5; } if (FA.idleKind === 6) { FA.squashV += 1.3; } }
    if (time > FA.earNext) {
      FA.earNext = time + 2.4 + Math.random() * 3.6;
      if (Math.random() < 0.5) FA.earTwL = 1; else FA.earTwR = 1;
    }
    FA.earTwL *= Math.exp(-7 * dtc); FA.earTwR *= Math.exp(-7 * dtc);
    // gaze Y toward pointer (world), smoothed
    var ly = 0;
    if (hasPtr) ly = clamp((baseY - pointerY) / (scale * 42), -1, 1);
    FA.lookY += (ly - FA.lookY) * Math.min(1, dtc * 7);
    // squash spring (juice on state switch)
    if (stateName !== FA.prevState) {
      if (stateName === 'grabbed') FA.squashV += 0.9;
      else if (stateName === 'tossed') FA.squashV += 0.7;
      else if (stateName === 'wake') FA.squashV += 1.1;
      else if (stateName === 'rest' || stateName === 'sleep') FA.squashV -= 0.45;
      else if (stateName === 'twirl') FA.squashV += 0.5;
      else if (stateName === 'fly') FA.squashV += 0.3;
      FA.prevState = stateName;
    }
    FA.squashV += (1 - FA.squash) * 120 * dtc;
    FA.squashV *= Math.exp(-9 * dtc);
    FA.squash = clamp(FA.squash + FA.squashV * dtc, 0.86, 1.14);
    // ahoge bounce
    FA.ahogeV += (Math.sin(time * 2.1) * 0.5 + K.wx * 1.2 - FA.ahoge) * 60 * dtc;
    FA.ahogeV *= Math.exp(-6 * dtc);
    FA.ahoge += FA.ahogeV * dtc;
  }

  // ---------- drawing ----------
  function faHairGrad(y0, y1, a) {
    return lin(0, y0, 0, y1, [[0, rgba('#e8f0ff', a == null ? 1 : a)], [0.38, rgba('#c6d6f7', a == null ? 1 : a)], [0.74, rgba('#99aee8', a == null ? 1 : a)], [1, rgba('#7387d8', a == null ? 1 : a)]]);
  }

  function faDrawHairChains(K) {
    // back hair locks (4)
    var wB = [[6.4, 8.8, 8.4, 6.6, 4.2, 1.1], [7.0, 9.6, 9.0, 7.0, 4.4, 1.1], [7.0, 9.6, 9.0, 7.0, 4.4, 1.1], [6.2, 8.4, 7.8, 6.2, 3.8, 1.0]];
    for (var i = 0; i < chains.backHair.length; i++) {
      var pts = faChainLocal(chains.backHair[i]);
      if (pts.length < 2) continue;
      var topY = pts[0][1], botY = pts[pts.length - 1][1];
      faRibbon(pts, wB[i], faHairGrad(topY, botY, 1), 1, 'rgba(84,96,176,0.35)', 0.55);
      // center highlight streak
      var hp = [];
      for (var j = 0; j < pts.length; j++) hp.push([pts[j][0] + 0.4, pts[j][1]]);
      faRibbon(hp, [wB[i][0] * 0.34, wB[i][1] * 0.34, wB[i][2] * 0.32, wB[i][3] * 0.28, wB[i][4] * 0.24, 0.3], 'rgba(255,255,255,0.42)', 1);
    }
  }
  function faDrawSkirtTails(K) {
    var wT = [[4.6, 6.4, 7.0, 6.2, 4.6, 1.2], [4.6, 6.4, 7.0, 6.2, 4.6, 1.2]];
    var tr = [chains.trainL, chains.trainR];
    for (var i = 0; i < 2; i++) {
      var pts = faChainLocal(tr[i]);
      if (pts.length < 2) continue;
      var g = lin(0, pts[0][1], 0, pts[pts.length - 1][1], [[0, '#6f62d8'], [0.6, '#9a86ee'], [1, '#d4c2ff']]);
      faRibbon(pts, wT[i], g, 1, 'rgba(60,58,150,0.45)', 0.6);
    }
  }
  function faDrawSideChains(K) {
    var wS = [4.0, 5.2, 4.6, 3.2, 0.9];
    var sd = [chains.sideL, chains.sideR];
    for (var i = 0; i < 2; i++) {
      var pts = faChainLocal(sd[i]);
      if (pts.length < 2) continue;
      var topY = pts[0][1], botY = pts[pts.length - 1][1];
      faRibbon(pts, wS, faHairGrad(topY, botY, 1), 1, 'rgba(84,96,176,0.3)', 0.5);
      var hp = [];
      for (var j = 0; j < pts.length; j++) hp.push([pts[j][0], pts[j][1]]);
      faRibbon(hp, [1.3, 1.6, 1.4, 1.0, 0.3], 'rgba(255,255,255,0.46)', 1);
    }
  }
  function faDrawWandRibbons(K) {
    var wW = [2.0, 2.6, 2.2, 0.7];
    var wr = [chains.wand1, chains.wand2];
    for (var i = 0; i < 2; i++) {
      var pts = faChainLocal(wr[i]);
      if (pts.length < 2) continue;
      var topY = pts[0][1], botY = pts[pts.length - 1][1];
      var g = lin(0, topY, 0, botY, [[0, '#b79cf2'], [0.6, '#9a8cf0'], [1, '#7f9af5']]);
      faRibbon(pts, wW, g, 0.92, 'rgba(80,70,180,0.4)', 0.45);
    }
  }

  function faDrawBackHairMass(K) {
    var hb = 0.6 * Math.sin(K.t * 1.3) + K.wx * 1.2;
    var pts = [
      [0 + hb * 0.3, 57.5], [6.2 + hb * 0.4, 56.2], [10.6 + hb * 0.6, 50.2], [12.6 + hb * 0.8, 41.2], [13.4 + hb, 31.5],
      [13.4 + hb * 1.2, 22.0], [12.4 + hb * 1.3, 14.0], [10.2 + hb * 1.4, 7.6], [6.2 + hb * 1.4, 4.2], [0 + hb, 5.6],
      [-6.2 + hb * 1.4, 4.2], [-10.2 + hb * 1.4, 7.6], [-12.4 + hb * 1.3, 14.0], [-13.4 + hb * 1.2, 22.0], [-13.4 + hb, 31.5],
      [-12.6 + hb * 0.8, 41.2], [-10.6 + hb * 0.6, 50.2], [-6.2 + hb * 0.4, 56.2]
    ];
    faFill(pts, lin(0, 57, 0, 4, [[0, '#c9d8f7'], [0.4, '#a3b6ec'], [0.75, '#8096df'], [1, '#6579d0']]), 1);
    // subtle inner waves
    for (var k = -1; k <= 1; k += 2) {
      faLine([[k * 10.6 + hb * 0.8, 46], [k * 13.4 + hb, 34], [k * 13.8 + hb * 1.2, 20], [k * 11.6 + hb * 1.4, 8]], 'rgba(255,255,255,0.22)', 0.9, 1);
    }
    faLine([[0 + hb * 0.5, 54.5], [0.4 + hb, 44], [0 + hb * 1.2, 34]], 'rgba(255,255,255,0.20)', 0.9, 1);
    faLine([[-8.6 + hb * 0.8, 47], [-11.4 + hb, 36], [-11.8 + hb * 1.2, 24]], 'rgba(255,255,255,0.16)', 0.8, 1);
  }

  function faDrawWings(K) {
    var op = Math.min(1.16, K.wingOpen + (K.idleA > 0 && K.idleK === 0 ? 0.10 * K.idleA : 0));
    var fp = K.wingPhase;
    var rootY = 22.8 + K.chestY;
    var specs = [[1, 1], [-1, 1], [1, 0], [-1, 0]];
    for (var wi = 0; wi < 4; wi++) {
      var side = specs[wi][0], upper = specs[wi][1];
      var root = [side * 2.4, rootY];
      var flap = Math.sin(fp + (side > 0 ? 0 : 0.42) + (upper ? 0 : 0.85)) + (K.idleFlap || 0);
      var L, Wd, ang;
      if (upper) {
        L = 24.5 * (0.42 + 0.58 * op) + 1.4 * flap * op;
        Wd = 9.0 * (0.46 + 0.54 * op);
        ang = 0.70 - 0.70 * (1 - op) + flap * (0.05 + 0.09 * op) + K.spin * 0.10;
        root[1] += 0.9;
      } else {
        L = 15.2 * (0.42 + 0.58 * op) + 1.0 * flap * op;
        Wd = 6.3 * (0.46 + 0.54 * op);
        ang = -0.40 - 0.55 * (1 - op) + flap * (0.06 + 0.10 * op) - K.spin * 0.06;
      }
      var ca = Math.cos(ang), sa = Math.sin(ang);
      var wp = function (u, v) {
        return [root[0] + side * (u * ca - v * sa), root[1] + (u * sa + v * ca)];
      };
      var outline = [
        wp(0.0, 0.0), wp(0.10 * L, 0.38 * Wd), wp(0.38 * L, 0.60 * Wd), wp(0.72 * L, 0.48 * Wd), wp(1.00 * L, 0.06 * Wd),
        wp(0.74 * L, -0.28 * Wd), wp(0.42 * L, -0.44 * Wd), wp(0.15 * L, -0.32 * Wd)
      ];
      var tipP = wp(0.86 * L, 0.05 * Wd);
      var midP = wp(0.42 * L, 0.12 * Wd);
      var gx = root[0] + (tipP[0] - root[0]) * 0.55, gy = root[1] + (tipP[1] - root[1]) * 0.55;
      var g = lin(root[0], root[1], gx, gy, [[0, rgba('#e9f8ff', 0.92)], [0.45, rgba('#9fd8ff', 0.80)], [0.78, rgba('#b8aaff', 0.62)], [1, rgba('#ded0ff', 0.74)]]);
      faFill(outline, g, 0.80);
      faLine(outline, 'rgba(255,255,255,0.75)', 0.62, 0.92, true);
      // veins
      var vpts = [wp(0.06 * L, 0.02 * Wd), wp(0.36 * L, 0.22 * Wd), wp(0.72 * L, 0.18 * Wd), wp(1.0 * L, 0.10 * Wd)];
      faLine(vpts, 'rgba(255,255,255,0.7)', 0.6, 0.95);
      var v2 = [wp(0.16 * L, 0.02 * Wd), wp(0.40 * L, 0.50 * Wd), wp(0.66 * L, 0.54 * Wd)];
      faLine(v2, 'rgba(255,255,255,0.55)', 0.52, 0.9);
      var v3 = [wp(0.16 * L, -0.02 * Wd), wp(0.40 * L, -0.38 * Wd), wp(0.70 * L, -0.26 * Wd)];
      faLine(v3, 'rgba(255,255,255,0.48)', 0.5, 0.9);
      var v4 = [wp(0.34 * L, 0.02 * Wd), wp(0.56 * L, 0.34 * Wd), wp(0.80 * L, 0.30 * Wd)];
      faLine(v4, 'rgba(255,255,255,0.34)', 0.4, 0.8);
      var v5 = [wp(0.30 * L, -0.04 * Wd), wp(0.52 * L, -0.32 * Wd), wp(0.72 * L, -0.22 * Wd)];
      faLine(v5, 'rgba(255,255,255,0.30)', 0.4, 0.8);
      var sheen = wp(0.50 * L, 0.16 * Wd);
      faStar(sheen[0] + 1.2 * side, sheen[1] + 1.0, 1.5 * (0.8 + 0.3 * op), K.t * 0.25 + wi, '#ffffff', 0.5, 0.10);
      // sparkles
      var sp = wp(0.52 * L, -0.02 * Wd);
      faStar(sp[0], sp[1], (0.9 + 0.3 * Math.sin(K.t * 2.4 + wi * 1.7)) * (0.75 + 0.35 * op), K.t * 0.4 + wi, '#ffffff', 0.85);
      var sp2 = wp(0.30 * L, 0.30 * Wd);
      faStar(sp2[0], sp2[1], 0.62 * (0.7 + 0.4 * Math.sin(K.t * 2.0 + wi * 2.2 + 1)), K.t * 0.3, '#eaf4ff', 0.7);
      if (wi === 0) K.wingTipL = tipP;
      if (wi === 1) K.wingTipR = tipP;
    }
  }

  function faDrawLeg(K, L) {
    var side = L.side;
    var hip = L.hip, knee = L.knee, ankle = L.ankle;
    var midT = [(hip[0] + knee[0]) * 0.5 + side * 0.25, (hip[1] + knee[1]) * 0.5];
    var calf = [lerp(knee[0], ankle[0], 0.34) + side * 0.55, lerp(knee[1], ankle[1], 0.34)];
    var skinG = lin(0, hip[1], 0, ankle[1], [[0, '#f6ddd0'], [0.5, '#fdebe1'], [1, '#f9e0d3']]);
    faRibbon([hip, midT, knee], [5.6, 4.8, 3.4], skinG, 1);
    faRibbon([knee, calf, ankle], [3.5, 3.9, 1.8], skinG, 1);
    faEll(knee[0], knee[1], 1.72, 1.72, 0, '#fbe7db', 1);
    faEll(knee[0] + side * 0.5, knee[1] + 0.45, 0.85, 0.55, 0, 'rgba(255,190,180,0.35)', 1);
    // foot
    var fx, fy;
    if (L.free) { fx = ankle[0] + side * 0.9; fy = ankle[1] - 4.3; }
    else { fx = ankle[0] + side * 1.6; fy = ankle[1] - 3.6; }
    faRibbon([[ankle[0], ankle[1] + 0.4], [ankle[0] + (fx - ankle[0]) * 0.5, ankle[1] + (fy - ankle[1]) * 0.5], [fx, fy]], [2.3, 2.1, 0.6], lin(0, ankle[1], 0, fy, [[0, '#fbe6da'], [1, '#f3cfc0']]), 1);
    faEll(fx, fy + 0.2, 1.15, 0.8, side * 0.3, '#f9e3d6', 1);
    // anklet + charm
    var yA = lerp(ankle[1], knee[1], 0.10);
    var xA = lerp(ankle[0], knee[0], 0.10);
    faLine([[xA - 2.05, yA - 0.2], [xA, yA + 0.25], [xA + 2.05, yA - 0.2]], '#e2edff', 0.95, 0.95);
    faStar(xA + side * 2.1, yA - 1.5 + 0.25 * Math.sin(K.t * 3.2 + side), 0.85, K.t * 0.6, '#fff4c8', 0.95);
  }

  // skirt: back panel + legs + front panels with open slit + inner peek + hem trim + stars
  function faDrawSkirtBack(K) {
    var fl = 1 + 0.16 * K.spread + 0.22 * K.spin + 0.05 * Math.sin(K.t * 1.9);
    var hemY = -29.8 + 5.0 * K.curl - 1.0 * Math.sin(K.t * 2.1);
    var wxF = K.wx * 1.8 + 0.8 * Math.sin(K.t * 1.7);
    var pts = [
      [-4.6, 10.2], [-8.6, 2.4], [-13.6 * fl, -12.5], [-19.0 * fl + wxF, hemY + 2.5], [-13.0 * fl + wxF, hemY - 1.8],
      [-5.5 * fl + wxF, hemY - 0.2], [0 + wxF, hemY + 1.2], [5.5 * fl + wxF, hemY - 0.2], [13.0 * fl + wxF, hemY - 1.8],
      [19.0 * fl + wxF, hemY + 2.5], [13.6 * fl, -12.5], [8.6, 2.4], [4.6, 10.2]
    ];
    faFill(pts, lin(0, 10, 0, hemY, [[0, '#23276f'], [0.5, '#3d3ca8'], [1, '#6c5ddc']]), 1);
    // inner lavender layer peeking at bottom
    var inPts = [
      [-15.2 * fl + wxF, hemY - 3.8], [-7.0 * fl + wxF, hemY - 5.6], [0 + wxF, hemY - 4.4], [7.0 * fl + wxF, hemY - 5.6], [15.2 * fl + wxF, hemY - 3.8],
      [10.8 * fl + wxF, hemY + 0.2], [0 + wxF, hemY + 1.8], [-10.8 * fl + wxF, hemY + 0.2]
    ];
    faFill(inPts, lin(0, hemY + 2, 0, hemY - 6, [[0, '#b7a4f2'], [1, '#e6daff']]), 1);
  }

  function faDrawSkirtFront(K) {
    var t = K.t;
    var fl = 1 + 0.16 * K.spread + 0.22 * K.spin + 0.05 * Math.sin(t * 1.9);
    var lift = 1.6 * Math.sin(t * 1.9 + 0.4) * 0.5;
    var curlLift = 6.5 * K.curl + 3.0 * K.tuck;
    var wxF = K.wx * 1.4;
    var hemC = -17.4 + lift + curlLift;         // center front hem (lifted)
    var hemS = -24.6 + lift * 0.6 + curlLift * 0.8; // side hem
    var hemW = 21.0 * fl;
    var grad = lin(0, 10.5, 0, hemS, [[0, '#2c3088'], [0.34, '#4443b8'], [0.68, '#7a65e6'], [0.9, '#b59cf8'], [1, '#cdb6ff']]);
    for (var sgn = -1; sgn <= 1; sgn += 2) {
      // front panel (open at center)
      var outerWave = [3.4, 2.3, 1.1, 0.3];
      var p = [
        [sgn * 4.9, 10.3], [sgn * 8.9, 2.4], [sgn * 13.8 * fl, -12.2],
        [sgn * hemW * 1.0 + wxF, hemS - 0.8],
        [sgn * hemW * 0.78 + wxF, hemS + outerWave[0]],
        [sgn * hemW * 0.55 + wxF, hemS + outerWave[1]],
        [sgn * hemW * 0.34 + wxF, hemS + outerWave[2] + 1.6],
        [sgn * hemW * 0.16 + wxF + sgn * 0.6, hemC + 0.8],
        [sgn * 1.9 + wxF * 0.4, hemC - 0.2],
        [sgn * 2.5, -9.5], [sgn * 3.1, 1.8]
      ];
      faFill(p, grad, 1);
      // inner edge shading (center split)
      faLine([[sgn * 2.5, -9.5], [sgn * 1.9 + wxF * 0.4, hemC - 0.2]], 'rgba(255,255,255,0.45)', 0.9, 0.85);
      // fold lines
      faLine([[sgn * 5.4, 4.0], [sgn * 7.4 * fl, -9.0], [sgn * 8.8 * fl + wxF, hemS + 3.6]], 'rgba(28,28,104,0.30)', 0.85, 0.8);
      faLine([[sgn * 3.6, -2.5], [sgn * 4.9 * fl, -12.5], [sgn * 5.9 * fl + wxF, hemS + 5.2]], 'rgba(255,255,255,0.20)', 0.8, 0.8);
      faLine([[sgn * 6.6, 1.0], [sgn * 10.8 * fl, -12.0], [sgn * 14.2 * fl + wxF, hemS + 1.6]], 'rgba(255,255,255,0.16)', 0.8, 0.7);
      // hem sparkle dust & silver trim
      faLine([[sgn * hemW * 0.16 + wxF + sgn * 0.6, hemC + 0.8], [sgn * hemW * 0.34 + wxF, hemS + outerWave[2] + 1.6], [sgn * hemW * 0.55 + wxF, hemS + outerWave[1]], [sgn * hemW * 0.78 + wxF, hemS + outerWave[0]], [sgn * hemW + wxF, hemS - 0.8]], '#e2edff', 0.72, 0.95);
      faLine([[sgn * hemW * 0.20 + wxF, hemC + 0.2], [sgn * hemW * 0.38 + wxF, hemS + outerWave[2] + 0.9], [sgn * hemW * 0.58 + wxF, hemS + outerWave[1] + 0.8], [sgn * hemW * 0.80 + wxF, hemS + outerWave[0] + 0.8]], 'rgba(226,237,255,0.45)', 0.5, 0.85);
    }
    // waist trim line
    faLine([[-4.9, 10.3], [0, 10.9], [4.9, 10.3]], '#e2edff', 0.9, 0.9);
    // stars on skirt (twinkling)
    var stars = [[-9.6, -8.6, 1.55], [10.2, -11.5, 1.45], [-5.6, -17.6, 1.35], [6.4, -19.2, 1.25], [-13.6, -17.2, 1.15], [13.8, -18.8, 1.1], [-3.0, -6.8, 0.95], [4.0, -6.3, 0.9], [-11.5, -13.4, 0.85], [12.0, -14.6, 0.85], [-7.4, -21.0, 0.8], [7.8, -21.6, 0.75], [-15.2, -11.2, 0.8], [15.2, -12.6, 0.78], [1.5, -15.2, 0.7]];
    for (var i = 0; i < stars.length; i++) {
      var sx = stars[i][0] + wxF * 0.6 * (stars[i][1] < -10 ? 1 : 0.4), sy = stars[i][1] + curlLift * (stars[i][1] < -10 ? 0.85 : 0.3);
      var tw = 0.62 + 0.38 * Math.sin(t * 2.3 + i * 1.9);
      faStar(sx, sy, stars[i][2] * (0.7 + 0.35 * tw), t * 0.35 + i, '#ffffff', 0.55 + 0.4 * tw);
    }
  }

  function faDrawTorsoSkin(K) {
    // shoulders/chest/neck
    var pts = [
      [-9.2, 26.4 + K.chestY], [-4.6, 29.0 + K.chestY], [-2.4, 32.6], [0, 33.4], [2.4, 32.6], [4.6, 29.0 + K.chestY], [9.2, 26.4 + K.chestY],
      [7.6, 21.4 + K.chestY * 0.5], [7.6, 18.2], [3.4, 20.6 + K.chestY * 0.4], [0, 21.4 + K.chestY * 0.4], [-3.4, 20.6 + K.chestY * 0.4], [-7.6, 18.2], [-7.6, 21.4 + K.chestY * 0.5]
    ];
    faFill(pts, lin(0, 33, 0, 18, [[0, '#fdeee4'], [0.55, '#fbe2d4'], [1, '#f4d0c1']]), 1);
    // neck shadow
    faEll(0, 31.6, 2.6, 1.1, 0, 'rgba(214,160,146,0.5)', 1);
    // neck
    faRibbon([[0, 38.6], [0, 35.5], [0, 32.4]], [3.3, 3.5, 4.0], lin(0, 38, 0, 32, [[0, '#fbe7da'], [1, '#f8dbcd']]), 1);
  }

  function faDrawBodice(K) {
    var cy = K.chestY;
    var p = [
      [-7.4, 23.2 + cy], [-4.0, 25.5 + cy], [-2.6, 24.8 + cy], [0, 23.0 + cy * 0.5], [2.6, 24.8 + cy], [4.0, 25.5 + cy], [7.4, 23.2 + cy],
      [8.7, 16.6 + cy * 0.4], [6.9, 12.0], [4.9, 10.2], [0, 10.6], [-4.9, 10.2], [-6.9, 12.0], [-8.7, 16.6 + cy * 0.4]
    ];
    faFill(p, lin(0, 25.5, 0, 10.2, [[0, '#3b3ca2'], [0.5, '#30318f'], [1, '#242873']]), 1);
    // bust soft highlights
    faEll(-3.6, 19.0 + cy, 2.9, 2.2, -0.25, 'rgba(150,160,255,0.22)', 1);
    faEll(3.6, 19.0 + cy, 2.9, 2.2, 0.25, 'rgba(150,160,255,0.22)', 1);
    faEll(-3.4, 19.6 + cy, 1.5, 1.0, -0.3, 'rgba(220,226,255,0.22)', 1);
    faEll(3.4, 19.6 + cy, 1.5, 1.0, 0.3, 'rgba(220,226,255,0.22)', 1);
    // side shading
    faLine([[-8.6, 16.4 + cy * 0.4], [-6.8, 12.0], [-4.9, 10.4]], 'rgba(16,18,70,0.45)', 1.0, 0.8);
    faLine([[8.6, 16.4 + cy * 0.4], [6.8, 12.0], [4.9, 10.4]], 'rgba(16,18,70,0.45)', 1.0, 0.8);
    // neckline silver trim
    faLine([[-7.4, 23.2 + cy], [-5.8, 24.6 + cy], [-4.0, 25.5 + cy], [-2.6, 24.8 + cy], [0, 23.0 + cy * 0.5], [2.6, 24.8 + cy], [4.0, 25.5 + cy], [5.8, 24.6 + cy], [7.4, 23.2 + cy]], '#dfeaff', 0.9, 0.95);
    // center seam + V waist lines
    faLine([[0, 23.0 + cy * 0.5], [0, 17.0], [0, 11.0]], 'rgba(223,234,255,0.6)', 0.6, 0.85);
    faLine([[-4.4, 14.8], [-2.2, 12.9], [0, 11.4]], 'rgba(223,234,255,0.75)', 0.65, 0.9);
    faLine([[4.4, 14.8], [2.2, 12.9], [0, 11.4]], 'rgba(223,234,255,0.75)', 0.65, 0.9);
    // waist belt
    faRibbon([[-5.1, 10.3], [0, 10.7], [5.1, 10.3]], [1.45, 1.55, 1.45], lin(-5, 0, 5, 0, [[0, '#b9c9ea'], [0.5, '#eef4ff'], [1, '#b9c9ea']]), 0.95);
    // chest star brooch + accents
    faStar(0, 20.6 + cy * 0.6, 2.7, 0, '#fff3c4', 1, 0.22);
    faEll(0, 20.6 + cy * 0.6, 0.85, 0.85, 0, '#9fd2ff', 1);
    faStar(-3.5, 16.9 + cy * 0.5, 0.95, K.t * 0.4, '#eaf1ff', 0.9);
    faStar(3.5, 16.9 + cy * 0.5, 0.95, -K.t * 0.4, '#eaf1ff', 0.9);
    faStar(-2.5, 12.6, 0.7, K.t * 0.3, '#eaf1ff', 0.8);
    faStar(2.5, 12.6, 0.7, -K.t * 0.3, '#eaf1ff', 0.8);
    for (var d8 = 0; d8 < 5; d8++) {
      var dbx = -5.0 + d8 * 2.5;
      faEll(dbx, 13.4 + 1.4 * Math.cos(dbx / 2.5 * 1.1), 0.32, 0.32, 0, '#eaf2ff', 0.7);
    }
  }

  function faDrawArm(K, side, shoulder, elbow, hand, isWand) {
    var sx = shoulder[0], sy = shoulder[1], ex = elbow[0], ey = elbow[1], hx = hand[0], hy = hand[1];
    var skinG = lin(0, sy, 0, hy, [[0, '#fbe7da'], [0.5, '#fdeee3'], [1, '#f8dccd']]);
    var midU = [(sx + ex) * 0.5 + side * 0.2, (sy + ey) * 0.5];
    var midF = [(ex + hx) * 0.5 + side * 0.2, (ey + hy) * 0.5];
    faRibbon([[sx, sy], midU, [ex, ey]], [3.4, 3.0, 2.55], skinG, 1);
    faEll(ex, ey, 1.34, 1.34, 0, '#fbe9dd', 1);
    faRibbon([[ex, ey], midF, [hx, hy]], [2.55, 2.3, 1.75], skinG, 1);
    // shoulder cap
    faEll(sx, sy + 0.2, 1.95, 1.85, 0, '#fbe8db', 1);
    // sheer upper-arm drape + silver bands
    var u1 = [lerp(sx, ex, 0.20), lerp(sy, ey, 0.20)], u2 = [lerp(sx, ex, 0.60), lerp(sy, ey, 0.60)];
    faRibbon([u1, [(u1[0] + u2[0]) * 0.5, (u1[1] + u2[1]) * 0.5], u2], [4.5, 4.2, 3.7], lin(0, u1[1], 0, u2[1], [[0, 'rgba(236,230,255,0.92)'], [1, 'rgba(178,170,244,0.88)']]), 1, 'rgba(255,255,255,0.4)', 0.4);
    faRibbon([[lerp(sx, ex, 0.15), lerp(sy, ey, 0.15)], [lerp(sx, ex, 0.21), lerp(sy, ey, 0.21)]], [4.9, 4.8], '#dfeaff', 0.9);
    faRibbon([[lerp(sx, ex, 0.57), lerp(sy, ey, 0.57)], [lerp(sx, ex, 0.63), lerp(sy, ey, 0.63)]], [4.0, 3.9], '#eef1ff', 0.85);
    // wrist bracelet
    var b0 = [lerp(ex, hx, 0.74), lerp(ey, hy, 0.74)], b1 = [lerp(ex, hx, 0.84), lerp(ey, hy, 0.84)];
    faRibbon([b0, b1], [2.5, 2.5], '#e2edff', 0.95);
    // palm
    var dx = hx - ex, dy = hy - ey, dl = Math.hypot(dx, dy) || 1;
    var ux = dx / dl, uy = dy / dl;
    var proll = Math.atan2(uy, ux);
    faEll(hx + ux * 1.0, hy + uy * 1.0, 1.85, 2.15, proll - Math.PI / 2, '#fbe8dc', 1);
    return { ux: ux, uy: uy, proll: proll };
  }

  function faDrawFreeHand(K, armL) {
    var arm = armL.armL || K.armL;
    var hx = arm.hx, hy = arm.hy;
    var info = faDrawArm(K, -1, K.shL, [arm.ex, arm.ey], [hx, hy], false);
    // fingers
    var ux = info.ux, uy = info.uy, px = -uy, py = ux;
    for (var f = -1.5; f <= 1.5; f++) {
      var bx = hx + ux * 2.4 + px * f * 0.85, by = hy + uy * 2.4 + py * f * 0.85;
      var len = 2.5 + (Math.abs(f) < 1 ? 0.5 : 0) - (Math.abs(f) > 1 ? 0.4 : 0);
      var tx = bx + ux * len + px * f * 0.25, ty = by + uy * len + py * f * 0.25;
      faRibbon([[bx, by], [tx, ty]], [0.85, 0.45], '#fbe8dc', 1);
    }
    // thumb
    faRibbon([[hx + ux * 0.8 - px * 1.4, hy + uy * 0.8 - py * 1.4], [hx + ux * 1.8 - px * 2.6, hy + uy * 1.8 - py * 2.6]], [0.95, 0.5], '#f9e2d4', 1);
  }

  function faDrawWand(K) {
    var d = K.wandDir, top = K.wandTop, bot = K.wandBot, cM = K.cres, bow = K.bow;
    var px = -d[1], py = d[0];
    // shaft
    var g = lin(0, bot[1], 0, top[1], [[0, '#93a6d4'], [0.5, '#dfeaff'], [1, '#b9c9ea']]);
    faRibbon([bot, [lerp(bot[0], top[0], 0.5) - px * 0.15, lerp(bot[1], top[1], 0.5) - py * 0.15], top], [1.5, 1.65, 1.6], g, 1, 'rgba(80,96,150,0.5)', 0.35);
    faLine([[bot[0] + px * 0.42, bot[1] + py * 0.42], [lerp(bot[0], top[0], 0.5) + px * 0.42, lerp(bot[1], top[1], 0.5) + py * 0.42], [top[0] + px * 0.42, top[1] + py * 0.42]], 'rgba(255,255,255,0.55)', 0.42, 0.85);
    // shaft rings
    for (var k = 1; k <= 4; k++) {
      var u = 0.20 * k, cx = lerp(bot[0], top[0], u), cy = lerp(bot[1], top[1], u);
      faRibbon([[cx - px * 1.5, cy - py * 1.5], [cx + px * 1.5, cy + py * 1.5]], [1.7, 1.7], '#eef4ff', 0.95);
    }
    // bottom crystal
    var tipP = [bot[0] - d[0] * 2.2, bot[1] - d[1] * 2.2];
    faFill([[bot[0] + px * 2.0, bot[1] + py * 2.0], [tipP[0], tipP[1]], [bot[0] - px * 2.0, bot[1] - py * 2.0], [bot[0] + d[0] * 3.2, bot[1] + d[1] * 3.2]],
      lin(bot[0], bot[1] + 3, bot[0], bot[1] - 3, [[0, '#f2f9ff'], [1, '#94b0e8']]), 1);
    // crescent moon: thin arc band (horns at top-left ~140deg and top-right ~40deg, bulge at bottom)
    var Ro = 8.8, moonT = 3.4;
    var a0 = 138 * Math.PI / 180, a1 = 402 * Math.PI / 180, N = 26;
    var outerP = [], innerP = [];
    for (var k = 0; k <= N; k++) {
      var uu = k / N, ang = lerp(a0, a1, uu);
      var tk = moonT * Math.pow(Math.sin(Math.PI * uu), 0.55);
      outerP.push([cM[0] + Math.cos(ang) * Ro, cM[1] + Math.sin(ang) * Ro]);
      innerP.push([cM[0] + Math.cos(ang) * (Ro - tk), cM[1] + Math.sin(ang) * (Ro - tk)]);
    }
    var moonPts = outerP.concat(innerP.reverse());
    faFill(moonPts, lin(cM[0], cM[1] + 9, cM[0], cM[1] - 9, [[0, '#ffffff'], [0.5, '#e9f2ff'], [1, '#b3c6ec']]), 1);
    faLine(moonPts, 'rgba(255,255,255,0.9)', 0.5, 0.95, true);
    // crescent inner glow line
    faLine(innerP.concat(outerP), 'rgba(170,195,235,0.5)', 0.4, 0.6, true);
    // 4-point star + gem at crescent center
    faStar(cM[0], cM[1] - 0.6, 5.2, 0.3 * Math.sin(K.t * 0.9), '#fff2bd', 1, 0.20);
    faStar(cM[0], cM[1] - 0.6, 2.8, 0, '#ffffff', 0.9, 0.24);
    faEll(cM[0], cM[1] - 0.6, 1.35, 1.35, 0, '#8fd0ff', 1);
    // bow (two loops + knot)
    var bx = bow[0], by = bow[1];
    faFill([[bx, by], [bx - 3.6, by + 2.0], [bx - 4.3, by - 0.4], [bx - 2.76, by - 2.0]], lin(bx - 4, 0, bx, 0, [[0, '#d4b8ff'], [1, '#8f74e6']]), 1);
    faFill([[bx, by], [bx + 3.6, by + 2.0], [bx + 4.3, by - 0.4], [bx + 2.76, by - 2.0]], lin(bx, 0, bx + 4, 0, [[0, '#8f74e6'], [1, '#d4b8ff']]), 1);
    faEll(bx, by, 1.25, 1.5, 0, '#a8d8ff', 1);
    // glow while casting
    if (stateName === 'cast' || stateName === 'twinkle') {
      var gl = 0.5 + 0.5 * Math.sin(K.t * 8);
      faStar(cM[0], cM[1] + 0.6, 7.0 + 2.0 * gl, K.t * 0.8, '#FFF1BE', 0.34, 0.14);
      for (var cs = 0; cs < 4; cs++) {
        var ca2 = cs * 1.5708 + K.t * 2.4;
        faStar(cM[0] + Math.cos(ca2) * 12.5, cM[1] + 0.6 + Math.sin(ca2) * 12.5, 1.5 + 0.5 * gl, ca2 + K.t, '#FFF1BE', 0.85);
      }
    }
    if ((K.idleGlint || 0) > 0.05) {
      for (var gk = 0; gk < 3; gk++) {
        var ga = gk * 2.1 + K.t * 3;
        faStar(cM[0] + Math.cos(ga) * (5.5 + 2.5 * K.idleGlint), cM[1] + 0.6 + Math.sin(ga) * (5.5 + 2.5 * K.idleGlint), 1.5 + 0.6 * K.idleGlint, ga, '#fff6d6', 0.9 * K.idleGlint);
      }
    }
  }

  function faDrawWandHand(K, armR) {
    // fingers wrapped around shaft, drawn after wand
    var arm = armR.armR || K.armR;
    var hx = arm.hx, hy = arm.hy;
    var info = faDrawArm(K, 1, K.shR, [arm.ex, arm.ey], [hx, hy], true);
    for (var f = -1; f <= 1; f++) {
      var oy2 = f * 1.05;
      faRibbon([[hx - 2.2 + oy2 * 0.15, hy + 0.5 + oy2], [hx - 0.4, hy + 1.3 + oy2], [hx + 1.5, hy + 0.4 + oy2]], [1.05, 1.1, 0.7], '#fbe6d8', 1);
    }
  }

  function faDrawHead(K) {
    var t = K.t, p = K.p, s = K.s;
    var look = K.lookAbs;
    c.save();
    c.translate(K.headX, K.headY);
    c.rotate(K.headTilt);
    c.scale(0.80, 0.80);
    // --- hair back cap behind face ---
    faFill([[-11.6, 1.8], [-11.8, -3.5], [-9.6, -8.2], [-4.6, -11.2], [0, -11.8], [4.6, -11.2], [9.6, -8.2], [11.8, -3.5], [11.6, 1.8], [9.8, 8.2], [5.2, 12.2], [0, 13.4], [-5.2, 12.2], [-9.8, 8.2]],
      lin(0, 13, 0, -12, [[0, '#dbe6fc'], [0.45, '#b4c4ee'], [1, '#7e92dc']]), 1);
    // --- ears (elf) ---
    var twL = FA.earTwL, twR = FA.earTwR;
    function ear(side, tw) {
      var et = side * 0.22 * tw;
      c.save(); c.translate(side * 6.6, 0.8); c.rotate(et);
      var pts = [[0, 1.8], [side * 6.1, 4.8], [side * 6.9, 2.8], [side * 2.4, -2.8], [0, -2.4]];
      faFill(pts, lin(0, 4, 0, -3, [[0, '#fdece1'], [1, '#f6d2c2']]), 1);
      // inner ear
      faFill([[side * 0.8, 0.9], [side * 4.5, 3.4], [side * 2.4, -1.5]], 'rgba(244,178,184,0.85)', 1);
      faLine([[0, 1.8], [side * 6.1, 4.8]], 'rgba(190,140,130,0.5)', 0.5, 0.8);
      // earring (dangling star)
      var sw = Math.sin(t * 2.6 + side) * 0.24 + (side > 0 ? FA_swayR() : FA_swayL());
      var ex = side * 0.4, ey = -2.2;
      faLine([[ex, ey], [ex + sw * 1.6, ey - 3.2]], 'rgba(226,237,255,0.9)', 0.5, 0.9);
      faStar(ex + sw * 2.0, ey - 4.2, 1.35, t * 0.5 + side, '#fff3c4', 0.95);
      c.restore();
    }
    ear(-1, twL); ear(1, twR);
    // --- face ---
    var faceShift = Math.sin(look) * 1.5;
    var faceSq = 1 - 0.10 * Math.abs(look);
    var fpts = [
      [0, 8.6], [4.2, 7.4], [6.3 * faceSq, 3.2], [6.6 * faceSq, -0.8], [5.6 * faceSq, -4.8], [3.2 * faceSq, -8.2], [0, -9.3],
      [-3.2 * faceSq, -8.2], [-5.6 * faceSq, -4.8], [-6.6 * faceSq, -0.8], [-6.3 * faceSq, 3.2], [-4.2, 7.4]
    ];
    // shift face slightly toward look direction
    var sx = faceShift * 0.55;
    var fp = fpts.map(function (q) { return [q[0] + sx, q[1]]; });
    faFill(fp, lin(0, 9, 0, -9.5, [[0, '#fff4ec'], [0.55, '#fde6d8'], [1, '#f6d4c4']]), 1);
    // soft jaw shading
    faLine([[-4.6 * faceSq + sx, -6.4], [-2.4 * faceSq + sx, -8.4], [0 + sx, -9.2], [2.4 * faceSq + sx, -8.4], [4.6 * faceSq + sx, -6.4]], 'rgba(222,168,152,0.45)', 0.6, 0.8);
    // blush
    var bl = clamp(0.35 + 0.45 * p.blush + 0.2 * p.happy + 0.35 * (K.idleSmile || 0), 0, 1);
    faEll(-4.2 * faceSq + sx + faceShift * 0.35, -3.4, 1.85, 0.95, 0, 'rgba(255,159,180,' + (0.38 * bl) + ')', 1);
    faEll(4.2 * faceSq + sx + faceShift * 0.35, -3.4, 1.85, 0.95, 0, 'rgba(255,159,180,' + (0.38 * bl) + ')', 1);
    // --- eyes ---
    var dxf = faceShift * 0.85;
    var blinkU = (t - FA.blinkStart) / 0.14;
    var blink = (blinkU >= 0 && blinkU < 1) ? Math.sin(Math.PI * blinkU) : 0;
    var blinkU2 = (t - FA.blink2Start) / 0.13;
    var blink2 = (blinkU2 >= 0 && blinkU2 < 1) ? Math.sin(Math.PI * blinkU2) : 0;
    if (blink2 > blink) blink = blink2;
    var sleepyK = clamp((p.sleepy - 0.35) / 0.6, 0, 1);
    if (s === 'sleep' || s === 'rest') sleepyK = Math.max(sleepyK, 0.95);
    var happyK = clamp((p.happy - 0.62) / 0.3, 0, 1);
    var surpriseK = clamp((p.surprise - 0.25) / 0.6, 0, 1);
    var dizzyK = s === 'dizzy' ? 1 : 0;
    var eyeOpen = clamp(1 - blink, 0, 1) * (1 - sleepyK * 0.92);
    if (s === 'sleep' || s === 'rest') eyeOpen = Math.min(eyeOpen, 0.06);
    // gaze (iris offset)
    var gx = clamp(Math.sin(K.lookAbs) * 0.85, -0.9, 0.9) + (hasPtr ? clamp((pointerX - baseX) / (scale * 120), -0.5, 0.5) * 0.25 : 0);
    var gy = clamp(FA.lookY * 0.8, -0.8, 0.8);
    for (var eSide = -1; eSide <= 1; eSide += 2) {
      var ex = eSide * 3.05 * faceSq + dxf;
      var ey = -0.35;
      if (dizzyK > 0.5) {
        // spiral dizzy eyes
        c.globalAlpha = 0.95; c.strokeStyle = '#3a3470'; c.lineWidth = 0.85; c.lineCap = 'round';
        c.beginPath();
        var turns = 2.2, spN = 22;
        for (var k = 0; k <= spN; k++) {
          var a = k / spN * turns * TAU * eSide * 0.3 + t * 5 * eSide;
          var rr = 0.5 + 2.3 * (k / spN);
          var qx = ex + Math.cos(a) * rr, qy = ey + Math.sin(a) * rr * 0.95;
          if (k === 0) c.moveTo(qx, qy); else c.lineTo(qx, qy);
        }
        c.stroke(); c.globalAlpha = 1;
        continue;
      }
      if ((happyK > 0.5 || (K.idleSmile || 0) > 0.7) && eyeOpen > 0.25) {
        // smiling arc eyes
        faLine([[ex - 2.5, ey - 0.5], [ex - 1.2, ey + 1.25], [ex, ey + 1.7], [ex + 1.2, ey + 1.25], [ex + 2.5, ey - 0.5]], '#2c2558', 1.35, 1);
        faLine([[ex + eSide * 2.5, ey - 0.5], [ex + eSide * 3.5, ey - 0.1]], '#2c2558', 0.9, 1);
        continue;
      }
      if (eyeOpen <= 0.14) {
        // closed eyes (sleep / blink / resting)
        var curveDown = sleepyK > 0.5 ? 1 : 0;
        var cy2 = ey + (curveDown ? 0.1 : 0.9);
        faLine([[ex - 2.55, ey + 0.7], [ex - 1.2, ey - 0.75], [ex, ey - 1.15], [ex + 1.2, ey - 0.75], [ex + 2.55, ey + 0.7]], '#2c2558', 1.45, 1);
        // lashes
        faLine([[ex + eSide * 2.55, ey + 0.7], [ex + eSide * 3.75, ey + 0.25]], '#2c2558', 1.0, 1);
        faLine([[ex + eSide * 1.9, ey + 0.1], [ex + eSide * 2.95, ey - 0.55]], '#2c2558', 0.8, 0.9);
        continue;
      }
      var eo = eyeOpen * (1 + surpriseK * 0.14);
      var eW = 2.55 * (1 + surpriseK * 0.10), eH = 3.15 * eo;
      // eye white
      faEll(ex, ey, eW + 0.32, eH + 0.32, 0, '#f8fbff', 0.96);
      // iris
      var ix = ex + gx * 1.15, iy = ey + gy * 1.0;
      var irisR = 1.95 * (1 - surpriseK * 0.15);
      faEll(ix, iy, irisR, Math.min(eH + 0.1, irisR * 1.35), 0, lin(0, iy + irisR * 1.3, 0, iy - irisR * 1.3, [[0, '#2a2f92'], [0.45, '#3f66dc'], [0.8, '#77c4ff'], [1, '#b8f0ff']]), 1);
      // pupil
      faEll(ix, iy + 0.25 * gy, irisR * 0.42, irisR * 0.62 * Math.min(1, eo + 0.2), 0, '#1a1f52', 1);
      // iris lower glow
      faEll(ix, iy - irisR * 0.55, irisR * 0.6, irisR * 0.32, 0, 'rgba(190,245,255,0.75)', 1);
      // highlights
      faEll(ix - 0.78, iy + 0.95 * eo, 0.78, 0.85 * Math.min(1, eo + 0.25), 0, '#ffffff', 0.97);
      faEll(ix + 0.75, iy - 0.8 * eo, 0.4, 0.42 * eo, 0, 'rgba(255,255,255,0.9)', 1);
      // upper lash (thick arc with outer flick)
      var ly0 = ey + eH + 0.25;
      faLine([[ex - eW - 0.35, ey + eH * 0.45], [ex - eW * 0.72, ly0 - 0.1], [ex, ly0 + 0.25], [ex + eW * 0.72, ly0 - 0.1], [ex + eW + 0.35, ey + eH * 0.45]], '#2a2456', 1.5, 1);
      faLine([[ex + eSide * (eW + 0.3), ey + eH * 0.45], [ex + eSide * (eW + 1.45), ey + eH * 0.45 + 0.55]], '#2a2456', 1.05, 1);
      faLine([[ex + eSide * (eW + 0.05), ey + eH * 0.62], [ex + eSide * (eW + 1.05), ey + eH * 0.78]], '#2a2456', 0.8, 0.9);
      // lower lash hint
      faLine([[ex - eW * 0.55, ey - eH - 0.38], [ex, ey - eH - 0.55], [ex + eW * 0.55, ey - eH - 0.38]], 'rgba(90,82,140,0.65)', 0.55, 0.8);
      // sleepy eyelid crease
      if (sleepyK > 0.2) {
        var lidY = ey + eH * (1.1 - 0.2 * sleepyK);
        faLine([[ex - eW - 0.4, lidY - 0.2], [ex, lidY + 0.25], [ex + eW + 0.4, lidY - 0.2]], 'rgba(150,110,120,0.55)', 0.6, 0.85);
      }
      // eyebrow
      var browLift = 0.55 + surpriseK * 1.15 - sleepyK * 0.35 + 0.15 * Math.sin(t * 1.1 + eSide);
      faLine([[ex - 2.1, ly0 + 1.35 + browLift * 0.35 - 0.25], [ex - 0.3, ly0 + 1.35 + browLift * 0.5], [ex + 2.15, ly0 + 1.35 + browLift * 0.35 + 0.15]], 'rgba(138,151,200,0.78)', 0.55, 0.88);
    }
    // --- nose & mouth ---
    var nx = dxf * 1.1 + 0.2;
    faEll(nx, -3.05, 0.32, 0.24, 0, 'rgba(214,150,136,0.6)', 1);
    var my = -5.25, mx = dxf * 1.15;
    var mouthO = clamp(p.mouthOpen + p.yawn * 0.9, 0, 1.1);
    if (p.yawn > 0.35) {
      // yawn
      faEll(mx, my - 0.5, 1.35 + 0.4 * p.yawn, 1.4 + 1.5 * p.yawn, 0, '#8f3f58', 1);
      faEll(mx, my - 1.0 - 0.6 * p.yawn, 0.85, 0.55 + 0.4 * p.yawn, 0, '#e9899c', 1);
    } else if (mouthO > 0.14) {
      var mw = 1.15 + 0.45 * mouthO, mh = 0.55 + 1.75 * mouthO;
      faEll(mx, my - 0.15, mw, mh, 0, '#8f3f58', 1);
      faEll(mx, my - 0.15 - mh * 0.35, mw * 0.62, mh * 0.42, 0, '#ec97a8', 1);
      faLine([[mx - mw, my - 0.05], [mx, my + mh * 0.42], [mx + mw, my - 0.05]], '#8f3f58', 0.7, 0.9);
    } else {
      // gentle smile (happy deeper)
      var sm = 0.35 + 0.55 * p.happy + 0.5 * (K.idleSmile || 0);
      faLine([[mx - 1.25, my + 0.15], [mx - 0.45, my - sm * 0.6], [mx, my - sm * 0.85], [mx + 0.45, my - sm * 0.6], [mx + 1.25, my + 0.15]], '#b55876', 0.75, 1);
      faLine([[mx - 0.55, my - sm * 0.95], [mx, my - sm * 1.12], [mx + 0.55, my - sm * 0.95]], 'rgba(214,130,146,0.65)', 0.5, 0.85);
    }
    // --- bangs / front hair ---
    c.save();
    c.translate(dxf * 0.5, 0);
    // top crown volume
    var crown = [
      [-10.6, -1.2], [-11.0, 3.4], [-9.4, 8.4], [-5.2, 12.0], [0, 13.2], [5.2, 12.0], [9.4, 8.4], [11.0, 3.4], [10.6, -1.2],
      [8.6, 2.6], [6.6, 5.8], [5.4, 1.8], [4.0, 5.6], [2.6, 1.0], [1.2, 5.4], [-0.2, 0.8], [-1.6, 5.2], [-3.0, 1.2], [-4.6, 5.8], [-5.8, 2.0], [-7.8, 5.6], [-8.8, 2.4]
    ];
    faFill(crown, lin(0, 13.2, 0, -1.2, [[0, '#f4f8ff'], [0.42, '#d4e0fa'], [0.78, '#a9bbee'], [1, '#8fa3e4']]), 1);
    // bright top highlight
    faLine([[-6.4, 8.4], [-2.6, 10.8], [1.6, 10.9], [5.4, 8.8]], 'rgba(255,255,255,0.75)', 0.95, 0.9);
    faLine([[-8.4, 4.6], [-6.4, 7.0]], 'rgba(255,255,255,0.45)', 0.7, 0.8);
    // bang strand lines
    faLine([[-6.0, 9.6], [-5.2, 6.4], [-4.6, 4.2]], 'rgba(98,112,190,0.45)', 0.55, 0.85);
    faLine([[0.2, 11.6], [0.0, 8.0], [-0.2, 4.6]], 'rgba(98,112,190,0.42)', 0.55, 0.85);
    faLine([[5.8, 9.8], [5.4, 6.4], [4.6, 4.4]], 'rgba(98,112,190,0.45)', 0.55, 0.85);
    faLine([[-3.2, 10.8], [-2.8, 7.6], [-2.2, 5.0]], 'rgba(98,112,190,0.32)', 0.5, 0.8);
    faLine([[3.0, 11.0], [2.8, 7.8], [2.2, 5.2]], 'rgba(98,112,190,0.32)', 0.5, 0.8);
    faLine([[-8.4, 6.4], [-7.2, 8.2], [-5.2, 10.2]], 'rgba(255,255,255,0.5)', 0.6, 0.85);
    faLine([[3.4, 10.4], [5.6, 9.6], [7.6, 7.6]], 'rgba(255,255,255,0.42)', 0.6, 0.85);
    faStar(-1.2, 9.2, 0.62, 0.2, '#ffffff', 0.8);
    faStar(4.2, 8.6, 0.5, -0.3, '#ffffff', 0.7);
    // side locks framing cheeks
    for (var sd2 = -1; sd2 <= 1; sd2 += 2) {
      var lk = [
        [sd2 * 9.0, 2.8], [sd2 * 9.9, -2.0], [sd2 * 9.1, -7.4], [sd2 * 7.2, -11.2], [sd2 * 5.9, -8.2], [sd2 * 6.9, -3.4], [sd2 * 6.6, 2.6]
      ];
      faFill(lk, lin(0, 3, 0, -11, [[0, '#d5e1fb'], [0.6, '#a9bbee'], [1, '#7d91dd']]), 1);
      faLine([[sd2 * 8.5, -0.4], [sd2 * 8.1, -5.4], [sd2 * 6.9, -9.4]], 'rgba(255,255,255,0.42)', 0.6, 0.85);
    }
    // ahoge (bouncing curl)
    var ah = FA.ahoge;
    var aX = 0.6 + ah * 1.2, aY = 13.0;
    faFill([[aX - 0.9, aY], [aX + 0.6 + ah * 1.4, aY + 3.6], [aX + 2.8 + ah * 2.0, aY + 4.3], [aX + 1.8 + ah * 1.4, aY + 2.2], [aX + 0.9, aY - 0.4]], lin(0, aY + 4.5, 0, aY, [[0, '#eef4ff'], [1, '#aebfee']]), 1);
    // star hairpin
    faStar(-7.4, 6.8, 1.55, 0.15 * Math.sin(t * 0.8), '#fff3c4', 0.95);
    c.restore();
    if (K.backView > 0.5) {
      faFill([[-8.8, 8.8], [-9.8, 2.2], [-8.6, -4.8], [-4.8, -9.4], [0, -10.6], [4.8, -9.4], [8.6, -4.8], [9.8, 2.2], [8.8, 8.8], [4.4, 11.8], [0, 12.4], [-4.4, 11.8]], lin(0, 12.4, 0, -10.6, [[0, '#eef4ff'], [0.42, '#c2d2f6'], [0.78, '#95aae6'], [1, '#7a8fdc']]), 1);
      faLine([[-5.6, 8.8], [-1.6, 10.6], [2.4, 10.2], [6.0, 8.0]], 'rgba(255,255,255,0.72)', 0.9, 0.9);
      faLine([[0.2, 9.6], [0.6, 2.0], [-0.2, -6.0]], 'rgba(96,112,186,0.42)', 0.6, 0.85);
      faLine([[-4.6, 6.4], [-4.9, -0.6], [-3.6, -6.8]], 'rgba(96,112,186,0.32)', 0.55, 0.8);
      faLine([[4.4, 6.0], [4.7, -0.8], [3.4, -7.0]], 'rgba(96,112,186,0.32)', 0.55, 0.8);
    }
    c.restore();
  }
  function FA_swayL() { return clamp(-vx / 900, -0.35, 0.35) + Math.sin(time * 1.9) * 0.08; }
  function FA_swayR() { return clamp(-vx / 900, -0.35, 0.35) + Math.sin(time * 1.9 + 0.5) * 0.08; }

  function faDrawChoker(K) {
    // in local space (not head-local): choker on neck
    var y = 33.6;
    faRibbon([[-2.9, y - 0.3], [0, y - 0.9], [2.9, y - 0.3]], [1.5, 1.7, 1.5], lin(-3, 0, 3, 0, [[0, '#9fb6e6'], [0.5, '#dbe7ff'], [1, '#9fb6e6']]), 0.95);
    faStar(0, y - 2.2, 1.45, K.t * 0.5, '#fff3c4', 0.95);
    faEll(0, y - 2.2, 0.55, 0.55, 0, '#8fd0ff', 1);
  }

  function drawN2Fairy(ox, oy) {
    var K = FA.K || faPose();
    c.save();
    // squash & stretch (juice) around local origin
    var sq = K.squash;
    c.translate(baseX, baseY);
    c.rotate(roll);
    var spinSx = 1 - 0.34 * K.spin * (0.5 + 0.5 * Math.abs(Math.sin(yaw)));
    c.scale(scale * spinSx * (1 + (1 - sq) * 0.45), -scale * sq);

    // 1) back hair & tails & back chains
    faDrawBackHairMass(K);
    faDrawHairChains(K);
    faDrawSkirtTails(K);
    // 2) wings
    faDrawWings(K);
    // 3) skirt back + inner layer, legs, front skirt panels
    faDrawSkirtBack(K);
    faDrawLeg(K, K.legR);
    faDrawLeg(K, K.legL);
    faDrawSkirtFront(K);
    // 4) torso + bodice
    faDrawTorsoSkin(K);
    faDrawBodice(K);
    // 5) free arm (left), wand, wand hand
    faDrawFreeHand(K, K.armL);
    faDrawWand(K);
    faDrawWandHand(K, K.armR);
    // 6) side hair locks (front, in front of shoulders)
    faDrawSideChains(K);
    faDrawWandRibbons(K);
    // 7) choker, head (face/hair/ears/earrings)
    faDrawChoker(K);
    faDrawHead(K);
    c.restore();
  }

  function wingLocal(side, lower, u, v) { return { x: 0, y: 0, z: 0 }; }
  function pt3(lx, ly, lz, yv) { return { x: baseX, y: baseY, z: 0 }; }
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
    drawN2Fairy(ox, oy);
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
    var winOx = ox, winOy = oy;
    if (!previewMode) {
      // keep the whole drawn fairy on screen at edges: shift the overlay window inward when its paths spill out
      var bb = sink.bbox();
      if (bb) {
        var pad = 4, dx = 0, dy = 0;
        if (ox + bb[0] < pad) dx = pad - (ox + bb[0]);
        else if (ox + bb[2] > WW - pad) dx = (WW - pad) - (ox + bb[2]);
        if (oy + bb[1] < pad) dy = pad - (oy + bb[1]);
        else if (oy + bb[3] > WH - pad) dy = (WH - pad) - (oy + bb[3]);
        winOx = ox + Math.round(dx); winOy = oy + Math.round(dy);
      }
    }
    // 14-field header parity with builtin cat (nh flag empty, busy=0: fairy has no toys)
    return stateName + '|' + Math.round(x) + '|' + Math.round(y) + '|' + Math.round(scale * 1000) / 1000 + '|0|0|' + winOx + '|' + winOy + '|' + W + '|' + H + '|' + n + '|none,0,0,0,0,0,0||0';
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
      if ((stateName === 'sleep' || stateName === 'rest') && d >= 0.5) startWake();
      if (d >= 0.5) lastActivity = 0;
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

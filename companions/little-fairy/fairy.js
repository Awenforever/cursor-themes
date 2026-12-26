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
  // ---------------- N2 3D fairy rig (v6): true 3D mesh -> helper z-buffer rasterizer ----------------
  // Character local space: x right, y up, z forward (toward viewer). Feet at y=0, top ~1.56.
  // Everything is real 3D geometry (ellipsoids / tubes / lathe / wing ribbons / 3D face decals).
  var V6_UNIT = 72;              // pixels per world unit at scale 1 (multiplied by scale)
  var V6_MIDY = 0.80;            // world y mapped to baseY
  var V6_FOV = 0;

  // ---------- small vec / matrix helpers ----------
  function m3() { return [1, 0, 0, 0, 1, 0, 0, 0, 1]; }
  function m3mul(a, b) {
    return [a[0]*b[0]+a[1]*b[3]+a[2]*b[6], a[0]*b[1]+a[1]*b[4]+a[2]*b[7], a[0]*b[2]+a[1]*b[5]+a[2]*b[8],
            a[3]*b[0]+a[4]*b[3]+a[5]*b[6], a[3]*b[1]+a[4]*b[4]+a[5]*b[7], a[3]*b[2]+a[4]*b[5]+a[5]*b[8],
            a[6]*b[0]+a[7]*b[3]+a[8]*b[6], a[6]*b[1]+a[7]*b[4]+a[8]*b[7], a[6]*b[2]+a[7]*b[5]+a[8]*b[8]];
  }
  function m3rx(a) { var c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; }
  function m3ry(a) { var c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; }
  function m3rz(a) { var c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; }
  function m3v(m, v) { return [m[0]*v[0]+m[1]*v[1]+m[2]*v[2], m[3]*v[0]+m[4]*v[1]+m[5]*v[2], m[6]*v[0]+m[7]*v[1]+m[8]*v[2]]; }
  function vadd(a, b) { return [a[0]+b[0], a[1]+b[1], a[2]+b[2]]; }
  function vsub(a, b) { return [a[0]-b[0], a[1]-b[1], a[2]-b[2]]; }
  function vmul(a, s) { return [a[0]*s, a[1]*s, a[2]*s]; }
  function vdot(a, b) { return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]; }
  function vcross(a, b) { return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]; }
  function vlen(a) { return Math.sqrt(a[0]*a[0]+a[1]*a[1]+a[2]*a[2]); }
  function vnorm(a) { var l = vlen(a) || 1e-9; return [a[0]/l, a[1]/l, a[2]/l]; }
  function vlerp(a, b, t) { return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t]; }
  function clampf(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // rigid transform: rotation matrix R (3x3) + translation t
  function xfId() { return { r: m3(), t: [0, 0, 0] }; }
  function xfMul(a, b) { return { r: m3mul(a.r, b.r), t: vadd(m3v(a.r, b.t), a.t) }; }
  function xfTR(x, y, z) { return { r: m3(), t: [x, y, z] }; }
  function xfRot(r) { return { r: r, t: [0, 0, 0] }; }
  function xfP(m, p) { var q = m3v(m.r, p); return [q[0]+m.t[0], q[1]+m.t[1], q[2]+m.t[2]]; }
  function xfD(m, d) { return m3v(m.r, d); }

  // geometry staging buffer: 3 vertices * 11 floats [x,y,z,nx,ny,nz,r,g,b,a,spec]
  var GEO = new Float32Array(33 * 7000);
  var GN = 0;
  function vtx(p, n, c, a, spec) {
    if (GN + 11 > GEO.length) return;
    var o = GN;
    GEO[o] = p[0]; GEO[o+1] = p[1]; GEO[o+2] = p[2];
    GEO[o+3] = n[0]; GEO[o+4] = n[1]; GEO[o+5] = n[2];
    GEO[o+6] = c[0]; GEO[o+7] = c[1]; GEO[o+8] = c[2];
    GEO[o+9] = a; GEO[o+10] = spec || 0;
    GN += 11;
  }
  function tri(p0, p1, p2, n0, n1, n2, c0, c1, c2, a, spec) {
    vtx(p0, n0, c0, a, spec); vtx(p1, n1, c1, a, spec); vtx(p2, n2, c2, a, spec);
  }
  function triFlat(p0, p1, p2, c0, c1, c2, a, spec) {
    var n = vnorm(vcross(vsub(p1, p0), vsub(p2, p0)));
    tri(p0, p1, p2, n, n, n, c0, c1, c2, a, spec);
  }
  function colMix(a, b, t) { return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t]; }

  // ---------- camera ----------
  // per-frame camera state set before emitting
  var CAM = { sx: 0, sy: 0, unit: 1, cx: 0, cy: 0, R: m3(), light: null };
  function setCamera(cx, cy, unit, yaw, pitch, roll) {
    // camera = roll(Z screen) * pitch(X) * yaw(Y). Work in screen space: x right, y up, z toward viewer.
    CAM.cx = cx; CAM.cy = cy; CAM.unit = unit;
    CAM.R = m3mul(m3rz(roll), m3mul(m3rx(pitch), m3ry(yaw)));
    CAM.light = vnorm([-0.42, 0.72, 0.78]);
  }
  function shadeColor(c, nCam, spec, out) {
    // nCam: normal in camera space (x right, y up, z toward viewer)
    var nx = nCam[0], ny = nCam[1], nz = nCam[2];
    var nl = Math.sqrt(nx*nx+ny*ny+nz*nz) || 1e-9;
    nx /= nl; ny /= nl; nz /= nl;
    var l = CAM.light;
    var d = nx*l[0] + ny*l[1] + nz*l[2];
    var dif = d > 0 ? d : 0;
    // half lambert softening
    var lit = 0.44 + 0.56 * dif + 0.08 * (0.5 + 0.5 * ny);
    if (spec > 0) {
      var hx = l[0], hy = l[1], hz = l[2] + 1;
      var hl = Math.sqrt(hx*hx+hy*hy+hz*hz) || 1;
      var sp = (nx*hx + ny*hy + nz*hz) / hl;
      if (sp > 0) lit += spec * Math.pow(sp, 22) * 0.75;
    }
    out[0] = Math.min(255, c[0] * lit); out[1] = Math.min(255, c[1] * lit); out[2] = Math.min(255, c[2] * lit);
    return out;
  }

  // screen output buffers (opaque / alpha) - 21 floats per triangle
  var SCR_OP = new Float32Array(21 * 7000);
  var SCR_AL = new Float32Array(21 * 7000);
  var SN_OP = 0, SN_AL = 0;
  var ALPHA_ORDER = [];
  var tmpShade = [0, 0, 0];

  // ---- textured 3D geometry staging (opcode 21): per vertex [x,y,z,u,v,r,g,b,a,pad] ----
  var TEXGEO = new Float32Array(30 * 4000);
  var TN = 0;
  function tvert(p, uv, c, a) {
    if (TN + 10 > TEXGEO.length) return;
    var o = TN;
    TEXGEO[o] = p[0]; TEXGEO[o+1] = p[1]; TEXGEO[o+2] = p[2];
    TEXGEO[o+3] = uv[0]; TEXGEO[o+4] = uv[1];
    TEXGEO[o+5] = c[0]; TEXGEO[o+6] = c[1]; TEXGEO[o+7] = c[2]; TEXGEO[o+8] = a; TEXGEO[o+9] = 0;
    TN += 10;
  }
  function texTriRaw(p0, p1, p2, uv0, uv1, uv2, c0, c1, c2, a) {
    tvert(p0, uv0, c0, a); tvert(p1, uv1, c1, a); tvert(p2, uv2, c2, a);
  }
  function texLight(nWorld, spec) {
    var n = m3v(CAM.R, nWorld);
    var l = CAM.light;
    var d = n[0]*l[0] + n[1]*l[1] + n[2]*l[2];
    var dif = d > 0 ? d : 0;
    var lit = 0.58 + 0.52 * dif + 0.08 * (0.5 + 0.5 * n[1]);
    if (spec > 0) {
      var hx = l[0], hy = l[1], hz = l[2] + 1; var hl = Math.sqrt(hx*hx+hy*hy+hz*hz);
      var sp = (n[0]*hx + n[1]*hy + n[2]*hz) / hl;
      if (sp > 0) lit += spec * Math.pow(sp, 22) * 0.6;
    }
    return Math.min(255, 255 * lit);
  }
  function texTriLit(p0, p1, p2, n0, n1, n2, uv0, uv1, uv2, tint, alpha, spec) {
    var l0 = texLight(n0, spec) / 255, l1 = texLight(n1, spec) / 255, l2 = texLight(n2, spec) / 255;
    texTriRaw(p0, p1, p2, uv0, uv1, uv2,
      [Math.min(255, tint[0]*l0), Math.min(255, tint[1]*l0), Math.min(255, tint[2]*l0)],
      [Math.min(255, tint[0]*l1), Math.min(255, tint[1]*l1), Math.min(255, tint[2]*l1)],
      [Math.min(255, tint[0]*l2), Math.min(255, tint[1]*l2), Math.min(255, tint[2]*l2)], alpha);
  }
  var TEX_OP = new Float32Array(30 * 4000);
  var TEX_AL = new Float32Array(30 * 4000);
  var TN_OP = 0, TN_AL = 0;
  var TEX_ALPHA_ORDER = [];

  function emitGeometry() {
    // transform GEO vertices -> screen, light, split opaque/alpha
    SN_OP = 0; SN_AL = 0; ALPHA_ORDER.length = 0;
    var R = CAM.R, unit = CAM.unit, cx = CAM.cx, cy = CAM.cy;
    var r00 = R[0], r01 = R[1], r02 = R[2], r10 = R[3], r11 = R[4], r12 = R[5], r20 = R[6], r21 = R[7], r22 = R[8];
    var nt = (GN / 33) | 0;
    for (var t = 0; t < nt; t++) {
      var base = t * 33;
      var a = GEO[base + 9];
      var o = base;
      if (a >= 254) {
        var dst = SN_OP;
        if (dst + 21 > SCR_OP.length) continue;
        for (var k = 0; k < 3; k++) {
          var x = GEO[o], y = GEO[o+1], z = GEO[o+2];
          var nx = GEO[o+3], ny = GEO[o+4], nz = GEO[o+5];
          var wx = r00*x+r01*y+r02*z, wy = r10*x+r11*y+r12*z, wz = r20*x+r21*y+r22*z;
          var cnx = r00*nx+r01*ny+r02*nz, cny = r10*nx+r11*ny+r12*nz, cnz = r20*nx+r21*ny+r22*nz;
          shadeColor([GEO[o+6], GEO[o+7], GEO[o+8]], [cnx, cny, cnz], GEO[o+10], tmpShade);
          var sxp = cx + wx * unit, syp = cy - wy * unit;
          SCR_OP[dst] = sxp; SCR_OP[dst+1] = syp; SCR_OP[dst+2] = wz;
          SCR_OP[dst+3] = tmpShade[0]; SCR_OP[dst+4] = tmpShade[1]; SCR_OP[dst+5] = tmpShade[2]; SCR_OP[dst+6] = 255;
          dst += 7; o += 11;
        }
        SN_OP = dst;
      } else {
        if (SN_AL + 21 > SCR_AL.length) continue;
        var dstA = SN_AL;
        var zsum = 0;
        for (var k2 = 0; k2 < 3; k2++) {
          var x2 = GEO[o], y2 = GEO[o+1], z2 = GEO[o+2];
          var nx2 = GEO[o+3], ny2 = GEO[o+4], nz2 = GEO[o+5];
          var wx2 = r00*x2+r01*y2+r02*z2, wy2 = r10*x2+r11*y2+r12*z2, wz2 = r20*x2+r21*y2+r22*z2;
          var cnx2 = r00*nx2+r01*ny2+r02*nz2, cny2 = r10*nx2+r11*ny2+r12*nz2, cnz2 = r20*nx2+r21*ny2+r22*nz2;
          shadeColor([GEO[o+6], GEO[o+7], GEO[o+8]], [cnx2, cny2, cnz2], GEO[o+10], tmpShade);
          var sxp2 = cx + wx2 * unit, syp2 = cy - wy2 * unit;
          SCR_AL[dstA] = sxp2; SCR_AL[dstA+1] = syp2; SCR_AL[dstA+2] = wz2;
          SCR_AL[dstA+3] = tmpShade[0]; SCR_AL[dstA+4] = tmpShade[1]; SCR_AL[dstA+5] = tmpShade[2]; SCR_AL[dstA+6] = a;
          zsum += wz2;
          dstA += 7; o += 11;
        }
        ALPHA_ORDER.push([zsum, SN_AL]);
        SN_AL = dstA;
      }
    }
    // ---- textured geometry -> screen ----
    TN_OP = 0; TN_AL = 0; TEX_ALPHA_ORDER.length = 0;
    var tnt = (TN / 30) | 0;
    for (var tt = 0; tt < tnt; tt++) {
      var tb = tt * 30;
      var ta = TEXGEO[tb + 8];
      var isOp = ta >= 254;
      var tzsum = 0;
      var tarr = isOp ? TEX_OP : TEX_AL;
      var tbase = isOp ? TN_OP : TN_AL;
      if (tbase + 30 > tarr.length) continue;
      var dd = tbase, oo = tb;
      for (var kk = 0; kk < 3; kk++) {
        var xx = TEXGEO[oo], yy = TEXGEO[oo+1], zz = TEXGEO[oo+2];
        var wx = r00*xx+r01*yy+r02*zz, wy = r10*xx+r11*yy+r12*zz, wz = r20*xx+r21*yy+r22*zz;
        tarr[dd] = cx + wx * unit; tarr[dd+1] = cy - wy * unit; tarr[dd+2] = wz;
        tarr[dd+3] = TEXGEO[oo+3]; tarr[dd+4] = TEXGEO[oo+4];
        tarr[dd+5] = TEXGEO[oo+5]; tarr[dd+6] = TEXGEO[oo+6]; tarr[dd+7] = TEXGEO[oo+7]; tarr[dd+8] = TEXGEO[oo+8]; tarr[dd+9] = 0;
        tzsum += wz;
        dd += 10; oo += 10;
      }
      if (isOp) TN_OP = dd; else { TEX_ALPHA_ORDER.push([tzsum, TN_AL]); TN_AL = dd; }
    }
    // submit opaque (untextured first: clears + writes Z; textured opaque: writes Z)
    if (SN_OP > 0) sink.mesh(SCR_OP.subarray(0, SN_OP), 3);
    if (TN_OP > 0) sink.meshTex(TEX_OP.subarray(0, TN_OP), 2);
    // sort alpha triangles far -> near, submit one by one as a single stream? helper opcode accepts contiguous list:
    if (ALPHA_ORDER.length > 0) {
      ALPHA_ORDER.sort(function(p, q) { return p[0] - q[0]; });
      var buf = new Float32Array(ALPHA_ORDER.length * 21);
      var bo = 0;
      for (var i2 = 0; i2 < ALPHA_ORDER.length; i2++) {
        var off = ALPHA_ORDER[i2][1];
        for (var j = 0; j < 21; j++) buf[bo + j] = SCR_AL[off + j];
        bo += 21;
      }
      sink.mesh(buf, 0);
    }
    // submit alpha textured (sorted far -> near)
    if (TEX_ALPHA_ORDER.length > 0) {
      TEX_ALPHA_ORDER.sort(function(p, q) { return p[0] - q[0]; });
      var tbuf = new Float32Array(TEX_ALPHA_ORDER.length * 30);
      var tbo = 0;
      for (var ti = 0; ti < TEX_ALPHA_ORDER.length; ti++) {
        var toff = TEX_ALPHA_ORDER[ti][1];
        for (var tj = 0; tj < 30; tj++) tbuf[tbo + tj] = TEX_AL[toff + tj];
        tbo += 30;
      }
      sink.meshTex(tbuf, 0);
    }
  }

  // ---------- primitive emitters (all push local-space geometry into GEO) ----------
  // ellipsoid: center local, radii, smooth normals, color by local normalized y (-1..1)
  function emitEllipsoid(M, c, r, nu, nv, colTop, colBot, alpha, spec, skipFn) {
    var gridP = [], gridN = [], gridC = [];
    for (var iv = 0; iv <= nv; iv++) {
      var ph = -Math.PI / 2 + Math.PI * iv / nv; // -pi/2 bottom .. +pi/2 top
      var cy = Math.sin(ph), cr = Math.cos(ph);
      var rowP = [], rowN = [], rowC = [];
      for (var iu = 0; iu <= nu; iu++) {
        var th = Math.PI * 2 * iu / nu;
        var lp = [Math.cos(th) * cr, cy, Math.sin(th) * cr];
        var ln = vnorm([lp[0] / (r[0] * r[0]), lp[1] / (r[1] * r[1]), lp[2] / (r[2] * r[2])]);
        var lp2 = [c[0] + lp[0] * r[0], c[1] + lp[1] * r[1], c[2] + lp[2] * r[2]];
        rowP.push(M ? xfP(M, lp2) : lp2);
        rowN.push(M ? vnorm(xfD(M, ln)) : ln);
        var t = 0.5 + 0.5 * lp[1];
        rowC.push(colMix(colBot, colTop, t));
      }
      gridP.push(rowP); gridN.push(rowN); gridC.push(rowC);
    }
    for (var iv2 = 0; iv2 < nv; iv2++) for (var iu2 = 0; iu2 < nu; iu2++) {
      var p00 = gridP[iv2][iu2], p10 = gridP[iv2][iu2+1], p11 = gridP[iv2+1][iu2+1], p01 = gridP[iv2+1][iu2];
      var n00 = gridN[iv2][iu2], n10 = gridN[iv2][iu2+1], n11 = gridN[iv2+1][iu2+1], n01 = gridN[iv2+1][iu2];
      var c00 = gridC[iv2][iu2], c10 = gridC[iv2][iu2+1], c11 = gridC[iv2+1][iu2+1], c01 = gridC[iv2+1][iu2];
      if (skipFn) {
        var lm = [Math.cos(Math.PI * 2 * (iu2 + 0.5) / nu) * Math.cos(-Math.PI/2 + Math.PI * (iv2 + 0.5) / nv),
                  Math.sin(-Math.PI/2 + Math.PI * (iv2 + 0.5) / nv),
                  Math.sin(Math.PI * 2 * (iu2 + 0.5) / nu) * Math.cos(-Math.PI/2 + Math.PI * (iv2 + 0.5) / nv)];
        if (skipFn(lm[0], lm[1], lm[2])) continue;
      }
      tri(p00, p10, p11, n00, n10, n11, c00, c10, c11, alpha, spec);
      tri(p00, p11, p01, n00, n11, n01, c00, c11, c01, alpha, spec);
    }
  }

  // tube between two local points (or world points if M is null)
  function emitTube(M, p0, r0, p1, r1, seg, c0, c1, alpha, spec, caps) {
    var a = M ? xfP(M, p0) : p0, b = M ? xfP(M, p1) : p1;
    var axis = vsub(b, a); var len = vlen(axis); if (len < 1e-5) return;
    var d = vmul(axis, 1 / len);
    var up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    var e1 = vnorm(vcross(up, d)), e2 = vcross(d, e1);
    for (var i = 0; i < seg; i++) {
      var t0 = Math.PI * 2 * i / seg, t1 = Math.PI * 2 * (i + 1) / seg;
      var n0 = vadd(vmul(e1, Math.cos(t0)), vmul(e2, Math.sin(t0)));
      var n1 = vadd(vmul(e1, Math.cos(t1)), vmul(e2, Math.sin(t1)));
      var a0 = vadd(a, vmul(n0, r0)), a1 = vadd(a, vmul(n1, r0));
      var b0 = vadd(b, vmul(n0, r1)), b1 = vadd(b, vmul(n1, r1));
      var na0 = M ? vnorm(xfD(M, n0)) : n0, na1 = M ? vnorm(xfD(M, n1)) : n1;
      tri(a0, b0, b1, na0, na0, na1, c0, c1, c1, alpha, spec);
      tri(a0, b1, a1, na0, na1, na1, c0, c1, c1, alpha, spec);
    }
    if (caps) {
      for (var i2 = 0; i2 < seg; i2++) {
        var t2 = Math.PI * 2 * i2 / seg, t3 = Math.PI * 2 * (i2 + 1) / seg;
        var nn0 = vadd(vmul(e1, Math.cos(t2)), vmul(e2, Math.sin(t2)));
        var nn1 = vadd(vmul(e1, Math.cos(t3)), vmul(e2, Math.sin(t3)));
        var dn = M ? vnorm(xfD(M, vmul(d, -1))) : vmul(d, -1);
        var dp = M ? vnorm(xfD(M, d)) : d;
        var A0 = vadd(a, vmul(nn0, r0)), A1 = vadd(a, vmul(nn1, r0));
        var B0 = vadd(b, vmul(nn0, r1)), B1 = vadd(b, vmul(nn1, r1));
        tri(a, A0, A1, dn, dn, dn, c0, c0, c0, alpha, spec);
        tri(b, B1, B0, dp, dp, dp, c1, c1, c1, alpha, spec);
      }
    }
  }

  // flat ellipse/disc in world space: center p, normal n; rx/ry sizes; optional gradient color via color2 toward +v
  function emitDisc(p, n, rx, ry, seg, c0, c1, alpha, spec, offU, offV, rot) {
    n = vnorm(n);
    var up = Math.abs(n[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
    var u = vnorm(vcross(up, n)); var v = vcross(n, u);
    if (rot) { var ca = Math.cos(rot), sa = Math.sin(rot); var u2 = vadd(vmul(u, ca), vmul(v, sa)); v = vadd(vmul(u, -sa), vmul(v, ca)); u = u2; }
    var cp = vadd(p, vadd(vmul(u, offU || 0), vmul(v, offV || 0)));
    var ring = [];
    for (var i = 0; i < seg; i++) {
      var th = Math.PI * 2 * i / seg;
      ring.push(vadd(cp, vadd(vmul(u, Math.cos(th) * rx), vmul(v, Math.sin(th) * ry))));
    }
    for (var i2 = 0; i2 < seg; i2++) {
      var a = ring[i2], b = ring[(i2 + 1) % seg];
      tri(cp, a, b, n, n, n, c0, c0, c1, alpha, spec);
    }
  }

  // 4-point star in world space
  function emitStar4(p, n, r1, r2, c0, c1, alpha, spec) {
    n = vnorm(n);
    var up = Math.abs(n[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
    var u = vnorm(vcross(up, n)); var v = vcross(n, u);
    var pts = [];
    for (var i = 0; i < 8; i++) {
      var th = Math.PI / 4 * i + Math.PI / 2;
      var r = (i % 2 === 0) ? r1 : r2;
      pts.push(vadd(p, vadd(vmul(u, Math.cos(th) * r), vmul(v, Math.sin(th) * r))));
    }
    for (var i2 = 0; i2 < 8; i2++) tri(p, pts[i2], pts[(i2 + 1) % 8], n, n, n, c1, c0, c0, alpha, spec);
  }

  // flat ribbon strip (hair/ribbon) along local points; widths per point; normal computed; M transform; optional world offsets
  function emitStrip(M, pts, widths, cTop, cBot, alpha, spec, normalBias, thick) {
    var wp = [], wn = [];
    for (var i = 0; i < pts.length; i++) {
      var p = M ? xfP(M, pts[i]) : pts[i]; wp.push(p);
      wn.push(vnorm(vadd(M ? xfD(M, [0, 0, 1]) : [0, 0, 1], normalBias || [0, 0, 0])));
    }
    var side = vcross(vsub(wp[1], wp[0]), wn[0]);
    if (vlen(side) < 1e-6) side = [1, 0, 0];
    side = vnorm(side);
    for (var i2 = 0; i2 < pts.length - 1; i2++) {
      var t0 = i2 / (pts.length - 1), t1 = (i2 + 1) / (pts.length - 1);
      var tan = vnorm(vsub(wp[i2 + 1], wp[i2]));
      var nrm = vnorm(vcross(tan, side));
      if (vdot(nrm, wn[i2]) < 0) nrm = vmul(nrm, -1);
      var w0 = widths[i2], w1 = widths[i2 + 1];
      var a0 = vadd(wp[i2], vmul(side, w0)), a1 = vadd(wp[i2], vmul(side, -w0));
      var b0 = vadd(wp[i2 + 1], vmul(side, w1)), b1 = vadd(wp[i2 + 1], vmul(side, -w1));
      var c00 = colMix(cTop, cBot, t0), c01 = colMix(cTop, cBot, t1);
      tri(a0, b0, b1, nrm, nrm, nrm, c00, c01, c01, alpha, spec);
      tri(a0, b1, a1, nrm, nrm, nrm, c00, c01, c01, alpha, spec);
    }
  }

  // ---------- pose helpers ----------
  function poseState3D() {
    var s = stateName;
    var lift = 0.02, armRlift = 0.0, armLswing = 0.0, legKickL = 0, legKickR = 0, wingFlap = 0.06, wingFold = 0, headNod = 0, headTilt = 0, staffTilt = 0, staffWob = 0, skirtSway = 0.03;
    var t = time;
    wingFlap = 0.10 + 0.05 * Math.sin(t * 2.4);
    legKickL = 0.05 * Math.sin(t * 1.6); legKickR = -0.05 * Math.sin(t * 1.6 + 0.4);
    armLswing = 0.05 * Math.sin(t * 1.5);
    staffWob = 0.02 * Math.sin(t * 1.8);
    if (s === 'fly') {
      wingFlap = 0.28 + 0.20 * Math.sin(wingPhase);
      legKickL = 0.12 * Math.sin(t * 2.8); legKickR = -0.12 * Math.sin(t * 2.8 + 0.5);
      armLswing = 0.16 + 0.08 * Math.sin(t * 2.4);
      skirtSway = 0.05 + 0.03 * Math.sin(t * 2.6);
    } else if (s === 'cast') {
      armRlift = P.raiseWand;
      wingFlap = 0.18 + 0.10 * Math.sin(wingPhase + 0.4) + 0.06 * P.raiseWand;
      legKickL = 0.06 * Math.sin(t * 2.3); legKickR = -0.06 * Math.sin(t * 2.3 + 0.5);
      armLswing = 0.18 * P.raiseWand + 0.04 * Math.sin(t * 3.1);
      staffTilt = -0.24 * P.raiseWand + 0.02 * Math.sin(t * 4.5);
      headNod = -0.05 * P.raiseWand;
      skirtSway = 0.04;
    } else if (s === 'twinkle') {
      armRlift = 0.65 + 0.15 * Math.sin(t * 8.5);
      wingFlap = 0.34 + 0.2 * Math.sin(t * 8.5);
      armLswing = 0.30 + 0.15 * Math.sin(t * 7.5);
      staffTilt = -0.18 + 0.12 * Math.sin(t * 8.0);
      legKickL = 0.09 * Math.sin(t * 6.2); legKickR = -0.09 * Math.sin(t * 6.2); headNod = -0.03;
    } else if (s === 'twirl') {
      armRlift = 0.35 + 0.18 * Math.sin(t * 7.5);
      wingFlap = 0.30 + 0.18 * Math.sin(t * 9.0);
      armLswing = 0.28 * Math.sin(t * 7.5);
      staffTilt = -0.10 + 0.18 * Math.sin(t * 7.0);
      legKickL = 0.16 * Math.sin(t * 7.0); legKickR = -0.16 * Math.sin(t * 7.0 + 0.4);
      skirtSway = 0.08;
    } else if (s === 'grabbed') {
      armRlift = 0.15 + 0.12 * Math.sin(grabWobble + t * 6);
      wingFlap = 0.25 + 0.16 * Math.sin(t * 15 + grabWobble * 2);
      armLswing = 0.30 + 0.28 * Math.sin(t * 11 + grabWobble);
      legKickL = 0.22 + 0.28 * Math.sin(t * 12 + grabWobble); legKickR = -0.18 - 0.28 * Math.sin(t * 12 + grabWobble);
      staffTilt = -0.08 + 0.18 * Math.sin(grabWobble + t * 5);
      headNod = 0.05 * Math.sin(t * 9.5 + grabWobble);
    } else if (s === 'tossed') {
      armRlift = 0.22 + 0.15 * Math.sin(stateT * 7.5);
      wingFlap = 0.24 + 0.16 * Math.sin(stateT * 10);
      armLswing = 0.25 + 0.22 * Math.sin(stateT * 8.5);
      legKickL = 0.25 * Math.sin(stateT * 9); legKickR = -0.25 * Math.sin(stateT * 9 + 0.5);
      staffTilt = -0.08 + 0.20 * Math.sin(stateT * 7.5);
    } else if (s === 'dizzy') {
      armRlift = 0.12 + 0.12 * Math.sin(t * 8.0);
      wingFlap = 0.14 + 0.08 * Math.sin(t * 8.5);
      armLswing = 0.20 + 0.20 * Math.sin(t * 8.0);
      staffTilt = -0.05 + 0.15 * Math.sin(t * 8.0);
      legKickL = 0.08 * Math.sin(t * 7.0); legKickR = -0.08 * Math.sin(t * 7.0 + 0.5);
      headTilt = 0.10 * Math.sin(t * 7.5); headNod = 0.03 * Math.sin(t * 6.5);
    } else if (s === 'sleep' || s === 'rest') {
      wingFlap = 0.02 + 0.015 * Math.sin(t * 1.2); wingFold = 0.75;
      armRlift = -0.02; armLswing = -0.02 + 0.02 * Math.sin(t * 1.0);
      legKickL = 0.04; legKickR = 0.02;
      staffTilt = 0.06 + 0.02 * Math.sin(t * 1.2);
      headNod = 0.10 + 0.03 * Math.sin(t * 1.1); headTilt = 0.06;
      skirtSway = 0.02;
    } else if (s === 'wake') {
      wingFlap = 0.18 + 0.15 * P.stretch;
      armRlift = 0.15 * P.stretch; armLswing = 0.25 * P.stretch + 0.04 * Math.sin(t * 5);
      legKickL = 0.10 * P.stretch; legKickR = -0.08 * P.stretch;
      staffTilt = -0.06 * P.stretch; headNod = -0.08 * P.stretch; headTilt = -0.04 * P.stretch;
    }
    return { lift: lift, armRlift: armRlift, armLswing: armLswing, legKickL: legKickL, legKickR: legKickR,
             wingFlap: wingFlap, wingFold: wingFold, headNod: headNod, headTilt: headTilt, staffTilt: staffTilt, staffWob: staffWob, skirtSway: skirtSway };
  }

  // two-bone IK in 3D: shoulder S, target T, lengths l1, l2, bend hint direction
  function ik2(S, T, l1, l2, bendHint) {
    var d = vsub(T, S); var dist = vlen(d);
    var maxd = l1 + l2 - 0.001, mind = Math.abs(l1 - l2) + 0.002;
    if (dist < mind) dist = mind; if (dist > maxd) dist = maxd;
    var dir = vnorm(vsub(T, S));
    var a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
    var h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    var perp = vsub(bendHint, vmul(dir, vdot(bendHint, dir)));
    if (vlen(perp) < 1e-5) perp = [0, 0, 1];
    perp = vnorm(perp);
    var E = vadd(S, vadd(vmul(dir, a), vmul(perp, h)));
    var H = vadd(S, vmul(dir, dist));
    return { elbow: E, hand: H };
  }

  // staff handedness: +x = character's left = viewer right at yaw 0 (N2 f2 staff on viewer right)
  function computeFairyKeyPoints() {
    var ps = poseState3D();
    var shoulderR = [0.135, 1.06, 0.0], shoulderL = [-0.135, 1.06, 0.0];
    var restR = [0.225, 0.69, 0.075], restL = [-0.205, 0.67, 0.06];
    var targetR = vadd(restR, [
      0.02 + 0.02 * ps.armRlift,
      0.26 * ps.armRlift,
      0.03 + 0.03 * Math.sin(time * 2.2) * 0.3
    ]);
    var targetL = vadd(restL, [
      -0.06 * ps.armLswing,
      0.14 * ps.armLswing,
      0.04 * Math.sin(time * 2.3) * 0.4
    ]);
    var armR = ik2(shoulderR, targetR, 0.23, 0.21, [0.65, -0.25, -0.55]);
    var armL = ik2(shoulderL, targetL, 0.23, 0.21, [-0.65, -0.25, -0.55]);
    var handR = armR.hand, handL = armL.hand;
    var tilt = ps.staffTilt + ps.staffWob;
    var dStaff = vnorm([Math.sin(tilt), Math.cos(tilt), 0.06 * Math.sin(time * 1.3)]);
    var staffTop = vadd(handR, vmul(dStaff, 0.78));
    var staffBottom = vadd(handR, vmul(dStaff, -0.66));
    var staffTip = vadd(handR, vmul(dStaff, 0.86));
    var headCenter = [0, 1.30, 0];
    var wingTipR = [0.42, 1.10, -0.10], wingTipL = [-0.42, 1.10, -0.10];
    return { ps: ps, shoulderR: shoulderR, shoulderL: shoulderL, armR: armR, armL: armL, handR: handR, handL: handL,
             staffDir: dStaff, staffTop: staffTop, staffBottom: staffBottom, staffTip: staffTip,
             headCenter: headCenter, wingTipL: wingTipL, wingTipR: wingTipR };
  }

  function project3World(p) {
    // uses CAM and returns unshifted screen coords (baseX/baseY space)
    var q = m3v(CAM.R, p);
    return [CAM.cx + q[0] * CAM.unit, CAM.cy - q[1] * CAM.unit];
  }

  var v6LastYaw = 0, v6LastTime = -1;
  var v6Blink = 0;
  function computeRig() {
    // FX anchors (part2_state uses rig.head/wandStar/wingTip/anchors)
    var kp = computeFairyKeyPointsForRig();
    return {
      head: kp.head, wandStar: kp.wandStar, wingTip: kp.wingTip,
      anchors: {
        backHair: [{ x: baseX, y: baseY - 34 * scale, z: 0 }, { x: baseX, y: baseY - 34 * scale, z: 0 }, { x: baseX, y: baseY - 34 * scale, z: 0 }, { x: baseX, y: baseY - 34 * scale, z: 0 }],
        sideL: { x: baseX, y: baseY - 30 * scale }, sideR: { x: baseX, y: baseY - 30 * scale },
        trainL: { x: baseX, y: baseY, z: 0 }, trainR: { x: baseX, y: baseY, z: 0 },
        wand1: { x: baseX, y: baseY, z: 0 }, wand2: { x: baseX, y: baseY, z: 0 }
      }
    };
  }
  function computeFairyKeyPointsForRig() {
    // lightweight projection for anchors before draw (uses current yaw/roll/base)
    var unit = V6_UNIT * scale;
    var yaw0 = yaw, pitch0 = 0.10, roll0 = roll;
    var R = m3mul(m3rz(roll0), m3mul(m3rx(pitch0), m3ry(yaw0)));
    function proj(p) { var q = m3v(R, p); return { x: baseX + q[0] * unit, y: baseY - (q[1] - V6_MIDY) * unit }; }
    var kp = computeFairyKeyPoints();
    var dir = Math.sin(yaw) >= 0 ? 1 : -1;
    return {
      head: proj([0, 1.30, 0]),
      wandStar: proj(kp.staffTip),
      wingTip: proj([dir * 0.40, 1.10, -0.10])
    };
  }
  function updateChains(dtc, s1) { /* 3D rig: procedural secondary motion in pose */ }

  // ---------- main 3D scene ----------
  function buildFairyScene(ox, oy, kp) {
    GN = 0; TN = 0;
    var ps = kp.ps, t = time;
    var unit = V6_UNIT * scale;
    var cx = baseX - ox, cy = baseY - oy;
    var pitch = 0.12;
    // state-driven extra body roll (same spirit as old extraRot)
    var extraRoll = 0;
    if (stateName === 'cast') extraRoll = Math.sin(t * 4.5) * 0.035 * P.raiseWand;
    else if (stateName === 'twinkle') extraRoll = Math.sin(t * 8.5) * 0.06;
    else if (stateName === 'grabbed') extraRoll = Math.sin(grabWobble) * 0.06;
    else if (stateName === 'tossed') extraRoll = Math.sin(stateT * 6.2) * 0.16;
    else if (stateName === 'sleep' || stateName === 'rest') extraRoll = 0.10 + 0.02 * Math.sin(t * 1.2);
    else if (stateName === 'dizzy') extraRoll = Math.sin(t * 8.5) * 0.10;
    var rollNow = roll + extraRoll;
    setCamera(cx, cy, unit, yaw, pitch, rollNow);

    // colors
    var skinT = [255, 242, 232], skinB = [244, 216, 204];
    var hairT = [206, 218, 242], hairB = [122, 146, 216];
    var hairD = [86, 102, 182];
    var dressDark = [52, 70, 168], dressMid = [86, 108, 236], dressHem = [150, 142, 255];
    var silver = [205, 222, 246], gem = [86, 160, 245];
    var lash = [58, 48, 98];

    // blink / eyes closed
    var bt = (t + 1.4) % 3.9, bt2 = (t + 4.7) % 9.1;
    v6Blink = (bt < 0.11 || bt2 < 0.09) ? 1 : 0;
    if (stateName === 'sleep' || stateName === 'rest' || P.sleepy > 0.72) v6Blink = 1;
    var eyeOpen = 1 - v6Blink;

    // head transform: pivot at neck (0,1.13,0), local head yaw extra + nod/tilt
    var headYawOff = clampf(headYaw * 0.45, -0.35, 0.35);
    var Hrot = xfMul(xfRot(m3ry(headYawOff + 0.04 * Math.sin(t * 0.9))), xfMul(xfRot(m3rx(ps.headNod)), xfRot(m3rz(ps.headTilt + 0.025 * Math.sin(t * 1.1)))));
    var H = xfMul(xfTR(0, 1.13, 0), xfMul(Hrot, xfTR(0, -1.13, 0)));

    // gentle overall body sway
    var BODY = xfRot(m3rz(0.012 * Math.sin(t * 1.3)));

    // ===== legs =====
    function emitLeg(side, kick, hipX) {
      var hip = [side * 0.052, 0.735, 0];
      var aF = kick;                    // forward/back swing around X (positive => foot forward +z)
      var aS = side * 0.06 + side * 0.05 * Math.sin(t * 1.4 + side);
      var v0 = [0, -0.36, 0];
      // rotate around X then Z
      var r1 = m3v(m3rx(aF), v0); var r2 = m3v(m3rz(aS * 0.5), r1);
      var knee = vadd(hip, r2);
      var v1 = m3v(m3rx(aF * 0.75 + 0.12), [0, -0.30, 0]);
      var ankle = vadd(knee, m3v(m3rz(aS * 0.3), v1));
      var foot = vadd(ankle, [0, -0.035, 0.055]);
      var hipW = xfP(BODY, hip), kneeW = xfP(BODY, knee), ankleW = xfP(BODY, ankle), footW = xfP(BODY, foot);
      emitTube(null, hipW, 0.050, kneeW, 0.038, 7, skinB, skinT, 255, 0, false);
      emitEllipsoid(null, kneeW, [0.038, 0.038, 0.038], 6, 4, skinT, skinT, 255, 0);
      emitTube(null, kneeW, 0.037, ankleW, 0.024, 7, skinT, skinB, 255, 0, false);
      emitEllipsoid(null, footW, [0.030, 0.026, 0.062], 6, 4, skinT, skinB, 255, 0);
      // silver anklet
      emitTube(null, vadd(ankleW, [0, 0.02, 0]), 0.028, vadd(ankleW, [0, 0.032, 0]), 0.028, 6, silver, silver, 255, 0.5, false);
    }
    emitLeg(1, ps.legKickL, 0.055);
    emitLeg(-1, ps.legKickR, -0.055);

    // ===== skirt layers =====
    function emitSkirt(yTop, rTop, rHemMul, hemExtra, innerAlpha, colA, colB, colC, phaseOff, foldAmp, texU0, texV0, texV1) {
      var seg = 22, nt = 5;
      var Pg = [], Ng = [], Cg = [], Fg = [];
      var isTex = innerAlpha === 255;
      for (var j = 0; j <= nt; j++) {
        var tj = j / nt;
        var rowP = [], rowN = [], rowC = [];
        for (var i = 0; i <= seg; i++) {
          var th = Math.PI * 2 * i / seg;
          // theta=0 -> front (+z). hem higher in front, lower in back
          var cosT = Math.cos(th), sinT = Math.sin(th);
          var cfront = 0.5 + 0.5 * cosT;
          var petal = Math.abs(Math.sin(2.5 * th + 0.35));
          var hemY = 0.335 + 0.080 * cosT + 0.022 * Math.sin(3 * th + 0.5) - 0.038 * petal + hemExtra;
          var rHem = (0.215 + 0.055 * (1 - cfront)) * rHemMul * (1.0 + 0.055 * petal);
          var fold = 1 + (foldAmp || 0) * Math.sin(6 * th + t * 2.2 + phaseOff) * tj;
          var rr = lerp(rTop, rHem, Math.pow(tj, 0.85)) * fold;
          var yy = lerp(yTop, hemY, Math.pow(tj, 1.15));
          // sway with motion
          var sw = ps.skirtSway * tj * tj;
          var swx = sw * (Math.sin(t * 2.4 + phaseOff) * 0.6 + clamp(vx / 2600, -0.5, 0.5));
          var swz = sw * (Math.cos(t * 2.0 + phaseOff) * 0.4 + 0.25 * Math.sin(t * 2.8));
          // local point
          var pp = [Math.sin(th) * rr + swx, yy, cosT * rr + swz - 0.005];
          rowP.push(xfP(BODY, pp));
          var cc = tj < 0.5 ? colMix(colA, colB, tj * 2) : colMix(colB, colC, (tj - 0.5) * 2);
          var foldShade = 1 + 0.10 * Math.sin(6 * th + t * 2.2 + phaseOff);
          rowC.push([cc[0] * foldShade, cc[1] * foldShade, cc[2] * foldShade]);
        }
        Pg.push(rowP); Cg.push(rowC); Fg.push(rowC);
      }
      // normals via finite differences on grid
      for (var j2 = 0; j2 <= nt; j2++) {
        var rowN2 = [];
        for (var i2 = 0; i2 <= seg; i2++) {
          var a = Pg[j2][i2];
          var b = Pg[j2][Math.min(seg, i2 + 1)];
          var c = Pg[j2][Math.max(0, i2 - 1)];
          var d = Pg[Math.min(nt, j2 + 1)][i2];
          var e = Pg[Math.max(0, j2 - 1)][i2];
          var n = vnorm(vcross(vsub(b, c), vsub(d, e)));
          var rad = vsub(a, xfP(BODY, [0, a[1], 0]));
          if (vdot(n, rad) < 0) n = vmul(n, -1);
          rowN2.push(n);
        }
        Ng.push(rowN2);
      }
      for (var j3 = 0; j3 < nt; j3++) for (var i3 = 0; i3 < seg; i3++) {
        var p00 = Pg[j3][i3], p10 = Pg[j3][i3+1], p11 = Pg[j3+1][i3+1], p01 = Pg[j3+1][i3];
        var n00 = Ng[j3][i3], n10 = Ng[j3][i3+1], n11 = Ng[j3+1][i3+1], n01 = Ng[j3+1][i3];
        var c00 = Cg[j3][i3], c10 = Cg[j3][i3+1], c11 = Cg[j3+1][i3+1], c01 = Cg[j3+1][i3];
        if (isTex) {
          // starry fabric tile from atlas (x 0..256, y 512..768)
          var fu0 = (texU0 + (i3 / seg) * 300) / 1024, fu1 = (texU0 + ((i3 + 1) / seg) * 300) / 1024;
          var fv0 = (texV0 + (j3 / nt) * (texV1 - texV0)) / 1024, fv1 = (texV0 + ((j3 + 1) / nt) * (texV1 - texV0)) / 1024;
          var l00 = texLight(n00, 0.05), l10 = texLight(n10, 0.05), l11 = texLight(n11, 0.05), l01 = texLight(n01, 0.05);
          var foldS0 = 1 + 0.10 * Math.sin(6 * (Math.PI * 2 * i3 / seg) + t * 2.2 + phaseOff);
          var foldS1 = 1 + 0.10 * Math.sin(6 * (Math.PI * 2 * (i3 + 1) / seg) + t * 2.2 + phaseOff);
          var skT = colA || [255, 255, 255];
          var s00 = l00 * foldS0 / 255, s10 = l10 * foldS1 / 255, s11 = l11 * foldS1 / 255, s01 = l01 * foldS0 / 255;
          var g00 = [Math.min(255, skT[0]*s00), Math.min(255, skT[1]*s00), Math.min(255, skT[2]*s00)];
          var g10 = [Math.min(255, skT[0]*s10), Math.min(255, skT[1]*s10), Math.min(255, skT[2]*s10)];
          var g11 = [Math.min(255, skT[0]*s11), Math.min(255, skT[1]*s11), Math.min(255, skT[2]*s11)];
          var g01 = [Math.min(255, skT[0]*s01), Math.min(255, skT[1]*s01), Math.min(255, skT[2]*s01)];
          texTriRaw(p00, p10, p11, [fu0, fv0], [fu1, fv0], [fu1, fv1], g00, g10, g11, 255);
          texTriRaw(p00, p11, p01, [fu0, fv0], [fu1, fv1], [fu0, fv1], g00, g11, g01, 255);
        } else {
          var al = innerAlpha;
          tri(p00, p10, p11, n00, n10, n11, c00, c10, c11, al, 0.05);
          tri(p00, p11, p01, n00, n11, n01, c00, c11, c01, al, 0.05);
        }
      }
    }
    // opaque lavender underskirt (longer, visible below the outer starry skirt hem)
    emitSkirt(0.81, 0.083, 0.97, -0.085, 255, [255, 250, 255], [255, 250, 255], [255, 250, 255], 1.3, 0.035, 712, 640, 820);
    // outer starry gown skirt (gradient dress tile: navy waist -> lavender hem)
    emitSkirt(0.82, 0.086, 1.0, 0.0, 255, [255, 255, 255], [255, 255, 255], [255, 255, 255], 0.0, 0.055, 700, 500, 820);
    // silver trim along outer hem
    (function hemTrim() {
      var seg = 24, prev = null;
      for (var i = 0; i <= seg; i++) {
        var th = Math.PI * 2 * i / seg;
        var cosT = Math.cos(th), cfront = 0.5 + 0.5 * cosT;
        var petal = Math.abs(Math.sin(2.5 * th + 0.35));
        var hemY = 0.335 + 0.080 * cosT + 0.022 * Math.sin(3 * th + 0.5) - 0.038 * petal;
        var rHem = (0.215 + 0.055 * (1 - cfront)) * (1.0 + 0.055 * petal) * 1.012;
        var p = xfP(BODY, [Math.sin(th) * rHem, hemY, cosT * rHem - 0.005]);
        if (prev) emitTube(null, prev, 0.0042, p, 0.0042, 4, silver, [226, 240, 255], 255, 0.7, false);
        prev = p;
      }
    })();

    // ===== back hair + torso =====
    // long back hair volume
    emitEllipsoid(BODY, [0, 1.0, -0.095], [0.152, 0.35, 0.065], 10, 7, hairT, hairB, 255, 0.15);
    // back hair trailing tips (thick curls)
    emitTube(BODY, [-0.10, 0.86, -0.075], 0.055, [-0.16, 0.56, -0.09], 0.020, 7, hairB, hairD, 255, 0.1, true);
    emitTube(BODY, [0.10, 0.86, -0.075], 0.055, [0.16, 0.56, -0.09], 0.020, 7, hairB, hairD, 255, 0.1, true);
    // long flowing back/side hair ribbons (3D locks with highlight streaks)
    function emitHairLock(pts, widths, topC, botC) {
      var sw = 0.012 * Math.sin(t * 2.0);
      var wp = [];
      for (var i = 0; i < pts.length; i++) {
        var tt = i / (pts.length - 1);
        var w = sw * tt * tt;
        wp.push(xfP(BODY, [pts[i][0] + w, pts[i][1], pts[i][2] + 0.008 * Math.sin(t * 1.7 + i) * tt]));
      }
      var side = vcross(vsub(wp[1], wp[0]), [0, 0, 1]);
      if (vlen(side) < 1e-6) side = [1, 0, 0];
      side = vnorm(side);
      var u0 = 560 / 1024, u1 = 688 / 1024;
      var tint = [252, 252, 255];
      for (var k = 0; k < pts.length - 1; k++) {
        var t0 = k / (pts.length - 1), t1 = (k + 1) / (pts.length - 1);
        var v0 = (512 + t0 * 255) / 1024, v1 = (512 + t1 * 255) / 1024;
        var w0 = widths[k], w1 = widths[k + 1];
        var A0 = vadd(wp[k], vmul(side, w0)), B0 = vadd(wp[k], vmul(side, -w0));
        var A1 = vadd(wp[k+1], vmul(side, w1)), B1 = vadd(wp[k+1], vmul(side, -w1));
        texTriRaw(A0, A1, B1, [u0, v0], [u0, v1], [u1, v1], tint, tint, tint, 255);
        texTriRaw(A0, B1, B0, [u0, v0], [u1, v1], [u1, v0], tint, tint, tint, 255);
      }
    }
    for (var hs = -1; hs <= 1; hs += 2) {
      var w1 = 0.010 * Math.sin(t * 1.9 + hs * 0.4), w2 = 0.016 * Math.sin(t * 2.1 + 0.6 + hs * 0.3), w3 = 0.020 * Math.sin(t * 2.3 + 1.1 + hs * 0.5);
      emitHairLock([[hs * 0.112, 1.365, -0.035], [hs * 0.160, 1.14, -0.050], [hs * 0.184 + hs * w1, 0.90, -0.056], [hs * 0.172 + hs * w2, 0.66, -0.064], [hs * 0.190 + hs * w3, 0.44, -0.092]], [0.024, 0.040, 0.040, 0.030, 0.010], [186, 202, 238], [88, 106, 196]);
      emitHairLock([[hs * 0.126, 1.30, -0.012], [hs * 0.150, 1.08, -0.024], [hs * 0.162 + hs * w1 * 0.8, 0.86, -0.030], [hs * 0.148 + hs * w2 * 0.9, 0.66, -0.040], [hs * 0.130 + hs * w3 * 0.8, 0.52, -0.060]], [0.020, 0.030, 0.027, 0.020, 0.006], [198, 212, 242], [98, 118, 204]);
      emitHairLock([[hs * 0.138, 1.20, 0.022], [hs * 0.170, 1.00, 0.030], [hs * 0.186 + hs * w1, 0.82, 0.018], [hs * 0.200 + hs * w2, 0.66, -0.008]], [0.014, 0.020, 0.016, 0.005], [184, 200, 238], [94, 112, 200]);
      emitHairLock([[hs * 0.096, 1.35, -0.055], [hs * 0.128, 1.10, -0.080], [hs * 0.140, 0.86, -0.090], [hs * 0.144 + hs * w3, 0.62, -0.100]], [0.028, 0.042, 0.036, 0.010], [164, 182, 228], [74, 90, 178]);
    }
    // torso skin upper chest / shoulders
    emitEllipsoid(BODY, [0, 1.035, 0], [0.112, 0.070, 0.062], 10, 6, skinT, skinB, 255, 0.05);
    // neck + choker
    emitTube(BODY, [0, 1.09, 0], 0.031, [0, 1.185, 0], 0.029, 8, skinB, skinT, 255, 0.05, false);
    emitTube(BODY, [0, 1.135, 0], 0.034, [0, 1.148, 0], 0.034, 10, [154, 180, 236], [200, 220, 252], 255, 0.45, false);
    emitStar4(xfP(BODY, [0, 1.132, 0.036]), xfD(BODY, [0, 0.1, 1]), 0.020, 0.007, silver, gem, 255, 0.4);
    // long front side hair strands (3-segment curved locks)
    for (var fs = -1; fs <= 1; fs += 2) {
      var swf = 0.018 * Math.sin(t * 2.1 + fs);
      emitTube(BODY, [fs * 0.140, 1.22, 0.024], 0.016, [fs * 0.172, 1.04, 0.028], 0.013, 6, [194, 208, 240], hairB, 255, 0.12, true);
      emitTube(BODY, [fs * 0.172, 1.04, 0.028], 0.013, [fs * 0.188 + swf * 0.5, 0.86, 0.016], 0.009, 6, hairB, hairB, 255, 0.12, true);
      emitTube(BODY, [fs * 0.188 + swf * 0.5, 0.86, 0.016], 0.009, [fs * 0.180 + swf, 0.73, 0.004], 0.003, 6, hairB, hairD, 255, 0.12, true);
      emitTube(BODY, [fs * 0.128, 1.15, 0.052], 0.013, [fs * 0.152 + swf * 0.4, 0.96, 0.056], 0.010, 5, hairT, hairB, 255, 0.12, true);
      emitTube(BODY, [fs * 0.152 + swf * 0.4, 0.96, 0.056], 0.010, [fs * 0.160 + swf, 0.83, 0.044], 0.0035, 5, hairB, hairD, 255, 0.12, true);
    }
    // bodice lathe: build as stacked rings
    var prof = [[0.80, 0.078], [0.86, 0.080], [0.92, 0.100], [0.975, 0.120], [1.02, 0.115], [1.052, 0.100], [1.064, 0.088]];
    (function emitBodice() {
      var seg = 18, rings = prof.length;
      var GP = [], GC = [];
      for (var j = 0; j < rings; j++) {
        var rowP = [], rowC = [];
        var yv = prof[j][0], rv = prof[j][1];
        var tcol = j / (rings - 1);
        var cc = tcol < 0.55 ? colMix(dressDark, dressMid, tcol / 0.55) : colMix(dressMid, [96, 110, 214], (tcol - 0.55) / 0.45);
        for (var i = 0; i < seg; i++) {
          var th = Math.PI * 2 * i / seg;
          // subtle bust shaping on front (cos th > 0)
          var front = Math.max(0, Math.cos(th));
          var rr = rv * (1 + 0.05 * front * Math.sin(tcol * Math.PI));
          rowP.push(xfP(BODY, [Math.sin(th) * rr, yv, Math.cos(th) * rr]));
          rowC.push(cc);
        }
        GP.push(rowP); GC.push(rowC);
      }
      function nAt(j, i) {
        var p00 = GP[j][(i + seg - 1) % seg], p10 = GP[j][(i + 1) % seg];
        var a = GP[Math.min(rings - 1, j + 1)][i], b = GP[Math.max(0, j - 1)][i];
        var n = vnorm(vcross(vsub(p10, p00), vsub(a, b)));
        var radial = vsub(GP[j][i], xfP(BODY, [0, prof[j][0], 0]));
        if (vdot(n, radial) < 0) n = vmul(n, -1);
        return n;
      }
      for (var j2 = 0; j2 < rings - 1; j2++) for (var i2 = 0; i2 < seg; i2++) {
        var i3 = (i2 + 1) % seg;
        // starry bodice with tile texture (darker royal tint)
        var bu0 = (700 + (i2 / seg) * 300) / 1024, bu1 = (700 + (i3 / seg) * 300) / 1024;
        var bv0 = (500 + (1 - j2 / (rings - 1)) * 78) / 1024, bv1 = (500 + (1 - (j2 + 1) / (rings - 1)) * 78) / 1024;
        var bn00 = nAt(j2, i2), bn01 = nAt(j2, i3), bn10 = nAt(j2+1, i3), bn11 = nAt(j2+1, i2);
        var btint = [255, 255, 255];
        texTriLit(GP[j2][i2], GP[j2][i3], GP[j2+1][i3], bn00, bn01, bn10, [bu0, bv0], [bu1, bv0], [bu1, bv1], btint, 255, 0.30);
        texTriLit(GP[j2][i2], GP[j2+1][i3], GP[j2+1][i2], bn00, bn10, bn11, [bu0, bv0], [bu1, bv1], [bu0, bv1], btint, 255, 0.30);
      }
      // silver trim top edge
      for (var i4 = 0; i4 < seg; i4++) {
        var i5 = (i4 + 1) % seg;
        var yTop = 1.066, rT = 0.089;
        var a = xfP(BODY, [Math.sin(Math.PI*2*i4/seg)*rT, yTop, Math.cos(Math.PI*2*i4/seg)*rT]);
        var b = xfP(BODY, [Math.sin(Math.PI*2*i5/seg)*rT, yTop, Math.cos(Math.PI*2*i5/seg)*rT]);
        var a2 = xfP(BODY, [Math.sin(Math.PI*2*i4/seg)*(rT+0.004), yTop-0.016, Math.cos(Math.PI*2*i4/seg)*(rT+0.004)]);
        var b2 = xfP(BODY, [Math.sin(Math.PI*2*i5/seg)*(rT+0.004), yTop-0.016, Math.cos(Math.PI*2*i5/seg)*(rT+0.004)]);
        emitTube(null, xfP(BODY, [Math.sin(Math.PI*2*i4/seg)*rT, yTop, Math.cos(Math.PI*2*i4/seg)*rT]), 0.006, xfP(BODY, [Math.sin(Math.PI*2*i5/seg)*rT, yTop, Math.cos(Math.PI*2*i5/seg)*rT]), 0.006, 4, silver, silver, 255, 0.5, false);
      }
      // waist belt silver
      for (var i6 = 0; i6 < seg; i6 += 1) {
        var t6 = Math.PI * 2 * i6 / seg, t7 = Math.PI * 2 * (i6 + 1) / seg;
        var rB = 0.084;
        if (i6 % 2 === 0) emitTube(null, xfP(BODY, [Math.sin(t6)*rB, 0.815, Math.cos(t6)*rB]), 0.007, xfP(BODY, [Math.sin(t7)*rB, 0.815, Math.cos(t7)*rB]), 0.007, 4, silver, silver, 255, 0.5, false);
      }
    })();
    // chest star brooch
    emitStar4(xfP(BODY, [0, 0.985, 0.123]), xfD(BODY, [0, 0.1, 1]), 0.032, 0.011, silver, gem, 255, 0.35);
    (function bodiceTrim() {
      var sw = 0.0042;
      var vl = [-0.066, 1.062, 0.062], vb = [0, 0.996, 0.129], vr = [0.066, 1.062, 0.062];
      emitTube(null, xfP(BODY, vl), sw, xfP(BODY, vb), sw, 5, silver, [236, 244, 255], 255, 0.65, false);
      emitTube(null, xfP(BODY, vb), sw, xfP(BODY, vr), sw, 5, silver, [236, 244, 255], 255, 0.65, false);
      emitTube(null, xfP(BODY, [0, 0.972, 0.128]), sw * 0.8, xfP(BODY, [0, 0.828, 0.090]), sw * 0.8, 5, silver, silver, 255, 0.5, false);
      var wl = [-0.060, 0.952, 0.103], wr = [0.060, 0.952, 0.103], wm = [0, 0.900, 0.113];
      emitTube(null, xfP(BODY, wl), sw * 0.75, xfP(BODY, wm), sw * 0.75, 5, silver, silver, 255, 0.5, false);
      emitTube(null, xfP(BODY, wm), sw * 0.75, xfP(BODY, wr), sw * 0.75, 5, silver, silver, 255, 0.5, false);
    })();

    // back dress tails (two long deep-violet panels behind legs)
    function emitTail(side) {
      var pts = [
        [side * 0.060, 0.80, -0.085],
        [side * 0.095, 0.62, -0.115 + 0.02 * Math.sin(t * 2.0 + side)],
        [side * 0.140, 0.40, -0.15 + 0.03 * Math.sin(t * 2.2 + 1 + side)],
        [side * 0.165, 0.14, -0.17 + 0.035 * Math.sin(t * 2.4 + 2 + side)]
      ];
      var widths = [0.070, 0.095, 0.110, 0.060];
      emitStrip(BODY, pts, widths, [56, 66, 170], [128, 110, 232], 255, 0.05, [side * 0.35, 0, 0.2], 0);
    }
    emitTail(1); emitTail(-1);

    // ===== wings (alpha pass, behind body) =====
    function emitWing(side, upper, flap, fold, len, wid, cA, cB, cC, alphaBase) {
      var root = xfP(BODY, [side * 0.048, 1.085, -0.115]);
      var elev0 = upper ? 0.62 : -0.34;
      var elev = elev0 - fold * (upper ? 0.72 : 0.55) + 0.10 * Math.sin(flap * 0.5);
      var yawW = side * (0.22 + 0.55 * Math.sin(flap) + fold * 1.45);
      var uDir = vnorm([side * Math.cos(elev), Math.sin(elev), 0]);
      var R1 = m3ry(yawW);
      uDir = m3v(R1, uDir);
      var upRef = [0, 1, 0];
      var vDir = vnorm(vsub(upRef, vmul(uDir, vdot(upRef, uDir))));
      if (vlen(vsub(upRef, vmul(uDir, vdot(upRef, uDir)))) < 1e-4) vDir = [0, 0, 1];
      var stations = 7;
      var A = [], Bp = [];
      for (var i = 0; i <= stations; i++) {
        var tt = i / stations;
        var cl = vadd(root, vadd(vmul(uDir, len * tt), vmul(vDir, len * 0.12 * tt * tt)));
        var sw = wid * Math.pow(Math.sin(Math.PI * Math.pow(tt, 0.72)), 0.72);
        if (i === 0) sw = wid * 0.14;
        if (i === stations) sw = 0.004;
        var zc = -0.055 * Math.sin(Math.PI * tt) * (upper ? 1 : 0.7);
        var a = vadd(cl, vmul(vDir, sw)); a = [a[0], a[1], a[2] + zc];
        var b = vadd(cl, vmul(vDir, -sw)); b = [b[0], b[1], b[2] + zc];
        A.push(a); Bp.push(b);
      }
      // wing texture region in atlas: x 280..840, y 0..480 (px of 1024). Map our strip along the wing diagonal.
      function wuv(tt, row) {
        var px = 70 + (510 - 70) * tt; var py = 420 + (60 - 420) * tt;
        var off = row * 82 * (0.40 + 0.60 * Math.sin(Math.PI * tt));
        var nx = 0.606, ny = 0.795;
        return [(280 + px + nx * off) / 1024, (py + ny * off) / 1024];
      }
      var tintW = upper ? [250, 250, 255] : [240, 244, 255];
      for (var i2 = 0; i2 < stations; i2++) {
        var t0 = i2 / stations, t1 = (i2 + 1) / stations;
        var al = alphaBase;
        texTriRaw(A[i2], A[i2+1], Bp[i2+1], wuv(t0, 1), wuv(t1, 1), wuv(t1, -1), tintW, tintW, tintW, al);
        texTriRaw(A[i2], Bp[i2+1], Bp[i2], wuv(t0, 1), wuv(t1, -1), wuv(t0, -1), tintW, tintW, tintW, al);
      }
    }
    var wf = ps.wingFlap;
    emitWing(1, true, wf, ps.wingFold, 0.52, 0.120, [255, 255, 255], [178, 238, 255], [205, 190, 255], 205);
    emitWing(-1, true, wf, ps.wingFold, 0.52, 0.120, [255, 255, 255], [178, 238, 255], [205, 190, 255], 205);
    emitWing(1, false, wf + 0.4, ps.wingFold, 0.34, 0.085, [255, 255, 255], [188, 242, 255], [212, 196, 255], 190);
    emitWing(-1, false, wf + 0.4, ps.wingFold, 0.34, 0.085, [255, 255, 255], [188, 242, 255], [212, 196, 255], 190);

    // ===== arms =====
    function emitArm(side, shoulder, elbow, hand, ink) {
      emitTube(null, shoulder, 0.032, elbow, 0.026, 7, skinB, skinT, 255, 0.03, false);
      emitEllipsoid(null, elbow, [0.026, 0.026, 0.026], 6, 4, skinT, skinT, 255, 0.03);
      emitTube(null, elbow, 0.026, hand, 0.021, 7, skinT, skinB, 255, 0.03, false);
      emitEllipsoid(null, hand, [0.027, 0.028, 0.027], 6, 4, skinT, skinB, 255, 0.03);
      // off-shoulder sheer lilac ribbon band near shoulder (N2: translucent drape, silver edge)
      var md = vadd(shoulder, vmul(vsub(elbow, shoulder), 0.20));
      var md2 = vadd(shoulder, vmul(vsub(elbow, shoulder), 0.54));
      emitTube(null, md, 0.047, md2, 0.040, 8, [234, 228, 255], [170, 162, 242], 255, 0.22, false);
      emitTube(null, vadd(shoulder, vmul(vsub(elbow, shoulder), 0.17)), 0.050, vadd(shoulder, vmul(vsub(elbow, shoulder), 0.21)), 0.050, 8, silver, silver, 255, 0.45, false);
      emitTube(null, vadd(shoulder, vmul(vsub(elbow, shoulder), 0.52)), 0.043, vadd(shoulder, vmul(vsub(elbow, shoulder), 0.56)), 0.043, 8, [212, 204, 250], [232, 228, 255], 255, 0.35, false);
      // wrist bracelet
      var wd = vsub(hand, elbow);
      emitTube(null, vadd(hand, vmul(wd, -0.26)), 0.024, vadd(hand, vmul(wd, -0.18)), 0.024, 6, silver, silver, 255, 0.5, false);
    }
    emitArm(-1, kp.shoulderL, kp.armL.elbow, kp.armL.hand, 0);

    // ===== staff (held in right hand, raised by arm IK) =====
    (function emitStaff() {
      var hand = kp.handR, d = kp.staffDir;
      var up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      var e1 = vnorm(vcross(up, d)), e2 = vcross(d, e1);
      var bottom = kp.staffBottom, top = kp.staffTop;
      var metal = [214, 230, 252], metalD = [120, 142, 196], moon = [222, 240, 255];
      // shaft
      emitTube(null, bottom, 0.010, top, 0.010, 7, metalD, metal, 255, 0.8, true);
      // shaft bands
      for (var k = 1; k <= 4; k++) {
        var c = vadd(bottom, vmul(d, 0.28 * k));
        emitTube(null, vadd(c, vmul(d, -0.012)), 0.016, vadd(c, vmul(d, 0.012)), 0.016, 7, silver, silver, 255, 0.6, false);
      }
      // bottom diamond tip
      var tipBase = vadd(bottom, vmul(d, 0.02));
      emitEllipsoid(null, bottom, [0.018, 0.032, 0.018], 6, 4, metal, metalD, 255, 0.8);
      // crescent moon at top (band along arc 160°..380°, horns up)
      var moonN = vnorm([0, 0, 1]);
      var mu = [1, 0, 0], mv = [0, 1, 0];
      var cM = vadd(top, vmul(d, 0.075));
      var segM = 16, ro = 0.082, thick = 0.024;
      var prevO = null, prevI = null;
      for (var i = 0; i <= segM; i++) {
        var tt = i / segM;
        var th = (160 + 220 * tt) * Math.PI / 180;
        var hh = thick * Math.pow(Math.sin(Math.PI * tt), 0.55);
        var rOut = ro + hh, rIn = ro - hh;
        var po = vadd(cM, vadd(vmul(mu, Math.cos(th) * rOut), vmul(mv, Math.sin(th) * rOut)));
        var pi = vadd(cM, vadd(vmul(mu, Math.cos(th) * rIn), vmul(mv, Math.sin(th) * rIn)));
        if (prevO) {
          tri(prevO, po, pi, moonN, moonN, moonN, moon, moon, moon, 255, 0.7);
          tri(prevO, pi, prevI, moonN, moonN, moonN, moon, moon, moon, 255, 0.7);
        }
        prevO = po; prevI = pi;
      }
      // 4-point star in crescent center
      emitStar4(cM, moonN, 0.058, 0.020, [255, 248, 216], [255, 230, 172], 255, 0.6);
      emitDisc(vadd(cM, [0, 0, 0.006]), moonN, 0.014, 0.014, 8, [130, 200, 255], [210, 240, 255], 255, 0.5);
      // bow ornament under crescent (two lilac loops + knot)
      var bowC = vadd(cM, vmul(d, -0.115));
      var bU = [1, 0, 0], bV = [-d[1], d[0], 0];
      emitDisc(vadd(bowC, vadd(vmul(bU, -0.040), vmul(bV, -0.012))), moonN, 0.036, 0.020, 10, [196, 164, 250], [150, 126, 232], 255, 0.2, 0, 0, 0.5);
      emitDisc(vadd(bowC, vadd(vmul(bU, 0.040), vmul(bV, -0.012))), moonN, 0.036, 0.020, 10, [196, 164, 250], [150, 126, 232], 255, 0.2, 0, 0, -0.5);
      emitDisc(vadd(bowC, [0, 0, 0.012]), moonN, 0.014, 0.016, 8, [120, 196, 255], [220, 240, 255], 255, 0.5);
      // crystal diamond tip at bottom
      emitEllipsoid(null, bottom, [0.024, 0.044, 0.024], 6, 5, [236, 246, 255], [148, 176, 236], 255, 0.8);
      // hanging staff ribbons (translucent lilac) from below star
      for (var rbi = 0; rbi < 2; rbi++) {
        var sideR = rbi === 0 ? -1 : 1;
        var baseP = vadd(cM, vadd(vmul(mu, sideR * 0.035), vmul(mv, -0.075)));
        var pts = [
          baseP,
          vadd(baseP, [sideR * 0.02, -0.10, 0.015 + 0.02 * Math.sin(t * 2.2 + rbi)]),
          vadd(baseP, [sideR * 0.035, -0.21, 0.02 + 0.035 * Math.sin(t * 2.5 + 1 + rbi)]),
          vadd(baseP, [sideR * 0.025, -0.31, 0.01 + 0.04 * Math.sin(t * 2.8 + 2 + rbi)])
        ];
        emitStrip(null, pts, [0.020, 0.024, 0.018, 0.006], [168, 120, 225], [120, 140, 235], 205, 0.1, [0, 0, 0.6], 0);
      }
    })();
    emitArm(1, kp.shoulderR, kp.armR.elbow, kp.armR.hand, 1);

    // ===== head (all in head transform H) =====
    // hair cap (skip face window so face is visible)
    emitEllipsoid(H, [0, 1.308, -0.014], [0.140, 0.147, 0.131], 16, 10, hairT, hairB, 255, 0.16, function(nx, ny, nz) {
      // open face window: front, below hairline, inside side width
      if (nz > 0.05 && ny < 0.52 && Math.abs(nx) < 0.74) return true;
      return false;
    });
    // head skin
    emitEllipsoid(H, [0, 1.302, 0], [0.124, 0.128, 0.116], 16, 11, skinT, skinB, 255, 0.05);
    // ---- N2 face/bangs texture shell (3D curved patch on the front of the head) ----
    function emitFaceShell(uvRect, radiiAdd, alphaV) {
      var center = [0, 1.300, -0.004];
      var rx = 0.143 + radiiAdd, ry = 0.156 + radiiAdd, rz = 0.134 + radiiAdd;
      var nu = 12, nv = 11;
      var thetaMax = 1.02, phiTop = 1.22, phiBot = -0.95;
      var GP = [], GU = [], GL = [];
      for (var iv = 0; iv <= nv; iv++) {
        var phi = lerp(phiTop, phiBot, iv / nv);
        var rowP = [], rowU = [], rowL = [];
        for (var iu = 0; iu <= nu; iu++) {
          var theta = lerp(-thetaMax, thetaMax, iu / nu);
          var lp = [Math.sin(theta) * Math.cos(phi), Math.sin(phi), Math.cos(theta) * Math.cos(phi)];
          // tuck the patch rim under the hair cap so side/back views never show a mask edge
          var sm01 = function(x) { x = x < 0 ? 0 : (x > 1 ? 1 : x); return x * x * (3 - 2 * x); };
          var kT = 1 - 0.09 * sm01((Math.abs(theta) / thetaMax - 0.50) / 0.50);
          var kP = phi > 0 ? (1 - 0.03 * sm01((phi - 0.95) / (phiTop - 0.95))) : (1 - 0.06 * sm01((-phi - 0.70) / (-phiBot - 0.70)));
          var kk = kT * kP;
          var loc = [center[0] + lp[0] * rx * kk, center[1] + lp[1] * ry * kk, center[2] + lp[2] * rz * kk];
          var ln = vnorm([lp[0] / rx, lp[1] / ry, lp[2] / rz]);
          var wp = xfP(H, loc), wn = vnorm(xfD(H, ln));
          rowP.push(wp);
          rowU.push([(uvRect[0] + (iu / nu) * uvRect[2]) / 1024, (uvRect[1] + (iv / nv) * uvRect[3]) / 1024]);
          rowL.push(wn);
        }
        GP.push(rowP); GU.push(rowU); GL.push(rowL);
      }
      for (var iv2 = 0; iv2 < nv; iv2++) for (var iu2 = 0; iu2 < nu; iu2++) {
        var p00 = GP[iv2][iu2], p10 = GP[iv2][iu2+1], p11 = GP[iv2+1][iu2+1], p01 = GP[iv2+1][iu2];
        var n00 = GL[iv2][iu2], n10 = GL[iv2][iu2+1], n11 = GL[iv2+1][iu2+1], n01 = GL[iv2+1][iu2];
        var u00 = GU[iv2][iu2], u10 = GU[iv2][iu2+1], u11 = GU[iv2+1][iu2+1], u01 = GU[iv2+1][iu2];
        // soft directional lighting but keep N2 art bright: 0.88..1.05
        var c = [246, 246, 250];
        texTriRaw(p00, p10, p11, u00, u10, u11, c, c, c, alphaV);
        texTriRaw(p00, p11, p01, u00, u11, u01, c, c, c, alphaV);
      }
    }
    emitFaceShell([0, 0, 276, 304], 0.0, 250);
    if (eyeOpen <= 0.25 || v6Blink || P.sleepy > 0.72) emitFaceShell([280, 512, 276, 304], 0.0020, 252);
    // elf ears
    function emitEar(side) {
      var bx = side * 0.126, by = 1.305, bz = 0.0;
      var tip = [side * 0.190, 1.350, -0.015];
      var top = [side * 0.140, 1.339, 0.010];
      var bot = [side * 0.136, 1.282, 0.010];
      var pB = xfP(H, [bx, by, bz]), pT = xfP(H, tip), pU = xfP(H, top), pD = xfP(H, bot);
      triFlat(pB, pU, pT, skinT, skinT, skinT, 255, 0.04);
      triFlat(pB, pT, pD, skinT, skinT, skinB, 255, 0.04);
      // inner ear pink
      var ip = xfP(H, [bx + side * 0.006, by, bz + 0.006]);
      var it = xfP(H, [side * 0.172, 1.342, 0.0]);
      var iu = xfP(H, [side * 0.143, 1.328, 0.014]);
      var id = xfP(H, [side * 0.139, 1.293, 0.014]);
      triFlat(ip, iu, it, [245, 190, 195], [245, 190, 195], [245, 190, 195], 255, 0.02);
      triFlat(ip, it, id, [245, 190, 195], [240, 175, 185], [240, 175, 185], 255, 0.02);
      // earring
      var ep = xfP(H, [side * 0.152, 1.252, 0.048]);
      emitStar4(ep, [0, 0, 1], 0.019, 0.007, silver, gem, 255, 0.5);
    }
    emitEar(1); emitEar(-1);

    // face features on head surface (head-local coords)
    var hr = [0.124, 0.128, 0.116];
    function headSurf(x, y) {
      var ny = (y - 1.302) / hr[1], nx = x / hr[0];
      var q = 1 - nx * nx - ny * ny; var nz = q > 0.02 ? Math.sqrt(q) : 0.02;
      return { p: [x, y, nz * hr[2]], n: vnorm([x / (hr[0]*hr[0]), (y - 1.302) / (hr[1]*hr[1]), (nz * hr[2]) / (hr[2]*hr[2])]) };
    }
    function facePoint(s, nudge) {
      var p = xfP(H, s.p), n = vnorm(xfD(H, s.n));
      return { p: vadd(p, vmul(n, nudge || 0.002)), n: n };
    }
    function drawEye(side) {
      var ex = side * 0.056, ey = 1.300;
      var s = headSurf(ex, ey);
      var fp = facePoint(s, 0.0008);
      var p = fp.p, n = fp.n;
      var u = vnorm(xfD(H, [1, 0, 0])); var v = vnorm(xfD(H, [0, 1, 0]));
      u = vnorm(vsub(u, vmul(n, vdot(u, n))));
      v = vnorm(vsub(v, vmul(n, vdot(v, n))));
      function pt(du, dv, dn) { return vadd(vadd(p, vadd(vmul(u, du), vmul(v, dv))), vmul(n, dn || 0)); }
      if (eyeOpen > 0.18) {
        var eo = eyeOpen;
        // sclera
        emitDisc(pt(0, 0, 0.0), n, 0.040, 0.050 * eo, 18, [253, 251, 255], [240, 242, 254], 255, 0.1);
        // iris layers with increasing depth offsets to avoid z-fighting
        emitDisc(pt(0, 0.000, 0.0012), n, 0.029, 0.040 * eo, 16, [70, 120, 230], [136, 200, 252], 255, 0.15);
        emitDisc(pt(0, 0.006, 0.0022), n, 0.022, 0.025 * eo, 14, [120, 188, 250], [196, 236, 255], 255, 0.15);
        emitDisc(pt(0, -0.012, 0.0030), n, 0.015, 0.011 * eo, 12, [180, 230, 255], [230, 248, 255], 255, 0.15);
        emitDisc(pt(0, 0.004, 0.0038), n, 0.0105, 0.018 * eo, 12, [28, 36, 86], [52, 68, 128], 255, 0.05);
        // highlights
        emitDisc(pt(-0.011 * side, 0.016 * eo, 0.0046), n, 0.009, 0.0105 * Math.min(1, eo + 0.2), 9, [255, 255, 255], [245, 250, 255], 255, 0.05);
        emitDisc(pt(0.011 * side, -0.016 * eo, 0.0050), n, 0.0055, 0.0065 * eo, 8, [255, 253, 244], [235, 244, 255], 255, 0.05);
        // upper lash line
        for (var k = -1; k <= 1; k++) {
          emitDisc(pt(k * 0.017, 0.047 * eo + 0.001, 0.0054), n, 0.016, 0.0056, 9, lash, lash, 255, 0.0, 0, 0, side * k * 0.30);
        }
        emitDisc(pt(side * -0.039, 0.040 * eo, 0.0054), n, 0.009, 0.0042, 8, lash, lash, 255, 0.0, 0, 0, side * 0.65);
        // tiny lower lash hint
        
      } else {
        for (var k2 = -1; k2 <= 1; k2++) {
          emitDisc(pt(k2 * 0.018, -0.004 - Math.abs(k2) * 0.006, 0.002), n, 0.015, 0.0056, 9, lash, lash, 255, 0.0, 0, 0, side * k2 * 0.4);
        }
        emitDisc(pt(side * -0.045, -0.012, 0.002), n, 0.009, 0.0045, 8, lash, lash, 255, 0.0, 0, 0, side * 0.65);
      }
    }
    // eyes come from N2 face texture shell above
    // blush cheeks (soft alpha)
    if (false) (function blush() {
      var sb = headSurf(0.086, 1.268); var fb = facePoint(sb, 0.002);
      emitDisc(fb.p, fb.n, 0.033, 0.017, 14, [255, 156, 172], [255, 170, 186], 150, 0.0);
      var sb2 = headSurf(-0.086, 1.268); var fb2 = facePoint(sb2, 0.002);
      emitDisc(fb2.p, fb2.n, 0.033, 0.017, 14, [255, 156, 172], [255, 170, 186], 150, 0.0);
    })();
    // nose & mouth
    if (false) (function mouthNose() {
      var sn = headSurf(0, 1.264); var fn = facePoint(sn, 0.002);
      emitDisc(fn.p, fn.n, 0.004, 0.0025, 6, [236, 196, 188], [236, 196, 188], 140, 0.0);
      var sm = headSurf(0, 1.236); var fm = facePoint(sm, 0.0025);
      // small smile: 3 pink discs
      emitDisc(fm.p, fm.n, 0.010, 0.0038, 10, [226, 126, 150], [240, 150, 172], 245, 0.05);
      // lip corner ticks
      var sl = headSurf(-0.013, 1.240); var fl = facePoint(sl, 0.0025);
      emitDisc(fl.p, fl.n, 0.006, 0.0026, 6, [226, 126, 150], [226, 126, 150], 230, 0.0, 0, 0, -0.4);
      var sr = headSurf(0.013, 1.240); var fr = facePoint(sr, 0.0025);
      emitDisc(fr.p, fr.n, 0.006, 0.0026, 6, [226, 126, 150], [226, 126, 150], 230, 0.0, 0, 0, 0.4);
    })();

    // bangs strips (arc across forehead, 5 tapered locks)
    if (false) (function bangs() {
      var locks = [
        { x0: -0.100, x1: -0.112, y1: 1.356, w0: 0.032, w1: 0.010, tint: 0 },
        { x0: -0.060, x1: -0.068, y1: 1.366, w0: 0.036, w1: 0.011, tint: 1 },
        { x0: -0.020, x1: -0.018, y1: 1.360, w0: 0.038, w1: 0.011, tint: 0 },
        { x0: 0.020, x1: 0.026, y1: 1.368, w0: 0.036, w1: 0.011, tint: 1 },
        { x0: 0.060, x1: 0.074, y1: 1.360, w0: 0.034, w1: 0.010, tint: 0 },
        { x0: 0.098, x1: 0.114, y1: 1.352, w0: 0.026, w1: 0.008, tint: 1 }
      ];
      for (var li = 0; li < locks.length; li++) {
        var L = locks[li];
        var pts = [], ws = [];
        for (var k = 0; k <= 4; k++) {
          var t2 = k / 4;
          var xx = lerp(L.x0, L.x1, t2);
          var yy = lerp(1.448, L.y1, Math.pow(t2, 0.85));
          var q = 1 - Math.pow(xx / 0.142, 2) - Math.pow((yy - 1.308) / 0.150, 2);
          var zz = (q > 0.02 ? Math.sqrt(q) : 0.02) * 0.132 + 0.007;
          pts.push([xx, yy, zz]);
          ws.push(lerp(L.w0, L.w1, t2));
        }
        var topC = L.tint === 0 ? [222, 232, 250] : [208, 220, 244];
        var botC = L.tint === 0 ? [152, 176, 234] : [140, 164, 228];
        emitStrip(H, pts, ws, topC, botC, 255, 0.22, [0, 0, 1], 0);
      }
    })();
    // side locks (front of ears, long to chest)
    emitTube(H, [0.130, 1.355, 0.050], 0.025, [0.147, 1.17, 0.054], 0.021, 6, hairT, hairB, 255, 0.15, true);
    emitTube(H, [0.147, 1.17, 0.054], 0.021, [0.157, 0.97, 0.038], 0.009, 6, hairB, hairD, 255, 0.15, true);
    emitTube(H, [-0.130, 1.355, 0.050], 0.025, [-0.147, 1.17, 0.054], 0.021, 6, hairT, hairB, 255, 0.15, true);
    emitTube(H, [-0.147, 1.17, 0.054], 0.021, [-0.157, 0.97, 0.038], 0.009, 6, hairB, hairD, 255, 0.15, true);
    // hair ornament / star comes from N2 face texture shell

    // sparkle stars on outer skirt (world-decals)
    (function skirtStars() {
      var defs = [[-0.55, 0.36, 0.040], [0.42, 0.32, 0.034], [0.12, 0.48, 0.052], [-0.25, 0.62, 0.032], [0.72, 0.55, 0.038], [-0.82, 0.60, 0.044], [1.15, 0.50, 0.032], [-1.05, 0.42, 0.032], [0.0, 0.80, 0.030], [-0.35, 0.26, 0.028], [0.95, 0.70, 0.028]];
      function surfPt(th, tj, out) {
        var cosT = Math.cos(th), cfront = 0.5 + 0.5 * cosT;
        var petal = Math.abs(Math.sin(2.5 * th + 0.35));
        var hemY = 0.335 + 0.080 * cosT + 0.022 * Math.sin(3 * th + 0.5) - 0.038 * petal;
        var rHem = (0.215 + 0.055 * (1 - cfront)) * (1.0 + 0.055 * petal);
        var fold = 1 + 0.055 * Math.sin(6 * th + t * 2.2) * tj;
        var rr = lerp(0.086, rHem, Math.pow(tj, 0.85)) * fold * 1.014;
        var yy = lerp(0.82, hemY, Math.pow(tj, 1.15));
        return xfP(BODY, [Math.sin(th) * rr, yy, cosT * rr - 0.005]);
      }
      for (var si = 0; si < defs.length; si++) {
        var th = defs[si][0], tj = defs[si][1];
        var p2 = surfPt(th, tj, true);
        var n = vnorm(xfD(BODY, [Math.sin(th), 0.28, Math.cos(th)]));
        var sz = defs[si][2] * 0.58;
        emitStar4(p2, n, sz, sz * 0.27, [250, 250, 255], [200, 220, 255], 255, 0.25);
      }
    })();
;

    // shadow under feet (soft ellipse on floor, alpha)
    emitDisc([0, 0.0, -0.02], [0, 1, 0], 0.20, 0.075, 16, [20, 26, 60], [20, 26, 60], 90, 0.0);
  }

  function drawN2Fairy(ox, oy) {
    var dtDraw = v6LastTime < 0 ? 0.016 : Math.max(0.001, time - v6LastTime);
    v6LastYaw = yaw; v6LastTime = time;
    var kp = computeFairyKeyPoints();
    buildFairyScene(ox, oy, kp);
    emitGeometry();
    // magic glow near wand while casting / twinkling (2D overlay at projected staff tip)
    if (stateName === 'cast' || stateName === 'twinkle') {
      var unit = V6_UNIT * scale;
      var cx = baseX, cy = baseY;
      var pitch = 0.12, rollNow = roll + (stateName === 'cast' ? Math.sin(time * 4.5) * 0.035 * P.raiseWand : Math.sin(time * 8.5) * 0.06);
      var R = m3mul(m3rz(rollNow), m3mul(m3rx(pitch), m3ry(yaw)));
      var q = m3v(R, kp.staffTip);
      var wx = cx + q[0] * unit, wy = cy - (q[1] - V6_MIDY) * unit;
      var pulse2 = 0.5 + 0.5 * Math.sin(time * 8);
      glow(wx, wy, (12 + 5 * pulse2 + 8 * P.raiseWand) * scale, '#FFF1BE', 0.35 + 0.3 * pulse2);
    }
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

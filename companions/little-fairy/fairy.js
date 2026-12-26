// fairy.js — Little Fairy companion runtime for JadeCursorCompanion (v4.7.0 demo).
// Self-contained JS module: exposes globalThis.__rt with the same contract as runtime.js
// (Canvas2D shim -> Float32Array command stream -> tiny-skia in the Rust helper).
(function () {
  var W = 400, H = 400, WW = 1200, WH = 800, scale = 1.4;
  var TAU = Math.PI * 2;
  var x = 600, y = 400, vx = 0, vy = 0;
  var pointerX = 600, pointerY = 400, hasPtr = false;
  var time = 0, orbitT = 0, faceTarget = 1, faceCur = 1, lean = 0;
  var trail = [], bursts = [], cast = null, trailMode = 'normal', spawnAcc = 0;
  var stateName = 'idle', evLog = [];
  var castCount = 0;
  var previewMode = false;
  var useAtlas = false;
  var FRAME_ANGLES = [0, 45, 135, 180, 225, 270, 315];
  function pickFrame(ang) {
    var best = 0, bestD = 999;
    for (var i = 0; i < FRAME_ANGLES.length; i++) {
      var d = Math.abs(((ang - FRAME_ANGLES[i] + 540) % 360) - 180);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function nowIe() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }

  // ---------------- Canvas2D shim (same opcodes as runtime.js) ----------------
  // 1=M 2=L 3=Q 4=C 5=Z 6=B 7=F(r,g,b,a,rule) 8=K(r,g,b,a,width,cap,join) 9=clip 10=save 11=restore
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
    function baseState() { return { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', globalAlpha: 1 }; }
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
      var delta = arcDelta(a0, a1, ccw);
      var segs = [];
      var cnt = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2)));
      var step = delta / cnt, a = a0;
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
      var delta = arcDelta(a0, a1, ccw);
      var cr = Math.cos(rot), sr = Math.sin(rot);
      function P(t) { var c = Math.cos(t), s = Math.sin(t); var ex = rx * c, ey = ry * s; return [cx + ex * cr - ey * sr, cy + ex * sr + ey * cr]; }
      function T(t) { var c = Math.cos(t), s = Math.sin(t); var dx = -rx * s, dy = ry * c; return [dx * cr - dy * sr, dx * sr + dy * cr]; }
      var segs = [], cnt = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2))), step = delta / cnt, a = a0;
      for (var i = 0; i < cnt; i++) {
        var b = a + step, k = 4 / 3 * Math.tan(step / 4);
        var pa = P(a), pb = P(b), ta = T(a), tb = T(b);
        segs.push([pa[0] + k * ta[0], pa[1] + k * ta[1], pb[0] - k * tb[0], pb[1] - k * tb[1], pb[0], pb[1]]);
        a = b;
      }
      var st = P(a0);
      return { startX: st[0], startY: st[1], segs: segs };
    }
    function capCode(s) { return s === 'round' ? 1 : (s === 'square' ? 2 : 0); }
    function joinCode(s) { return s === 'round' ? 1 : (s === 'bevel' ? 2 : 0); }
    var ctx = {
      canvas: { width: W, height: H },
      getTransform: function () { return { a: ctm.a, b: ctm.b, c: ctm.c, d: ctm.d, e: ctm.e, f: ctm.f }; },
      save: function () {
        stack.push({ s: { fillStyle: state.fillStyle, strokeStyle: state.strokeStyle, lineWidth: state.lineWidth, lineCap: state.lineCap, lineJoin: state.lineJoin, globalAlpha: state.globalAlpha }, m: { a: ctm.a, b: ctm.b, c: ctm.c, d: ctm.d, e: ctm.e, f: ctm.f } });
        put(10);
      },
      restore: function () {
        var st = stack.pop();
        put(11);
        if (!st) return;
        state = st.s; ctm = st.m;
      },
      translate: function (tx, ty) { ctm.e += ctm.a * tx + ctm.c * ty; ctm.f += ctm.b * tx + ctm.d * ty; },
      scale: function (sx, sy) { ctm.a *= sx; ctm.b *= sx; ctm.c *= sy; ctm.d *= sy; },
      rotate: function (ang) {
        var c = Math.cos(ang), s = Math.sin(ang), a = ctm.a, b = ctm.b, cc = ctm.c, d = ctm.d;
        ctm.a = a * c + cc * s; ctm.c = -a * s + cc * c;
        ctm.b = b * c + d * s; ctm.d = -b * s + d * c;
      },
      beginPath: function () { put(6); hasCur = false; hasSub = false; },
      closePath: function () { if (hasSub) { put(5); curX = subX; curY = subY; hasCur = true; } },
      moveTo: function (px, py) { emitMove(px, py); },
      lineTo: function (px, py) {
        var dx = ctm.a * px + ctm.c * py + ctm.e, dy = ctm.b * px + ctm.d * py + ctm.f;
        put(2); put(dx); put(dy); curX = dx; curY = dy; hasCur = true;
      },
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
        var c = parseColor(state.fillStyle);
        var a = (c[3] == null ? 1 : c[3]) * state.globalAlpha;
        put(7); put(Math.round(c[0])); put(Math.round(c[1])); put(Math.round(c[2])); put(a); put(0);
      },
      stroke: function () {
        var c = parseColor(state.strokeStyle);
        var a = (c[3] == null ? 1 : c[3]) * state.globalAlpha;
        var sc = Math.sqrt(Math.abs(ctm.a * ctm.d - ctm.b * ctm.c)) || 1;
        put(8); put(Math.round(c[0])); put(Math.round(c[1])); put(Math.round(c[2])); put(a); put(state.lineWidth * sc); put(capCode(state.lineCap)); put(joinCode(state.lineJoin));
      },
      clip: function () { put(9); put(0); }
    };
    ['fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'globalAlpha'].forEach(function (k) {
      Object.defineProperty(ctx, k, { get: function () { return state[k]; }, set: function (v) { state[k] = v; } });
    });
    return {
      ctx: ctx, buf: buf, count: function () { return n; },
      sprite: function (idx, cx, cy, w, h, alpha, rot) {
        put(12); put(idx); put(cx); put(cy); put(w); put(h); put(alpha); put(rot);
      },
      reset: function () {
        n = 0; stack.length = 0; state = baseState(); ctm = identity();
        curX = curY = subX = subY = 0; hasCur = hasSub = false;
        ctx.canvas.width = W; ctx.canvas.height = H;
      }
    };
  }
  var sink = makeSink(new Float32Array(1 << 18));
  var dummyBuf = new Float32Array(16);
  var c = sink.ctx;

  // ---------------- helpers ----------------
  function circle(px, py, r) { c.beginPath(); c.arc(px, py, r, 0, TAU); }
  function fillCircle(px, py, r, col) { c.fillStyle = col; circle(px, py, r); c.fill(); }
  function strokeCircle(px, py, r, col, lw) { c.strokeStyle = col; c.lineWidth = lw; circle(px, py, r); c.stroke(); }
  function fillEllipse(px, py, rx, ry, col) { c.fillStyle = col; c.beginPath(); c.ellipse(px, py, rx, ry, 0, 0, TAU); c.fill(); }
  function bezPt(ax, ay, bx, by, cx, cy, dx, dy, t) {
    var u = 1 - t;
    var k0 = u * u * u, k1 = 3 * u * u * t, k2 = 3 * u * t * t, k3 = t * t * t;
    return { x: k0 * ax + k1 * bx + k2 * cx + k3 * dx, y: k0 * ay + k1 * by + k2 * cy + k3 * dy };
  }
  function starPath(px, py, outer, inner, rot) {
    c.beginPath();
    for (var i = 0; i < 8; i++) {
      var a = (rot || 0) + i * Math.PI / 4;
      var rad = (i % 2 === 0) ? outer : inner;
      var qx = px + Math.cos(a) * rad, qy = py + Math.sin(a) * rad;
      if (i === 0) c.moveTo(qx, qy); else c.lineTo(qx, qy);
    }
    c.closePath();
  }
  function drawSparkle(px, py, r, col, alpha) {
    c.globalAlpha = alpha;
    starPath(px, py, r, r * 0.3, -Math.PI / 2);
    c.fillStyle = col; c.fill();
    c.globalAlpha = 1;
  }
  var COLORS = ['#FFFFFF', '#FFE4F6', '#F0D9FF', '#CFEBFF', '#FFF1BE', '#FFC9E8'];

  function trailLimit() { return trailMode === 'short' ? 12 : trailMode === 'long' ? 38 : 22; }
  function trailRateMul() { return trailMode === 'short' ? 0.62 : trailMode === 'long' ? 1.35 : 1.0; }

  function spawnTrail(px, py, sp) {
    var s = scale / 1.438;
    var ang = sp > 30 ? Math.atan2(vy, vx) + (Math.random() - 0.5) * 1.7 : Math.random() * TAU;
    var back = sp > 30 ? 9 * s : (Math.random() - 0.5) * 16 * s;
    var kind = Math.random() < 0.27 ? 1 : 0;
    trail.push({
      x: px + Math.cos(ang) * back * -1 + (Math.random() - 0.5) * 7 * s,
      y: py + Math.sin(ang) * back * -1 + (Math.random() - 0.5) * 7 * s,
      vx: (Math.random() - 0.5) * 16 * s, vy: (-8 - Math.random() * 14) * s,
      age: 0, life: 0.55 + Math.random() * 0.85,
      r: (1.0 + Math.random() * 1.9) * s, kind: kind, col: COLORS[(Math.random() * COLORS.length) | 0],
      rot: Math.random() * TAU
    });
    var lim = trailLimit();
    if (trail.length > lim) trail.splice(0, trail.length - lim);
  }

  function spawnBurst(px, py, count, power) {
    var s = scale / 1.438;
    for (var i = 0; i < count; i++) {
      var a = Math.random() * TAU, sp = (40 + Math.random() * 210) * power * s;
      bursts.push({
        x: px, y: py, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 18 * s,
        age: 0, life: 0.45 + Math.random() * 0.6,
        r: (1.3 + Math.random() * 2.0) * s, col: COLORS[(Math.random() * COLORS.length) | 0],
        star: Math.random() < 0.45, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 8
      });
    }
  }

  function startCast(px, py) {
    var s = scale / 1.438;
    var ex = x, ey = y - 7 * s;
    var dx = ex - px, dy = ey - py;
    var dl = Math.hypot(dx, dy) || 1;
    var nx = -dy / dl, ny = dx / dl;
    var bend = Math.min(240 * s, Math.max(84 * s, dl * 0.6));
    cast = {
      t: 0, dur: 1.8, x0: px, y0: py, x1: ex, y1: ey, nx: nx, ny: ny, dl: dl,
      c1x: px + dx * 0.22 + nx * bend, c1y: py + dy * 0.22 + ny * bend,
      c2x: px + dx * 0.72 - nx * bend * 0.62, c2y: py + dy * 0.72 - ny * bend * 0.62,
      burst: false
    };
    castCount++;
    evLog.push('cast');
    if (evLog.length > 20) evLog.shift();
    spawnBurst(px, py, 10, 0.9 * s);
  }

  // ---------------- simulation ----------------
  function updateSim(dt) {
    var dtc = Math.min(Math.max(dt, 0.001), 0.05);
    time += dtc;
    orbitT += dtc * (stateName === 'fly' ? 2.2 : 0.9);
    var s0 = scale / 1.438;
    if (hasPtr) {
      var dist = Math.hypot(pointerX - x, pointerY - y);
      var offX = Math.cos(orbitT) * 48 * s0;
      var offY = Math.sin(orbitT * 1.35) * 26 * s0 - 16 * s0;
      if (dist > 110 * s0) { offX = 0; offY = -12 * s0; }
      var tx = pointerX + offX, ty = pointerY + offY;
      var k = 26, damp = 7.6;
      vx += ((tx - x) * k - vx * damp) * dtc;
      vy += ((ty - y) * k - vy * damp) * dtc;
    } else {
      vx *= Math.exp(-4 * dtc); vy *= Math.exp(-4 * dtc);
    }
    var sp = Math.hypot(vx, vy);
    var maxSp = 1500 * s0;
    if (sp > maxSp) { vx *= maxSp / sp; vy *= maxSp / sp; sp = maxSp; }
    x += vx * dtc; y += vy * dtc;
    var m = 26 * s0;
    if (x < m) { x = m; vx = Math.abs(vx) * 0.35; }
    if (x > WW - m) { x = WW - m; vx = -Math.abs(vx) * 0.35; }
    if (y < m) { y = m; vy = Math.abs(vy) * 0.35; }
    if (y > WH - m) { y = WH - m; vy = -Math.abs(vy) * 0.35; }

    var newState = cast ? 'cast' : (sp > 45 * s0 ? 'fly' : 'idle');
    if (newState !== stateName) { stateName = newState; }
    if (hasPtr) {
      if (pointerX > x + 5) faceTarget = 1; else if (pointerX < x - 5) faceTarget = -1;
    }
    faceCur += (faceTarget - faceCur) * Math.min(1, dtc * 9);
    var leanT = clamp(vx * 0.00025, -0.22, 0.22);
    lean += (leanT - lean) * Math.min(1, dtc * 7);

    // trail particles
    var rate = (sp > 38 ? Math.min(80, sp * 0.055) : 6) * trailRateMul();
    spawnAcc += dtc * rate;
    while (spawnAcc >= 1) {
      spawnAcc -= 1; spawnTrail(x, y, sp);
      if (sp > 320 && Math.random() < 0.55) spawnTrail(x, y, sp);
    }
    for (var i = trail.length - 1; i >= 0; i--) {
      var p = trail[i];
      p.age += dtc;
      if (p.age >= p.life) { trail.splice(i, 1); continue; }
      p.x += p.vx * dtc; p.y += p.vy * dtc;
      p.vx *= Math.exp(-1.1 * dtc); p.vy *= Math.exp(-0.9 * dtc);
      p.rot += dtc * 1.5;
    }
    // idle sparkles
    if (sp < 40 && Math.random() < dtc * 2.0) {
      var s = scale / 1.438;
      bursts.push({
        x: x + (Math.random() - 0.5) * 34 * s, y: y + (Math.random() - 0.5) * 30 * s,
        vx: (Math.random() - 0.5) * 10 * s, vy: -12 * s - Math.random() * 10 * s,
        age: 0, life: 0.5 + Math.random() * 0.4, r: (0.9 + Math.random() * 1.2) * s,
        col: COLORS[(Math.random() * COLORS.length) | 0], star: true, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 5
      });
    }
    for (var j = bursts.length - 1; j >= 0; j--) {
      var b = bursts[j];
      b.age += dtc;
      if (b.age >= b.life) { bursts.splice(j, 1); continue; }
      b.x += b.vx * dtc; b.y += b.vy * dtc;
      b.vx *= Math.exp(-2.3 * dtc); b.vy *= Math.exp(-2.0 * dtc);
      b.vy += 26 * dtc;
      b.rot += b.vr * dtc;
    }
    if (cast) {
      cast.t += dtc;
      if (!cast.burst && cast.t > cast.dur * 0.62) {
        cast.burst = true;
        spawnBurst(cast.x1, cast.y1, 20, 1.25 * s0);
      }
      if (cast.t > cast.dur + 0.35) cast = null;
    }
  }

  // ---------------- drawing ----------------
  function drawTrail(ox, oy) {
    for (var i = 0; i < trail.length; i++) {
      var p = trail[i];
      var k = p.age / p.life;
      var a = Math.pow(1 - k, 1.5);
      var px = p.x - ox, py = p.y - oy;
      if (p.kind === 1) {
        drawSparkle(px, py, p.r * 2.6, p.col, a * 0.92);
      } else {
        c.globalAlpha = a * 0.32; c.fillStyle = p.col;
        circle(px, py, p.r * 2.7); c.fill();
        c.globalAlpha = a * 0.95;
        circle(px, py, p.r); c.fill();
        c.globalAlpha = 1;
      }
    }
  }

  function drawBursts(ox, oy) {
    for (var i = 0; i < bursts.length; i++) {
      var b = bursts[i];
      var k = b.age / b.life, a = Math.pow(1 - k, 1.3);
      var px = b.x - ox, py = b.y - oy;
      if (b.star) {
        drawSparkle(px, py, b.r * 2.4 * (0.7 + 0.3 * (1 - k)), b.col, a);
      } else {
        c.globalAlpha = a * 0.30; c.fillStyle = b.col;
        circle(px, py, b.r * 2.5); c.fill();
        c.globalAlpha = a;
        circle(px, py, b.r); c.fill();
        c.globalAlpha = 1;
      }
    }
  }

  function drawCast(ox, oy) {
    if (!cast) return;
    var s = scale / 1.438;
    var cst = cast;
    var cx0 = cst.x0 - ox, cy0 = cst.y0 - oy, cx1 = cst.x1 - ox, cy1 = cst.y1 - oy;
    var c1x = cst.c1x - ox, c1y = cst.c1y - oy, c2x = cst.c2x - ox, c2y = cst.c2y - oy;
    var fadeAll = cast.t > cst.dur ? Math.max(0, 1 - (cast.t - cst.dur) / 0.35) : 1;
    // lingering dotted guide path (magic path)
    var uTravel = Math.min(1, cast.t / (cst.dur * 0.62));
    for (var g = 1; g <= 26; g++) {
      var gu = g / 26;
      if (gu > uTravel + 0.02) break;
      var gp = bezPt(cx0, cy0, c1x, c1y, c2x, c2y, cx1, cy1, gu);
      var ga = (0.14 + 0.38 * (1 - Math.abs(uTravel - gu))) * fadeAll;
      c.globalAlpha = ga; c.fillStyle = '#FFF1BE';
      circle(gp.x, gp.y, 1.35 * s); c.fill();
      c.globalAlpha = ga * 0.4; c.fillStyle = '#FFE4F6';
      circle(gp.x, gp.y, 2.9 * s); c.fill();
    }
    c.globalAlpha = 1;
    // travelling glowing motes
    var N = 18;
    for (var i = 0; i < N; i++) {
      var delay = i * 0.042;
      var tt = (cast.t - delay) / (cst.dur * 0.56);
      if (tt < 0 || tt > 1.45) continue;
      var u = Math.min(1, tt);
      var ease = u * u * (3 - 2 * u);
      var p = bezPt(cx0, cy0, c1x, c1y, c2x, c2y, cx1, cy1, ease);
      var perp = Math.sin(ease * Math.PI * 3.0 + i * 1.37) * 13 * s * (1 - ease * 0.82);
      p.x += cst.nx * perp; p.y += cst.ny * perp;
      var fade = (tt <= 1 ? 1 : Math.max(0, 1 - (tt - 1) / 0.45)) * fadeAll;
      var sz = (2.4 + (i % 3) * 0.8) * s * (0.55 + 0.45 * fade);
      if (fade <= 0.01) continue;
      c.globalAlpha = 0.36 * fade; c.fillStyle = i % 2 ? '#FFE4F6' : '#FFF1BE';
      circle(p.x, p.y, sz * 3.1); c.fill();
      c.globalAlpha = 0.96 * fade;
      c.fillStyle = i % 2 ? '#FFFFFF' : '#FFF7D6';
      circle(p.x, p.y, sz); c.fill();
      if (i % 3 === 0) drawSparkle(p.x, p.y, sz * 2.5, '#FFFFFF', 0.92 * fade);
    }
    c.globalAlpha = 1;
    // pulse ring at the wand tip
    if (cast.t < 0.55) {
      var pr = (10 + cast.t * 95) * s;
      var pa = Math.max(0, 1 - cast.t / 0.55);
      c.globalAlpha = pa * 0.55; c.strokeStyle = '#FFF1BE'; c.lineWidth = 1.7 * s;
      circle(cx0, cy0, pr); c.stroke();
      c.globalAlpha = 1;
    }
    // arrival halo around fairy
    if (cast.burst) {
      var bt = cast.t - cst.dur * 0.62;
      if (bt >= 0 && bt < 0.6) {
        var k = bt / 0.6;
        c.globalAlpha = (1 - k) * 0.65; c.strokeStyle = '#FFE4F6'; c.lineWidth = 2.0 * s;
        circle(cx1, cy1, (8 + k * 46) * s); c.stroke();
        c.globalAlpha = (1 - k) * 0.35; c.strokeStyle = '#BFE6FF'; c.lineWidth = 1.4 * s;
        circle(cx1, cy1, (4 + k * 30) * s); c.stroke();
        c.globalAlpha = 1;
      }
    }
  }

  function wing(side, lower, flap) {
    c.save();
    c.translate(2.5 * side, -1.5 + (lower ? 3.2 : 0));
    c.rotate(side * (0.10 + flap * 0.30) + (lower ? 0.55 * side : 0));
    c.scale(side, 1);
    var path = function () {
      c.beginPath();
      if (!lower) {
        c.moveTo(0, 0);
        c.bezierCurveTo(10, -15, 27, -22, 34, -9);
        c.bezierCurveTo(33, -1, 17, 3, 0, 0);
      } else {
        c.moveTo(0, 0);
        c.bezierCurveTo(9, -5, 21, -2, 22, 5);
        c.bezierCurveTo(16, 9, 6, 6, 0, 0);
      }
      c.closePath();
    };
    c.globalAlpha = 0.78;
    path(); c.fillStyle = 'rgba(186,224,255,0.34)'; c.fill();
    c.beginPath();
    if (!lower) {
      c.moveTo(3, -2.5);
      c.bezierCurveTo(11, -11.5, 23, -16, 28, -9);
      c.bezierCurveTo(26, -4.5, 15, -1.5, 3, -2.5);
    } else {
      c.moveTo(2, 0.5);
      c.bezierCurveTo(8, -2.2, 15, -0.6, 17, 3.2);
      c.bezierCurveTo(12, 5.6, 6, 3.8, 2, 0.5);
    }
    c.closePath();
    c.fillStyle = 'rgba(255,255,255,0.36)'; c.fill();
    path(); c.strokeStyle = 'rgba(224,244,255,0.88)'; c.lineWidth = 0.75; c.stroke();
    // vein sparkle
    c.globalAlpha = 0.85;
    fillCircle(lower ? 12 : 19, lower ? 2.2 : -10.5, 0.9, '#FFFFFF');
    c.globalAlpha = 1;
    c.restore();
  }

  function drawFairyBody() {
    var s0 = scale / 1.438;
    var fl = Math.sin(time * TAU * (8.5 + Math.min(6, Math.hypot(vx, vy) * 0.007))) * 1.0;
    // aura
    c.globalAlpha = 0.60;
    fillCircle(0, 0, 25, 'rgba(216,180,254,0.12)');
    fillCircle(0, -2, 16, 'rgba(191,230,255,0.14)');
    c.globalAlpha = 1;

    // wings (behind)
    wing(-1, false, fl); wing(1, false, fl);
    wing(-1, true, fl); wing(1, true, fl);

    // flowing back hair
    var sway = Math.sin(time * 2.2) * 2.2;
    c.fillStyle = '#C9A7FF';
    c.beginPath();
    c.moveTo(-2.5, -12.5);
    c.bezierCurveTo(-12, -14, -22, -8 + sway, -26, 1 + sway);
    c.bezierCurveTo(-22, 4 + sway, -18, 5 + sway, -15, 3.5 + sway);
    c.bezierCurveTo(-12, 0 + sway * 0.6, -6, -2.5, -1, -2);
    c.closePath(); c.fill();
    c.fillStyle = '#B490F5';
    c.beginPath();
    c.moveTo(-1.5, -9.5);
    c.bezierCurveTo(-9, -10, -17, -4 + sway * 0.7, -21, 6 + sway * 0.8);
    c.bezierCurveTo(-17, 8.5 + sway * 0.8, -12, 3 + sway, -8, -1);
    c.closePath(); c.fill();
    c.fillStyle = 'rgba(243,232,255,0.85)';
    c.beginPath();
    c.moveTo(-4, -12.5);
    c.bezierCurveTo(-11, -12, -18, -7 + sway * 0.8, -22.5, -1 + sway);
    c.bezierCurveTo(-18, -3 + sway, -12, -7, -5.5, -9.5);
    c.closePath(); c.fill();

    // legs + shoes
    c.strokeStyle = '#FFE1D2'; c.lineWidth = 2.5; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-2.6, 14.2); c.lineTo(-3.2, 20.2); c.stroke();
    c.beginPath(); c.moveTo(2.6, 14.2); c.lineTo(3.2, 19.8); c.stroke();
    fillEllipse(-3.4, 21.2, 2.1, 1.35, '#8B5CF6');
    fillEllipse(3.4, 20.8, 2.1, 1.35, '#8B5CF6');

    // back arm
    c.strokeStyle = '#FFE1D2'; c.lineWidth = 2.2;
    c.beginPath(); c.moveTo(-3.4, 3.2); c.lineTo(-7.4, 7.0); c.stroke();
    fillCircle(-7.8, 7.4, 1.35, '#FFE1D2');

    // petal dress
    c.beginPath();
    c.moveTo(-3.0, 0.6);
    c.bezierCurveTo(-6.3, 4.6, -8.7, 10.4, -8.5, 13.7);
    c.quadraticCurveTo(-4.0, 15.6, 0, 14.6);
    c.quadraticCurveTo(4.0, 15.6, 8.5, 13.7);
    c.bezierCurveTo(8.7, 10.4, 6.3, 4.6, 3.0, 0.6);
    c.closePath();
    c.fillStyle = '#A78BFA'; c.fill();
    c.strokeStyle = '#8B5CF6'; c.lineWidth = 0.7; c.stroke();
    // dress inner highlight + hem
    c.beginPath();
    c.moveTo(-2.2, 1.8);
    c.bezierCurveTo(-4.4, 5.2, -5.8, 9.2, -5.8, 12.2);
    c.quadraticCurveTo(-2.8, 13.2, 0, 12.6);
    c.quadraticCurveTo(2.8, 13.2, 5.8, 12.2);
    c.bezierCurveTo(5.8, 9.2, 4.4, 5.2, 2.2, 1.8);
    c.closePath();
    c.fillStyle = '#C4B5FD'; c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 0.6;
    c.beginPath(); c.moveTo(-8.0, 13.4); c.quadraticCurveTo(-4.0, 15.0, 0, 14.1); c.quadraticCurveTo(4.0, 15.0, 8.0, 13.4); c.stroke();
    // belt ribbon
    c.strokeStyle = '#FF8FC7'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(-3.3, 4.4); c.quadraticCurveTo(0, 5.8, 3.3, 4.4); c.stroke();
    fillCircle(0, 5.0, 1.25, '#FFD1E8');
    // chest star
    drawSparkle(0, 8.2, 1.9, '#FFF7D6', 0.95);

    // front arm + wand
    c.strokeStyle = '#FFE1D2'; c.lineWidth = 2.2; c.lineCap = 'round';
    c.beginPath(); c.moveTo(3.4, 3.4); c.lineTo(8.6, 4.2); c.stroke();
    // wand
    c.strokeStyle = '#B45309'; c.lineWidth = 2.5;
    c.beginPath(); c.moveTo(9.2, 4.0); c.lineTo(14.6, -5.6); c.stroke();
    c.strokeStyle = '#F8D77A'; c.lineWidth = 1.35;
    c.beginPath(); c.moveTo(9.2, 4.0); c.lineTo(14.6, -5.6); c.stroke();
    fillCircle(8.9, 4.3, 1.4, '#FFE1D2');
    // wand star
    c.globalAlpha = 0.32; fillCircle(15.2, -6.8, 5.8, '#FFF1BE'); c.globalAlpha = 1;
    starPath(15.2, -6.8, 4.2, 1.25, -Math.PI / 2 + 0.15);
    c.fillStyle = '#FFF3BF'; c.fill();
    c.strokeStyle = '#F59E0B'; c.lineWidth = 0.8; c.stroke();

    // pointed elf ears
    c.fillStyle = '#FFE1D2'; c.strokeStyle = '#E8A99A'; c.lineWidth = 0.65;
    c.beginPath(); c.moveTo(8.0, -10.6); c.quadraticCurveTo(12.8, -13.4, 15.2, -17.2); c.quadraticCurveTo(11.4, -13.6, 7.4, -11.2); c.closePath(); c.fill(); c.stroke();
    c.beginPath(); c.moveTo(-8.0, -10.6); c.quadraticCurveTo(-12.8, -13.4, -15.2, -17.2); c.quadraticCurveTo(-11.4, -13.6, -7.4, -11.2); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = 'rgba(247,182,168,0.85)';
    c.beginPath(); c.moveTo(9.0, -11.4); c.quadraticCurveTo(11.0, -12.8, 12.2, -14.4); c.quadraticCurveTo(10.6, -12.2, 8.4, -11.6); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(-9.0, -11.4); c.quadraticCurveTo(-11.0, -12.8, -12.2, -14.4); c.quadraticCurveTo(-10.6, -12.2, -8.4, -11.6); c.closePath(); c.fill();

    // back hair cap
    fillCircle(0, -10.2, 9.6, '#C4A3FF');

    // face
    fillCircle(0, -8.6, 8.1, '#FFE3D4');
    // blush
    c.fillStyle = 'rgba(255,143,171,0.42)';
    c.beginPath(); c.ellipse(-5.2, -5.2, 1.6, 1.05, 0, 0, TAU); c.fill();
    c.beginPath(); c.ellipse(5.2, -5.2, 1.6, 1.05, 0, 0, TAU); c.fill();

    // eyes (big anime eyes with blink + look toward pointer)
    var blink = (time % 4.3) < 0.12;
    var lookX = hasPtr ? clamp((pointerX - x) / (110 * s0), -0.5, 0.5) * (faceTarget >= 0 ? 1 : 1) : 0;
    var lookY = hasPtr ? clamp((pointerY - y) / (110 * s0), -0.4, 0.4) : 0;
    if (blink) {
      c.strokeStyle = '#4C3575'; c.lineWidth = 0.9; c.lineCap = 'round';
      c.beginPath(); c.moveTo(-4.4, -8.0); c.quadraticCurveTo(-3.2, -7.3, -2.0, -8.0); c.stroke();
      c.beginPath(); c.moveTo(2.0, -8.0); c.quadraticCurveTo(3.2, -7.3, 4.4, -8.0); c.stroke();
    } else {
      // eye whites / dark violet iris
      fillEllipse(-3.25, -8.0, 1.65, 2.15, '#3B2B63');
      fillEllipse(3.25, -8.0, 1.65, 2.15, '#3B2B63');
      fillEllipse(-3.25 + lookX * 0.5, -7.2 + lookY * 0.7, 1.2, 1.35, '#7C6AE0');
      fillEllipse(3.25 + lookX * 0.5, -7.2 + lookY * 0.7, 1.2, 1.35, '#7C6AE0');
      fillCircle(-3.7 + lookX * 0.5, -8.8 + lookY * 0.6, 0.62, '#FFFFFF');
      fillCircle(2.8 + lookX * 0.5, -8.8 + lookY * 0.6, 0.62, '#FFFFFF');
      fillCircle(-2.8 + lookX * 0.5, -7.1 + lookY * 0.6, 0.32, 'rgba(255,255,255,0.75)');
      fillCircle(3.7 + lookX * 0.5, -7.1 + lookY * 0.6, 0.32, 'rgba(255,255,255,0.75)');
    }
    // mouth
    c.strokeStyle = '#B65C6E'; c.lineWidth = 0.65; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-1.1, -4.4); c.quadraticCurveTo(0, -3.55, 1.1, -4.4); c.stroke();

    // front hair fringe + side locks
    c.fillStyle = '#CBA8FF';
    c.beginPath();
    c.moveTo(-8.5, -9.6);
    c.bezierCurveTo(-9.2, -15.8, -2.8, -19.2, 0.6, -15.6);
    c.bezierCurveTo(3.2, -18.6, 8.2, -15.4, 8.6, -9.8);
    c.bezierCurveTo(5.8, -12.0, 2.2, -11.6, -0.4, -8.9);
    c.bezierCurveTo(-3.0, -11.8, -6.2, -12.0, -8.5, -9.6);
    c.closePath(); c.fill();
    c.strokeStyle = 'rgba(234,220,255,0.9)'; c.lineWidth = 0.7;
    c.beginPath(); c.moveTo(-5.8, -14.2); c.quadraticCurveTo(-1.8, -16.8, 1.2, -14.6); c.stroke();
    // side locks
    c.fillStyle = '#C4A3FF';
    c.beginPath(); c.moveTo(-8.3, -10.2); c.bezierCurveTo(-10.4, -7.0, -10.2, -3.2, -8.6, -0.6); c.bezierCurveTo(-7.4, -3.4, -7.2, -7.0, -7.4, -10.4); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(8.3, -10.2); c.bezierCurveTo(10.4, -7.0, 10.2, -3.2, 8.6, -0.6); c.bezierCurveTo(7.4, -3.4, 7.2, -7.0, 7.4, -10.4); c.closePath(); c.fill();
    // hairpin star
    drawSparkle(6.4, -13.6, 2.3, '#FFF7D6', 0.98);
    c.strokeStyle = 'rgba(245,158,11,0.8)'; c.lineWidth = 0.45;
    c.beginPath(); c.moveTo(5.2, -12.6); c.lineTo(7.7, -14.6); c.stroke();
  }

  function next(dt, draw) {
    if (draw === false) { updateSim(dt); return 'skip'; }
    updateSim(dt);
    var s0 = scale / 1.438;
    var ox = previewMode ? 0 : Math.round(x - W * 0.5);
    var oy = previewMode ? 0 : Math.round(y - H * 0.55);
    var bob = Math.sin(time * 2.3) * 1.9;
    sink.reset();
    drawTrail(ox, oy);
    var spd = Math.hypot(vx, vy);
    var fvx = 0, fvy = 1;
    if (spd > 25) { fvx = vx; fvy = vy; }
    else if (hasPtr) { fvx = pointerX - x; fvy = pointerY - y; }
    var angDeg = Math.atan2(fvy, fvx) * 180 / Math.PI;
    if (angDeg < 0) angDeg += 360;
    if (useAtlas) {
      var scx = x - ox, scy = y - oy + bob * scale;
      c.save();
      c.translate(scx, scy);
      c.globalAlpha = 0.55;
      fillCircle(0, 0, 34 * scale, 'rgba(170,205,255,0.10)');
      fillCircle(0, 4 * scale, 21 * scale, 'rgba(200,180,255,0.12)');
      c.globalAlpha = 1;
      c.restore();
      var dH = 100 * scale * (cast ? 1.03 : 1.0);
      sink.sprite(pickFrame(angDeg), scx, scy, dH, dH, 1.0, lean * 0.5);
    } else {
      c.save();
      c.translate(x - ox, y - oy + bob * scale);
      c.rotate(lean);
      var fx = faceCur >= 0 ? Math.max(0.14, faceCur) : Math.min(-0.14, faceCur);
      c.scale(fx * scale, scale);
      drawFairyBody();
      c.restore();
    }
    drawCast(ox, oy);
    drawBursts(ox, oy);
    var n = sink.count();
    return stateName + '|' + Math.round(x) + '|' + Math.round(y) + '|' + Math.round(scale * 1000) / 1000 + '|0|0|' + ox + '|' + oy + '|' + W + '|' + H + '|' + n + '|none,0,0,0,0,0,0';
  }

  // ---------------- runtime API ----------------
  function init(opt) {
    opt = opt || {};
    previewMode = !!opt.preview;
    W = opt.w || 400; H = opt.h || 400;
    WW = opt.bw || W; WH = opt.bh || H;
    if (opt.scale > 0) scale = opt.scale;
    sink.ctx.canvas.width = W; sink.ctx.canvas.height = H;
    x = opt.x != null ? opt.x : WW * 0.5;
    y = opt.y != null ? opt.y : WH * 0.55;
    pointerX = x; pointerY = y; hasPtr = false;
    vx = vy = 0; time = 0; orbitT = 0; faceTarget = faceCur = 1; lean = 0;
    trail = []; bursts = []; cast = null; spawnAcc = 0; stateName = 'idle';
    evLog = [];
    return 'init-ok';
  }
  function resize(w, h, sc) {
    W = w; H = h;
    sink.ctx.canvas.width = W; sink.ctx.canvas.height = H;
    if (sc > 0) scale = sc;
    return 'ok';
  }
  function setSetting(k, v) {
    if (k === 'trail' && (v === 'short' || v === 'normal' || v === 'long')) trailMode = v;
    if (k === 'atlas') useAtlas = (String(v) === '1');
  }
  globalThis.__rt = {
    f32buf: sink.buf.buffer,
    btoybuf: dummyBuf.buffer,
    init: init, resize: resize, next: next,
    setToy: function () { return 'none'; },
    setSetting: setSetting,
    move: function (px, py, t) { pointerX = px; pointerY = py; hasPtr = true; },
    press: function (side, px, py, t) {
      if (side === 'left') { startCast(px, py); return true; }
      if (side === 'right') { spawnBurst(x, y, 8, 0.7); evLog.push('twinkle'); return true; }
      return false;
    },
    scroll: function (dx, dy, t) { spawnBurst(pointerX, pointerY, 4, 0.5); return true; },
    grabH: function () { return false; },
    drop: function () { return false; },
    pointerDown: function () { return ''; },
    pointerUp: function () { return ''; },
    meow: function () { return false; },
    trigger: function () { return false; },
    state: function () { return stateName; },
    events: function () { var s = evLog.join(','); evLog.length = 0; return s; },
    size: function () { return [W, H]; },
    toyInfo: function () { return JSON.stringify({ toy: 'none', cast: castCount }); }
  };
})();

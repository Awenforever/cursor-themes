// sprite_companion.js — atlas-sprite follower companion for JadeCursorCompanion (external JS companion protocol).
// Generic engine, per-character config injected as CFG. Draws one atlas frame per tick via opcode 12.
(function () {
  var CFG = {"frame":160,"cols":12,"zoom":1.22,"dirMode":"8","dir8":["moveE","moveSE","moveS","moveSW","moveW","moveNW","moveN","moveNE"],"speed":{"slow":46,"brisk":82,"run":155,"reverse":31},"anims":{"idle":{"row":0,"frames":12,"fps":2.5},"moveW":{"row":1,"frames":12,"fps":8},"moveNW":{"row":2,"frames":12,"fps":8},"moveSW":{"row":3,"frames":12,"fps":8},"moveN":{"row":4,"frames":12,"fps":8},"moveS":{"row":5,"frames":12,"fps":8},"moveE":{"row":21,"frames":12,"fps":8},"moveNE":{"row":22,"frames":12,"fps":8},"moveSE":{"row":23,"frames":12,"fps":8},"rest":{"row":6,"frames":12,"fps":2.5},"sleep":{"row":6,"frames":12,"fps":1.2},"clickL":{"row":7,"frames":8,"fps":22},"clickR":{"row":8,"frames":8,"fps":22},"clickM":{"row":9,"frames":8,"fps":18},"stretch":{"row":10,"frames":12,"fps":9},"scrollUp":{"row":11,"frames":12,"fps":13},"scrollDown":{"row":12,"frames":12,"fps":13},"shake":{"row":13,"frames":12,"fps":10},"loading":{"row":14,"frames":12,"fps":7},"meow":{"row":15,"frames":12,"fps":11},"grin":{"row":16,"frames":12,"fps":10},"dance":{"row":17,"frames":12,"fps":8},"blink":{"row":18,"frames":8,"fps":12},"probe":{"row":19,"frames":6,"fps":25},"backstep":{"row":20,"frames":12,"fps":6},"grab":{"row":19,"frames":6,"fps":14}},"clips":{"idle":{"a":"idle"},"rest":{"a":"rest"},"sleep":{"a":"sleep"},"grab":{"a":"grab"},"clickL":{"a":"clickL"},"clickR":{"a":"clickR"},"clickM":{"a":"clickM"},"scrollUp":{"a":"scrollUp"},"scrollDown":{"a":"scrollDown"},"shake":{"a":"shake","sec":1.2}},"seqDouble":[{"a":"idle","sec":0.28},{"a":"grin","sec":1.2},{"a":"dance","sec":1.5},{"a":"blink","sec":0.67}],"dropSeq":[{"a":"dance","sec":1.2}],"restAfter":3.0,"sleepAfter":11.0,"stopDist":66,"nearDist":46,"rows":24};
  var W = 340, H = 340, WW = 1920, WH = 1080, scale = 1.15, previewMode = false;
  var buf = new Float32Array(96);
  var atlasOK = false;
  var x = 0, y = 0, vx = 0, vy = 0, simT = 0, lastMoveAt = 0, hasPtr = false, ptrX = 0, ptrY = 0;
  var grabbed = false, stateName = 'idle', lastBase = '', baseT = 0;
  var queue = [], lastLeftAt = -9, flipN = 0, flipT0 = 0, lastSegT = -9, lastDX = 0, lastDY = 0;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function animDur(name) { var a = CFG.anims[name]; return a ? (a.frames / Math.max(1, a.fps)) : 0.4; }
  function playAnim(name, sec, loop) {
    if (!CFG.anims[name]) return;
    queue.push({ name: name, t: 0, sec: sec > 0 ? sec : animDur(name), loop: !!loop });
  }
  function playSeq(list) {
    if (!list) return;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!CFG.anims[it.a]) continue;
      queue.push({ name: it.a, t: 0, sec: it.sec > 0 ? it.sec : animDur(it.a), loop: !!it.loop });
    }
  }
  function wake() { lastMoveAt = simT; }
  function frameOf(name, t, loop) {
    var a = CFG.anims[name];
    if (!a) return 0;
    var f = Math.floor(t * a.fps);
    if (loop) return ((f % a.frames) + a.frames) % a.frames;
    return clamp(f, 0, a.frames - 1);
  }
  function moveAnimName() {
    if (CFG.dirMode === 'lr') return vx >= 0 ? 'moveR' : 'moveL';
    var ang = Math.atan2(vy, vx) * 180 / Math.PI;
    var i = Math.round(ang / 45);
    if (i < 0) i += 8;
    return CFG.dir8[i % 8];
  }

  function init(opt) {
    opt = opt || {};
    previewMode = !!opt.preview;
    W = opt.w || 340; H = opt.h || 340;
    WW = opt.bw || W; WH = opt.bh || H;
    scale = opt.scale > 0 ? opt.scale : 1.15;
    x = opt.x != null ? opt.x : WW * 0.5;
    y = opt.y != null ? opt.y : WH * 0.55;
    vx = vy = 0; simT = 0; lastMoveAt = 0; hasPtr = false; ptrX = x; ptrY = y;
    grabbed = false; stateName = 'idle'; lastBase = ''; baseT = 0; queue.length = 0;
    lastLeftAt = -9; flipN = 0; flipT0 = 0; lastSegT = -9; lastDX = 0; lastDY = 0;
    return 'init-ok';
  }
  function resize(w, h, sc) {
    if (w > 0) W = w;
    if (h > 0) H = h;
    if (sc > 0) scale = sc;
    return 'ok';
  }
  function setSetting(k, v) {
    if (k === 'atlas') atlasOK = (String(v) === '1');
  }
  function setToy() { return 'none'; }
  function pointerDown() { return ''; }
  function pointerUp() { return ''; }

  function move(px, py, t) {
    if (hasPtr) {
      var mx = px - ptrX, my = py - ptrY;
      var md = Math.sqrt(mx * mx + my * my);
      if (md > 0.8) {
        wake();
        if (md > 10) {
          var nowT = simT;
          var dot = lastDX * mx + lastDY * my;
          var l2 = Math.sqrt(lastDX * lastDX + lastDY * lastDY);
          if (lastSegT >= 0 && nowT - lastSegT < 0.26 && l2 > 0 && dot < -0.15 * md * l2) {
            if (flipN === 0 || nowT - flipT0 > 1.0) { flipN = 1; flipT0 = nowT; } else flipN++;
            if (flipN >= 3 && !grabbed && queue.length === 0) {
              flipN = 0;
              playAnim(CFG.clips.shake.a, CFG.clips.shake.sec, true);
            }
          }
          lastSegT = nowT; lastDX = mx; lastDY = my;
        }
      }
    }
    ptrX = px; ptrY = py; hasPtr = true;
  }
  function press(side, px, py, t) {
    wake();
    if (grabbed) return true;
    queue.length = 0;
    if (side === 'left') {
      if (simT - lastLeftAt < 0.36) {
        lastLeftAt = -9;
        playSeq(CFG.seqDouble);
      } else {
        lastLeftAt = simT;
        playAnim(CFG.clips.clickL.a, CFG.clips.clickL.sec, false);
      }
    } else if (side === 'right') {
      playAnim(CFG.clips.clickR.a, CFG.clips.clickR.sec, false);
    } else {
      playAnim(CFG.clips.clickM.a, CFG.clips.clickM.sec, false);
    }
    return true;
  }
  function scroll(dx, dy, t) {
    wake();
    if (grabbed) return false;
    queue.length = 0;
    var up = dy !== 0 ? dy < 0 : dx < 0;
    var c = up ? CFG.clips.scrollUp : CFG.clips.scrollDown;
    playAnim(c.a, c.sec, false);
    return true;
  }
  function grabH(h, dy) {
    wake();
    grabbed = true; queue.length = 0; vx = 0; vy = 0;
    return true;
  }
  function drop() {
    if (!grabbed) return false;
    grabbed = false; wake();
    if (CFG.dropSeq) playSeq(CFG.dropSeq);
    return true;
  }

  function next(dt, draw) {
    if (!(dt > 0)) dt = 1 / 60;
    if (dt > 0.05) dt = 0.05;
    simT += dt;
    var D = W / 391.0, framePx = CFG.frame * CFG.zoom * D;
    var dx = ptrX - x, dy = ptrY - y, dist = Math.sqrt(dx * dx + dy * dy);

    var cur = null;
    if (queue.length > 0) {
      var q = queue[0];
      q.t += dt;
      if (q.t >= q.sec) {
        queue.shift();
        if (queue.length > 0) cur = queue[0];
      } else cur = q;
    }

    if (grabbed) {
      var kg = 1 - Math.exp(-dt * 16);
      x += dx * kg; y += dy * kg; vx = 0; vy = 0;
    } else if (cur) {
      var frq = Math.exp(-dt * 8);
      vx *= frq; vy *= frq;
      x += vx * dt; y += vy * dt;
    } else {
      var wantVX = 0, wantVY = 0;
      if (hasPtr) {
        var still = simT - lastMoveAt;
        var stopD = CFG.stopDist * D, nearD = CFG.nearDist * D;
        if (dist > stopD) {
          var sp = dist > 260 * D ? CFG.speed.run : (dist > 120 * D ? CFG.speed.brisk : CFG.speed.slow);
          wantVX = dx / dist * sp * D; wantVY = dy / dist * sp * D;
        } else if (dist < nearD && still < 0.5) {
          var rs = CFG.speed.reverse * D;
          var nx = dist > 1 ? dx / dist : 1, ny = dist > 1 ? dy / dist : 0;
          wantVX = -nx * rs; wantVY = -ny * rs;
        }
      }
      var kk = 1 - Math.exp(-dt * 6.5);
      vx += (wantVX - vx) * kk; vy += (wantVY - vy) * kk;
      if (wantVX === 0 && wantVY === 0) { var fr2 = Math.exp(-dt * 7); vx *= fr2; vy *= fr2; }
      x += vx * dt; y += vy * dt;
    }
    var mar = framePx * 0.42;
    x = clamp(x, mar, Math.max(mar, WW - mar));
    y = clamp(y, mar, Math.max(mar, WH - mar));

    var speed = Math.sqrt(vx * vx + vy * vy);
    var st = 'idle', baseName;
    if (grabbed) {
      baseName = CFG.clips.grab.a; st = 'grab';
    } else if (speed > 16 * D) {
      baseName = moveAnimName(); st = 'move';
    } else {
      var idleT = simT - lastMoveAt;
      if (idleT > CFG.sleepAfter) { baseName = CFG.clips.sleep.a; st = 'sleep'; }
      else if (idleT > CFG.restAfter) { baseName = CFG.clips.rest.a; st = 'rest'; }
      else { baseName = CFG.clips.idle.a; st = 'idle'; }
    }
    if (baseName !== lastBase) { lastBase = baseName; baseT = 0; } else baseT += dt;

    var usedName, frame;
    if (cur) { usedName = cur.name; frame = frameOf(cur.name, cur.t, cur.loop); st = 'play'; }
    else { usedName = baseName; frame = frameOf(baseName, baseT, true); }

    if (draw === false) return 'skip';
    var ox = previewMode ? 0 : Math.round(x - W * 0.5);
    var oy = previewMode ? 0 : Math.round(y - H * 0.5);
    var an = CFG.anims[usedName];
    var idx = an.row * CFG.cols + frame;
    var n = 0;
    buf[n++] = 12; buf[n++] = idx; buf[n++] = x - ox; buf[n++] = y - oy; buf[n++] = framePx; buf[n++] = framePx; buf[n++] = 1; buf[n++] = 0;
    stateName = st;
    return stateName + '|' + Math.round(x) + '|' + Math.round(y) + '|' + Math.round((W / 340) * 1000) / 1000 + '|0|0|' + ox + '|' + oy + '|' + W + '|' + H + '|' + n + '|none,0,0,0,0,0,0';
  }

  var evLog = [];
  globalThis.__rt = {
    f32buf: buf.buffer,
    btoybuf: new Float32Array(8).buffer,
    init: init, resize: resize, next: next, setToy: setToy, setSetting: setSetting,
    move: move, press: press, scroll: scroll, grabH: grabH, drop: drop,
    pointerDown: pointerDown, pointerUp: pointerUp,
    meow: function () { return false; },
    trigger: function () { return false; },
    state: function () { return stateName; },
    events: function () { var s = evLog.join(','); evLog.length = 0; return s; },
    size: function () { return [W, H]; },
    toyInfo: function () { return JSON.stringify({ toy: 'none', atlas: atlasOK, state: stateName }); }
  };
})();

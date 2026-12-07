'use strict';
/*
 * world.js — エンティティ（主人公・スライム・妖精・小物）と、シーン全体の描画パイプライン
 *
 * 描画順:
 *   1. 地面
 *   2. 影レイヤー（白で初期化 → 各影を darken 合成）→ 地面に multiply で 1 回だけ重ねる
 *   3. スプライト（足元 y でソート、lift だけ上に描く）
 *   4. 夜ならライトマップ（環境光 + 光源の放射グラデーション）を multiply
 *   5. デバッグ表示（高解像度オーバーレイ）
 */
const World = (() => {
  let S = null;
  const allFrames = [];

  function init() {
    S = Art.buildSprites();
    for (const v of Object.values(S)) (Array.isArray(v) ? v : [v]).forEach(f => allFrames.push(f));
    Shadows.rebuildSilhouettes(allFrames);
    return S;
  }
  const refreshShade = () => Shadows.rebuildSilhouettes(allFrames);

  // ---------------- エンティティ ----------------
  // 負の値でも正しく回る剰余（フレーム番号用）
  const wrap = (v, n) => ((Math.floor(v) % n) + n) % n;

  function base(kind, x, y, frame, blob) {
    return { kind, fx: x, fy: y, x: Math.round(x), y: Math.round(y), lift: 0, liftF: 0, facing: 1, t: 0, frame, blob, update() {} };
  }

  // ai: 'player'（キー操作 + 放置で自動）/ 'hop'（その場ジャンプ）/ 'still' / 'patrol'
  function player(x, y, ai = 'player', opts = {}) {
    const e = base('player', x, y, S.wandererIdle[0], { rx: 10.4, ry: 4.0 });
    Object.assign(e, { ai, vz: 0, idle: 0, target: null, nextJump: 1.5, hopPeriod: opts.hopPeriod || 1.6, hopPhase: opts.hopPhase || 0, debug: true, player: true });
    e.update = function (dt, world) {
      this.t += dt;
      let dx = 0, dy = 0, jump = false;
      const inp = world.input;
      if (this.ai === 'player' && inp) {
        dx = inp.dx; dy = inp.dy; jump = inp.jump;
        inp.jump = false;
        const manual = !!(dx || dy || jump);
        if (manual) { this.idle = 0; this.target = null; this.pause = 0; } else this.idle += dt;
        // 自動操作は「キー入力がないとき」だけ。入力があれば必ず手動が優先
        if (!manual && (world.auto || this.idle > 4)) {
          // 自動操作: ランダムな目的地へ歩き、ときどきジャンプ
          if (!this.target || Math.hypot(this.target[0] - this.fx, this.target[1] - this.fy) < 3) {
            this.target = this.target && world.rnd() < 0.35 ? null : [30 + world.rnd() * (world.w - 60), 70 + world.rnd() * (world.h - 85)];
            if (!this.target) this.pause = 0.6 + world.rnd();
          }
          if (this.pause > 0) { this.pause -= dt; if (this.pause <= 0) this.target = null; }
          else if (this.target) {
            const tx = this.target[0] - this.fx, ty = this.target[1] - this.fy, d = Math.hypot(tx, ty);
            dx = tx / d; dy = ty / d;
          }
          this.nextJump -= dt;
          if (this.nextJump <= 0) { jump = true; this.nextJump = 1.4 + world.rnd() * 2.2; }
        }
      } else if (this.ai === 'hop') {
        const ph = (this.t + this.hopPhase) % this.hopPeriod;
        if (ph < dt && this.lift === 0) jump = true;
      } else if (this.ai === 'patrol') {
        dx = Math.sin(this.t * 0.6) > 0 ? 1 : -1;
        if ((this.t % 2.2) < dt) jump = true;
      }
      const len = Math.hypot(dx, dy);
      if (len > 1) { dx /= len; dy /= len; }
      const speed = 44;
      this.fx = Math.max(10, Math.min(world.w - 10, this.fx + dx * speed * dt));
      this.fy = Math.max(world.minY || 40, Math.min(world.h - 4, this.fy + dy * speed * 0.8 * dt));
      if (dx > 0.1) this.facing = 1; else if (dx < -0.1) this.facing = -1;
      // ジャンプの物理（lift は地面からの高さ。位置 y とは独立）
      if (jump && this.liftF === 0) this.vz = 118;
      if (this.liftF > 0 || this.vz > 0) {
        this.vz -= 345 * dt;
        this.liftF = Math.max(0, this.liftF + this.vz * dt);
        if (this.liftF === 0) this.vz = 0;
      }
      this.x = Math.round(this.fx); this.y = Math.round(this.fy); this.lift = Math.round(this.liftF);
      if (this.liftF > 0) this.frame = S.wandererJump[0];
      else if (len > 0.1) this.frame = S.wandererWalk[wrap(this.t * 10, 6)];
      else this.frame = S.wandererIdle[wrap(this.t * 3.5, 4)];
    };
    return e;
  }

  function slime(x, y) {
    const e = base('slime', x, y, S.slime[0], { rx: 9, ry: 3.2 });
    Object.assign(e, { state: 'rest', timer: 0.5, home: [x, y], from: null, to: null, debug: true });
    e.update = function (dt, world) {
      this.t += dt; this.timer -= dt;
      if (this.state === 'rest') {
        this.frame = (this.t % 3) < 0.15 ? S.slimeBlink : S.slime[wrap(this.t * 2, 2) ? 0 : 4];
        if (this.timer <= 0) {
          this.state = 'hop'; this.timer = 0.62; this.from = [this.fx, this.fy];
          const a = world.rnd() * Math.PI * 2;
          const tx = Math.max(this.home[0] - 50, Math.min(this.home[0] + 50, this.fx + Math.cos(a) * 26));
          const ty = Math.max(this.home[1] - 18, Math.min(this.home[1] + 18, this.fy + Math.sin(a) * 12));
          this.to = [tx, ty];
          this.facing = tx >= this.fx ? 1 : -1;
        }
      } else if (this.state === 'hop') {
        const p = 1 - this.timer / 0.62;
        this.fx = this.from[0] + (this.to[0] - this.from[0]) * p;
        this.fy = this.from[1] + (this.to[1] - this.from[1]) * p;
        this.liftF = Math.sin(Math.min(1, p) * Math.PI) * 16;
        this.frame = p < 0.15 ? S.slime[1] : S.slime[2];
        if (this.timer <= 0) { this.state = 'land'; this.timer = 0.18; this.liftF = 0; }
      } else {
        this.frame = S.slime[3];
        if (this.timer <= 0) { this.state = 'rest'; this.timer = 0.9 + world.rnd() * 1.6; }
      }
      this.x = Math.round(this.fx); this.y = Math.round(this.fy); this.lift = Math.round(this.liftF);
    };
    return e;
  }

  function wisp(cx, cy) {
    const e = base('wisp', cx, cy, S.wisp[0], { rx: 6, ry: 2.4 });
    e.debug = true; e.glow = true;
    e.update = function (dt) {
      this.t += dt;
      const nx = cx + Math.cos(this.t * 0.7) * 34, ny = cy + Math.sin(this.t * 0.7) * 14;
      this.facing = nx >= this.fx ? 1 : -1;
      this.fx = nx; this.fy = ny;
      this.liftF = 17 + Math.sin(this.t * 2.3) * 5;
      this.x = Math.round(this.fx); this.y = Math.round(this.fy); this.lift = Math.round(this.liftF);
      this.frame = S.wisp[wrap(this.t * 9, 4)];
    };
    return e;
  }

  // 静的な小物。blob の大きさは見た目の足元の幅から決める
  function prop(kind, idx, x, y) {
    const frames = S[kind];
    const BLOB = { oak: { rx: 15, ry: 5 }, pine: { rx: 9, ry: 3.6 }, rock: { rx: 10, ry: 3.6 }, bush: { rx: 13, ry: 4 } };
    return base(kind, x, y, frames[idx % frames.length], BLOB[kind]);
  }

  function makeLight(x, y) {
    return { x, y, h: 22, t: 0, frame: S.lantern[0], flick: 1 };
  }

  function updateScene(scene, dt) {
    scene.time += dt;
    for (const e of scene.entities) e.update(dt, scene);
    const L = scene.light;
    if (L) {
      L.t += dt;
      if (L.orbit) {
        // follow が指定されていればそのエンティティの周りを回る
        const o = L.orbit, cx = o.follow ? o.follow.fx : o.cx, cy = o.follow ? o.follow.fy - 6 : o.cy;
        L.x = cx + Math.cos(L.t * o.speed) * o.rx;
        L.y = cy + Math.sin(L.t * o.speed) * o.ry;
      }
      L.h = 22 + Math.sin(L.t * 2) * 2;
      L.flick = 1 + Math.sin(L.t * 17) * 0.02 + Math.sin(L.t * 7.3) * 0.03;
      L.frame = S.lantern[wrap(L.t * 8, 4)];
    }
  }

  // ---------------- 描画 ----------------
  const layers = new Map();
  function getLayer(key, w, h) {
    let c = layers.get(key);
    if (!c || c.width !== w || c.height !== h) {
      c = document.createElement('canvas'); c.width = w; c.height = h;
      layers.set(key, c);
    }
    return c;
  }

  function lightOf(scene) { return scene.light || { x: scene.w * 0.25, y: 0 }; }

  // 1 体分の影を描く（opts とエンティティ個別の上書きを解決）
  function drawShadow(lctx, ctx, scene, e, opts) {
    const mode = e.mode || opts.mode;
    const black = e.black ?? opts.black;
    const child = e.child ?? opts.child;
    const dbl = e.double ?? opts.double;
    // 失敗例「影を子ノードにする」: 影も一緒に持ち上がってしまう
    const se = child ? Object.assign(Object.create(e), { y: e.y - e.lift, lift: 0 }) : e;
    const target = black ? ctx : lctx;
    const img = black ? e.frame.silBlack : e.frame.sil;
    const color = black ? '#000' : Shadows.shadeCss();
    const a = black ? 0.45 : 1;
    if (black) target.globalCompositeOperation = 'source-over';
    if (mode === 'blob') Shadows.blob(target, se, color, a);
    else if (mode === 'drop') Shadows.drop(target, se, img, a);
    else if (mode === 'skewed') {
      const k = Shadows.staticSkew(se);
      Shadows.skew(target, se, img, k.sx, k.sy, a);
    } else if (mode === 'dynamic') {
      const k = Shadows.dynamicSkew(se, lightOf(scene));
      if (k.strength > 0) Shadows.skew(target, se, img, k.sx, k.sy, a * k.strength);
    }
    if (dbl && (mode === 'skewed' || mode === 'dynamic')) Shadows.blob(target, se, color, a);
  }

  function renderScene(ctx, scene, opts) {
    const { w, h } = scene;
    ctx.imageSmoothingEnabled = false;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.drawImage(scene.ground, 0, 0);

    // --- 影レイヤー ---
    const layer = getLayer('shadow' + w + 'x' + h, w, h);
    const lctx = layer.getContext('2d');
    lctx.imageSmoothingEnabled = false;
    lctx.globalCompositeOperation = 'source-over';
    lctx.fillStyle = '#fff';
    lctx.fillRect(0, 0, w, h);
    // darken = 重なった部分は濃い方を採用（影が二重に濃くならない）
    lctx.globalCompositeOperation = opts.stack ? 'multiply' : 'darken';
    for (const e of scene.entities) if (e.blob) drawShadow(lctx, ctx, scene, e, opts);
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(layer, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    // --- スプライト（足元 y でソート） ---
    const sorted = scene.entities.slice().sort((a, b) => a.y - b.y || a.x - b.x);
    for (const e of sorted) Shadows.drawFrame(ctx, e.frame.canvas, e.x, e.y - e.lift, e.facing, e.frame);

    const L = scene.light;
    const showLight = L && (opts.mode === 'dynamic' || opts.night || scene.alwaysLight);
    if (showLight) Shadows.drawFrame(ctx, L.frame.canvas, Math.round(L.x), Math.round(L.y - L.h) + 9, 1, L.frame);

    // --- 夜: ライトマップを乗算 ---
    if (opts.night) {
      const lm = getLayer('light' + w + 'x' + h, w, h);
      const m = lm.getContext('2d');
      m.globalCompositeOperation = 'source-over';
      m.fillStyle = 'rgb(48,54,104)';
      m.fillRect(0, 0, w, h);
      m.globalCompositeOperation = 'lighter';
      const glow = (x, y, r, c0, c1) => {
        const g = m.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, c0); g.addColorStop(0.45, c1); g.addColorStop(1, 'rgba(0,0,0,0)');
        m.fillStyle = g; m.fillRect(x - r, y - r, r * 2, r * 2);
      };
      if (L) glow(L.x, L.y - L.h * 0.5, 160 * L.flick, 'rgba(255,214,150,1)', 'rgba(220,140,70,0.45)');
      for (const e of scene.entities) if (e.glow) glow(e.x, e.y - e.lift - 10, 38, 'rgba(150,210,255,0.8)', 'rgba(80,130,220,0.25)');
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(lm, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      const halo = (x, y, r, c) => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, c); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
      };
      if (showLight) halo(L.x, L.y - L.h + 1, 16, 'rgba(255,200,110,0.55)');
      for (const e of scene.entities) if (e.glow) halo(e.x, e.y - e.lift - 10, 9, 'rgba(255,230,150,0.5)');
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  // ---------------- デバッグ表示（高解像度オーバーレイ） ----------------
  // view: { s: 拡大率, ox, oy: ワールド座標のどこを左上に置くか, px, py: オーバーレイ上のオフセット }
  function drawDebug(o, scene, opts, view, labels = true) {
    const s = view.s;
    const X = x => (x - view.ox) * s + view.px;
    const Y = y => (y - view.oy) * s + view.py;
    o.save();
    o.lineWidth = 1.5;
    o.font = `600 ${Math.round(s * 4.2)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    o.textBaseline = 'top';
    const tag = (text, x, y, color) => {
      const m = o.measureText(text);
      // オーバーレイの端からはみ出さないように寄せる
      x = Math.max(4, Math.min(o.canvas.width - m.width - 6, x));
      y = Math.max(4, Math.min(o.canvas.height - s * 4.2 - 4, y));
      o.fillStyle = 'rgba(12,10,24,0.78)';
      o.fillRect(x - 3, y - 2, m.width + 6, s * 4.2 + 4);
      o.fillStyle = color; o.fillText(text, x, y);
    };
    const L = scene.light;
    if (L && (opts.mode === 'dynamic' || opts.night)) {
      o.strokeStyle = '#ffb347'; o.setLineDash([4, 3]);
      o.beginPath(); o.ellipse(X(L.x), Y(L.y), 6 * s / 3 + 4, 2.5 * s / 3 + 2, 0, 0, Math.PI * 2); o.stroke();
      o.beginPath(); o.moveTo(X(L.x), Y(L.y)); o.lineTo(X(L.x), Y(L.y - L.h + 6)); o.stroke();
      o.setLineDash([]);
    }
    for (const e of scene.entities) {
      if (!e.debug) continue;
      const mode = e.mode || opts.mode;
      const ax = X(e.x + 0.5), ay = Y(e.y);
      // 足元アンカー
      o.strokeStyle = '#ff4fd8';
      o.beginPath(); o.moveTo(ax - 6, ay); o.lineTo(ax + 6, ay); o.moveTo(ax, ay - 6); o.lineTo(ax, ay + 6); o.stroke();
      if (e.lift > 0) {
        o.strokeStyle = '#ffe14f'; o.setLineDash([3, 3]);
        o.beginPath(); o.moveTo(ax, ay); o.lineTo(ax, Y(e.y - e.lift)); o.stroke(); o.setLineDash([]);
        if (labels && e.player) tag(`lift ${e.lift}`, ax + 6, Y(e.y - e.lift / 2) - 6, '#ffe14f');
      }
      if (mode === 'blob') {
        const b = Shadows.blobShape(e);
        o.strokeStyle = '#4fe3ff';
        o.beginPath(); o.ellipse(X(b.cx), Y(b.cy), b.rx * s, b.ry * s, 0, 0, Math.PI * 2); o.stroke();
        if (labels && e.player) tag(`rx ${b.rx.toFixed(1)} ry ${b.ry.toFixed(1)} α ${b.alpha.toFixed(2)}`, X(b.cx - b.rx), Y(b.cy + b.ry) + 6, '#4fe3ff');
      } else if (mode === 'drop') {
        const off = Shadows.dropOffset(e);
        o.strokeStyle = '#4fe3ff';
        o.beginPath(); o.moveTo(ax, ay + 4); o.lineTo(ax + off * s, ay + 4);
        o.lineTo(ax + off * s - 5, ay); o.moveTo(ax + off * s, ay + 4); o.lineTo(ax + off * s - 5, ay + 8); o.stroke();
        if (labels && e.player) tag(`offset +${off}px`, ax, ay + 12, '#4fe3ff');
      } else if (mode === 'skewed' || mode === 'dynamic') {
        const k = mode === 'skewed' ? Shadows.staticSkew(e) : Shadows.dynamicSkew(e, lightOf(scene));
        const f = e.frame;
        const x0 = e.facing > 0 ? -f.footX : -(f.w - f.footX - 1);
        const x1 = x0 + f.w;
        // 影のフレーム矩形がどう変形されたかを格子で描く
        const P = (xl, yl) => [X(e.x + xl - k.sx * yl + e.lift * k.sx), Y(e.y - k.sy * yl + e.lift * k.sy)];
        o.strokeStyle = 'rgba(79,227,255,0.85)';
        o.beginPath();
        for (let yl = 0; yl >= -f.h; yl -= 8) { const a = P(x0, yl), b = P(x1, yl); o.moveTo(...a); o.lineTo(...b); }
        const c0 = P(x0, 0), c1 = P(x1, 0), c2 = P(x1, -f.h), c3 = P(x0, -f.h);
        o.moveTo(...c0); o.lineTo(...c3); o.moveTo(...c1); o.lineTo(...c2);
        o.stroke();
        if (mode === 'dynamic' && L) {
          o.strokeStyle = 'rgba(255,179,71,0.9)';
          o.beginPath(); o.moveTo(X(L.x), Y(L.y)); o.lineTo(ax, Y(e.y - 3)); o.stroke();
        }
        if (labels && e.player) tag(`sx ${k.sx.toFixed(2)} sy ${k.sy.toFixed(2)}`, Math.max(c2[0], c1[0]) + 6, Math.min(c2[1], c1[1]) - 2, '#4fe3ff');
      }
    }
    o.restore();
  }

  function createScene(w, h, ground, entities, light) {
    return { w, h, ground, entities, light, time: 0, input: null, auto: false, rnd: Art.rng(4242), minY: 40 };
  }

  return { init, refreshShade, player, slime, wisp, prop, makeLight, updateScene, renderScene, drawDebug, createScene, get sprites() { return S; } };
})();

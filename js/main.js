'use strict';
// main.js — UI・メインステージ・解説カード・キャプチャ用 API
(() => {
  const params = new URLSearchParams(location.search);
  const CAPTURE = params.get('capture') === '1';
  let lang = params.get('lang') === 'en' ? 'en' : (localStorage.getItem('lab-lang') || 'ja');
  if (params.get('lang')) lang = params.get('lang') === 'en' ? 'en' : 'ja';
  const T = () => I18N[lang];

  World.init();

  const opts = {
    mode: params.get('mode') || 'skewed',
    night: params.get('night') === '1',
    debug: params.get('debug') !== '0',
    auto: params.get('auto') === '1' || CAPTURE,
    black: false, child: false, double: false, stack: false,
  };

  // ---------------- メインステージ ----------------
  const W = 384, H = 216, OS = 3;
  const stage = document.getElementById('stage');
  const sctx = stage.getContext('2d');
  const overlay = document.getElementById('stageOverlay');
  const octx = overlay.getContext('2d');

  const P = (kind, i, x, y) => World.prop(kind, i, x, y);
  const hero = World.player(192, 150, 'player');
  const main = World.createScene(W, H, Art.ground(W, H, 7, 'meadow'), [
    hero,
    World.slime(110, 178), World.slime(300, 150),
    World.wisp(282, 96),
    P('oak', 0, 72, 98), P('pine', 0, 342, 86), P('pine', 1, 22, 210), P('oak', 1, 362, 214),
    P('rock', 0, 152, 96), P('rock', 1, 232, 200), P('bush', 0, 210, 90), P('bush', 1, 54, 168),
  ], World.makeLight(258, 122));
  main.minY = 64;
  main.input = { dx: 0, dy: 0, jump: false };

  const compareBuf = document.createElement('canvas');
  compareBuf.width = W; compareBuf.height = H;
  const cbctx = compareBuf.getContext('2d');
  const MODES = ['blob', 'drop', 'skewed', 'dynamic'];

  function renderMain() {
    octx.clearRect(0, 0, overlay.width, overlay.height);
    if (opts.mode !== 'compare') {
      World.renderScene(sctx, main, opts);
      if (opts.debug) World.drawDebug(octx, main, opts, { s: OS, ox: 0, oy: 0, px: 0, py: 0 });
      return;
    }
    // 4 分割比較: 同じシーンを 4 手法で描き、主人公の周囲 192x108 を切り出す
    const cw = W / 2, ch = H / 2;
    const cx = Math.max(0, Math.min(W - cw, hero.x - cw / 2));
    const cy = Math.max(0, Math.min(H - ch, hero.y - ch * 0.62));
    MODES.forEach((m, i) => {
      const qx = (i % 2) * cw, qy = Math.floor(i / 2) * ch;
      const o = Object.assign({}, opts, { mode: m });
      World.renderScene(cbctx, main, o);
      sctx.drawImage(compareBuf, cx, cy, cw, ch, qx, qy, cw, ch);
      octx.save();
      octx.beginPath(); octx.rect(qx * OS, qy * OS, cw * OS, ch * OS); octx.clip();
      if (opts.debug) World.drawDebug(octx, main, o, { s: OS, ox: cx, oy: cy, px: qx * OS, py: qy * OS }, false);
      octx.font = '700 22px system-ui, sans-serif';
      const label = { blob: 'Blob', drop: 'Drop', skewed: 'Skewed', dynamic: 'Dynamic' }[m];
      const tw = octx.measureText(label).width;
      octx.fillStyle = 'rgba(12,10,24,0.75)';
      octx.fillRect(qx * OS + 10, qy * OS + 10, tw + 20, 34);
      octx.fillStyle = '#fff'; octx.textBaseline = 'middle';
      octx.fillText(label, qx * OS + 20, qy * OS + 28);
      octx.restore();
    });
    octx.fillStyle = '#12101c';
    octx.fillRect(cw * OS - 2, 0, 4, H * OS); octx.fillRect(0, ch * OS - 2, W * OS, 4);
    main._crop = { cx, cy, cw, ch };
  }

  // ---------------- 解説カード ----------------
  const cards = [];
  function makeCard(container, id, w, h, scene, cardOpts, { text, debug = true, labels = null }) {
    const el = document.createElement('article');
    el.className = 'card';
    el.innerHTML = `<div class="card-canvas" style="aspect-ratio:${w}/${h}"><canvas width="${w}" height="${h}"></canvas><canvas width="${w * OS}" height="${h * OS}"></canvas></div>
      <div class="card-body"><h3></h3><div class="tagline"></div><p class="desc"></p><pre></pre><div class="pros"></div></div>`;
    container.appendChild(el);
    const [cv, ov] = el.querySelectorAll('canvas');
    const card = { id, el, w, h, scene, opts: cardOpts, text, debug, labels, ctx: cv.getContext('2d'), octx: ov.getContext('2d'), cv, ov };
    cards.push(card);
    return card;
  }
  function renderCard(c) {
    World.renderScene(c.ctx, c.scene, c.opts);
    const o = c.octx;
    o.clearRect(0, 0, c.ov.width, c.ov.height);
    if (c.debug) World.drawDebug(o, c.scene, c.opts, { s: OS, ox: 0, oy: 0, px: 0, py: 0 }, !c.labels);
    if (c.labels) {
      const [l, r] = c.labels().map(k => T()[k]);
      o.fillStyle = '#12101c'; o.fillRect(c.ov.width / 2 - 2, 0, 4, c.ov.height);
      o.font = '700 17px system-ui, sans-serif'; o.textBaseline = 'middle';
      [[l, 10], [r, c.ov.width / 2 + 10]].forEach(([t, x]) => {
        const tw = o.measureText(t).width;
        const y = c.ov.height - 40;
        o.fillStyle = 'rgba(12,10,24,0.78)'; o.fillRect(x, y, tw + 18, 30);
        o.fillStyle = '#fff'; o.fillText(t, x + 9, y + 15);
      });
    }
  }
  function applyCardText(c) {
    const src = c.text();
    const q = s => c.el.querySelector(s);
    q('h3').textContent = src.title;
    q('.tagline').textContent = src.tag || '';
    q('.desc').textContent = src.desc;
    q('pre').textContent = src.code || '';
    q('pre').style.display = src.code ? '' : 'none';
    q('.pros').textContent = src.pros || '';
  }

  const techBox = document.getElementById('techCards');
  const pitBox = document.getElementById('pitCards');
  const smallGround = Art.ground(128, 80, 21, 'grass');
  const techScene = (mode, extra = {}) => {
    const p = World.player(50, 64, extra.ai || 'hop', { hopPeriod: 1.8 });
    const ents = [p, World.prop('bush', 0, 100, 44), World.prop('rock', 1, 98, 74)];
    ents[1].debug = ents[2].debug = false;
    const s = World.createScene(128, 80, smallGround, ents, World.makeLight(64, 40));
    if (extra.orbit) s.light.orbit = extra.orbit;
    return s;
  };
  for (const m of MODES) {
    const extra = m === 'dynamic' ? { ai: 'still', orbit: { cx: 54, cy: 54, rx: 46, ry: 20, speed: 0.9 } } : {};
    makeCard(techBox, m, 128, 80, techScene(m, extra), { mode: m, night: m === 'dynamic' }, { text: () => T().cards[m] });
  }

  // 失敗例カード（左右で比較）
  const bandGround = Art.ground(192, 80, 33, 'band');
  const grassWide = Art.ground(192, 80, 45, 'grass');
  {
    const L1 = World.player(28, 52, 'still'), L2 = World.prop('rock', 0, 52, 62), L3 = World.prop('bush', 1, 70, 46);
    const R1 = World.player(124, 52, 'still'), R2 = World.prop('rock', 0, 148, 62), R3 = World.prop('bush', 1, 166, 46);
    [L1, L2, L3].forEach(e => { e.black = true; });
    [L1, L2, L3, R1, R2, R3].forEach(e => { e.debug = false; });
    const s = World.createScene(192, 80, bandGround, [L1, L2, L3, R1, R2, R3], null);
    makeCard(pitBox, 'pit-black', 192, 80, s, { mode: 'skewed' }, { text: () => T().pits.black, debug: false, labels: () => ['lblBlack', 'lblMul'] });
  }
  {
    const a = World.player(48, 66, 'hop', { hopPeriod: 1.5 }), b = World.player(144, 66, 'hop', { hopPeriod: 1.5 });
    b.child = true;
    const s = World.createScene(192, 80, grassWide, [a, b], null);
    makeCard(pitBox, 'pit-child', 192, 80, s, { mode: 'blob' }, { text: () => T().pits.child, debug: true, labels: () => ['lblOk', 'lblChild'] });
  }
  {
    const a = World.player(46, 60, 'still'), b = World.player(142, 60, 'still');
    b.double = true; a.debug = b.debug = false;
    const s = World.createScene(192, 80, grassWide, [a, b], null);
    makeCard(pitBox, 'pit-double', 192, 80, s, { mode: 'skewed' }, { text: () => T().pits.double, debug: false, labels: () => ['lblSingle', 'lblDouble'] });
  }
  // カードの "debug" ラベルはタグ表示の対象（player フラグ）にだけ出る
  cards.forEach(c => c.scene.entities.forEach(e => { if (e.kind !== 'player') e.player = false; }));

  // ---------------- i18n ----------------
  function applyLang() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const v = T()[el.dataset.i18n];
      if (typeof v === 'string') el.textContent = v;
    });
    document.querySelectorAll('.lang button').forEach(b => b.classList.toggle('on', b.dataset.lang === lang));
    cards.forEach(applyCardText);
  }
  document.querySelectorAll('.lang button').forEach(b => b.addEventListener('click', () => {
    lang = b.dataset.lang; localStorage.setItem('lab-lang', lang); applyLang();
  }));

  // ---------------- コントロール ----------------
  const seg = document.getElementById('modeSeg');
  function syncUI() {
    seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.mode === opts.mode));
    const map = { optNight: 'night', optDebug: 'debug', optAuto: 'auto', optBlack: 'black', optChild: 'child', optDouble: 'double', optStack: 'stack' };
    for (const [id, k] of Object.entries(map)) document.getElementById(id).checked = !!opts[k];
  }
  seg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    opts.mode = b.dataset.mode; syncUI();
  });
  const checks = { optNight: 'night', optDebug: 'debug', optAuto: 'auto', optBlack: 'black', optChild: 'child', optDouble: 'double', optStack: 'stack' };
  for (const [id, k] of Object.entries(checks)) document.getElementById(id).addEventListener('change', e => { opts[k] = e.target.checked; });

  const SP = Shadows.params;
  const sliders = [['pKx', 'skewKx', 2], ['pKy', 'skewKy', 2], ['pReach', 'skewReach', 0], ['pDrop', 'dropOffset', 0]];
  for (const [id, key, dec] of sliders) {
    const el = document.getElementById(id), out = el.nextElementSibling;
    const upd = () => { SP[key] = parseFloat(el.value); out.textContent = SP[key].toFixed(dec); };
    el.addEventListener('input', upd); upd();
  }
  const shadeEl = document.getElementById('pShade');
  const shadeOut = shadeEl.nextElementSibling;
  const updShade = () => {
    const n = parseInt(shadeEl.value.slice(1), 16);
    SP.shade = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    shadeOut.textContent = SP.shade.map(v => v.toFixed(2)).join(' ');
    World.refreshShade();
  };
  shadeEl.addEventListener('input', updShade);
  shadeOut.textContent = SP.shade.map(v => v.toFixed(2)).join(' ');

  // キーボード
  const keys = new Set();
  const KEYMAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down' };
  // e.code が取れない環境（IME 中など）向けに e.key でも判定する
  const KEYMAP2 = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', a: 'left', d: 'right', w: 'up', s: 'down', A: 'left', D: 'right', W: 'up', S: 'down' };
  const keyOf = e => KEYMAP[e.code] || KEYMAP2[e.key];
  // 短いタップでも最低数フレームは動くように、押された瞬間を記録しておく
  const tapped = new Map();
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') return;
    const k = keyOf(e);
    if (k) { keys.add(k); tapped.set(k, 0.12); e.preventDefault(); }
    if (e.code === 'Space' || e.key === ' ') { main.input.jump = true; e.preventDefault(); }
  });
  addEventListener('keyup', e => { const k = keyOf(e); if (k) keys.delete(k); });
  addEventListener('blur', () => keys.clear());
  // タッチ用パッド
  document.querySelectorAll('#pad button').forEach(b => {
    const k = b.dataset.k;
    b.addEventListener('pointerdown', e => { e.preventDefault(); if (k === 'jump') main.input.jump = true; else { keys.add(k); tapped.set(k, 0.12); } });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => b.addEventListener(t, () => keys.delete(k)));
  });

  // ステージのクリック / ドラッグで光源を移動
  const stageBox = document.getElementById('stageBox');
  let dragging = false;
  const moveLight = e => {
    const r = stageBox.getBoundingClientRect();
    let x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H;
    if (opts.mode === 'compare' && main._crop) {
      const { cx, cy, cw, ch } = main._crop;
      x = cx + (x % cw); y = cy + (y % ch);
    }
    main.light.x = Math.max(4, Math.min(W - 4, x));
    main.light.y = Math.max(26, Math.min(H - 2, y + main.light.h * 0.6));
  };
  stageBox.addEventListener('pointerdown', e => { dragging = true; stageBox.setPointerCapture(e.pointerId); moveLight(e); });
  stageBox.addEventListener('pointermove', e => { if (dragging) moveLight(e); });
  stageBox.addEventListener('pointerup', () => { dragging = false; });

  // ---------------- ループ ----------------
  function step(dt) {
    const on = k => keys.has(k) || tapped.has(k);
    main.input.dx = (on('right') ? 1 : 0) - (on('left') ? 1 : 0);
    main.input.dy = (on('down') ? 1 : 0) - (on('up') ? 1 : 0);
    for (const [k, t] of tapped) { if (t - dt <= 0) tapped.delete(k); else tapped.set(k, t - dt); }
    main.auto = opts.auto;
    World.updateScene(main, dt);
    for (const c of cards) World.updateScene(c.scene, dt);
  }
  function render() {
    renderMain();
    for (const c of cards) renderCard(c);
  }

  syncUI();
  applyLang();
  // 起動直後から主人公が歩き回るようにする（キー入力で即座に手動操作へ）
  hero.idle = 99;
  if (params.get('ui') === '0') document.body.classList.add('bare');

  if (!CAPTURE) {
    let last = performance.now();
    const visible = new Set(cards);
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(es => es.forEach(en => {
        const c = cards.find(k => k.el === en.target);
        if (en.isIntersecting) visible.add(c); else visible.delete(c);
      }));
      cards.forEach(c => io.observe(c.el));
    }
    const loop = now => {
      // 先に次フレームを予約しておき、1 フレームで例外が出てもループを止めない
      requestAnimationFrame(loop);
      // rAF の時刻は起動時の performance.now() より前になることがあるので負の dt を防ぐ
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = Math.max(last, now);
      try {
        step(dt);
        renderMain();
        for (const c of visible) renderCard(c);
      } catch (err) { showError(err); }
    };
    requestAnimationFrame(loop);
  } else {
    render();
  }

  // ---------------- キャプチャ用 API（README 用画像の生成に使用） ----------------
  function composite(pix, ov, scale = OS) {
    const c = document.createElement('canvas');
    c.width = pix.width * scale; c.height = pix.height * scale;
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.drawImage(pix, 0, 0, c.width, c.height);
    x.imageSmoothingEnabled = true;
    x.drawImage(ov, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  }
  window.__lab = {
    opts, main, hero, cards, Shadows, World,
    set(o) { Object.assign(opts, o); syncUI(); render(); },
    setLang(l) { lang = l; applyLang(); render(); },
    step(sec, n = 1) { for (let i = 0; i < n; i++) step(sec); render(); },
    snapStage(scale) { return composite(stage, overlay, scale); },
    snapCard(id, scale) { const c = cards.find(k => k.id === id); return composite(c.cv, c.ov, scale); },
  };
})();

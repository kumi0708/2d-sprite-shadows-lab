'use strict';
/*
 * art.js — 手続き生成ピクセルアート
 * 外部画像を一切使わず、キャラクター・木・岩・地面をすべてコードで描く。
 * 光源は「左上」で統一しており、スプライトの陰影と影の方向が一致するようにしている。
 */
const Art = (() => {
  // ---- シード付き乱数（mulberry32） ----
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const colorCache = new Map();
  function parseHex(hex) {
    let c = colorCache.get(hex);
    if (!c) {
      const n = parseInt(hex.slice(1), 16);
      c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      colorCache.set(hex, c);
    }
    return c;
  }

  // 2x2 Bayer 行列（陰影の境界をディザでなじませる）
  const BAYER = [[-0.05, 0.02], [0.05, -0.02]];

  // ---- 1px 単位で描くためのグリッド ----
  class PixelGrid {
    constructor(w, h) { this.w = w; this.h = h; this.px = new Array(w * h).fill(null); }
    set(x, y, c) {
      x = Math.floor(x); y = Math.floor(y);
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
      this.px[y * this.w + x] = c;
    }
    get(x, y) {
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null;
      return this.px[y * this.w + x];
    }
    rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
    ellipse(cx, cy, rx, ry, c) {
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
        for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
          const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
          if (dx * dx + dy * dy <= 1) this.set(x, y, c);
        }
    }
    line(x0, y0, x1, y1, c, thick = 1) {
      x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
      const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      let err = dx + dy;
      for (;;) {
        this.rect(x0, y0, thick, thick, c);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    }
    // 球体ライティング風の陰影付き楕円。cols = [暗, 基本, 明, ハイライト]
    shadedEllipse(cx, cy, rx, ry, cols, onlyIf = null) {
      const L = [-0.5, -0.6, 0.62]; // 左上手前からの光
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
        for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
          const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
          const r2 = nx * nx + ny * ny;
          if (r2 > 1) continue;
          if (onlyIf && !onlyIf(x, y)) continue;
          const nz = Math.sqrt(1 - r2);
          const d = nx * L[0] + ny * L[1] + nz * L[2] + BAYER[y & 1][x & 1];
          const idx = d > 0.86 ? 3 : d > 0.55 ? 2 : d > 0.18 ? 1 : 0;
          this.set(x, y, cols[Math.min(idx, cols.length - 1)]);
        }
    }
    // 透明ピクセルのうち不透明ピクセルに隣接するものを輪郭色で塗る
    outline(c) {
      const src = this.px.slice();
      for (let y = 0; y < this.h; y++)
        for (let x = 0; x < this.w; x++) {
          if (src[y * this.w + x]) continue;
          const n = (xx, yy) => xx >= 0 && yy >= 0 && xx < this.w && yy < this.h && src[yy * this.w + xx];
          if (n(x - 1, y) || n(x + 1, y) || n(x, y - 1) || n(x, y + 1)) this.px[y * this.w + x] = c;
        }
    }
    toCanvas() {
      const c = document.createElement('canvas');
      c.width = this.w; c.height = this.h;
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(this.w, this.h);
      for (let i = 0; i < this.px.length; i++) {
        const col = this.px[i];
        if (!col) continue;
        const [r, g, b] = parseHex(col);
        img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      return c;
    }
  }

  // ---- パレット ----
  const PAL = {
    outline: '#1b1426',
    skin: '#f2c29b', skinD: '#c98f6b', blush: '#e88a7a', eye: '#1b1426',
    hair: '#5a3a2a',
    hat: '#3d4f8f', hatL: '#5b74c4', hatD: '#2a3566', band: '#d9a441',
    feather: '#e8534a', featherL: '#ff9a6b',
    tunic: '#2f8f83', tunicL: '#4fc0a8', tunicD: '#1f5e5a',
    belt: '#6b4226', buckle: '#f0c75e',
    pants: '#3b3552', pantsD: '#2a2540',
    boots: '#7a4a2a', bootsD: '#4a2c1a',
    cape: '#b8333f', capeD: '#7d1f2c',
    staff: '#8b5a2b', staffL: '#c08a4a', gold: '#f0c75e',
    gem: ['#2f6fb8', '#3aa0d8', '#7fe7ff', '#e8ffff'],
  };

  // ---- 主人公「放浪の魔法使い」 48x48 / 足の列 = 24 ----
  function wanderer({ step = 0, bob = 0, arm = 0, sway = 0, jump = false, sparkle = 0 }) {
    const g = new PixelGrid(48, 48);
    const P = PAL, b = bob;

    // マント（背面。進行方向＝右の反対へなびく）
    for (let y = 25 + b; y <= 41; y++) {
      const t = (y - 25 - b) / 16;
      const left = Math.round(19 - t * 5 - sway * t * 3);
      for (let x = left; x <= 22; x++) g.set(x, y, x < left + 2 ? P.capeD : P.cape);
    }

    // 脚（ジャンプ中は前脚をたたむ）
    const leg = (x, raise, back) => {
      g.rect(x, 37, 3, 7 - raise, back ? P.pantsD : P.pants);
      g.rect(x, 44 - raise, 4, 3, back ? P.bootsD : P.boots);
      g.rect(x, 47 - raise, 4, 1, P.bootsD);
    };
    const backX = jump ? 19 : 20 - Math.round(step * 2.5);
    const frontX = jump ? 25 : 24 + Math.round(step * 2.5);
    leg(backX, jump ? 1 : 0, true);

    // 胴体（チュニック＋ベルト）
    for (let y = 26 + b; y <= 38; y++) {
      const flare = y >= 34 + b ? 1 : 0;
      const L = 18 - flare, R = 29 + flare;
      for (let x = L; x <= R; x++) {
        let c = P.tunic;
        if (x <= L + 1) c = P.tunicL;
        else if (x >= R - 1) c = P.tunicD;
        if (y === 38) c = P.tunicD;
        g.set(x, y, c);
      }
    }
    g.rect(18, 33 + b, 12, 1, P.belt);
    g.rect(23, 33 + b, 2, 1, P.buckle);
    g.set(25, 27 + b, P.tunicD); g.set(24, 26 + b, P.skinD);

    leg(frontX, jump ? 3 : 0, false);

    // 頭（髪 → 顔）
    g.ellipse(23, 20 + b, 6.5, 6, P.hair);
    g.ellipse(25, 21 + b, 5, 5, P.skin);
    g.rect(22, 25 + b, 5, 1, P.skinD);
    g.set(27, 20 + b, P.eye); g.set(27, 21 + b, P.eye);
    g.set(28, 23 + b, P.blush);
    g.set(22, 21 + b, P.skinD);

    // 帽子（つば＋曲がった三角帽）
    for (let x = 14; x <= 34; x++) g.set(x, 14 + b, x < 18 ? P.hatL : P.hat);
    for (let x = 16; x <= 32; x++) g.set(x, 15 + b, P.hatD);
    for (let i = 0; i <= 10; i++) {
      const y = 13 + b - i;
      const w = Math.max(1, Math.round(5.5 - i * 0.5));
      const cx = 24 - Math.round(i * i * 0.06);
      for (let x = cx - w; x <= cx + w - 1; x++) {
        let c = P.hat;
        if (x === cx - w) c = P.hatL;
        else if (x === cx + w - 1 && w > 1) c = P.hatD;
        if (i <= 1) c = P.band;
        g.set(x, y, c);
      }
    }
    g.line(19, 12 + b, 13, 5 + b, P.feather);
    g.line(20, 12 + b, 15, 6 + b, P.featherL);

    // 腕と杖
    const hx = 30 + Math.round(arm * 2), hy = 33 + b;
    const sx = hx + 1;
    g.rect(sx, 7 + b, 1, 40 - b, P.staffL);
    g.rect(sx + 1, 7 + b, 1, 40 - b, P.staff);
    g.set(sx - 1, 7 + b, P.gold); g.set(sx + 2, 7 + b, P.gold);
    g.set(sx - 1, 6 + b, P.gold); g.set(sx + 2, 6 + b, P.gold);
    g.shadedEllipse(sx + 1, 4 + b, 2.5, 3, P.gem);
    if (sparkle) g.set(sx, 2 + b, '#ffffff');
    g.line(27, 28 + b, hx - 1, hy - 1, P.tunicD, 2);
    g.rect(hx - 1, hy - 1, 3, 3, P.skin);
    g.set(hx + 1, hy + 1, P.skinD);

    g.outline(P.outline);
    return g;
  }

  // ---- スライム 32x26 / 足の列 = 16 ----
  function slime(squash, blink) {
    const g = new PixelGrid(32, 26);
    const rx = 10 + 2 * squash, ry = 8.5 - 2 * squash;
    const cx = 16, cy = 25 - ry;
    // 頭の芽
    const top = Math.round(cy - ry);
    g.rect(16, top - 3, 1, 3, '#5a8f2e');
    g.set(17, top - 4, '#8fd14f'); g.set(18, top - 4, '#8fd14f'); g.set(18, top - 5, '#c8f59a');
    g.set(15, top - 3, '#8fd14f');
    g.shadedEllipse(cx, cy, rx, ry, ['#3f8f3a', '#5fbf4a', '#8fdc6a', '#dcffc0']);
    // 目
    const ey = Math.round(cy - 1);
    if (blink) { g.rect(cx + 1, ey + 1, 2, 1, '#1d3a1f'); g.rect(cx + 6, ey + 1, 2, 1, '#1d3a1f'); }
    else {
      g.rect(cx + 1, ey, 2, 3, '#1d3a1f'); g.set(cx + 1, ey, '#ffffff');
      g.rect(cx + 6, ey, 2, 3, '#1d3a1f'); g.set(cx + 6, ey, '#ffffff');
    }
    g.set(cx + 4, ey + 3, '#2a5a2a');
    g.set(cx - 5, cy - 4, '#ffffff'); g.set(cx - 4, cy - 5, '#ffffff');
    g.outline('#1d3a1f');
    return g;
  }

  // ---- 光の妖精 24x24 / 足の列 = 12 ----
  function wisp(flap) {
    const g = new PixelGrid(24, 24);
    const wy = 9 + flap;
    g.shadedEllipse(6, wy, 4.5, 5 - flap, ['#5f8fd0', '#8fc4f0', '#c8ecff', '#ffffff']);
    g.shadedEllipse(18, wy, 4.5, 5 - flap, ['#5f8fd0', '#8fc4f0', '#c8ecff', '#ffffff']);
    g.shadedEllipse(12, 14, 5, 5, ['#d98f2a', '#f5c451', '#ffe89a', '#ffffff']);
    g.set(11, 14, '#5a3a10'); g.set(14, 14, '#5a3a10');
    g.set(12, 20, '#ffe89a'); g.set(12, 21, '#f5c451');
    g.outline('#3a2a40');
    return g;
  }

  // ---- 広葉樹 64x88 / 足の列 = 32 ----
  function oak(seed) {
    const r = rng(seed);
    const g = new PixelGrid(64, 88);
    for (let y = 50; y <= 87; y++) {
      const w = 4 + (y > 81 ? Math.round((y - 81) * 0.9) : 0);
      for (let x = 32 - w; x <= 31 + w; x++) {
        let c = '#7a5232';
        if (x <= 32 - w + 1) c = '#a0703f';
        else if (x >= 31 + w - 1) c = '#4f321d';
        if (r() < 0.12) c = '#4f321d';
        g.set(x, y, c);
      }
    }
    g.line(30, 60, 20, 48, '#7a5232', 2);
    g.line(34, 58, 45, 47, '#5f3e25', 2);
    const F = ['#1f4d2b', '#2e6b34', '#43893d', '#6cb24f'];
    const blobs = [[32, 38, 25, 20], [16, 48, 13, 10], [48, 48, 13, 10], [32, 20, 17, 14], [22, 28, 12, 10], [44, 30, 12, 10]];
    for (const [cx, cy, rx, ry] of blobs) g.shadedEllipse(cx, cy, rx, ry, F);
    // 葉のテクスチャと実
    for (let i = 0; i < g.px.length; i++) {
      const c = g.px[i];
      const k = F.indexOf(c);
      if (k < 0) continue;
      const v = r();
      if (v < 0.07 && k > 0) g.px[i] = F[k - 1];
      else if (v > 0.95 && k < 3) g.px[i] = F[k + 1];
    }
    for (let i = 0; i < 9; i++) {
      const x = 12 + Math.floor(r() * 40), y = 14 + Math.floor(r() * 36);
      if (F.indexOf(g.get(x, y)) > 0 && F.indexOf(g.get(x + 1, y + 1)) >= 0) {
        g.set(x, y, '#ff8a6b'); g.set(x + 1, y, '#d94c3d'); g.set(x, y + 1, '#d94c3d'); g.set(x + 1, y + 1, '#9a2a2a');
      }
    }
    g.outline('#142618');
    return g;
  }

  // ---- 針葉樹 44x84 / 足の列 = 22 ----
  function pine(seed) {
    const r = rng(seed);
    const g = new PixelGrid(44, 84);
    g.rect(20, 70, 4, 14, '#6b4a2c'); g.rect(20, 70, 1, 14, '#93663c'); g.rect(23, 70, 1, 14, '#46301c');
    const tiers = [[4, 26, 10], [16, 42, 14], [28, 58, 17], [42, 74, 20]];
    for (const [top, bot, hw] of tiers) {
      for (let y = top; y <= bot; y++) {
        const t = (y - top) / (bot - top);
        const w = Math.max(1, hw * t + (y === bot ? 0 : 0));
        for (let x = Math.floor(22 - w); x <= Math.ceil(21 + w); x++) {
          const rel = (x + 0.5 - 22) / (w + 0.5);
          let c = '#2c6a46';
          if (rel < -0.35) c = '#4c9a5c';
          if (rel < -0.7 && t > 0.3) c = '#7cc47a';
          if (rel > 0.4) c = '#1d4a35';
          if (y >= bot - 1 && (x & 1)) c = '#163a2a';
          if (r() < 0.06) c = '#1d4a35';
          g.set(x, y, c);
        }
      }
    }
    g.outline('#0f2219');
    return g;
  }

  // ---- 岩 22x16 / 足の列 = 11 ----
  function rock(seed) {
    const r = rng(seed);
    const g = new PixelGrid(22, 16);
    g.shadedEllipse(11, 9, 9.5, 6.5, ['#474c5c', '#6b7184', '#8d93a6', '#c2c7d4']);
    g.shadedEllipse(7, 10, 4, 3.5, ['#474c5c', '#5c6275', '#7a8094', '#a8aebd']);
    for (let i = 0; i < 26; i++) {
      const x = 4 + Math.floor(r() * 14), y = 3 + Math.floor(r() * 4);
      if (g.get(x, y)) g.set(x, y, r() < 0.5 ? '#5f9a46' : '#86c25a');
    }
    g.outline('#22242e');
    return g;
  }

  // ---- 茂み 28x20 / 足の列 = 14 ----
  function bush(seed) {
    const r = rng(seed);
    const g = new PixelGrid(28, 20);
    const F = ['#1f5a32', '#2f7a3a', '#4c9c46', '#7cc45c'];
    g.shadedEllipse(8, 12, 7, 6.5, F);
    g.shadedEllipse(20, 12, 7, 6.5, F);
    g.shadedEllipse(14, 9, 8, 7.5, F);
    for (let i = 0; i < 6; i++) {
      const x = 5 + Math.floor(r() * 18), y = 5 + Math.floor(r() * 10);
      if (g.get(x, y)) { g.set(x, y, '#e05a9a'); g.set(x + 1, y, '#a8306a'); }
    }
    g.outline('#10281a');
    return g;
  }

  // ---- 浮遊ランタン（光源） 12x18 ----
  function lantern(flame) {
    const g = new PixelGrid(12, 18);
    g.rect(5, 0, 2, 2, '#6a6f80');
    g.rect(2, 2, 8, 2, '#3a3e4c'); g.rect(3, 2, 3, 1, '#6a6f80');
    g.rect(2, 4, 8, 9, '#ffd36b');
    g.rect(3, 5, 6, 7, '#fff1b8');
    g.rect(5, 7 - flame, 2, 4 + flame, '#ffffff');
    g.rect(2, 4, 1, 9, '#c88a2a'); g.rect(9, 4, 1, 9, '#c88a2a');
    g.rect(2, 13, 8, 2, '#3a3e4c');
    g.rect(5, 15, 2, 2, '#3a3e4c');
    g.outline('#1a1a24');
    return g;
  }

  // ---- 地面生成 ----
  // style: 'meadow'（草原＋土の道）/ 'band'（中央に明るい石畳の帯）
  function ground(w, h, seed, style = 'meadow') {
    const r = rng(seed);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(w, h);

    // 値ノイズ（格子点乱数 + 双線形補間）
    const noise = (cell, s) => {
      const gw = Math.ceil(w / cell) + 2, gh = Math.ceil(h / cell) + 2;
      const rr = rng(s), grid = [];
      for (let i = 0; i < gw * gh; i++) grid.push(rr());
      return (x, y) => {
        const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy);
        const tx = fx - ix, ty = fy - iy;
        const sm = t => t * t * (3 - 2 * t);
        const a = grid[iy * gw + ix], b = grid[iy * gw + ix + 1], c2 = grid[(iy + 1) * gw + ix], d = grid[(iy + 1) * gw + ix + 1];
        return (a + (b - a) * sm(tx)) * (1 - sm(ty)) + (c2 + (d - c2) * sm(tx)) * sm(ty);
      };
    };
    const n1 = noise(32, seed + 1), n2 = noise(8, seed + 2), n3 = noise(16, seed + 3);
    const GRASS = ['#3a7536', '#45843c', '#519445', '#5ea350', '#6db35a'];
    const DIRT = ['#86643f', '#9c7a4e', '#b08c5a', '#c29d68'];
    const STONE = ['#9aa0ad', '#b2b7c2', '#c6cad3', '#d8dbe2'];
    const pathY = x => h * 0.56 + Math.sin(x * 0.021 + 1.3) * h * 0.09 + Math.sin(x * 0.053) * 4;

    const put = (x, y, hex) => {
      const [rr2, gg, bb] = parseHex(hex), i = (y * w + x) * 4;
      img.data[i] = rr2; img.data[i + 1] = gg; img.data[i + 2] = bb; img.data[i + 3] = 255;
    };

    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = 0.55 * n1(x, y) + 0.45 * n2(x, y) + (r() - 0.5) * 0.22;
        let col = GRASS[Math.max(0, Math.min(4, Math.floor(v * 5)))];
        if (style === 'meadow') {
          const d = Math.abs(y - pathY(x)) - (n3(x, y) - 0.5) * 6;
          if (d < 9) col = DIRT[Math.max(0, Math.min(3, Math.floor((v + 0.15) * 4)))];
          else if (d < 10.5) col = '#6e5234';
        } else if (style === 'band') {
          const d = Math.abs(y - h * 0.62);
          if (d < h * 0.2) {
            // 石畳（明るい地面）
            const tx = Math.floor((x + (Math.floor(y / 8) & 1) * 6) / 12), ty = Math.floor(y / 8);
            const edge = (x + (Math.floor(y / 8) & 1) * 6) % 12 === 0 || y % 8 === 0;
            col = edge ? '#7d8290' : STONE[Math.floor(rng(tx * 31 + ty * 7)() * 3.99)];
            if (!edge && r() < 0.08) col = STONE[0];
          }
        }
        put(x, y, col);
      }
    ctx.putImageData(img, 0, 0);

    // 草の房・花・小石（上から描き足す）
    const isGrass = (x, y) => {
      if (style === 'meadow') return Math.abs(y - pathY(x)) > 12;
      if (style === 'band') return Math.abs(y - h * 0.62) > h * 0.2 + 2;
      return true;
    };
    const px = (x, y, col) => { ctx.fillStyle = col; ctx.fillRect(x, y, 1, 1); };
    const tufts = Math.floor(w * h / 110);
    for (let i = 0; i < tufts; i++) {
      const x = Math.floor(r() * w), y = Math.floor(r() * h);
      if (!isGrass(x, y)) continue;
      px(x, y - 1, '#86c96a'); px(x - 1, y, '#6db35a'); px(x + 1, y, '#6db35a'); px(x, y, '#3a7536');
    }
    const FLOWER = [['#ffffff', '#f5d142'], ['#ffb3d1', '#ffffff'], ['#9fd0ff', '#ffffff'], ['#ffe066', '#e0802a']];
    const flowers = Math.floor(w * h / 900);
    for (let i = 0; i < flowers; i++) {
      const x = 2 + Math.floor(r() * (w - 4)), y = 2 + Math.floor(r() * (h - 4));
      if (!isGrass(x, y)) continue;
      const [pet, cen] = FLOWER[Math.floor(r() * FLOWER.length)];
      px(x - 1, y, pet); px(x + 1, y, pet); px(x, y - 1, pet); px(x, y + 1, '#2e6b34'); px(x, y, cen);
    }
    if (style === 'meadow') {
      for (let i = 0; i < w / 6; i++) {
        const x = Math.floor(r() * w), y = Math.round(pathY(x) + (r() - 0.5) * 12);
        if (isGrass(x, y)) continue;
        px(x, y, '#d8b98a'); px(x + 1, y, '#c29d68'); px(x, y + 1, '#6e5234'); px(x + 1, y + 1, '#6e5234');
      }
    }
    return c;
  }

  // 全スプライトを生成してフレーム情報（足元アンカー付き）を返す
  function buildSprites() {
    const mk = (grid, footX) => ({ canvas: grid.toCanvas(), w: grid.w, h: grid.h, footX });
    const S = {};
    S.wandererIdle = [0, 0, 1, 1].map((b, i) => mk(wanderer({ bob: b, sparkle: i === 1 ? 1 : 0 }), 24));
    S.wandererWalk = [];
    for (let i = 0; i < 6; i++) {
      const p = (i / 6) * Math.PI * 2;
      S.wandererWalk.push(mk(wanderer({ step: Math.sin(p), bob: Math.cos(2 * p) > 0 ? 0 : 1, arm: -Math.sin(p) * 0.8, sway: 0.8 }), 24));
    }
    S.wandererJump = [mk(wanderer({ jump: true, arm: -1, sway: 1.6, sparkle: 1 }), 24)];
    S.slime = [0, -0.6, -1, 1, 0.5].map(s => mk(slime(s, false), 16));
    S.slimeBlink = mk(slime(0, true), 16);
    S.wisp = [0, 1, 2, 1].map(f => mk(wisp(f), 12));
    S.oak = [mk(oak(11), 32), mk(oak(29), 32)];
    S.pine = [mk(pine(5), 22), mk(pine(17), 22)];
    S.rock = [mk(rock(3), 11), mk(rock(8), 11)];
    S.bush = [mk(bush(4), 14), mk(bush(9), 14)];
    S.lantern = [0, 1, 2, 1].map(f => mk(lantern(f), 6));
    return S;
  }

  return { rng, PixelGrid, ground, buildSprites };
})();

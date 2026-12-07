'use strict';
/*
 * shadows.js — 4 つの影の手法の本体
 *
 * すべての手法は同じ「エンティティ」を受け取る:
 *   e.x, e.y   : 足元の地面上の位置（整数ピクセル）。e.x は足の中央列の左端、e.y は足の下端
 *   e.lift     : 地面からの高さ（ジャンプ・浮遊）。スプライトだけを lift だけ上に描く
 *   e.facing   : 1 = 右向き / -1 = 左向き（影も同じく反転）
 *   e.frame    : 現在のアニメーションフレーム { canvas, sil, w, h, footX }
 *   e.blob     : 楕円影の半径 { rx, ry }
 *
 * 影は「白で塗りつぶした影レイヤー」に描き、最後に一度だけ乗算(multiply)で地面に重ねる。
 * 影レイヤー上では darken（最小値）合成を使うので、影同士が重なっても濃くならない。
 */
const Shadows = (() => {
  // 記事の値: 影色 (0.40, 0.44, 0.60) — 少し青みのある乗算色
  const params = {
    shade: [0.40, 0.44, 0.60],
    // Blob
    blobLiftRange: 20,   // この高さで最小サイズ・最薄になる
    blobShrink: 0.30,    // 最大 30% 縮む
    blobFade: 0.35,      // 最大 35% 薄くなる
    // Drop
    dropOffset: 4,       // 接地時の横ずれ
    dropLiftK: 0.5,      // 高さ 1px ごとに 0.5px 外側へ
    // Skewed
    skewKx: 0.45,        // 高さ h のピクセルを横に h*kx
    skewKy: 0.23,        // 高さ h のピクセルを下に h*ky（上下反転して倒す）
    skewReach: 12,       // 影がカメラ側へ伸びる最大長(px)。ky <= reach / (h + lift)
    // Dynamic
    depthScale: 1.5,     // 画面上の縦距離 → 地面の奥行き（3/4 見下ろし補正）
    dynMaxKy: 0.28,
    sideFloor: 0.10,     // 真横の光で影が 1px の線になるのを防ぐ
    lightRadius: 230,    // 光の届く距離（影の濃さの減衰）
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const shadeCss = () => {
    const [r, g, b] = params.shade;
    return `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
  };

  // フレームのアルファをそのまま使ったシルエットを作る。
  // シェーダーで言えば color = mix(1, shade, alpha) を乗算するのと同じ。
  function makeSilhouette(src, color) {
    const c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    const x = c.getContext('2d');
    x.fillStyle = color;
    x.fillRect(0, 0, c.width, c.height);
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(src, 0, 0);
    return c;
  }

  // 影色が変わったときに全フレームのシルエットを作り直す
  function rebuildSilhouettes(frames) {
    const col = shadeCss();
    for (const f of frames) {
      f.sil = makeSilhouette(f.canvas, col);
      if (!f.silBlack) f.silBlack = makeSilhouette(f.canvas, '#000');
    }
  }

  // 足元アンカーにフレームを描く。左向きは足の列を軸に反転（1px ずれない）
  function drawFrame(ctx, img, x, y, facing, frame) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(facing, 1);
    ctx.drawImage(img, facing > 0 ? -frame.footX : -frame.footX - 1, -frame.h);
    ctx.restore();
  }

  // ---------------------------------------------------------------
  // 1) Blob — 足元の楕円。高さに応じて縮み・薄くなる
  // ---------------------------------------------------------------
  function blobShape(e) {
    const q = clamp(e.lift / params.blobLiftRange, 0, 1);
    const s = 1 - params.blobShrink * q;
    return { cx: e.x + 0.5, cy: e.y - 2, rx: e.blob.rx * s, ry: e.blob.ry * s, alpha: 1 - params.blobFade * q };
  }
  function blob(ctx, e, color, alphaMul = 1) {
    const b = blobShape(e);
    ctx.globalAlpha = b.alpha * alphaMul;
    ctx.fillStyle = color;
    // 1px 単位で楕円を塗る（アンチエイリアスなしのくっきりした影）
    for (let y = Math.floor(b.cy - b.ry); y <= Math.ceil(b.cy + b.ry); y++) {
      const dy = (y + 0.5 - b.cy) / b.ry;
      if (Math.abs(dy) > 1) continue;
      const half = b.rx * Math.sqrt(1 - dy * dy);
      const x0 = Math.ceil(b.cx - half - 0.5), x1 = Math.floor(b.cx + half - 0.5);
      if (x1 >= x0) ctx.fillRect(x0, y, x1 - x0 + 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------
  // 2) Drop — シルエットを横にずらすだけ。ジャンプ中はさらに外側へ滑る
  // ---------------------------------------------------------------
  function dropOffset(e) {
    return params.dropOffset + Math.floor(e.lift * params.dropLiftK + 0.5);
  }
  function drop(ctx, e, img, alphaMul = 1) {
    ctx.globalAlpha = alphaMul;
    // 下方向にはずらさない（ずらすと影の足が本体の足より下に出てしまう）
    drawFrame(ctx, img, e.x + dropOffset(e), e.y, e.facing, e.frame);
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------
  // 3) Skewed — 上下反転 + 縦圧縮 + 横せん断を 1 つのアフィン変換で
  //    高さ h のピクセル → (x + (h+lift)*sx,  (h+lift)*sy)
  // ---------------------------------------------------------------
  function staticSkew(e) {
    const sy = Math.min(params.skewKy, params.skewReach / (e.frame.h + e.lift));
    return { sx: params.skewKx, sy, strength: 1 };
  }
  // 変換行列（canvas の transform(a,b,c,d,e,f)）。ローカル y = -h（上が負）
  function skewMatrix(e, sx, sy) {
    return [1, 0, -sx, -sy, e.lift * sx, e.lift * sy];
  }
  function skew(ctx, e, img, sx, sy, alphaMul = 1) {
    ctx.save();
    ctx.globalAlpha = alphaMul;
    ctx.translate(e.x, e.y);
    ctx.transform(...skewMatrix(e, sx, sy));
    ctx.scale(e.facing, 1);
    ctx.drawImage(img, e.facing > 0 ? -e.frame.footX : -e.frame.footX - 1, -e.frame.h);
    ctx.restore();
  }

  // ---------------------------------------------------------------
  // 4) Dynamic skew — 光源位置から毎フレーム sx, sy を計算
  // ---------------------------------------------------------------
  function dynamicSkew(e, light) {
    let gx = light.x - (e.x + 0.5);
    let gy = (light.y - (e.y - 3)) * params.depthScale; // 画面の縦 → 地面の奥行き
    const dScreen = Math.hypot(light.x - e.x, light.y - e.y);
    const d = Math.max(1, Math.hypot(gx, gy));
    const side = Math.abs(gy) / d;                      // 1 = 前後の光, 0 = 真横の光
    const len = Math.min(0.25 + 0.02 * d, 0.75) * (0.35 + 0.65 * side);
    // 影は光と反対側へ伸びる
    const sx = (-gx / d) * len;
    let sy = (-gy / d) * len / params.depthScale + params.sideFloor * (1 - side);
    sy = Math.min(sy, params.dynMaxKy);
    const strength = clamp(1.25 - dScreen / params.lightRadius, 0, 1);
    return { sx, sy, strength, side, len };
  }

  return { params, shadeCss, makeSilhouette, rebuildSilhouettes, drawFrame, blob, blobShape, drop, dropOffset, skew, skewMatrix, staticSkew, dynamicSkew, clamp };
})();

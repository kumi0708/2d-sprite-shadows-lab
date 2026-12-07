# 2D Sprite Shadows Lab

**日本語** | [English](README.en.md)

2D スプライトの影の 4 手法（**Blob / Drop / Skewed / Dynamic skew**）を、ブラウザ上で動かして比べるラボです。
キャラクター・木・地面などの絵はすべてコードで手続き生成しています。画像ファイルは使っていません。

### ▶ [ブラウザで遊ぶ（GitHub Pages）](https://kumi0708.github.io/2d-sprite-shadows-lab/)

![メイン画面（Skewed）](docs/images/hero.gif)

手法と数値は SpriteCook のブログ記事 [2D Sprite Shadows: Blob, Drop, Skewed](https://www.spritecook.ai/blog/2d-sprite-shadows-blob-drop-skewed) をもとにしています。記事では Godot 4.6 で実装されていますが、ここでは HTML5 Canvas 2D 向けに再実装しました。

---

## 目次

- [操作方法](#操作方法)
- [4 手法の比較](#4-手法の比較)
- [共通の土台](#共通の土台)
- [手法 1: Blob（楕円影）](#手法-1-blob楕円影)
- [手法 2: Drop（ドロップ影）](#手法-2-dropドロップ影)
- [手法 3: Skewed（傾斜影）](#手法-3-skewed傾斜影)
- [手法 4: Dynamic skew（光源連動の傾斜影）](#手法-4-dynamic-skew光源連動の傾斜影)
- [よくある失敗](#よくある失敗)
- [夜のライティング](#夜のライティング)
- [手続き生成のピクセルアート](#手続き生成のピクセルアート)
- [ファイル構成](#ファイル構成)
- [ローカルで動かす / 画像を作り直す](#ローカルで動かす--画像を作り直す)
- [元記事との違い](#元記事との違い)

---

## 操作方法

| 操作 | キー / マウス |
| --- | --- |
| 移動 | WASD / 矢印キー（スマホは画面のパッド） |
| ジャンプ | Space |
| 光源（ランタン）を動かす | ステージをクリック / ドラッグ |
| 手法の切り替え | 右パネルの Blob / Drop / Skewed / Dynamic / 4 分割比較 |
| 夜・デバッグ表示・自動操作 | 右パネルのチェックボックス |
| よくある失敗の再現 | 「黒の半透明」「影を子に」「二重影」「重ね掛け」 |
| パラメータ調整 | kx, ky, reach, drop offset, 影の色 |

6 秒操作しないと自動操作に切り替わります。デバッグ表示では次のものを描きます。

- 足元アンカー（ピンクの十字）
- 高さ `lift`（黄色の点線）
- 楕円の大きさ、ずらし量
- 傾斜影の変形格子（水色）
- 光源ベクトル（オレンジ）

---

## 4 手法の比較

同じシーンを 4 つの手法で描き、主人公の周りを切り出して並べたものです（右パネルの「4 分割比較」）。

![4 分割比較](docs/images/compare.gif)

| デバッグ表示（昼） | 夜（ランタンの光） |
| --- | --- |
| ![](docs/images/compare-day.png) | ![](docs/images/compare-night.png) |

| 手法 | 向いている場面 | 長所 | 短所 |
| --- | --- | --- | --- |
| **Blob** | 迷ったらこれ。小さな敵・アイテム | 最も軽い。どんな絵にも合う | 光の向きを表現できない |
| **Drop** | 跳ぶ・飛ぶキャラ | 高さが一目でわかる | 地上では紙を貼ったように見えることがある |
| **Skewed** | 昼の屋外 | 立体感がある。素材を足さなくてよい | 光源が固定 |
| **Dynamic skew** | 夜・洞窟・たいまつ | 光源の移動に追従する | 光源の管理が必要。壁による遮蔽は別処理 |

手法は混ぜて使えます。たとえば、小物は Blob、主人公は Skewed にできます。

---

## 共通の土台

4 手法とも、以下の 4 つの仕組みは共通です。手法ごとに変わるのは「影レイヤーに何を描くか」だけです。

### 1. 足元アンカーと `lift`

```
e.x, e.y   足元の地面上の位置（整数ピクセル）
e.lift     地面からの高さ（ジャンプ・浮遊）
```

- スプライトだけを `y - lift` に描きます。影は `y`（地面）に残します。
- 影を「スプライトの子」にすると、ジャンプで影まで跳ねてしまいます（[失敗例](#よくある失敗)）。
- フレームの原点は「足の中央列の左端・足の行の下端」です。
- 左右反転はこの列を軸に行います。そのため、反転しても影が 1px ずれません。

```js
// js/shadows.js — 足元アンカーにフレームを描く
function drawFrame(ctx, img, x, y, facing, frame) {
  ctx.translate(x, y);
  ctx.scale(facing, 1);
  // 右向きは -footX、左向きは -footX-1。どちらも足の列がピクセル x に来る
  ctx.drawImage(img, facing > 0 ? -frame.footX : -frame.footX - 1, -frame.h);
}
```

### 2. シルエットと乗算

- 影の形には、現在のアニメーションフレームのアルファをそのまま使います。歩き・ジャンプなど、ポーズごとの影素材は不要です。
- 記事のシェーダー `color = mix(1, shade, alpha)` を乗算で描く処理は、Canvas 2D では次の手順になります。
  1. `destination-in` でフレームのアルファを型抜きして、影色のシルエットを作る。
  2. それを乗算で重ねる。
- 影色は記事と同じ `(0.40, 0.44, 0.60)` です。わずかに青みのある色で地面を暗くするので、草や石の質感が影の中にも残ります。

```js
function makeSilhouette(src, color) {
  const c = document.createElement('canvas');
  const x = c.getContext('2d');
  x.fillStyle = color;                     // rgb(102,112,153)
  x.fillRect(0, 0, c.width, c.height);
  x.globalCompositeOperation = 'destination-in';
  x.drawImage(src, 0, 0);                  // アルファで型抜き
  return c;
}
```

### 3. 影レイヤー（darken → multiply）

記事にはない、このラボで追加した工夫です。影を地面に直接乗算すると、影同士が重なった部分が二重に暗くなります。そこで次のようにしています。

1. 白で塗りつぶした影レイヤーを用意します。
2. 各影を `darken`（最小値）合成で描きます。重なった部分は濃い方の値が残るだけです。
3. 影レイヤーを地面に `multiply` で 1 回だけ重ねます。

```mermaid
flowchart LR
  G[地面] --> M((multiply))
  subgraph SL[影レイヤー 白で初期化]
    B[Blob] --> D((darken))
    DR[Drop] --> D
    SK[Skewed / Dynamic] --> D
  end
  D --> M
  M --> SP[スプライトを y 順に描画]
  SP --> N{夜?}
  N -- yes --> LM[ライトマップを multiply<br/>+ 発光を lighter]
  N -- no --> OUT[完成]
  LM --> OUT
```

### 4. 描画順

1. 地面
2. 影レイヤー
3. スプライト（足元の `y` でソート）
4. 光源スプライト
5. 夜ならライトマップ
6. デバッグ表示

デバッグ表示は、ピクセル描画用 Canvas（384×216）の上に重ねた 3 倍解像度の Canvas に描いています。

---

## 手法 1: Blob（楕円影）

| アニメーション | デバッグ表示 |
| --- | --- |
| ![](docs/images/card-blob.gif) | ![](docs/images/stage-blob-debug.png) |

足元に楕円を 1 つ描くだけの手法です。光の向きは考えません。

- **大きさ:** 主人公の場合、半径 `rx = 10.4`、`ry = 4.0` です。中心は足の下端から 2px 上です。
- **高さへの反応:** `q = clamp(lift / 20, 0, 1)` を使います。最大で 30% 縮み、35% 薄くなります。
- **ピクセルの描き方:** `ctx.ellipse` を使うとアンチエイリアスがかかります。そこで、行ごとに楕円の幅を計算して `fillRect` で塗り、輪郭をくっきりさせています。

```js
const q = clamp(e.lift / 20, 0, 1);
const s = 1 - 0.30 * q;                 // サイズ
const alpha = 1 - 0.35 * q;             // 濃さ
for (let y = top; y <= bottom; y++) {    // 1 行ずつスパンを塗る
  const dy = (y + 0.5 - cy) / ry;
  const half = rx * Math.sqrt(1 - dy * dy);
  ctx.fillRect(Math.ceil(cx - half - 0.5), y, spanWidth, 1);
}
```

| lift | 半径 | 濃さ |
| --- | --- | --- |
| 0 | 10.4 × 4.0 | 1.00 |
| 10 | 8.84 × 3.4 | 0.825 |
| 20 以上 | 7.28 × 2.8 | 0.65 |

---

## 手法 2: Drop（ドロップ影）

| アニメーション | デバッグ表示 |
| --- | --- |
| ![](docs/images/card-drop.gif) | ![](docs/images/stage-drop-debug.png) |

シルエットを横に 4px ずらして、地面の位置に描きます。

- ジャンプ中は `floor(lift * 0.5 + 0.5)` px だけさらに外側へ滑ります。影の位置が高さを表すので、浮いている妖精やジャンプ中のキャラの位置がわかりやすくなります。
- **下方向にはずらしません。** ずらすと、影の足が本体の足より下に出てしまいます。

```js
const offset = 4 + Math.floor(e.lift * 0.5 + 0.5);
drawFrame(ctx, silhouette, e.x + offset, e.y /* 地面 */, e.facing, e.frame);
```

---

## 手法 3: Skewed（傾斜影）

| アニメーション | デバッグ表示（変形格子） |
| --- | --- |
| ![](docs/images/card-skewed.gif) | ![](docs/images/stage-skewed-debug.png) |

シルエットを足元で上下反転して地面に倒し、縦に圧縮・横にせん断します。この 3 つの操作は **1 つのアフィン変換**にまとまります。

足から高さ `h` のピクセルは、次の位置に移ります。

```
X = x + (h + lift) · kx        kx = 0.45   （横へ）
Y =     (h + lift) · ky        ky = 0.23   （下＝カメラ側へ）
```

Canvas の `transform(a, b, c, d, e, f)` は `X = a·x + c·y + e`、`Y = b·x + d·y + f` という形です。ローカル座標は上が負（`y = -h`）なので、行列は次のようになります。

```js
// js/shadows.js
function skewMatrix(e, sx, sy) {
  return [1, 0, -sx, -sy, e.lift * sx, e.lift * sy];
}
ctx.translate(e.x, e.y);
ctx.transform(...skewMatrix(e, sx, sy));
ctx.scale(e.facing, 1);                  // 反転はせん断の「内側」で行う
ctx.drawImage(silhouette, -footX, -frameH);
```

- **ジャンプ中:** すべてのピクセルの高さが `lift` だけ増えるので、影全体が光と反対の方向へ滑ります（行列の `e, f` 成分）。
- **長さの上限:** 背の高いスプライトの影がカメラ側に伸びすぎないよう、`ky = min(0.23, reach / (frameH + lift))`（`reach = 12px`）で抑えます。高さ 88px の木では `ky ≈ 0.136` になります。
- **向きの統一:** 光は左上に固定です。手続き生成のスプライトの陰影も左上の光で描いているので、影の向きと矛盾しません。

---

## 手法 4: Dynamic skew（光源連動の傾斜影）

| アニメーション（光源が周回） | 夜のメインステージ |
| --- | --- |
| ![](docs/images/card-dynamic.gif) | ![](docs/images/stage-dynamic-night.png) |

![夜の Dynamic skew](docs/images/dynamic-night.gif)

傾斜影と同じ描画に、毎フレーム光源の位置から計算した `sx, sy` を渡します。

```js
// js/shadows.js — dynamicSkew()
let gx = light.x - footX;
let gy = (light.y - (footY - 3)) * 1.5;     // ① 画面の縦距離 → 地面の奥行き（3/4 見下ろし補正）
const d    = Math.hypot(gx, gy);
const side = Math.abs(gy) / d;              // ② 1 = 前後からの光, 0 = 真横からの光
const len  = Math.min(0.25 + 0.02 * d, 0.75) * (0.35 + 0.65 * side); // ③ 遠いほど長い
const sx = (-gx / d) * len;                 // ④ 光と反対へ
let   sy = (-gy / d) * len / 1.5 + 0.10 * (1 - side); // ⑤ 真横の光でも線にならない下駄
sy = Math.min(sy, 0.28);
const strength = clamp(1.25 - dist / 230, 0, 1);      // ⑥ 光が遠いと影も薄い（ラボ独自）
```

| 光源の位置 | 影の見え方 |
| --- | --- |
| 奥（画面上側） | カメラ側へ長く伸びる |
| 真横 | 短くなる。`0.10` の下駄で 1px の線にはならない |
| 手前（画面下側） | `sy < 0` になり、体の後ろへ立ち上がる。ほとんど本体に隠れる |

壁による遮蔽は扱っていません。影を壁で止めるには、別途 shadowcasting などが必要です。

---

## よくある失敗

右パネルのチェックボックスで、メインステージでも再現できます。

### 黒の半透明 vs 乗算

![](docs/images/card-pit-black.png)

- **左:** 黒を α0.45 で `source-over` しています。影同士（キャラと岩）が重なった部分が濃くなり、色も灰色に濁ります。
- **右:** 青みのある乗算色を `darken` で合成しています。重なっても濃さは均一です。

> 技術メモ: 灰色を乗算する処理と、黒を半透明で重ねる処理は、数式の上では同じです（`dst·k` = `mix(dst, 0, 1-k)`）。違いが出るのは次の 2 点です。
> 1. 影色に色味（環境光の青）を付けられるかどうか
> 2. 重なりを `darken` でまとめられるかどうか（`source-over` は重ねるたびに暗くなる）

### 影をスプライトの子にする

![](docs/images/card-pit-child.gif)

右のキャラは、影をスプライトと同じだけ持ち上げています。ジャンプしても影と本体の距離が変わらないため、高さが読めません。

### 影を二重にする

![](docs/images/card-pit-double.png)

傾斜影の下に「接地感のため」の楕円を足すと、影が 2 つあるように見えます。傾斜影は足元から始まるので、それだけで接地して見えます。

---

## 夜のライティング

1. ライトマップ用の Canvas を環境光 `rgb(48,54,104)` で塗ります。
2. ランタンと妖精の位置に放射グラデーションを `lighter`（加算）で描きます。
3. ライトマップをシーン全体に `multiply` で重ねます。
4. 最後に、光源の周りに小さな発光（ハロー）を `lighter` で足します。

ランタンの光は、2 つの `sin` を足したゆらぎでわずかに明滅します。Dynamic 以外の手法でも夜に切り替えられます。光源が動いても影が動かない、という固定光源の限界を確かめられます。

![夜の比較](docs/images/stage-dynamic-night.png)

---

## 手続き生成のピクセルアート

外部の画像ファイルは使っていません。すべて `js/art.js` で 1px ずつ描いています。

| 部品 | やっていること |
| --- | --- |
| `PixelGrid` | 色を 1px 単位で持つグリッド。`rect` / `ellipse` / `line`（Bresenham）/ `outline` |
| `shadedEllipse` | 球体の法線と左上の光の内積から、4 階調の色を選びます。境界は 2×2 Bayer ディザでなじませます |
| `outline` | 透明ピクセルのうち、上下左右に不透明ピクセルがあるものを輪郭色で塗ります |
| 主人公 | 帽子・羽根・マント・杖・宝石を部位ごとに描きます。歩き 6 フレーム、待機 4 フレーム、ジャンプ 1 フレーム |
| スライム・妖精 | 潰れ具合や羽ばたきをパラメータにしてフレームを生成します |
| 木・岩・茂み | シード付き乱数（mulberry32）で、葉の質感・実・苔の位置を決めます |
| 地面 | 2 オクターブの値ノイズで草の階調を決め、正弦波で曲がる土の道を描きます。草の房・花・小石も散らします |

影の形はフレームのアルファから自動で作るので、アートを変えても影の素材は不要です。

---

## ファイル構成

```
index.html          ページ本体（UI・解説カード）
css/style.css       スタイル
js/art.js           手続き生成ピクセルアート（スプライト・地面）
js/shadows.js       ★ 影の 4 手法の本体（Blob / Drop / Skewed / Dynamic）
js/world.js         エンティティ（主人公・スライム・妖精・小物）と描画パイプライン、デバッグ表示
js/i18n.js          日本語 / 英語の文言
js/main.js          UI、メインステージ、4 分割比較、解説カード、キャプチャ用 API
tools/serve.mjs     開発用の静的サーバー
tools/capture.mjs   README 用画像の生成（puppeteer-core + Chrome）
tools/make_gifs.py  連番 PNG → GIF（Pillow）
docs/images/        README 用の画像
```

ビルド工程はありません。素の JavaScript を通常の `<script>` で読み込んでいるので、`index.html` をそのまま開いても動きます。

---

## ローカルで動かす / 画像を作り直す

```bash
node tools/serve.mjs
```

起動したら http://localhost:8777/ を開きます。

README の画像は、`?capture=1` で開いたページの `window.__lab` API を使って撮影しています。このモードではシミュレーションを固定刻みで進めます。

```bash
cd tools && npm install
```

```bash
node tools/capture.mjs
```

```bash
python3 tools/make_gifs.py
```

URL パラメータ: `?mode=blob|drop|skewed|dynamic|compare`、`&night=1`、`&debug=0`、`&auto=1`、`&lang=en`

---

## 元記事との違い

| 項目 | 記事（Godot 4.6） | このラボ（Canvas 2D） |
| --- | --- | --- |
| 乗算 | `canvas_item` シェーダー `blend_mul` | `globalCompositeOperation = 'multiply'` |
| シルエット | シェーダーで `mix(1, shade, alpha)` | `destination-in` で型抜きしたキャンバスをキャッシュ |
| 傾斜変換 | `draw_set_transform_matrix(Transform2D)` | `ctx.transform(1, 0, -sx, -sy, lift·sx, lift·sy)` |
| 影同士の重なり | — | 白い影レイヤーに `darken` → 1 回だけ乗算（追加） |
| Dynamic の濃さ | — | 光源からの距離で減衰（追加） |
| 符号 | 記事の行列表記 | 「影は光と反対へ伸びる」向きに合わせて符号を整理 |
| アート | 記事の素材 | すべて手続き生成（オリジナル） |

## ライセンス

[MIT](LICENSE)。影の手法と数値は上記 SpriteCook の記事によるものです。コードとアートはこのリポジトリのオリジナルです。

// README 用の画像を生成する: node tools/capture.mjs
// 事前に node tools/serve.mjs を起動しておく。PNG と GIF 用の連番フレームを docs/ 以下に保存する。
import puppeteer from 'puppeteer-core';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'docs', 'images');
const FRAMES = join(root, 'tools', '.frames');
const URL_BASE = process.env.LAB_URL || 'http://localhost:8777/';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--hide-scrollbars'] });
await mkdir(OUT, { recursive: true });
await rm(FRAMES, { recursive: true, force: true });

async function open(lang = 'ja') {
  const page = await browser.newPage();
  await page.goto(`${URL_BASE}?capture=1&lang=${lang}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__lab');
  return page;
}
const save = async (file, dataUrl) => writeFile(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
const png = async (page, name, expr) => save(join(OUT, name + '.png'), await page.evaluate(expr));
// 連番フレーム（tools/make_gifs.py が GIF にまとめる）
async function frames(page, name, expr, n, dt = 1 / 15) {
  const dir = join(FRAMES, name);
  await mkdir(dir, { recursive: true });
  for (let i = 0; i < n; i++) {
    await page.evaluate(`__lab.step(${dt}, 1)`);
    await save(join(dir, String(i).padStart(3, '0') + '.png'), await page.evaluate(expr));
  }
}

for (const lang of ['ja', 'en']) {
  const p = await open(lang);
  const sfx = lang === 'ja' ? '' : '-en';
  await p.evaluate('__lab.set({debug:false, mode:"skewed"}); __lab.step(1/60, 150)');
  if (lang === 'ja') {
    // メインステージ（各手法・昼）
    for (const m of ['blob', 'drop', 'skewed', 'dynamic']) {
      await p.evaluate(`__lab.set({mode:"${m}", debug:false, night:false})`);
      await png(p, `stage-${m}`, '__lab.snapStage(3)');
      await p.evaluate(`__lab.set({mode:"${m}", debug:true})`);
      await png(p, `stage-${m}-debug`, '__lab.snapStage(3)');
    }
    const nearHero = 'Object.assign(__lab.main.light, {x: __lab.hero.x + 46, y: __lab.hero.y - 26})';
    await p.evaluate(nearHero + '; __lab.set({mode:"dynamic", night:true, debug:false})');
    await png(p, 'stage-dynamic-night', '__lab.snapStage(3)');
    await p.evaluate('__lab.set({mode:"compare", night:false, debug:true})');
    await png(p, 'compare-day', '__lab.snapStage(3)');
    await p.evaluate(nearHero + '; __lab.set({mode:"compare", night:true, debug:false})');
    await png(p, 'compare-night', '__lab.snapStage(3)');
    // 失敗例をメインステージで
    await p.evaluate('__lab.set({mode:"skewed", night:false, debug:false, black:true})');
    await png(p, 'stage-pitfall-black', '__lab.snapStage(3)');
    await p.evaluate('__lab.set({black:false})');
    // GIF 用フレーム
    await p.evaluate('__lab.set({mode:"skewed", night:false, debug:false})');
    await frames(p, 'hero', '__lab.snapStage(2)', 75);
    await p.evaluate('__lab.set({mode:"compare", night:false, debug:false})');
    await frames(p, 'compare', '__lab.snapStage(2)', 60);
    await p.evaluate('__lab.set({mode:"dynamic", night:true, debug:true}); __lab.main.light.orbit={follow:__lab.hero,rx:56,ry:30,speed:1.2}');
    await frames(p, 'dynamic-night', '__lab.snapStage(2)', 60);
  }
  // カード（手法 4 種 + 失敗例 3 種）
  for (const id of ['blob', 'drop', 'skewed', 'dynamic', 'pit-black', 'pit-child', 'pit-double']) {
    await png(p, `card-${id}${sfx}`, `__lab.snapCard("${id}", 3)`);
    if (!sfx && ['blob', 'drop', 'skewed', 'dynamic', 'pit-child'].includes(id)) await frames(p, `card-${id}`, `__lab.snapCard("${id}", 3)`, 45);
  }
  await p.close();
}
await browser.close();
console.log('done');

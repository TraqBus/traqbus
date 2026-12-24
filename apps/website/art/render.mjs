// Renders the site's pictures from the model world in this folder into public/art.
// The tools are not site dependencies. To change a picture, from apps/website:
//   npm i --no-save three esbuild sharp playwright-core @fontsource-variable/anek-latin @fontsource-variable/anek-devanagari
//   CHROME=/path/to/chrome node art/render.mjs [name ...]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import sharp from 'sharp';
import { chromium } from 'playwright-core';

const here = p => fileURLToPath(new URL(p, import.meta.url));
const WIDTH = { 'street-back': 4608, 'street-front': 4608, bus: 1100, 'bus-empty': 1100, ready: 1200, kit: 1200 }; // others 1500
const font = f => 'data:font/woff2;base64,' + readFileSync(here(`../node_modules/@fontsource-variable/${f}`)).toString('base64');
const js = (await build({ entryPoints: [here('scenes.mjs')], bundle: true, write: false, format: 'iife', globalName: 'A' })).outputFiles[0].text;
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage();
await page.addScriptTag({ content: js });
await page.evaluate(list => A.fonts(list), [['Anek', font('anek-latin/files/anek-latin-latin-wght-normal.woff2')], ['AnekDeva', font('anek-devanagari/files/anek-devanagari-devanagari-wght-normal.woff2')]]);
for (const name of process.argv.length > 2 ? process.argv.slice(2) : await page.evaluate(() => Object.keys(A.scenes))) {
  const url = await page.evaluate(n => A.scenes[n](220, 1), name);
  await sharp(Buffer.from(url.split(',')[1], 'base64')).resize({ width: WIDTH[name] ?? 1500 }).webp({ quality: 82, alphaQuality: 88, effort: 6 }).toFile(here(`../public/art/${name}.webp`));
  console.log(name);
}
await browser.close();

// Exports official item icons, and monster portraits for /bosses, by running the public Mevein wiki's own renderer
// in headless Chromium.
// Usage: npm run icons [-- --size 128]
// Requires a Chromium for Playwright (`npx playwright install chromium`) and network access to mevein.com.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { size: { type: 'string', default: '128' } } });
const size = Number(values.size);
if (!Number.isInteger(size) || size < 16 || size > 512) throw new Error('--size must be a whole number from 16 to 512.');

const catalog = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));
const ids = catalog.items.map(item => item.id);
const outDir = new URL('../assets/items/', import.meta.url);
const mobDir = new URL('../assets/mobs/', import.meta.url);
mkdirSync(outDir, { recursive: true });
mkdirSync(mobDir, { recursive: true });

const pageUrl = 'https://mevein.com/wiki/items';

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

// Download the wiki page and its renderer, then render offline: the browser makes no network requests.
const html = (await download(pageUrl)).toString('utf8');
const scriptPath = html.match(/<script src="(\/wiki\.js[^"]*)"/)?.[1];
if (!scriptPath) throw new Error('The wiki page no longer loads /wiki.js. Review the page before exporting.');
const rendererUrl = new URL(scriptPath, pageUrl).href;
const renderer = await download(rendererUrl);
const rendererSha256 = createHash('sha256').update(renderer).digest('hex');
// Monster ids and names, read from the renderer's monster table: the first id with a name is the one drawn for it.
const mobs = {};
for (const [, id, name] of renderer.toString('utf8').matchAll(/([a-z0-9_]+):\{kind:"[^"]*",name:"([^"]*)"/g)) {
  if (!Object.values(mobs).includes(name)) mobs[id] = name;
}
if (!Object.keys(mobs).length) console.log('No monster table found in the renderer; /bosses will show no portraits.');
const canvas = (kind, id) => `<canvas data-${kind}="${id}" width="${size}" height="${size}" style="width:${size}px;height:${size}px"></canvas>`;
const canvases = ids.map(id => canvas('item', id)).join('') + Object.keys(mobs).map(id => canvas('mob', id)).join('');
const pageHtml = html.replace('</body>', `<div id="icon-export">${canvases}</div></body>`);

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === pageUrl) return route.fulfill({ contentType: 'text/html', body: pageHtml });
    if (url === rendererUrl) return route.fulfill({ contentType: 'text/javascript', body: renderer });
    return route.abort();
  });
  await page.goto(pageUrl, { waitUntil: 'load' });
  await page.waitForTimeout(500);
  const icons = await page.evaluate(() => Object.fromEntries(
    [...document.querySelectorAll('#icon-export canvas')].map(canvas => {
      const ctx = canvas.getContext('2d');
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const drawn = pixels.some((value, index) => index % 4 === 3 && value > 0);
      return [canvas.dataset.item ? 'item:' + canvas.dataset.item : 'mob:' + canvas.dataset.mob, drawn ? canvas.toDataURL('image/png') : null];
    })));
  const missing = [];
  for (const id of ids) {
    if (!icons['item:' + id]) { missing.push(id); continue; }
    writeFileSync(new URL(`${id}.png`, outDir), Buffer.from(icons['item:' + id].split(',')[1], 'base64'));
  }
  writeFileSync(new URL('manifest.json', outDir), `${JSON.stringify({
    source: pageUrl, renderer: rendererUrl, rendererSha256, size,
    exported: ids.length - missing.length, missing,
  }, null, 2)}\n`);
  console.log(`Exported ${ids.length - missing.length} of ${ids.length} icons at ${size}px from ${rendererUrl}.`);
  if (missing.length) console.log(`No icon drawn for: ${missing.join(', ')}`);
  const drawnMobs = Object.fromEntries(Object.entries(mobs).filter(([id]) => icons['mob:' + id]));
  for (const id of Object.keys(drawnMobs)) {
    writeFileSync(new URL(`${id}.png`, mobDir), Buffer.from(icons['mob:' + id].split(',')[1], 'base64'));
  }
  writeFileSync(new URL('manifest.json', mobDir), `${JSON.stringify({
    source: pageUrl, renderer: rendererUrl, rendererSha256, size, mobs: drawnMobs,
  }, null, 2)}\n`);
  console.log(`Exported ${Object.keys(drawnMobs).length} of ${Object.keys(mobs).length} monster portraits.`);
} finally {
  await browser.close();
}

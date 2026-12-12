// Exports official item icons by running the public Mevein wiki's own icon renderer in headless Chromium.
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
mkdirSync(outDir, { recursive: true });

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
const canvases = ids.map(id =>
  `<canvas data-item="${id}" width="${size}" height="${size}" style="width:${size}px;height:${size}px"></canvas>`).join('');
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
    [...document.querySelectorAll('#icon-export canvas[data-item]')].map(canvas => {
      const ctx = canvas.getContext('2d');
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const drawn = pixels.some((value, index) => index % 4 === 3 && value > 0);
      return [canvas.dataset.item, drawn ? canvas.toDataURL('image/png') : null];
    })));
  const missing = [];
  for (const id of ids) {
    if (!icons[id]) { missing.push(id); continue; }
    writeFileSync(new URL(`${id}.png`, outDir), Buffer.from(icons[id].split(',')[1], 'base64'));
  }
  writeFileSync(new URL('manifest.json', outDir), `${JSON.stringify({
    source: pageUrl, renderer: rendererUrl, rendererSha256, size,
    exported: ids.length - missing.length, missing,
  }, null, 2)}\n`);
  console.log(`Exported ${ids.length - missing.length} of ${ids.length} icons at ${size}px from ${rendererUrl}.`);
  if (missing.length) console.log(`No icon drawn for: ${missing.join(', ')}`);
} finally {
  await browser.close();
}

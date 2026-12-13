import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import type { SKRSContext2D } from '@napi-rs/canvas';
import { titleColor, tooltipLines } from './present.ts';
import type { ItemResult, TooltipLine } from './present.ts';

// The game's tooltip fonts: Lora for the title, Inter for everything else. Both are SIL OFL; see assets/fonts.
const fontDir = new URL('../assets/fonts/', import.meta.url);
GlobalFonts.registerFromPath(fileURLToPath(new URL('Lora_600SemiBold.ttf', fontDir)), 'Card Lora');
for (const file of ['Inter_500Medium.ttf', 'Inter_600SemiBold.ttf']) {
  GlobalFonts.registerFromPath(fileURLToPath(new URL(file, fontDir)), 'Card Inter');
}

/** Official item icons, exported by `npm run icons` as assets/items/<item id>.png. */
const iconDir = new URL('../assets/items/', import.meta.url);

// Colors and measurements from the game's tooltip stylesheet (#tip), enlarged 1.25× for Discord.
const k = 1.25;
const theme = {
  background: 'rgba(6, 13, 11, 0.97)', edge: 'rgba(214, 180, 108, 0.5)', text: '#d9d2bf',
  warn: '#ffb070', corrupt: '#c9a2ff', hint: 'rgba(157, 179, 169, 0.55)', slot: '#0d1714', slotEdge: 'rgba(214, 180, 108, 0.25)',
};
const padX = 12 * k;
const padY = 9 * k;
// The tooltip shrinks to its longest line, up to a 290px maximum width.
const maxTextWidth = 290 * k;
const scale = 2;
const fonts = {
  title: `600 ${15 * k}px "Card Lora"`, normal: `500 ${11.5 * k}px "Card Inter"`,
  warn: `600 ${11.5 * k}px "Card Inter"`, bonus: `500 ${11.5 * k}px "Card Inter"`, corrupt: `500 ${11.5 * k}px "Card Inter"`, hint: `500 ${12 * k}px "Card Inter"`,
};
// Line boxes: the title is 15px at line-height 1.25 plus a 2px margin; other lines use line-height 1.5.
// A blank tooltip line is a full line tall, as in the game.
const heights = { title: (15 * 1.25 + 2) * k, normal: 11.5 * 1.5 * k, warn: 11.5 * 1.5 * k, bonus: 11.5 * 1.5 * k, corrupt: 11.5 * 1.5 * k, hint: 12 * 1.5 * k, gap: 11.5 * 1.5 * k };
const icon = heights.title + heights.normal;

export function iconPath(id: string) {
  const path = fileURLToPath(new URL(`${id}.png`, iconDir));
  return existsSync(path) ? path : undefined;
}

// The card fonts have no ✦ (the game's bonus mark), so it is drawn as a shape; ◆ has about the same width.
const star = '✦';
const measurable = (text: string) => text.replace(star, '◆');

/** Draws text, with a leading ✦ drawn as a four-pointed star in the same color. */
export function fillMarked(ctx: SKRSContext2D, text: string, x: number, y: number) {
  if (!text.startsWith(star)) return ctx.fillText(text, x, y);
  const size = Number(ctx.font.match(/([\d.]+)px/)![1]);
  const mark = ctx.measureText('◆').width;
  const r = size * 0.42;
  const cx = x + mark / 2;
  const inner = r * 0.28;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (Math.PI / 4) * i - Math.PI / 2;
    const radius = i % 2 ? inner : r;
    ctx.lineTo(cx + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
  }
  ctx.closePath();
  ctx.fill();
  ctx.fillText(text.slice(star.length), x + mark, y);
}

/** Collapses runs of spaces as the browser does in the game's tooltip. */
const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Shrinks a line's font until it fits. */
function fit(ctx: SKRSContext2D, text: string, font: string, maxWidth: number) {
  ctx.font = font;
  let size = Number(font.match(/([\d.]+)px/)![1]);
  while (size > 9 && ctx.measureText(measurable(text)).width > maxWidth) {
    size -= 0.5;
    ctx.font = font.replace(/[\d.]+px/, `${size}px`);
  }
}

/** Renders an item card laid out like the in-game tooltip, as a PNG buffer. */
export async function renderCard(result: ItemResult, { footer = true } = {}) {
  // The share code goes in the Discord message instead: with bonuses it is too long for the card.
  // A collage leaves the footer out; its own title says where the cards came from.
  const end: TooltipLine[] = footer ? [{ text: '', style: 'gap' }, { text: 'Generated', style: 'hint' }] : [];
  // The merchant price is on the card only, as in the game's tooltip; the text format leaves it out.
  const price = result.sellPrice === undefined ? "Can't be sold" : `Sells for ${result.sellPrice.toLocaleString('en-US')} gold`;
  const lines = ([...tooltipLines(result), { text: price, style: 'hint' }, ...end] as TooltipLine[])
    .map(line => ({ ...line, text: collapse(line.text) }));
  const path = iconPath(result.item.id);
  const iconSpace = path ? icon + 8 : 0;

  // Size the box to its content, like the browser does for the game's tooltip.
  const measure = createCanvas(1, 1).getContext('2d');
  const contentWidth = Math.min(maxTextWidth, Math.max(...lines.map((line, index) => {
    if (line.style === 'gap') return 0;
    measure.font = fonts[line.style];
    return Math.ceil(measure.measureText(measurable(line.text)).width) + (index < 2 ? iconSpace : 0);
  })));
  const width = contentWidth + padX * 2;
  const height = padY * 2 + lines.reduce((sum, line) => sum + heights[line.style], 0);
  const canvas = createCanvas(Math.ceil(width * scale), Math.ceil(height * scale));
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  // Tooltip box with its thin gold edge
  ctx.beginPath();
  ctx.roundRect(0.5, 0.5, width - 1, height - 1, 5 * k);
  ctx.fillStyle = theme.background;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = theme.edge;
  ctx.stroke();

  // Official icon in the top-right corner, beside the title and type lines
  if (path) {
    const iconX = width - padX - icon;
    ctx.beginPath();
    ctx.roundRect(iconX, padY, icon, icon, 4);
    ctx.fillStyle = theme.slot;
    ctx.fill();
    ctx.strokeStyle = theme.slotEdge;
    ctx.stroke();
    ctx.drawImage(await loadImage(path), iconX + 2, padY + 2, icon - 4, icon - 4);
  }

  let y = padY;
  lines.forEach((line, index) => {
    const lineHeight = heights[line.style];
    if (line.style !== 'gap') {
      const maxWidth = contentWidth - (index < 2 ? iconSpace : 0);
      fit(ctx, line.text, fonts[line.style], maxWidth);
      ctx.fillStyle = index === 0 ? titleColor(result) : line.color ? line.color
        : line.style === 'warn' || line.style === 'corrupt' || line.style === 'hint' ? theme[line.style] : theme.text;
      ctx.textBaseline = 'middle';
      const box = line.style === 'title' ? lineHeight - 2 * k : lineHeight;
      fillMarked(ctx, line.text, padX, y + box / 2);
    }
    y += lineHeight;
  });
  return canvas.encode('png');
}

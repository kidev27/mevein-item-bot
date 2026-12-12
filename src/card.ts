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

// Colors and proportions from the game's tooltip stylesheet, enlarged ~1.25× for Discord.
const theme = {
  background: 'rgba(6, 13, 11, 0.97)', edge: 'rgba(214, 180, 108, 0.5)', text: '#d9d2bf',
  warn: '#ffb070', hint: 'rgba(157, 179, 169, 0.55)', slot: '#0d1714', slotEdge: 'rgba(214, 180, 108, 0.25)',
};
const width = 380;
const scale = 2;
const padX = 15;
const padY = 12;
const icon = 64;
const fonts = {
  title: '600 19px "Card Lora"', normal: '500 14px "Card Inter"',
  warn: '600 14px "Card Inter"', hint: '500 12.5px "Card Inter"',
};
const heights = { title: 24, normal: 21, warn: 21, hint: 18, gap: 8 };

export interface CardOptions { shareCode?: string }

function iconPath(id: string) {
  const path = fileURLToPath(new URL(`${id}.png`, iconDir));
  return existsSync(path) ? path : undefined;
}

/** Shrinks a line's font until it fits. */
function fit(ctx: SKRSContext2D, text: string, font: string, maxWidth: number) {
  ctx.font = font;
  let size = Number(font.match(/([\d.]+)px/)![1]);
  while (size > 9 && ctx.measureText(text).width > maxWidth) {
    size -= 0.5;
    ctx.font = font.replace(/[\d.]+px/, `${size}px`);
  }
}

/** Renders an item card that mirrors the in-game tooltip, as a PNG buffer. */
export async function renderCard(result: ItemResult, options: CardOptions = {}) {
  const [title, type, ...body] = tooltipLines(result);
  const footer: TooltipLine[] = [
    { text: '', style: 'gap' },
    { text: result.quality === undefined ? 'Custom build preview' : 'Custom build  ·  base stats, no bonuses or jewels', style: 'hint' },
  ];
  if (options.shareCode) footer.push({ text: options.shareCode, style: 'hint' });
  const lines = [...body, ...footer];

  const headerHeight = Math.max(icon, heights.title + heights.normal + 4);
  const height = padY * 2 + headerHeight + 6 + lines.reduce((sum, line) => sum + heights[line.style], 0);
  const canvas = createCanvas(width * scale, Math.ceil(height * scale));
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  // Tooltip box with its thin gold edge
  ctx.beginPath();
  ctx.roundRect(0.5, 0.5, width - 1, height - 1, 6);
  ctx.fillStyle = theme.background;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = theme.edge;
  ctx.stroke();

  // Icon slot
  ctx.beginPath();
  ctx.roundRect(padX, padY, icon, icon, 5);
  ctx.fillStyle = theme.slot;
  ctx.fill();
  ctx.strokeStyle = theme.slotEdge;
  ctx.stroke();
  const path = iconPath(result.item.id);
  if (path) ctx.drawImage(await loadImage(path), padX + 2, padY + 2, icon - 4, icon - 4);

  // Title and type beside the icon
  const textX = padX + icon + 12;
  const textWidth = width - textX - padX;
  const headerTop = padY + (headerHeight - heights.title - heights.normal) / 2;
  ctx.textBaseline = 'alphabetic';
  fit(ctx, title.text, fonts.title, textWidth);
  ctx.fillStyle = titleColor(result);
  ctx.fillText(title.text, textX, headerTop + 18);
  fit(ctx, type.text, fonts.normal, textWidth);
  ctx.fillStyle = theme.text;
  ctx.fillText(type.text, textX, headerTop + heights.title + 15);

  // Body lines
  let y = padY + headerHeight + 6;
  for (const line of lines) {
    if (line.style !== 'gap') {
      fit(ctx, line.text, fonts[line.style as keyof typeof fonts], width - padX * 2);
      ctx.fillStyle = line.style === 'warn' ? theme.warn : line.style === 'hint' ? theme.hint : theme.text;
      ctx.fillText(line.text, padX, y + heights[line.style] - 6);
    }
    y += heights[line.style];
  }
  return canvas.encode('png');
}

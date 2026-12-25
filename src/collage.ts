import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { SKRSContext2D } from '@napi-rs/canvas';
import { fillMarked, iconPath, theme } from './card.ts';
import { gearScore } from './character.ts';
import type { LoadoutPiece, LoadoutSlot } from './loadout.ts';
import { titleColor, tooltipLines } from './present.ts';
import type { ItemResult } from './present.ts';
import { calculateItem } from './stats.ts';

// The game's equipment grid, read row by row: necklace, helmet, cape / weapon, armor, ring / mount, boots, pet.
const gridOrder: LoadoutSlot[] = ['necklace', 'helmet', 'cape', 'weapon', 'armor', 'ring', 'mount', 'boots', 'pet'];
const colors = {
  background: '#0b1311', panel: 'rgba(6, 13, 11, 0.97)', gold: '#e2c88a', text: '#d9d2bf', muted: '#a6b8af',
  details: '#5fd068', slot: '#0d1714',
};
const fonts = {
  heading: '600 44px "Card Lora"', title: '600 37px "Card Lora"', line: '500 29px "Card Inter"',
};
// Up to a full set, the game's 3-wide grid; more items (/viewgear takes up to 25) go 5 wide so the image isn't a tall strip.
const columnsFor = (count: number) => (count > 9 ? 5 : 3);
const tileWidth = 620;
const lineHeight = 42;
// The tooltip's blank lines, at half height so a full set stays compact.
const gapHeight = 21;
const pad = 26;
const gap = 16;
const header = 90;
const icon = 76;
// Bots may attach files up to 10 MiB; a full collage comes to well under 1 MiB, so this only guards against surprises.
export const maxCollageBytes = 8 * 1024 * 1024;

interface TileLine { text: string; font: string; color: string; height: number }

/** A tile's lines: the game's tooltip, line for line like the single item card, plus the gear score. */
function tileLines(result: ItemResult): TileLine[] {
  const lines = tooltipLines(result).map((line): TileLine => ({
    // The browser collapses runs of spaces in the game's tooltip.
    text: line.text.replace(/ {2,}/g, ' '),
    font: line.style === 'title' ? fonts.title : fonts.line,
    color: line.style === 'title' ? titleColor(result)
      : line.color ?? (line.style === 'warn' || line.style === 'corrupt' ? theme[line.style] : colors.text),
    height: line.style === 'gap' ? gapHeight : lineHeight,
  }));
  if (result.quality !== undefined) {
    // The tooltip has no gear score, so it goes under the quality line.
    const text = `GS ${gearScore([result]).toLocaleString('en-US')}`;
    lines.splice(3, 0, { text, font: fonts.line, color: colors.details, height: lineHeight });
  }
  return lines;
}

/** Draws a line, shrinking its font until it fits `maxWidth`. */
function fitLine(ctx: SKRSContext2D, line: TileLine, x: number, y: number, maxWidth: number) {
  let size = Number(line.font.match(/([\d.]+)px/)![1]);
  ctx.font = line.font;
  // ◆ is about as wide as the drawn ✦, which the font lacks.
  while (size > 12 && ctx.measureText(line.text.replace('✦', '◆')).width > maxWidth) {
    size -= 1;
    ctx.font = line.font.replace(/[\d.]+px/, `${size}px`);
  }
  ctx.fillStyle = line.color;
  fillMarked(ctx, line.text, x, y);
}

/** Renders an equipped set as same-size tiles, laid out like the game's equipment grid, as a PNG buffer. */
export async function renderCollage(pieces: LoadoutPiece[]) {
  const ordered = gridOrder.flatMap(slot => pieces.filter(piece => piece.slot === slot));
  if (!ordered.length) throw new Error('There is no gear to show.');
  const tiles = ordered.map(({ build }) => {
    const result = calculateItem(build.id, build);
    return { result, lines: tileLines(result) };
  });
  const across = Math.min(columnsFor(tiles.length), tiles.length);
  const oneEach = new Set(ordered.map(piece => piece.slot)).size === ordered.length;
  const rows = Math.ceil(tiles.length / across);
  // Every tile is as tall as the longest one, so the grid stays even.
  const tileHeight = pad * 2 + Math.max(...tiles.map(tile => tile.lines.reduce((sum, line) => sum + line.height, 0)));
  const width = pad * 2 + across * tileWidth + (across - 1) * gap;
  const height = header + rows * tileHeight + (rows - 1) * gap + pad;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colors.gold;
  ctx.font = fonts.heading;
  ctx.fillText(oneEach ? 'Equipped gear' : 'Gear', pad, 48);
  ctx.fillStyle = colors.muted;
  ctx.font = fonts.line;
  ctx.textAlign = 'right';
  ctx.fillText(`${tiles.length} item${tiles.length === 1 ? '' : 's'}`, width - pad, 50);
  ctx.textAlign = 'left';

  for (const [index, { result, lines }] of tiles.entries()) {
    const x = pad + (index % across) * (tileWidth + gap);
    const y = header + Math.floor(index / across) * (tileHeight + gap);
    ctx.beginPath();
    ctx.roundRect(x, y, tileWidth, tileHeight, 8);
    ctx.fillStyle = colors.panel;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = titleColor(result);
    ctx.stroke();
    const path = iconPath(result.item.id);
    if (path) {
      ctx.fillStyle = colors.slot;
      ctx.fillRect(x + tileWidth - pad - icon, y + pad, icon, icon);
      ctx.drawImage(await loadImage(path), x + tileWidth - pad - icon + 4, y + pad + 4, icon - 8, icon - 8);
    }
    const textWidth = tileWidth - pad * 2;
    let lineY = y + pad;
    lines.forEach((line, row) => {
      // The first two lines sit beside the icon.
      if (line.text) fitLine(ctx, line, x + pad, lineY + line.height / 2, row < 2 && path ? textWidth - icon - 12 : textWidth);
      lineY += line.height;
    });
  }
  const png = await canvas.encode('png');
  if (png.length > maxCollageBytes) throw new Error('That collage came out too large for Discord.');
  return png;
}

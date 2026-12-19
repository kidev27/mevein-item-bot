import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { SKRSContext2D } from '@napi-rs/canvas';
import { fillMarked, iconPath } from './card.ts';
import { gearScore } from './character.ts';
import { loadoutSlotName } from './loadout.ts';
import type { LoadoutPiece, LoadoutSlot } from './loadout.ts';
import { gameValue, itemTitle, rarityColors, titleColor } from './present.ts';
import type { ItemResult } from './present.ts';
import { calculateItem, rarityAt } from './stats.ts';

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
const tileWidth = 560;
const lineHeight = 44;
const pad = 26;
const gap = 16;
const header = 90;
const icon = 76;
// Bots may attach files up to 10 MiB; a full collage comes to well under 1 MiB, so this only guards against surprises.
export const maxCollageBytes = 8 * 1024 * 1024;

interface TileLine { text: string; font: string; color: string }

const number = (value: number, digits: number) => value.toLocaleString('en-US', { maximumFractionDigits: digits });

/** A tile's lines: title, quality and slot, a details line, then base stats, bonus lines and jewels. */
function tileLines(result: ItemResult, slot: LoadoutSlot): TileLine[] {
  const { item } = result;
  const line = (text: string, color = colors.text) => ({ text, font: fonts.line, color });
  const quality = result.quality === undefined ? undefined : `${result.rarity} ${number(result.quality, 2)}% · ${item.tier} tier`;
  const details = [
    result.quality !== undefined && `GS ${gearScore([result]).toLocaleString('en-US')}`,
    item.requiredLevel && `Req. Lv ${item.requiredLevel}`,
    result.corruption && `Corruption ${result.corruption}`,
    item.unique && 'Unique',
  ].filter(Boolean).join(' · ');
  return [
    { text: itemTitle(result), font: fonts.title, color: titleColor(result) },
    line(quality ? `${quality} · ${loadoutSlotName(slot)}` : loadoutSlotName(slot)),
    ...(details ? [line(details, colors.details)] : []),
    // Value first, as a compact list; the card keeps the tooltip's "label  value" order.
    ...result.stats.map(stat => line(`${gameValue(stat).replace(/^\+/, '')} ${stat.label}`)),
    ...result.bonuses.map(bonus => line(`✦ ${gameValue(bonus)} ${bonus.label}  ${number(bonus.roll, 2)}%`, rarityColors[rarityAt(bonus.roll)])),
    ...result.jewels.map(jewel => {
      const effect = jewel.stat === 'crit' ? `${number(jewel.value * 100, 3)}%` : number(jewel.value, 6);
      return line(`◆ ${jewel.name}${jewel.plus ? ` +${jewel.plus}` : ''} · +${effect} ${jewel.label}`, colors.muted);
    }),
  ];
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
  const tiles = ordered.map(({ slot, build }) => {
    const result = calculateItem(build.id, build);
    return { result, lines: tileLines(result, slot) };
  });
  const across = Math.min(columnsFor(tiles.length), tiles.length);
  const oneEach = new Set(ordered.map(piece => piece.slot)).size === ordered.length;
  const rows = Math.ceil(tiles.length / across);
  // Every tile is as tall as the longest one, so the grid stays even.
  const tileHeight = pad * 2 + Math.max(...tiles.map(tile => tile.lines.length)) * lineHeight;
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
    lines.forEach((line, row) =>
      // The first two lines sit beside the icon.
      fitLine(ctx, line, x + pad, y + pad + row * lineHeight + lineHeight / 2, row < 2 && path ? textWidth - icon - 12 : textWidth));
  }
  const png = await canvas.encode('png');
  if (png.length > maxCollageBytes) throw new Error('That collage came out too large for Discord.');
  return png;
}

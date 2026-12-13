import { createCanvas, loadImage } from '@napi-rs/canvas';
import { renderCard } from './card.ts';
import type { LoadoutPiece, LoadoutSlot } from './loadout.ts';
import { calculateItem } from './stats.ts';

// The game's equipment grid, read row by row: necklace, helmet, cape / weapon, armor, ring / mount, boots, pet.
const gridOrder: LoadoutSlot[] = ['necklace', 'helmet', 'cape', 'weapon', 'armor', 'ring', 'mount', 'boots', 'pet'];
const background = '#0b1311';
const gold = '#e2c88a';
const muted = '#a6b8af';
const gap = 24;
const pad = 32;
const header = 70;
// Bots may attach files up to 10 MiB; seven cards come to well under 1 MiB, so this only guards against surprises.
export const maxCollageBytes = 8 * 1024 * 1024;

/** Renders the cards of an equipped set side by side, laid out like the game's equipment grid, as a PNG buffer. */
export async function renderCollage(pieces: LoadoutPiece[]) {
  const ordered = gridOrder.flatMap(slot => pieces.filter(piece => piece.slot === slot));
  if (!ordered.length) throw new Error('There is no gear to show.');
  const cards = await Promise.all(ordered.map(async ({ build }) =>
    loadImage(await renderCard(calculateItem(build.id, build), { footer: false }))));
  const columns = Math.min(3, cards.length);
  const columnWidth = Math.max(...cards.map(card => card.width));
  const tops = Array<number>(columns).fill(0);
  // Each card goes under the previous card in its column, so short cards don't leave gaps.
  const spots = cards.map((card, index) => {
    const column = index % columns;
    const y = tops[column];
    tops[column] += card.height + gap;
    return { card, x: pad + column * (columnWidth + gap), y: header + pad + y };
  });
  const width = pad * 2 + columns * columnWidth + (columns - 1) * gap;
  const height = header + pad * 2 + Math.max(...tops) - gap;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = gold;
  ctx.font = '600 40px "Card Lora"';
  ctx.fillText('Equipped gear', pad, pad + 20);
  ctx.fillStyle = muted;
  ctx.font = '500 26px "Card Inter"';
  ctx.textAlign = 'right';
  ctx.fillText(`${cards.length} item${cards.length === 1 ? '' : 's'} · exported with Mevein Toolkit`, width - pad, pad + 22);
  for (const { card, x, y } of spots) ctx.drawImage(card, x, y);
  const png = await canvas.encode('png');
  if (png.length > maxCollageBytes) throw new Error('That collage came out too large for Discord.');
  return png;
}

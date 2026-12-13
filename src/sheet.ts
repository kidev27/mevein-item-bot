import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { SKRSContext2D } from '@napi-rs/canvas';
import { iconPath } from './card.ts';
import type { CharacterResult } from './character.ts';
import { buffsText, gearLines, sheetNote, sheetSections, sheetSubtitle, sheetTitle } from './character-present.ts';

// Same palette and fonts as the item cards and gear collage (fonts are registered by card.ts).
const colors = {
  background: '#0b1311', panel: 'rgba(6, 13, 11, 0.97)', edge: 'rgba(214, 180, 108, 0.5)', gold: '#e2c88a',
  text: '#d9d2bf', muted: '#a6b8af', hint: 'rgba(157, 179, 169, 0.7)', slot: '#0d1714', slotEdge: 'rgba(214, 180, 108, 0.25)',
};
const width = 1280;
const pad = 36;
const gap = 20;
const columnWidth = (width - pad * 2 - gap * 2) / 3;
const rowHeight = 34;
const panelHead = 52;
const panelPad = 20;
const iconSize = 44;
const gearRow = iconSize + 14;
const gearColumns = 3;

function panel(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, title: string) {
  ctx.beginPath();
  ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 8);
  ctx.fillStyle = colors.panel;
  ctx.fill();
  ctx.strokeStyle = colors.edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.gold;
  ctx.font = '600 26px "Card Lora"';
  ctx.fillText(title, x + panelPad, y + panelHead / 2 + 4);
}

/** Draws text shrunk to fit `maxWidth`. */
function fitText(ctx: SKRSContext2D, text: string, x: number, y: number, maxWidth: number, font: string) {
  let size = Number(font.match(/([\d.]+)px/)![1]);
  ctx.font = font;
  while (size > 12 && ctx.measureText(text).width > maxWidth) {
    size -= 1;
    ctx.font = font.replace(/[\d.]+px/, `${size}px`);
  }
  ctx.fillText(text, x, y);
}

/** Renders a character sheet: attributes, combat stats, worn gear and buffs, as a PNG buffer. */
export async function renderSheet(result: CharacterResult) {
  const sections = sheetSections(result);
  const statsHeight = panelHead + panelPad + Math.max(...sections.map(section => section.rows.length)) * rowHeight;
  const gear = gearLines(result);
  const gearHeight = panelHead + panelPad + Math.max(1, Math.ceil(gear.length / gearColumns)) * gearRow;
  const top = pad + 96;
  const height = top + statsHeight + gap + gearHeight + 96;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = 'middle';

  ctx.fillStyle = colors.gold;
  fitText(ctx, sheetTitle(result), pad, pad + 24, width - pad * 2, '600 44px "Card Lora"');
  ctx.fillStyle = colors.muted;
  ctx.font = '500 24px "Card Inter"';
  ctx.fillText(sheetSubtitle(result), pad, pad + 70);

  sections.forEach((section, index) => {
    const x = pad + index * (columnWidth + gap);
    panel(ctx, x, top, columnWidth, statsHeight, section.title);
    section.rows.forEach((row, rowIndex) => {
      const y = top + panelHead + panelPad / 2 + rowIndex * rowHeight + rowHeight / 2;
      ctx.textAlign = 'right';
      ctx.fillStyle = colors.text;
      ctx.font = '600 21px "Card Inter"';
      ctx.fillText(row.value, x + columnWidth - panelPad, y);
      const valueWidth = ctx.measureText(row.value).width;
      ctx.textAlign = 'left';
      ctx.fillStyle = colors.muted;
      const label = row.note ? `${row.label}  (${row.note})` : row.label;
      fitText(ctx, label, x + panelPad, y, columnWidth - panelPad * 3 - valueWidth, '500 20px "Card Inter"');
    });
  });

  const gearTop = top + statsHeight + gap;
  panel(ctx, pad, gearTop, width - pad * 2, gearHeight, 'Gear');
  const gearColumn = (width - pad * 2 - panelPad * 2) / gearColumns;
  if (!gear.length) {
    ctx.fillStyle = colors.muted;
    ctx.font = '500 21px "Card Inter"';
    ctx.fillText('No gear', pad + panelPad, gearTop + panelHead + panelPad / 2 + gearRow / 2);
  }
  for (const [index, line] of gear.entries()) {
    const x = pad + panelPad + (index % gearColumns) * gearColumn;
    const y = gearTop + panelHead + panelPad / 2 + Math.floor(index / gearColumns) * gearRow;
    ctx.beginPath();
    ctx.roundRect(x, y, iconSize, iconSize, 5);
    ctx.fillStyle = colors.slot;
    ctx.fill();
    ctx.strokeStyle = colors.slotEdge;
    ctx.stroke();
    const path = iconPath(line.id);
    if (path) ctx.drawImage(await loadImage(path), x + 3, y + 3, iconSize - 6, iconSize - 6);
    ctx.textAlign = 'left';
    ctx.fillStyle = line.color;
    fitText(ctx, line.text, x + iconSize + 12, y + iconSize / 2, gearColumn - iconSize - 24, '600 21px "Card Inter"');
  }

  const footer = gearTop + gearHeight;
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.text;
  fitText(ctx, `Buffs: ${buffsText(result)}`, pad, footer + 32, width - pad * 2, '500 21px "Card Inter"');
  ctx.fillStyle = colors.hint;
  fitText(ctx, sheetNote, pad, footer + 66, width - pad * 2, '500 18px "Card Inter"');
  return canvas.encode('png');
}

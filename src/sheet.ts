import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { SKRSContext2D } from '@napi-rs/canvas';
import { iconPath } from './card.ts';
import type { CharacterResult } from './character.ts';
import type { SheetInput } from './character-present.ts';
import { attributeRows, buffsText, profileRows, sheetNote, statColumns } from './character-present.ts';
import type { SheetRow } from './character-present.ts';
import { loadoutSlots } from './loadout.ts';
import { itemTitle, titleColor } from './present.ts';

// Same palette and fonts as the item cards and gear collage (fonts are registered by card.ts).
const colors = {
  background: '#0b1311', panel: 'rgba(6, 13, 11, 0.97)', edge: 'rgba(214, 180, 108, 0.5)', gold: '#e2c88a',
  text: '#d9d2bf', muted: '#a6b8af', gear: '#5fd068', highlight: 'rgba(226, 200, 138, 0.09)', highlightEdge: '#e2c88a',
  hint: 'rgba(157, 179, 169, 0.7)', slot: '#0d1714',
};
const fonts = {
  title: '600 44px "Card Lora"', label: '500 29px "Card Inter"', value: '600 29px "Card Inter"',
  buffs: '500 29px "Card Inter"', note: '500 24px "Card Inter"',
};
const width = 1500;
const pad = 30;
const header = 90;
const rowHeight = 44;
const panelPad = 24;
const gap = 30;
const iconGap = 20;
// The gear strip shows every slot, so its squares fill the panel width edge to edge.
const square = (width - pad * 2 - iconGap * (loadoutSlots.length - 1)) / loadoutSlots.length;

function panel(ctx: SKRSContext2D, x: number, y: number, w: number, h: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fillStyle = colors.panel;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = colors.edge;
  ctx.stroke();
}

const panelHeight = (rows: number) => rows * rowHeight + panelPad * 2;

/** Shrinks the font until the text fits `maxWidth`, then draws it. */
function fitText(ctx: SKRSContext2D, text: string, x: number, y: number, maxWidth: number, font: string) {
  let size = Number(font.match(/([\d.]+)px/)![1]);
  ctx.font = font;
  while (size > 12 && ctx.measureText(text).width > maxWidth) {
    size -= 1;
    ctx.font = font.replace(/[\d.]+px/, `${size}px`);
  }
  ctx.fillText(text, x, y);
}

/** Draws panel rows: label on the left, value on the right, gear share in green before the value. */
function drawRows(ctx: SKRSContext2D, rows: SheetRow[], x: number, top: number, w: number) {
  rows.forEach((row, index) => {
    const y = top + panelPad + index * rowHeight + rowHeight / 2;
    if (row.highlight) {
      // A soft gold band with a bar at its left edge, and the value in gold.
      ctx.fillStyle = colors.highlight;
      ctx.fillRect(x - 10, y - rowHeight / 2 + 2, w + 20, rowHeight - 4);
      ctx.fillStyle = colors.highlightEdge;
      ctx.fillRect(x - 10, y - rowHeight / 2 + 2, 4, rowHeight - 4);
    }
    ctx.textAlign = 'right';
    ctx.font = fonts.value;
    ctx.fillStyle = row.highlight || row.accent ? colors.gold : colors.text;
    ctx.fillText(row.value, x + w, y);
    let used = ctx.measureText(row.value).width;
    if (row.badge) {
      // White tier letters on a rounded pill in the tier's color, left of the value.
      ctx.font = fonts.value;
      const textWidth = ctx.measureText(row.badge.text).width;
      const pillWidth = textWidth + 20;
      const right = x + w - used - (used ? 12 : 0);
      ctx.fillStyle = row.badge.color;
      ctx.beginPath();
      ctx.roundRect(right - pillWidth, y - rowHeight / 2 + 5, pillWidth, rowHeight - 10, 6);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(row.badge.text, right - pillWidth / 2, y);
      ctx.textAlign = 'right';
      used += pillWidth + (used ? 12 : 0);
    }
    if (row.gear) {
      const note = `(+${row.gear.toLocaleString('en-US')})`;
      ctx.font = fonts.label;
      ctx.fillStyle = colors.gear;
      ctx.fillText(note, x + w - used - 12, y);
      used += ctx.measureText(note).width + 12;
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = row.highlight ? colors.text : colors.muted;
    fitText(ctx, row.label, x, y, w - used - 16, fonts.label);
  });
}

/** Renders a character sheet: profile and attributes, the worn gear, combat stats and buffs, as a PNG buffer. */
export async function renderSheet(result: SheetInput) {
  const top = [profileRows(result), attributeRows(result)];
  const columns = statColumns(result);
  const topHeight = panelHeight(Math.max(...top.map(rows => rows.length)));
  const statsHeight = panelHeight(Math.max(...columns.map(column => column.rows.length)));
  const gearTop = header + topHeight + gap;
  const statsTop = gearTop + square + gap;
  const footer = statsTop + statsHeight;
  const height = footer + 110;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = 'middle';

  ctx.fillStyle = colors.gold;
  ctx.font = fonts.title;
  ctx.fillText('Character', pad, 46);

  // Two panels side by side: who the character is, and its attributes.
  const half = (width - pad * 3) / 2;
  top.forEach((rows, index) => {
    const x = pad + index * (half + pad);
    panel(ctx, x, header, half, topHeight);
    drawRows(ctx, rows, x + panelPad, header, half - panelPad * 2);
  });

  // One square per slot, empty when nothing is worn there.
  for (const [index, slot] of loadoutSlots.entries()) {
    const x = pad + index * (square + iconGap);
    const item = result.gear.find(piece => piece.item.slot === slot);
    ctx.fillStyle = colors.slot;
    ctx.fillRect(x, gearTop, square, square);
    ctx.lineWidth = 3;
    ctx.strokeStyle = item ? titleColor(item) : colors.edge;
    ctx.strokeRect(x, gearTop, square, square);
    if (!item) continue;
    const path = iconPath(item.item.id);
    if (path) ctx.drawImage(await loadImage(path), x + 8, gearTop + 8, square - 16, square - 16);
    else {
      ctx.textAlign = 'center';
      ctx.fillStyle = titleColor(item);
      fitText(ctx, itemTitle(item), x + square / 2, gearTop + square / 2, square - 12, fonts.note);
    }
    if (item.upgrade) {
      ctx.textAlign = 'right';
      ctx.font = fonts.value;
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#000';
      ctx.strokeText(`+${item.upgrade}`, x + square - 6, gearTop + square - 20);
      ctx.fillStyle = '#fff';
      ctx.fillText(`+${item.upgrade}`, x + square - 6, gearTop + square - 20);
    }
  }

  panel(ctx, pad, statsTop, width - pad * 2, statsHeight);
  const column = (width - pad * 2 - panelPad * 2) / columns.length;
  columns.forEach((section, index) =>
    drawRows(ctx, section.rows, pad + panelPad + index * column + (index ? panelPad / 2 : 0), statsTop, column - panelPad * 1.5));

  ctx.textAlign = 'left';
  ctx.fillStyle = colors.text;
  fitText(ctx, `Buffs: ${buffsText(result)}`, pad, footer + 38, width - pad * 2, fonts.buffs);
  ctx.fillStyle = colors.hint;
  fitText(ctx, sheetNote, pad, footer + 80, width - pad * 2, fonts.note);
  return canvas.encode('png');
}

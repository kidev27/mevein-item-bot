// Draws the bot's logo (an item tooltip card with a gem) in the card colors. Original art, not game assets.
// Usage: node scripts/make-logo.mjs  →  assets/logo.png (1024×1024, for the Discord app and bot icon)
import { writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';

const size = 1024;
const canvas = createCanvas(size, size);
const g = canvas.getContext('2d');
const gold = '#d6b46c';

// Background fills the square; Discord crops avatars to a circle, so everything below stays inside it.
const bg = g.createRadialGradient(512, 430, 60, 512, 512, 720);
bg.addColorStop(0, '#16302a');
bg.addColorStop(1, '#040907');
g.fillStyle = bg;
g.fillRect(0, 0, size, size);

// Draw the card 18% larger around the center so it reads at small avatar sizes.
g.translate(512, 512);
g.scale(1.18, 1.18);
g.translate(-512, -512);

// The tooltip card.
const card = { x: 302, y: 190, w: 420, h: 644, r: 34 };
g.beginPath();
g.roundRect(card.x, card.y, card.w, card.h, card.r);
g.fillStyle = 'rgba(6, 13, 11, 0.97)';
g.fill();
g.lineWidth = 14;
g.strokeStyle = gold;
g.stroke();

// A faceted gem at the top of the card.
const cx = 512, top = 260, mid = 360, bottom = 520, half = 120, crown = 70;
const facet = (points, color) => {
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fillStyle = color;
  g.fill();
};
facet([[cx - crown, top], [cx + crown, top], [cx + half, mid], [cx - half, mid]], '#ffe08a');
facet([[cx - crown, top], [cx, mid], [cx - half, mid]], '#ffd84a');
facet([[cx + crown, top], [cx + half, mid], [cx, mid]], '#f0b93a');
facet([[cx - half, mid], [cx, mid], [cx, bottom]], '#ff9a3c');
facet([[cx, mid], [cx + half, mid], [cx, bottom]], '#d9762a');

// Three stat lines in the bonus roll colors.
[['#5fd068', 270], ['#ffd84a', 220], ['#ff9a3c', 250]].forEach(([color, width], i) => {
  g.beginPath();
  g.roundRect(372, 600 + i * 66, width, 30, 15);
  g.fillStyle = color;
  g.fill();
});

writeFileSync(new URL('../assets/logo.png', import.meta.url), canvas.toBuffer('image/png'));
console.log('Saved assets/logo.png');

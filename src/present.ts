import { bonusLevel, calculateItem, rarityAt } from './stats.ts';

export type ItemResult = ReturnType<typeof calculateItem>;
type StatLine = ItemResult['stats'][number];

/** One tooltip line. Styles follow the in-game tooltip; `color` overrides the style's color (bonus lines). */
export interface TooltipLine { text: string; style: 'title' | 'normal' | 'warn' | 'corrupt' | 'bonus' | 'hint' | 'gap'; color?: string }

// Labels from the game client's tooltip.
const slotNames: Record<string, string> = {
  weapon: 'Weapon', helmet: 'Helmet', armor: 'Armor', boots: 'Boots', ring: 'Ring',
  necklace: 'Necklace', cape: 'Cape', mount: 'Mount', pet: 'Pet', tool: 'Tool',
};
const weaponNames: Record<string, string> = {
  sword: 'Sword', greatsword: 'Two-handed Greatsword', bow: 'Bow', dark_blade: 'Cursed Blade',
  staff: 'Horn', scythe: 'Scythe', dagger: 'Twin Daggers', rod: 'Staff',
};
const classNames: Record<string, string> = {
  warrior: 'Warrior', ninja: 'Archer', sigil: 'Dark Sigil', shaman: 'Songweaver',
  necromancer: 'Necromancer', shinobi: 'Ninja', wizard: 'Wizard',
};
export const weaponClasses: Record<string, string> = {
  greatsword: 'warrior', bow: 'ninja', sword: 'sigil', dark_blade: 'sigil', staff: 'shaman',
  scythe: 'necromancer', dagger: 'shinobi', rod: 'wizard',
};
const kindNames: Record<string, string> = {
  mount: 'Mount', pet: 'Pet', wedding_wear: 'Wedding wear · Armor', wedding_ring: 'Wedding ring',
};

/** Rarity colors from the game client, keyed by rarity name. */
export const rarityColors: Record<string, string> = {
  Common: '#e4e2dc', Uncommon: '#5fd068', Rare: '#ffd84a', Epic: '#ff9a3c', Legendary: '#ff4646',
};

const number = (value: number, digits: number, min = 0) =>
  value.toLocaleString('en-US', { minimumFractionDigits: min, maximumFractionDigits: digits });

/** Formats a stat the way the game's tooltip does: "+89", "+10.39", "+12.8%". */
export function gameValue(stat: StatLine) {
  if (stat.unit === 'percent') return `+${number(stat.value * 100, 1, 1)}%`;
  const suffix = stat.unit === 'seconds' ? ' s' : stat.unit === 'pixels' ? ' px' : '';
  const sign = ['seconds', 'pixels'].includes(stat.unit) || stat.id === 'normalVeinHits' ? '' : '+';
  return `${sign}${number(Math.round(stat.value * 100) / 100, 2)}${suffix}`;
}

export function itemTitle(result: ItemResult) {
  return result.upgrade > 0 ? `${result.item.name} +${result.upgrade}` : result.item.name;
}

export function titleColor(result: ItemResult) {
  return result.rarity ? rarityColors[result.rarity] : '#ffffff';
}

export function typeLine(result: ItemResult) {
  const { item } = result;
  if (item.kind !== 'equipment') {
    if (item.kind === 'tool') return `Tool  ·  ${item.tool === 'pickaxe' ? 'Pickaxe' : 'Fishing Rod'}`;
    return kindNames[item.kind] ?? slotNames[item.slot];
  }
  let text = slotNames[item.slot];
  if (item.weapon) text += `  ·  ${weaponNames[item.weapon]} (${classNames[weaponClasses[item.weapon]]})`;
  if (item.characterClass) text += `  ·  ${classNames[item.characterClass] ?? item.characterClass} only`;
  return text;
}

/** The card's lines, in the order the game's tooltip shows them. */
export function tooltipLines(result: ItemResult): TooltipLine[] {
  const { item } = result;
  const lines: TooltipLine[] = [
    { text: itemTitle(result), style: 'title' },
    { text: typeLine(result), style: 'normal' },
  ];
  if (result.quality !== undefined) {
    lines.push({
      text: `${result.rarity}  ${number(result.quality, 2)}%  ·  ${item.tier} tier  ·  Requires level ${item.requiredLevel ?? 1}`,
      style: 'normal',
    });
  }
  if (item.unique) lines.push({ text: 'UNIQUE', style: 'warn' });
  if (result.stats.length) {
    lines.push({ text: '', style: 'gap' });
    for (const stat of result.stats) lines.push({ text: `${stat.label}  ${gameValue(stat)}`, style: 'normal' });
  }
  if (result.bonuses.length) {
    lines.push({ text: '', style: 'gap' });
    for (const bonus of result.bonuses) {
      // The game colors each bonus by its roll, using the item quality rarity colors.
      lines.push({ text: `✦ ${bonus.label} ${gameValue(bonus)}  ${number(bonus.roll, 2)}%`, style: 'bonus', color: rarityColors[rarityAt(bonus.roll)] });
    }
  }
  if (result.jewelSlots) {
    lines.push({ text: '', style: 'gap' });
    for (const jewel of result.jewels) {
      const effect = jewel.stat === 'crit' ? `${number(Math.round(jewel.value * 1e5) / 1e3, 3)}%` : number(jewel.value, 6);
      lines.push({ text: `◆ Jewel: ${jewel.name}${jewel.plus ? ` +${jewel.plus}` : ''} (+${effect} ${jewel.label})`, style: 'normal' });
    }
    lines.push({ text: `Jewel slot ${result.jewels.length} / ${result.jewelSlots}`, style: 'normal' });
  }
  if (item.kind === 'mount' || item.kind === 'pet') {
    // As in the game: mounts and pets state the gear level their bonus lines are sized like.
    if (!result.bonuses.length) lines.push({ text: '', style: 'gap' });
    lines.push({ text: `Bonuses ${result.bonuses.length} / ${result.bonusSlots}  (like level ${bonusLevel(item)} gear)`, style: 'normal' });
    if (item.maxUpgrade) lines.push({ text: `Level  +${result.upgrade} / +${item.maxUpgrade}`, style: 'normal' });
  } else if (item.maxUpgrade) {
    const bonuses = result.bonusSlots !== undefined ? `      Bonuses ${result.bonuses.length} / ${result.bonusSlots}` : '';
    lines.push({ text: '', style: 'gap' },
      { text: `Upgrade level  +${result.upgrade} / +${item.maxUpgrade}${bonuses}`, style: 'normal' });
  }
  if (result.corruption) lines.push({ text: `Corruption: ${result.corruption}`, style: 'corrupt' });
  return lines;
}

/** Plain-text version for the Discord message, so the card is readable and searchable without the image. */
export function tooltipText(result: ItemResult) {
  return tooltipLines(result).filter(line => line.style !== 'gap').map(line => line.text.replace(/ {2,}/g, ' '));
}

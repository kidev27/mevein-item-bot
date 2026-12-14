import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = {
  build: '3bab18485f8b',
  url: 'https://mevein.com/main.js?v=3bab18485f8b',
  sha256: 'f5a5edea03d8a8cc29eb1553e4ba677d0e18a160bba8b22ce904e596b348379c',
};

const snapshotPath = process.argv[2];
if (!snapshotPath) throw new Error('Usage: node scripts/import-client.mjs <public-client.js>');
const bytes = readFileSync(snapshotPath);
if (createHash('sha256').update(bytes).digest('hex') !== source.sha256) {
  throw new Error('Snapshot differs from the reviewed client build. Review the new data layout and stat rules before importing.');
}
const client = bytes.toString('utf8');

// Read only the known data expressions from the checksum-pinned snapshot.
function dataBetween(left, right, variables = {}) {
  const start = client.indexOf(left);
  const end = client.indexOf(right, start + left.length);
  if (start < 0 || end < 0) throw new Error(`Data section missing: ${left}`);
  const expression = client.slice(start + left.length, end);
  return JSON.parse(JSON.stringify(runInNewContext(`(${expression})`, variables, { timeout: 200 })));
}

/** A mount or pet level table, with the premium level and default level from the function that reads it. */
function companionLevel(left, right, rule) {
  const levels = dataBetween(left, right);
  const [, premium, fallback] = client.slice(client.indexOf(rule)).match(/^\w+=e=>Le\(e\)\.premium\?(\d+):[\w$]+\[e\]\?\?(\d+)/) ?? [];
  if (!premium) throw new Error(`Level rule missing: ${rule}`);
  return { premium: Number(premium), default: Number(fallback), items: levels };
}

const definitions = dataBetween('M9e=', ',Ae=M9e');
const profiles = dataBetween('jh=', ',E4=');
const rarity = dataBetween('Ns=', ',Ub=');
const maxUpgrade = dataBetween('var tn=', ',Le=');
const bossCapeParents = dataBetween('GRe=', ',HJ=');
const unconvertedBossCapes = Object.values(bossCapeParents).flat();
const tierNames = [
  'Bronze', 'Silver', 'Gold', 'Blue', 'Purple', 'Purple', 'Cyan', 'Cyan',
  'Yellow', 'Yellow', 'Pink', 'Pink', 'Orange', 'Orange', 'Red', 'Jade', 'Abyssal',
];
const slotsByKind = { mount: 'mount', pet: 'pet', tool: 'tool', wedding_wear: 'armor', wedding_ring: 'ring' };

const items = Object.entries(definitions).flatMap(([id, item]) => {
  const slot = item.slot ?? slotsByKind[item.kind];
  if (!slot) return [];
  const kind = item.slot ? 'equipment' : item.kind;
  const tierIndex = item.tier ?? Math.max(0, Math.min(16, (Number(id.split('_').at(-1)) || 1) - 1));
  const tier = item.slot ? tierNames[tierIndex] : undefined;
  return [{
    id, name: item.name, kind, slot, tier,
    requiredLevel: item.level, characterClass: item.class, weapon: item.weapon,
    quality: kind === 'equipment', maxUpgrade: ['pet', 'wedding_ring'].includes(kind) ? 0 : maxUpgrade,
    power: item.power ?? 1, unique: item.unique || undefined,
    conversionParents: bossCapeParents[id],
    usesAbyssalScaling: (tier === 'Abyssal' && !unconvertedBossCapes.includes(id)) || undefined,
    mountSpeed: kind === 'mount' ? item.speed ?? 0 : undefined,
    goldPickupSeconds: kind === 'pet' ? item.gold : undefined,
    itemPickupSeconds: kind === 'pet' ? item.items : undefined,
    tool: item.tool,
    spouseEffect: ['married_ring_man', 'married_ring_woman'].includes(id) || undefined,
    price: item.price, premium: item.premium || undefined,
  }];
});

const rules = {
  profiles: Object.fromEntries(Object.entries(profiles).map(([slot, profile]) => [slot, profile.lines])),
  minimumUpgradeGain: dataBetween('qd=', ',A4='),
  proportionalUpgradeGain: dataBetween('A4=', ',Ns='),
  maxQuality: dataBetween('Mu=', ',Wb='),
  maxUpgrade, qualityCurve: rarity.curve,
  rarityThresholds: { green: rarity.green, yellow: rarity.yellow, orange: rarity.orange, red: rarity.red },
  bonusLines: {
    common: rarity.linesWhite, uncommon: rarity.linesGreen, rare: rarity.linesYellow,
    epic: rarity.linesOrange, legendary: rarity.linesRed,
  },
  jewelSlots: 1,
  legendaryJewelSlots: dataBetween(',rS=', ',Lb='),
  corruptionWear: dataBetween(',H1=', ',c3=').wear,
  // Bonus lines: value per item level at roll 0% and 100%, times the slot's weight.
  bonusRanges: dataBetween(',kD=', ',qd='),
  bonusWeights: Object.fromEntries(Object.entries(profiles).map(([slot, profile]) => [slot, profile.weight])),
  statOrder: dataBetween(',sa=', ',kr='),
  statLabels: dataBetween(',kr=', ',gQ=', { z: text => text }),
  percentStats: dataBetween(',gQ=', ',Fb='),
  wholeStats: dataBetween(',G9e=new Set(', '),jh='),
  // Merchants pay item price × sellRate, scaled by upgrade, bonuses, and quality.
  sellRate: dataBetween(',CRe=', ',s5='),
  jewels: Object.fromEntries(Object.entries(dataBetween(',no=', ',li=', { u: () => null }))
    .map(([id, jewel]) => [id, { name: jewel.name, stat: jewel.stat, value: jewel.value }])),
  jewelLabels: dataBetween('var rTe=', ',Hd=', { z: text => text }),
  jewelStep: dataBetween(',sTe=', ',w4='),
  jewelMaxPlus: dataBetween(',Hd=', ',sTe='),
  mountSpeedPerUpgrade: dataBetween('dRe=', ',mRe='),
  petPickupRange: dataBetween('vCe=', ',kCe='),
  weddingHealth: dataBetween('kRe=', ',MRe='),
  weddingHealthPerUpgrade: dataBetween('MRe=', ',lc='),
  spouseSpeed: dataBetween('wRe=', ',xRe='),
  spouseTeleportCooldown: dataBetween('vRe=', ',kRe='),
  pickaxeHit: dataBetween('Y0=ia,tJ=', ',BCe='),
  normalVeinHealth: dataBetween('var Zi=', ',mX='),
  fishingChance: dataBetween('ZCe=', ',eRe=', { wJ: dataBetween('KCe=12,wJ=', ',qCe=') }),
  // Mounts and pets have only bonus lines, sized like gear of a set level: premium ones 75, others from a table.
  companionBonusLines: dataBetween(',Kh=', ',ku='),
  companionLevels: {
    mount: companionLevel('var NRe=', ',oZ=', 'oZ=e=>Le(e).premium?'),
    pet: companionLevel(',$Re=', ',rZ=', 'rZ=e=>Le(e).premium?'),
  },
};
// Character rules for /playerstats: the client's own estimate of a character's stats from gear and points.
const classStats = ['name', 'weapon', 'mainStat', 'maxHp', 'hpPerLevel', 'maxMp', 'mpPerLevel', 'baseDefense', 'defPerLevel',
  'attackPower', 'atkPerLevel', 'dmgMult', 'moveSpeed', 'attackCooldown', 'attackReach', 'critChance', 'critMult', 'perPoint'];
const classes = dataBetween(',Ke=', ',H0=', { u: () => null });
const character = {
  classes: Object.fromEntries(dataBetween(',to=', ',Ke=').map(id =>
    [id, Object.fromEntries(classStats.map(key => [key, classes[id][key]]))])),
  attributes: dataBetween(',Fb=', ',G9e='),
  // Attribute points: perLevel a level after the first, each worth `value` points of the stat.
  attributePoints: dataBetween('var D4=', ',TD='),
  maxLevel: dataBetween('var yu=', ',lt='),
  // Levels past this add a share of attack, HP and Item Find per level instead of class growth.
  pastLevelFrom: dataBetween(',lt=', ',lX='),
  pastLevelBonus: dataBetween(',Jl=', ',Ab='),
  speedCap: dataBetween(',Ub=', ',MD=').speedCap,
  glory: dataBetween('var mi=', ';function B1').map(({ name, fame }) => ({ name, fame })),
  gloryFind: dataBetween('var fi=', ';var mi=').find,
  guildPerks: dataBetween(',p2=', ',N_='),
  // MP everyone gets back a second: `low` at level 1, growing evenly to `high` at level `at`; in a town, `town` of Max MP
  // when that is more. The Character window adds it to the MP Regen from gear and WIS.
  mpRegen: dataBetween('G0=', ';function f4(', Object.fromEntries([['D_e', ',O_e='], ['O_e', ',V_e='], ['V_e', ',N_e='], ['N_e', ',G0=']]
    .map(([name, end]) => [name, dataBetween(`,${name}=`, end)]))),
  // A hit on a player is cut to damage * defenseScale / (defenseScale + Defense).
  defenseScale: dataBetween(',C_e=', ',PI='),
};
const output = { source, rules, character, items };
writeFileSync(new URL('../data/catalog.json', import.meta.url), `${JSON.stringify(output, null, 2)}\n`);
console.log(`Imported ${items.length} wearable entries from ${source.build}.`);

import { ApplicationIntegrationType, InteractionContextType, SlashCommandBuilder } from 'discord.js';
import { loadoutSlots, loadoutSlotName } from '../loadout.ts';
import { catalog } from '../catalog.ts';
import { maxNameLength, pointsAt, sheetPerks } from '../character.ts';
import { listName, tierLists } from '../tierlist.ts';

const { maxQuality, maxUpgrade } = catalog.rules;

/** Server installs only: a command run from a personal (user) install can be forced private by server settings. */
const serverCommand = () => new SlashCommandBuilder()
  .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
  .setContexts(InteractionContextType.Guild);

export const buildItemCommand = serverCommand()
  .setName('builditem')
  .setDescription('Post an item card, from an item name or a share code')
  .addStringOption(option => option
    .setName('item').setDescription('Item name (autocompletes). With a code: show that item as this one, e.g. its Abyssal version').setAutocomplete(true))
  .addStringOption(option => option
    .setName('code').setDescription('Share code to load, e.g. mv1:bow_17:q100:u4. Other options change it'))
  .addNumberOption(option => option
    .setName('quality').setDescription('Item quality in percent (default 100)')
    .setMinValue(0).setMaxValue(maxQuality))
  .addIntegerOption(option => option
    .setName('upgrade').setDescription('Upgrade level (default +0)')
    .setMinValue(0).setMaxValue(maxUpgrade))
  .addIntegerOption(option => option
    .setName('corruption').setDescription('Corruption from bonus rerolls (default 0)')
    .setMinValue(0).setMaxValue(Math.floor(1 / catalog.rules.corruptionWear)))
  .addStringOption(option => option
    .setName('bonuses').setDescription('Bonus lines as shown in game, e.g. STA +19 73%, Max MP +84 55%'))
  .addStringOption(option => option
    .setName('jewels').setDescription('Jewels as shown in game, e.g. Topaz +4 (+27 DEX), Ruby +2'))
  .addBooleanOption(option => option
    .setName('abyssal').setDescription('Show the item in code as its Abyssal version, keeping its quality and bonus rolls'))
  .addStringOption(option => option
    .setName('format').setDescription('Post an image card (default) or the stats as text')
    .addChoices({ name: 'Image card', value: 'card' }, { name: 'Text', value: 'text' }));

export const viewGearCommand = serverCommand()
  .setName('viewgear')
  .setDescription('Post a collage of equipped gear copied with Mevein Toolkit, or of a tier list player')
  .addStringOption(option => option
    .setName('player').setDescription('A player on the tier list (autocompletes). Leave out to paste your own gear').setAutocomplete(true));

export const helpCommand = serverCommand()
  .setName('help')
  .setDescription('Show what the MeveinX commands do and how to use them');

const { character } = catalog;
// Built from the client's class, attribute, glory and guild perk data, so a new class or perk needs no code change.
export const playerStatsCommand = serverCommand()
  .setName('playerstats')
  .setDescription('Post a character sheet from class, level, attribute points, buffs and gear')
  .addStringOption(option => option
    .setName('tierlist').setDescription('A player on the tier list (autocompletes): posts their approved build').setAutocomplete(true))
  .addStringOption(option => option
    .setName('class').setDescription('Character class. Not needed when the pasted copy or code includes it')
    .addChoices(...Object.entries(character.classes).map(([id, cls]) => ({ name: cls.name, value: id }))))
  .addIntegerOption(option => option
    .setName('level').setDescription('Character level').setMinValue(1).setMaxValue(character.maxLevel))
  .addStringOption(option => option
    .setName('gear').setDescription('Gear only: a Mevein Toolkit copy or item share codes. Replaces the gear in code'))
  .addStringOption(option => option
    .setName('code').setDescription('Paste from Mevein Toolkit Copy, or a sheet\'s Share code. Other options change it'));
for (const stat of character.attributes) {
  playerStatsCommand.addIntegerOption(option => option
    .setName(stat).setDescription(`Attribute points spent on ${stat.toUpperCase()}`).setMinValue(0).setMaxValue(pointsAt(character.maxLevel)));
}
playerStatsCommand.addIntegerOption(option => option
  .setName('glory').setDescription('Glory headgear worn (adds Item Find)')
  .addChoices({ name: 'None', value: 0 }, ...character.glory.map((tier, index) =>
    ({ name: `${tier.name} (${tier.fame.toLocaleString('en-US')} fame)`, value: index + 1 }))));
for (const id of sheetPerks) {
  const perk = character.guildPerks[id];
  playerStatsCommand.addIntegerOption(option => option
    .setName(perk.name.toLowerCase()).setDescription(`Guild ${perk.name} perk rank (${perk.fmt.replace('%d', String(perk.per))} a rank)`)
    .setMinValue(0).setMaxValue(perk.max));
}
playerStatsCommand
  .addStringOption(option => option
    .setName('name').setDescription('Character name to show on the sheet').setMaxLength(maxNameLength))
  .addStringOption(option => option
    .setName('format').setDescription('Post an image sheet (default) or the stats as text')
    .addChoices({ name: 'Image sheet', value: 'card' }, { name: 'Text', value: 'text' }));

export const tierListCommand = serverCommand()
  .setName('tierlist')
  .setDescription('Show the verified builds of each class, ranked F to SSS')
  .addStringOption(option => option
    .setName('class').setDescription('Show one class in full (default: the top builds of every class)')
    .addChoices(...Object.entries(character.classes).map(([id, cls]) => ({ name: cls.name, value: id }))))
  .addStringOption(option => option
    .setName('list').setDescription('Rank by Overall (default), DPS or Item Find')
    .addChoices(...tierLists().map(list => ({ name: listName(list), value: list }))));

export const findItemsCommand = serverCommand()
  .setName('finditems')
  .setDescription('Search gear from approved tier list builds')
  .addStringOption(o => o.setName('item').setDescription('Part of an item name, ID or weapon type, e.g. bow').setMaxLength(80))
  .addStringOption(o => o.setName('slot').setDescription('Equipment slot')
    .addChoices(...loadoutSlots.map(slot => ({ name: loadoutSlotName(slot), value: slot }))))
  .addNumberOption(o => o.setName('quality').setDescription('Minimum quality (%)').setMinValue(0).setMaxValue(maxQuality))
  .addIntegerOption(o => o.setName('upgrade').setDescription('Minimum upgrade level').setMinValue(0).setMaxValue(maxUpgrade))
  .addStringOption(o => o.setName('bonuses').setDescription('Required bonus lines and minimum displayed values, e.g. DEX 30, Critical Chance 5%').setMaxLength(200));

export const bossesCommand = serverCommand()
  .setName('bosses')
  .setDescription('Show world boss timers from mevein.com, with each boss\'s portrait');

export const commands = [buildItemCommand, playerStatsCommand, tierListCommand, viewGearCommand, findItemsCommand, bossesCommand, helpCommand].map(command => command.toJSON());

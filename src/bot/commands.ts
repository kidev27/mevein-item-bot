import { ApplicationIntegrationType, InteractionContextType, SlashCommandBuilder } from 'discord.js';
import { catalog } from '../catalog.ts';

const { maxQuality, maxUpgrade } = catalog.rules;

/** Server installs only: a command run from a personal (user) install can be forced private by server settings. */
const serverCommand = () => new SlashCommandBuilder()
  .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
  .setContexts(InteractionContextType.Guild);

export const buildItemCommand = serverCommand()
  .setName('builditem')
  .setDescription('Post an item card, from an item name or a share code')
  .addStringOption(option => option
    .setName('item').setDescription('Item name (autocompletes). Leave out when you give a code').setAutocomplete(true))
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
  .addStringOption(option => option
    .setName('format').setDescription('Post an image card (default) or the stats as text')
    .addChoices({ name: 'Image card', value: 'card' }, { name: 'Text', value: 'text' }));

export const viewGearCommand = serverCommand()
  .setName('viewgear')
  .setDescription('Post a collage of equipped gear copied with Mevein Toolkit');

export const helpCommand = serverCommand()
  .setName('help')
  .setDescription('Show what the MeveinX commands do and how to use them');

export const commands = [buildItemCommand, viewGearCommand, helpCommand].map(command => command.toJSON());

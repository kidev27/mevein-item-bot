import { ApplicationIntegrationType, InteractionContextType, SlashCommandBuilder } from 'discord.js';
import type { SlashCommandSubcommandBuilder } from 'discord.js';
import { catalog } from '../catalog.ts';

const slots = ['weapon', 'helmet', 'armor', 'boots', 'ring', 'necklace', 'cape', 'mount', 'pet', 'tool'];
const { maxQuality, maxUpgrade } = catalog.rules;

/** The item options shared by /item build and /item raw. */
const withBuildOptions = (sub: SlashCommandSubcommandBuilder) => sub
    .addStringOption(option => option
      .setName('item').setDescription('Item name or ID').setRequired(true).setAutocomplete(true))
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
      .setName('jewels').setDescription('Jewels as shown in game, e.g. Topaz +4 (+27 DEX), Ruby +2'));

export const itemCommand = new SlashCommandBuilder()
  .setName('item')
  .setDescription('Build and share Mevein item cards')
  // Server installs only: a command run from a personal (user) install can be forced private by server settings.
  .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
  .setContexts(InteractionContextType.Guild)
  .addSubcommand(sub => withBuildOptions(sub
    .setName('build')
    .setDescription('Post an item card image and its share code')))
  .addSubcommand(sub => withBuildOptions(sub
    .setName('raw')
    .setDescription('Post an item\'s stats as text, with its share code')))
  .addSubcommand(sub => sub
    .setName('view')
    .setDescription('Recreate an item card from a share code')
    .addStringOption(option => option
      .setName('code').setDescription('Share code, e.g. mv1:bow_17:q100:u4').setRequired(true)))
  .addSubcommand(sub => sub
    .setName('import')
    .setDescription('Post a collage of equipped gear copied with Mevein Toolkit'))
  .addSubcommand(sub => sub
    .setName('search')
    .setDescription('Find item IDs by name')
    .addStringOption(option => option
      .setName('query').setDescription('Part of the item name').setRequired(true))
    .addStringOption(option => option
      .setName('slot').setDescription('Limit to one equipment slot')
      .addChoices(...slots.map(slot => ({ name: slot, value: slot })))))
  .addSubcommand(sub => sub
    .setName('help')
    .setDescription('List the item commands and how to use them'));

export const commands = [itemCommand.toJSON()];

import { Client, Events, GatewayIntentBits, MessageFlags } from 'discord.js';
import type { Interaction } from 'discord.js';
import { discordEnv } from './env.ts';
import { autocompleteItems, buildItemReply, cardButtonReply, collageReply, helpReply, importModal } from './handlers.ts';
import { parseLoadout } from '../loadout.ts';
import { characterFromEdit, editModal, editModalId, playerStatsReply, sheetButtonReply, sheetReply } from './playerstats.ts';
import { sheetPerks } from '../character.ts';
import { catalog } from '../catalog.ts';

const { token } = discordEnv(['DISCORD_TOKEN']);

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

async function handle(interaction: Interaction) {
  if (interaction.isAutocomplete() && interaction.commandName === 'builditem') {
    await interaction.respond(autocompleteItems(interaction.options.getFocused()));
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('card:')) {
    let content: string;
    try {
      content = cardButtonReply(interaction.customId, interaction.message.content);
    } catch (error) {
      content = error instanceof Error ? error.message : 'Something went wrong.';
    }
    await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.isButton() && interaction.customId === editModalId) {
    try {
      await interaction.showModal(editModal(interaction.message.content));
    } catch (error) {
      await interaction.reply({ content: error instanceof Error ? error.message : 'Something went wrong.', flags: MessageFlags.Ephemeral });
    }
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('sheet:')) {
    // Answers only the person who pressed the button; rendering View gear can take a moment.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      await interaction.editReply(await sheetButtonReply(interaction.customId, interaction.message.content));
    } catch (error) {
      await interaction.editReply({ content: error instanceof Error ? error.message : 'Something went wrong.' });
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId === editModalId) {
    let input;
    try {
      input = characterFromEdit(Object.fromEntries(['class', 'name', 'points', 'buffs', 'gear']
        .map(id => [id, interaction.fields.getTextInputValue(id)])));
    } catch (error) {
      await interaction.reply({ content: error instanceof Error ? error.message : 'Something went wrong.', flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply();
    try {
      await interaction.editReply(await sheetReply(input));
    } catch (error) {
      await interaction.deleteReply().catch(() => undefined);
      await interaction.followUp({ content: error instanceof Error ? error.message : 'Something went wrong.', flags: MessageFlags.Ephemeral });
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId === importModal.custom_id) {
    let pieces;
    try {
      pieces = parseLoadout(interaction.fields.getTextInputValue('loadout'));
    } catch (error) {
      // Problems with the paste are shown only to the person who pasted it.
      await interaction.reply({ content: error instanceof Error ? error.message : 'Something went wrong.', flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply();
    try {
      await interaction.editReply(await collageReply(pieces));
    } catch (error) {
      await interaction.deleteReply().catch(() => undefined);
      await interaction.followUp({ content: error instanceof Error ? error.message : 'Something went wrong.', flags: MessageFlags.Ephemeral });
    }
    return;
  }
  if (interaction.isStringSelectMenu() && interaction.customId === 'help:topic') {
    await interaction.update(helpReply(interaction.values[0]));
    return;
  }
  if (!interaction.isChatInputCommand()) return;
  try {
    if (interaction.commandName === 'viewgear') {
      await interaction.showModal(importModal);
      return;
    }
    if (interaction.commandName === 'help') {
      await interaction.reply({ ...helpReply(), flags: MessageFlags.Ephemeral });
      return;
    }
    if (interaction.commandName === 'playerstats') {
      const options = interaction.options;
      // Validate and render before replying so errors stay private to the caller.
      await interaction.reply(await playerStatsReply({
        code: options.getString('code'), class: options.getString('class'), level: options.getInteger('level'),
        name: options.getString('name'), gear: options.getString('gear'), glory: options.getInteger('glory'),
        points: Object.fromEntries(catalog.character.attributes.map(stat => [stat, options.getInteger(stat)])),
        perks: Object.fromEntries(sheetPerks.map(id => [id, options.getInteger(catalog.character.guildPerks[id].name.toLowerCase())])),
        format: options.getString('format'),
      }));
      return;
    }
    if (interaction.commandName !== 'builditem') return;
    // Validate and render before replying so errors stay private to the caller.
    await interaction.reply(await buildItemReply({
      item: interaction.options.getString('item'),
      code: interaction.options.getString('code'),
      quality: interaction.options.getNumber('quality'),
      upgrade: interaction.options.getInteger('upgrade'),
      corruption: interaction.options.getInteger('corruption'),
      bonuses: interaction.options.getString('bonuses'),
      jewels: interaction.options.getString('jewels'),
      format: interaction.options.getString('format'),
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Something went wrong.';
    const response = { content: message, flags: MessageFlags.Ephemeral } as const;
    if (interaction.replied || interaction.deferred) await interaction.followUp(response);
    else await interaction.reply(response);
  }
}

client.on(Events.InteractionCreate, interaction => {
  handle(interaction).catch(error => console.error('Interaction failed:', error));
});
client.once(Events.ClientReady, ready => console.log(`Logged in as ${ready.user.tag}`));
await client.login(token);

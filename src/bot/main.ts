import { handleReview, scheduleReviews } from './reviews.ts';
import { findItemCard, findPage } from './finditems.ts';
import { Client, Events, GatewayIntentBits, MessageFlags } from 'discord.js';
import type { ButtonInteraction, Interaction } from 'discord.js';
import { discordEnv } from './env.ts';
import { bossesReply, fetchBosses } from '../bosses.ts';
import { autocompleteItems, buildItemReply, cardButtonReply, collageReply, helpReply, importModal, userMessage } from './handlers.ts';
import { parseLoadout } from '../loadout.ts';
import { characterFromEdit, codeFromSheet, editModal, editModalId, playerStatsReply, sheetButtonReply, sheetReply, tierListSheetReply } from './playerstats.ts';
import { browseReply, playerChoices, playerGearReply, tierConfig, tierListReply, tierStore } from './tierlist.ts';
import { calculateCharacter } from '../character.ts';
import { decodeCharacter } from '../character-code.ts';
import { sheetPerks } from '../character.ts';
import { catalog } from '../catalog.ts';

const { token } = discordEnv(['DISCORD_TOKEN']);

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

async function handle(interaction: Interaction) {
  if ((interaction.isStringSelectMenu() || interaction.isButton()) && interaction.customId.startsWith('browse:')) {
    // Keep the public overview intact. Subsequent page changes and image swaps reuse the private reply.
    const privateView = interaction.message.flags.has(MessageFlags.Ephemeral);
    if (privateView) await interaction.deferUpdate();
    else await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const selection = interaction.isStringSelectMenu() ? interaction.values[0] : undefined;
      const reply = await browseReply(interaction.customId, selection);
      await interaction.editReply({ ...reply, attachments: [] });
    } catch {
      await interaction.editReply({ content: 'Could not open this build. Run /tierlist again.', components: [], attachments: [] });
    }
    return;
  }
  if (interaction.isStringSelectMenu() && interaction.customId === 'find:card') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      await interaction.editReply(await findItemCard(tierStore, interaction.values[0]));
    } catch (error) {
      await interaction.editReply(userMessage(error, 'Could not load this card.'));
    }
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('find:')) {
    const [, id, page] = interaction.customId.split(':');
    await interaction.deferUpdate();
    try {
      await interaction.editReply(findPage(tierStore, id, Number(page)));
    } catch (error) {
      await interaction.editReply({ content: userMessage(error, 'Search failed.'), components: [] });
    }
    return;
  }
  if (interaction.isAutocomplete() && (interaction.commandName === 'viewgear' || interaction.commandName === 'playerstats')) {
    await interaction.respond(playerChoices(interaction.options.getFocused()));
    return;
  }
  if (interaction.isAutocomplete() && interaction.commandName === 'builditem') {
    await interaction.respond(autocompleteItems(interaction.options.getFocused()));
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('card:')) {
    let content: string;
    try {
      content = cardButtonReply(interaction.customId, interaction.message.content);
    } catch (error) {
      content = userMessage(error);
    }
    await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.isButton() && interaction.customId === editModalId) {
    try {
      await interaction.showModal(editModal(interaction.message.content));
    } catch (error) {
      await interaction.reply({ content: userMessage(error), flags: MessageFlags.Ephemeral });
    }
    return;
  }
  if (interaction.isButton() && interaction.customId === 'sheet:tierlist') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      await interaction.editReply(await submitToTierList(interaction));
    } catch (error) {
      await interaction.editReply({ content: userMessage(error) });
    }
    return;
  }
  if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.customId.startsWith('tier:')) {
    await handleReview(interaction);
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('sheet:')) {
    // Answers only the person who pressed the button; rendering View gear can take a moment.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      await interaction.editReply(await sheetButtonReply(interaction.customId, interaction.message.content));
    } catch (error) {
      await interaction.editReply({ content: userMessage(error) });
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId === editModalId) {
    let input;
    try {
      input = characterFromEdit(Object.fromEntries(['class', 'name', 'points', 'buffs', 'gear']
        .map(id => [id, interaction.fields.getTextInputValue(id)])));
    } catch (error) {
      await interaction.reply({ content: userMessage(error), flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply();
    try {
      await interaction.editReply(await sheetReply(input));
    } catch (error) {
      await interaction.deleteReply().catch(() => undefined);
      await interaction.followUp({ content: userMessage(error), flags: MessageFlags.Ephemeral });
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId === importModal.custom_id) {
    let pieces;
    try {
      pieces = parseLoadout(interaction.fields.getTextInputValue('loadout'), { repeats: true });
    } catch (error) {
      // Problems with the paste are shown only to the person who pasted it.
      await interaction.reply({ content: userMessage(error), flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply();
    try {
      await interaction.editReply(await collageReply(pieces));
    } catch (error) {
      await interaction.deleteReply().catch(() => undefined);
      await interaction.followUp({ content: userMessage(error), flags: MessageFlags.Ephemeral });
    }
    return;
  }
  if (interaction.isStringSelectMenu() && interaction.customId === 'help:topic') {
    await interaction.update(helpReply(interaction.values[0]));
    return;
  }
  if (!interaction.isChatInputCommand()) return;
  try {
    if (interaction.commandName === 'finditems') {
      const options = interaction.options;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await interaction.editReply(findPage(tierStore, interaction.id, 0, {
        item: options.getString('item'), slot: options.getString('slot'), quality: options.getNumber('quality'),
        upgrade: options.getInteger('upgrade'), bonuses: options.getString('bonuses'),
      }));
      return;
    }
    if (interaction.commandName === 'viewgear') {
      const player = interaction.options.getString('player');
      if (!player) {
        await interaction.showModal(importModal);
        return;
      }
      await interaction.deferReply();
      try {
        await interaction.editReply(await playerGearReply(player));
      } catch (error) {
        await interaction.deleteReply().catch(() => undefined);
        await interaction.followUp({ content: userMessage(error), flags: MessageFlags.Ephemeral });
      }
      return;
    }
    if (interaction.commandName === 'tierlist') {
      await interaction.reply(tierListReply({ class: interaction.options.getString('class'), list: interaction.options.getString('list') }));
      return;
    }
    if (interaction.commandName === 'bosses') {
      await interaction.deferReply();
      try {
        await interaction.editReply(bossesReply(await fetchBosses()));
      } catch (error) {
        await interaction.deleteReply().catch(() => undefined);
        await interaction.followUp({ content: userMessage(error), flags: MessageFlags.Ephemeral });
      }
      return;
    }
    if (interaction.commandName === 'help') {
      await interaction.reply({ ...helpReply(), flags: MessageFlags.Ephemeral });
      return;
    }
    if (interaction.commandName === 'playerstats' && interaction.options.getString('tierlist')) {
      await interaction.deferReply();
      try {
        await interaction.editReply(await tierListSheetReply(interaction.options.getString('tierlist')!, interaction.options.getString('format')));
      } catch (error) {
        await interaction.deleteReply().catch(() => undefined);
        await interaction.followUp({ content: userMessage(error), flags: MessageFlags.Ephemeral });
      }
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
      abyssal: interaction.options.getBoolean('abyssal'),
      format: interaction.options.getString('format'),
    }));
  } catch (error) {
    const message = userMessage(error);
    const response = { content: message, flags: MessageFlags.Ephemeral } as const;
    if (interaction.deferred && interaction.commandName === 'finditems') await interaction.editReply({ content: message });
    else if (interaction.replied || interaction.deferred) await interaction.followUp(response);
    else await interaction.reply(response);
  }
}

/**
 * Submit to tier list: checks the build, keeps it as pending and sends it for review: to the review channel when one
 * is set, otherwise to each reviewer by DM.
 */
async function submitToTierList(interaction: ButtonInteraction) {
  if (!tierConfig.reviewerIds.length) return { content: "The tier list isn't open yet." };
  // Only whoever posted the sheet can submit it, so nobody enters someone else's build.
  const author = interaction.message.interactionMetadata?.user.id;
  if (author !== interaction.user.id) return { content: 'Only the person who posted this sheet can submit it.' };
  const result = calculateCharacter(decodeCharacter(codeFromSheet(interaction.message.content)));
  const entry = tierStore.submit(result, interaction.user.id, interaction.guildId ?? undefined);
  scheduleReviews(client);
  const status = entry.previousId
    ? 'Update pending. Your current ranking stays active until the update is approved.'
    : 'Submission pending. A reviewer will check your build before it appears on /tierlist.';
  return { content: status + ' You’ll get a DM with the decision if your DMs are open.' };
}

client.on(Events.InteractionCreate, interaction => {
  handle(interaction).catch(error => console.error('Interaction failed:', error));
});
client.once(Events.ClientReady, ready => {
  console.log(`Logged in as ${ready.user.tag}`);
  scheduleReviews(ready);
  setInterval(() => scheduleReviews(ready), 5 * 60_000).unref();
});
await client.login(token);

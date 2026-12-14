import { findItemCard, findPage } from './finditems.ts';
import { Client, Events, GatewayIntentBits, MessageFlags } from 'discord.js';
import type { ButtonInteraction, Interaction } from 'discord.js';
import { discordEnv } from './env.ts';
import { autocompleteItems, buildItemReply, cardButtonReply, collageReply, helpReply, importModal } from './handlers.ts';
import { parseLoadout } from '../loadout.ts';
import { characterFromEdit, codeFromSheet, editModal, editModalId, playerStatsReply, sheetButtonReply, sheetReply } from './playerstats.ts';
import { browseReply, decisionNotice, reviewAction, reviewedMessage, reviewMessage, tierConfig, tierListReply, tierStore } from './tierlist.ts';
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
      await interaction.editReply(error instanceof Error ? error.message : 'Could not load this card.');
    }
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('find:')) {
    const [, id, page] = interaction.customId.split(':');
    await interaction.deferUpdate();
    try {
      await interaction.editReply(findPage(tierStore, id, Number(page)));
    } catch (error) {
      await interaction.editReply({ content: error instanceof Error ? error.message : 'Search failed.', components: [] });
    }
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
  if (interaction.isButton() && interaction.customId === 'sheet:tierlist') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      await interaction.editReply(await submitToTierList(interaction));
    } catch (error) {
      await interaction.editReply({ content: error instanceof Error ? error.message : 'Something went wrong.' });
    }
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('tier:')) {
    let reviewed;
    try {
      reviewed = reviewAction(interaction.customId, interaction.user.id);
    } catch (error) {
      await interaction.reply({ content: error instanceof Error ? error.message : 'Something went wrong.', flags: MessageFlags.Ephemeral });
      return;
    }
    const { entry, action } = reviewed;
    await interaction.update(reviewedMessage(entry, action === 'remove' ? interaction.user.id : undefined));
    // Closed DMs only mean the submitter isn't told; the review still stands.
    await client.users.send(entry.userId, decisionNotice(entry, action)).catch(() => undefined);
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
      await interaction.showModal(importModal);
      return;
    }
    if (interaction.commandName === 'tierlist') {
      await interaction.reply(tierListReply({ class: interaction.options.getString('class'), list: interaction.options.getString('list') }));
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
  const { reviewChannelId, reviewerIds } = tierConfig;
  if (!reviewChannelId && !reviewerIds.length) return { content: "The tier list isn't open yet." };
  // Only whoever posted the sheet can submit it, so nobody enters someone else's build.
  const author = interaction.message.interactionMetadata?.user.id;
  if (author && author !== interaction.user.id) return { content: 'Only the person who posted this sheet can submit it.' };
  const result = calculateCharacter(decodeCharacter(codeFromSheet(interaction.message.content)));
  const entry = tierStore.submit(result, interaction.user.id, interaction.guildId ?? undefined);
  const message = await reviewMessage(entry);
  const sends = reviewChannelId
    ? [client.channels.fetch(reviewChannelId).then(async channel => {
      if (!channel?.isSendable()) throw new Error(`Review channel ${reviewChannelId} can't be posted to.`);
      await channel.send(message);
    })]
    : reviewerIds.map(id => client.users.send(id, message));
  const sent = await Promise.allSettled(sends);
  for (const failed of sent.filter(outcome => outcome.status === 'rejected')) console.error('Tier list review failed to send:', failed.reason);
  // Kept only if at least one reviewer can see it.
  if (!sent.some(outcome => outcome.status === 'fulfilled')) {
    tierStore.remove(entry.id);
    throw new Error("The tier list can't take submissions right now. Try again later.");
  }
  return { content: 'Submitted. Your build is pending verification: a reviewer checks it before it shows on `/tierlist`. '
    + "You'll get a DM with the result if your DMs are open." };
}

client.on(Events.InteractionCreate, interaction => {
  handle(interaction).catch(error => console.error('Interaction failed:', error));
});
client.once(Events.ClientReady, ready => console.log(`Logged in as ${ready.user.tag}`));
await client.login(token);

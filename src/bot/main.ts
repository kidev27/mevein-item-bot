import { Client, Events, GatewayIntentBits, MessageFlags } from 'discord.js';
import type { Interaction } from 'discord.js';
import type { Slot } from '../catalog.ts';
import { discordEnv } from './env.ts';
import { autocompleteItems, buildReply, cardButtonReply, collageReply, helpReply, importModal, rawReply, searchReply, toBuild, viewReply } from './handlers.ts';
import { parseLoadout } from '../loadout.ts';

const { token } = discordEnv(['DISCORD_TOKEN']);

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

async function handle(interaction: Interaction) {
  if (interaction.isAutocomplete() && interaction.commandName === 'item') {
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
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'item') return;
  const sub = interaction.options.getSubcommand();
  try {
    if (sub === 'import') {
      await interaction.showModal(importModal);
      return;
    }
    if (sub === 'help') {
      await interaction.reply({ content: helpReply(), flags: MessageFlags.Ephemeral });
      return;
    }
    const buildOptions = () => ({
      item: interaction.options.getString('item', true),
      quality: interaction.options.getNumber('quality'),
      upgrade: interaction.options.getInteger('upgrade'),
      corruption: interaction.options.getInteger('corruption'),
      bonuses: interaction.options.getString('bonuses'),
      jewels: interaction.options.getString('jewels'),
    });
    if (sub === 'raw') {
      await interaction.reply({ content: rawReply(toBuild(buildOptions())) });
      return;
    }
    if (sub === 'search') {
      const slot = interaction.options.getString('slot') as Slot | null;
      await interaction.reply({
        content: searchReply(interaction.options.getString('query', true), slot ?? undefined),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    // Validate and render before replying so errors stay private to the caller.
    const reply = sub === 'view'
      ? await viewReply(interaction.options.getString('code', true))
      : await buildReply(buildOptions());
    await interaction.reply(reply);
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

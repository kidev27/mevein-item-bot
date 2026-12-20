import { ButtonStyle, ComponentType, MessageFlags, TextInputStyle } from 'discord.js';
import type { ButtonInteraction, Client, ModalSubmitInteraction, APIModalInteractionResponseCallbackData } from 'discord.js';
import type { TierStore, TierEntry } from '../tierlist.ts';
import { decisionNotice, isReviewer, reviewAction, reviewedMessage, reviewMessage, tierConfig, tierStore } from './tierlist.ts';
import { parseLoadout } from '../loadout.ts';
import { collageReply, userMessage } from './handlers.ts';

interface Delivery {
  send(destination: string, entry: TierEntry): Promise<string>;
  edit(destination: string, messageId: string, entry: TierEntry): Promise<void>;
}

// Record each successful delivery independently. If a decision arrives during a send,
// its saved status differs from the entry and the next pass updates that copy.
export async function syncReviews(store: TierStore, destinations: string[], delivery: Delivery) {
  for (const entry of store.entries()) {
    for (const destination of destinations) {
      const copy = entry.copies?.find(c => c.destination === destination);
      if (copy ? copy.status === entry.status : entry.status !== 'pending') continue;
      const snapshot = { ...entry };
      try {
        let messageId = copy?.messageId;
        if (messageId) {
          try { await delivery.edit(destination, messageId, snapshot); }
          catch (error) {
            if (!(error instanceof Error && 'code' in error && error.code === 10008)) throw error;
            if (snapshot.status === 'pending') messageId = await delivery.send(destination, snapshot);
          }
        } else messageId = await delivery.send(destination, snapshot);
        store.recordCopy(entry, { destination, messageId, status: snapshot.status });
      } catch (error) {
        console.error('Review delivery failed, will retry', entry.id, error instanceof Error ? error.message : 'Unknown error');
      }
    }
  }
}

let queue = Promise.resolve();
export function scheduleReviews(client: Client) {
  const { reviewChannelId, reviewerIds } = tierConfig;
  if (!reviewerIds.length) return;
  // Every reviewer gets a DM; a review channel, when set, gets a copy too. Each copy is kept in step with the decision.
  const destinations = [...(reviewChannelId ? [`channel:${reviewChannelId}`] : []), ...reviewerIds.map(id => `dm:${id}`)];
  async function channelFor(destination: string) {
    const [kind, id] = destination.split(':');
    if (kind === 'dm') return client.users.createDM(id);
    const channel = await client.channels.fetch(id);
    if (!channel?.isSendable()) throw new Error('Review channel unavailable.');
    return channel;
  }
  queue = queue.then(() => syncReviews(tierStore, destinations, {
    async send(destination, entry) {
      const channel = await channelFor(destination);
      return (await channel.send(await reviewMessage(entry))).id;
    },
    async edit(destination, messageId, entry) {
      const channel = await channelFor(destination);
      await channel.messages.edit(messageId, reviewedMessage(entry));
    },
  })).catch(error => console.error('Review sync failed', error));
}

export function decisionModal(action: string, id: string): APIModalInteractionResponseCallbackData {
  const field = (custom_id: string, label: string, required: boolean) => ({
    type: ComponentType.ActionRow as const, components: [{
      type: ComponentType.TextInput as const, style: TextInputStyle.Paragraph,
      custom_id, label, required, max_length: 250,
    }],
  });
  const removing = action === 'remove';
  return {
    custom_id: `tier:${action}:${id}`,
    title: removing ? 'Confirm removal from tier list' : action === 'approve' ? 'Approve build' : 'Reject build',
    components: [
      ...(action === 'approve' ? [] : [field('reason', 'Reason shown to the submitter', true)]),
      ...(removing ? [] : [field('notes', 'Private verification notes or evidence', false)]),
    ],
  };
}

export async function handleReview(interaction: ButtonInteraction | ModalSubmitInteraction) {
  const [, action, id] = interaction.customId.split(':');
  const user = interaction.user.id;
  const flags = MessageFlags.Ephemeral;
  try {
    if (!isReviewer(user)) throw new Error('Only tier list reviewers can do that.');
    const entry = tierStore.get(id);
    if (!entry || !['approved', 'pending'].includes(entry.status)) throw new Error('This review is no longer active.');
    if (interaction.isButton()) {
      if (action === 'gear' || action === 'previous') {
        await interaction.deferReply({ flags });
        if (action === 'gear') {
          await interaction.editReply(await collageReply(parseLoadout(entry.code)));
        } else {
          const previous = entry.previousId && tierStore.get(entry.previousId);
          if (!previous) throw new Error('Previous build unavailable.');
          const { files } = await reviewMessage(previous);
          await interaction.editReply({ content: 'Previous build', files });
        }
        return;
      }
      if (entry.status !== (action === 'remove' ? 'approved' : 'pending')) throw new Error('This decision is out of date.');
      await interaction.showModal(decisionModal(action, id));
      return;
    }
    await interaction.deferReply({ flags });
    const reason = action === 'approve' ? '' : interaction.fields.getTextInputValue('reason');
    const notes = action === 'remove' ? '' : interaction.fields.getTextInputValue('notes');
    reviewAction(interaction.customId, user, tierStore, tierConfig.reviewerIds, notes, reason);
    scheduleReviews(interaction.client);
    // Older installations did not save review message IDs.
    if (interaction.message && !entry.copies?.some(c => c.messageId === interaction.message!.id)) {
      await interaction.message.edit(reviewedMessage(entry)).catch(() => undefined);
    }
    const components = action === 'approve' ? [{
      type: ComponentType.ActionRow as const, components: ['sheet', 'gear'].map(view => ({
        type: ComponentType.Button as const, style: ButtonStyle.Secondary as const, label: view === 'sheet' ? 'View character' : 'View gear',
        custom_id: `browse:${view}:${entry.classId}:overall:0:${id}`,
      })),
    }] : [];
    const sent = await interaction.client.users.send(entry.userId, {
      content: decisionNotice(entry, action), components, allowedMentions: { parse: [] },
    }).catch(() => null);
    await interaction.editReply(`Decision saved. ${sent ? 'Submitter notified.' : 'Could not DM the submitter.'}`);
  } catch (error) {
    const content = userMessage(error, 'Review failed. Try again in a moment.');
    if (interaction.deferred) await interaction.editReply({ content });
    else await interaction.reply({ content, flags });
  }
}

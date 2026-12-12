import { REST, Routes } from 'discord.js';
import { commands } from './commands.ts';
import { discordEnv } from './env.ts';

const { token, applicationId, guildId } = discordEnv(['DISCORD_TOKEN', 'DISCORD_APPLICATION_ID']);

const rest = new REST().setToken(token);
// Guild commands update instantly, so use them while testing. Without a guild ID, register globally.
const route = guildId
  ? Routes.applicationGuildCommands(applicationId, guildId)
  : Routes.applicationCommands(applicationId);
await rest.put(route, { body: commands });
console.log(`Registered ${commands.length} command(s) ${guildId ? `in guild ${guildId}` : 'globally'}.`);

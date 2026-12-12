import { REST, Routes } from 'discord.js';
import { commands } from './commands.ts';

const { DISCORD_TOKEN: token, DISCORD_APPLICATION_ID: applicationId, DISCORD_GUILD_ID: guildId } = process.env;
if (!token || !applicationId) {
  console.error('Set DISCORD_TOKEN and DISCORD_APPLICATION_ID in .env (see .env.example).');
  process.exit(1);
}

const rest = new REST().setToken(token);
// Guild commands update instantly, so use them while testing. Without a guild ID, register globally.
const route = guildId
  ? Routes.applicationGuildCommands(applicationId, guildId)
  : Routes.applicationCommands(applicationId);
await rest.put(route, { body: commands });
console.log(`Registered ${commands.length} command(s) ${guildId ? `in guild ${guildId}` : 'globally'}.`);

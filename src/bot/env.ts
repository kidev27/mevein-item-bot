type Name = 'DISCORD_TOKEN' | 'DISCORD_APPLICATION_ID' | 'DISCORD_GUILD_ID';

const isPlaceholder = (value: string) => value.startsWith('your-');
const isId = (value: string) => /^\d{17,20}$/.test(value);

/** Reads Discord settings from .env and stops with a clear message if any are missing or still placeholders. */
export function discordEnv(required: Name[]) {
  const read = (name: Name) => process.env[name]?.trim() ?? '';
  const problems: string[] = [];
  for (const name of required) {
    if (!read(name) || isPlaceholder(read(name))) problems.push(`${name} is missing or still a placeholder.`);
  }
  const applicationId = read('DISCORD_APPLICATION_ID');
  if (applicationId && !isPlaceholder(applicationId) && !isId(applicationId)) {
    problems.push('DISCORD_APPLICATION_ID should be a number, such as 1234567890123456789.');
  }
  const guildId = read('DISCORD_GUILD_ID');
  if (guildId && !isId(guildId)) {
    problems.push("DISCORD_GUILD_ID should be your test server's numeric ID (right-click the server → Copy Server ID), or empty to register globally.");
  }
  if (problems.length) {
    console.error(`Check your .env file or environment variables (see .env.example):\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  return { token: read('DISCORD_TOKEN'), applicationId, guildId: guildId || undefined };
}

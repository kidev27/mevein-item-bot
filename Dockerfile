# Stage 1: export the official item icons and monster portraits with the Playwright browser image.
# The tag matches the playwright version in package-lock.json.
FROM mcr.microsoft.com/playwright:v1.63.0-noble AS icons
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY data data
COPY scripts scripts
RUN node scripts/export-icons.mjs

# Stage 2: the bot, with runtime dependencies only.
FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY assets assets
COPY data data
COPY src src
COPY --from=icons /app/assets/items assets/items
COPY --from=icons /app/assets/mobs assets/mobs
# Tier list entries are kept here; mount a volume on it so they survive a rebuild.
RUN mkdir storage && chown node:node storage
VOLUME /app/storage
USER node
# Pass DISCORD_TOKEN and DISCORD_APPLICATION_ID as environment variables at run time.
CMD ["node", "src/bot/main.ts"]

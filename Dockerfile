FROM node:22-bookworm-slim AS production-dependencies

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

FROM node:22-bookworm-slim AS migration-dependencies

WORKDIR /app
COPY package*.json ./
RUN npm ci

FROM node:22-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production

COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --chown=node:node . .

USER node

EXPOSE 3000

CMD ["node", "app.js"]

FROM node:22-bookworm-slim AS migrator

WORKDIR /app
ENV NODE_ENV=production

COPY --from=migration-dependencies /app/node_modules ./node_modules
COPY --chown=node:node . .

USER node

CMD ["npm", "run", "db:migrate"]

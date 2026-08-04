# HanSong backend — multi-stage build
# Builds the Express server and runs it. PostgreSQL + Redis are provided
# externally via DATABASE_URL / REDIS_URL environment variables.

# ---- Build stage ----
FROM node:20-alpine AS build
WORKDIR /app

# Copy workspace manifests first for better layer caching.
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json

RUN npm ci

# Copy source and build the server.
COPY server ./server
RUN npm run build -w server

# ---- Runtime stage ----
FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

# Install only production deps for the server workspace.
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
RUN npm ci --omit=dev

# Copy the compiled server output.
COPY --from=build /app/server/dist ./server/dist
COPY server/package.json ./server/package.json

EXPOSE 4000
CMD ["node", "server/dist/index.js"]

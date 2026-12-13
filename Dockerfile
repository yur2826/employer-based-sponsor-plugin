# Cloud Run image for Streamable HTTP MCP (`dist/http.js`).
# Stdio local install continues to use `node dist/index.js` outside this image.
#
# Build context: this directory (employer-based-sponsor-plugin/).
# Never bake SUPABASE_ANON_KEY into the image — set env at deploy time.

FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
ENV PORT=8080
EXPOSE 8080
USER node
CMD ["node", "dist/http.js"]

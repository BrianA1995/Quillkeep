# AI Story Telling web server.
#   docker compose up -d     (see docker-compose.yml and docs/SERVER.md)

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npx vite build

FROM node:22-bookworm-slim
ENV NODE_ENV=production STORY_DATA=/data PORT=8080
WORKDIR /app
COPY package.json package-lock.json ./
# sharp makes image thumbnails on the server
RUN npm ci --omit=dev --ignore-scripts && npm install --no-save sharp@0.34 && npm cache clean --force
COPY electron ./electron
COPY server ./server
COPY --from=build /app/dist ./dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8080/api/session').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server/server.cjs"]

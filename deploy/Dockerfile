# Imagem do app. O caminho base (BASE_PATH) é fixado no build: mudou o caminho, reconstrua.
# Contexto de build: raiz do repositório.
FROM node:22-alpine AS build
WORKDIR /src
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/theme/package.json packages/theme/
COPY packages/db/package.json packages/db/
RUN npm ci --no-audit --no-fund
COPY . .
ARG BASE_PATH=/
RUN BASE_PATH="$BASE_PATH" npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 STORAGE_DIR=/data/files
COPY --from=build /src/apps/web/.next/standalone ./
COPY --from=build /src/apps/web/.next/static ./apps/web/.next/static
# Arquivos estáticos (Service Worker, página offline, modelo de CSV): o modo standalone não os inclui.
COPY --from=build /src/apps/web/public ./apps/web/public
# Bootstrap da primeira escola (roda sob demanda com o usuário dono do banco).
COPY --from=build /src/scripts/bootstrap.ts ./scripts/bootstrap.ts
COPY --from=build /src/scripts/recover-access.ts ./scripts/recover-access.ts
COPY --from=build /src/packages/core/src ./packages/core/src
# sharp/libvips é LGPL e opcional (otimização de imagens do Next está desligada).
RUN rm -rf node_modules/sharp node_modules/@img
# Arquivos enviados (imagens): volume próprio, gravável pelo usuário do app.
RUN mkdir -p /data/files && chown -R node:node /data
VOLUME ["/data/files"]
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

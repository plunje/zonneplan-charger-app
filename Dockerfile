# Self-hosted image: API + 5-minute Zonneplan poll + PWA in one Node process (spec 004, research §11).
# Build stages run on the build machine's own architecture; their output is plain JavaScript, so the
# final stage for linux/arm64 (Raspberry Pi) or linux/amd64 only copies files and needs no emulation.

FROM --platform=$BUILDPLATFORM node:22-alpine AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM --platform=$BUILDPLATFORM node:22-alpine AS backend
WORKDIR /src/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY backend/ ./
RUN npm run build && npm ci --omit=dev

FROM node:22-alpine
ARG BUILD_TIME=""
ARG VERSION=dev
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PUBLIC_DIR=/app/public \
    PORT=8080 \
    BUILD_TIME=$BUILD_TIME \
    APP_VERSION=$VERSION
WORKDIR /app
COPY --from=backend --chown=node:node /src/backend/package.json ./package.json
COPY --from=backend --chown=node:node /src/backend/node_modules ./node_modules
COPY --from=backend --chown=node:node /src/backend/dist ./dist
COPY --from=frontend --chown=node:node /src/frontend/dist ./public
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "dist/src/server/main.js"]

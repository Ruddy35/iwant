FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force

COPY server/bunny ./server/bunny
COPY server/auth.ts server/http.ts server/previews.ts ./server/
COPY cloud/endpoints ./cloud/endpoints
COPY cloud/lib ./cloud/lib
COPY src/features/wishlists/demo.ts ./src/features/wishlists/
COPY src/shared/calendar.ts src/shared/wish-order.ts ./src/shared/

ARG IWANT_VERSION=local
ARG IWANT_COMMIT=local
ENV NODE_ENV=production PORT=8080 IWANT_VERSION=${IWANT_VERSION} IWANT_COMMIT=${IWANT_COMMIT}
LABEL org.opencontainers.image.version=${IWANT_VERSION} org.opencontainers.image.revision=${IWANT_COMMIT}
USER node
EXPOSE 8080
CMD ["node", "server/bunny/index.ts"]

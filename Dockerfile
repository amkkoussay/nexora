# Nexora — frontend + backend proxy in one image.
# Without QWEN_API_KEY the container runs the labelled demo simulation;
# pass a real key at run time for real answers:
#   docker build -t nexora .
#   docker run --rm -p 3001:3001 nexora                      # demo simulation
#   docker run --rm -p 3001:3001 -e QWEN_API_KEY=... nexora  # real mode
FROM node:22-alpine

WORKDIR /app

# Install pinned server dependencies first (better layer caching).
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev

# Application files. tests/, eval/, assets/ and .git are excluded via
# .dockerignore — the runtime does not need them.
COPY index.html app.html params.json ./
COPY css ./css
COPY js ./js
COPY server/server.js server/config.js server/prompts.js server/demo.js server/router.js server/router-model.json ./server/

ENV NODE_ENV=production
ENV PORT=3001
EXPOSE 3001

USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
    CMD wget -qO- http://127.0.0.1:3001/api/health || exit 1

CMD ["node", "server/server.js"]

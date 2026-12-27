FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NODE_LLAMA_CPP_SKIP_DOWNLOAD=true
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY scripts/model.js scripts/model.js
ARG BUNDLE_MODEL=true
RUN mkdir -p models && case "$BUNDLE_MODEL" in \
    true) npm run model ;; \
    compact) npm run model -- --compact ;; \
    false) echo 'Using external inference' ;; \
    *) exit 1 ;; esac
COPY index.html vite.config.js ./
COPY public public
COPY src src
RUN npm run build && npm prune --omit=dev --no-audit --no-fund
# The model runs on the CPU. Leave optional CUDA and Vulkan binaries in the build stage.
RUN rm -rf node_modules/@node-llama-cpp/*-cuda* node_modules/@node-llama-cpp/*-vulkan

FROM node:22-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 ca-certificates && rm -rf /var/lib/apt/lists/* && mkdir /data && chown node:node /data
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/models ./models
COPY --from=build /app/dist ./dist
COPY server ./server
COPY package*.json ./
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DB_PATH=/data/live.db
USER node
EXPOSE 3000
HEALTHCHECK --interval=20s --start-period=40s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.js"]

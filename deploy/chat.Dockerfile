# Serveur du chat (server/chat.ts) pour la production. Contexte de build : la racine du dépôt.
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production OPENUI_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1
COPY package.json package-lock.json ./
# --ignore-scripts : aucun script d'installation (dont la télémétrie d'OpenUI).
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY mcp/ mcp/
COPY server/ server/
USER node
EXPOSE 4179
CMD ["node", "server/chat.ts"]

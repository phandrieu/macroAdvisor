# Serveur du chat (server/chat.ts) pour la production. Contexte de build : la racine du dépôt.
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production OPENUI_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1
COPY package.json package-lock.json ./
# --ignore-scripts : aucun script d'installation (dont la télémétrie d'OpenUI).
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY mcp/ mcp/
COPY server/ server/
# Validation des ISIN, partagée avec le front (server/portfolios.ts l'importe).
COPY frontend/portfolio/isin.ts frontend/portfolio/isin.ts
# Dossier du volume des comptes : un volume neuf reprend ce propriétaire, donc node peut y écrire.
RUN mkdir -p /app/data/accounts && chown node:node /app/data/accounts
USER node
EXPOSE 4179
CMD ["node", "server/chat.ts"]

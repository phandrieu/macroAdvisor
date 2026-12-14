// Configuration Vite du front (React). En dev, /api/chat (connexion, Desk, chat) va au serveur de chat (npm run chat).
import { dirname } from "node:path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const frontend = import.meta.dirname
const repo = dirname(frontend)
const chatPort = Number(process.env.CHAT_PORT ?? 4179)

export default defineConfig({
  root: frontend,
  base: "./",
  publicDir: false,
  plugins: [react()],
  server: {
    proxy: {
      // changeOrigin: false garde l'en-tête Host du navigateur : server/auth.ts compare Origin et Host
      // pour refuser les requêtes d'un autre site (Caddy fait de même en production).
      "/api/chat": { target: `http://127.0.0.1:${chatPort}`, changeOrigin: false },
    },
  },
  build: { outDir: `${repo}/dist`, emptyOutDir: true },
})

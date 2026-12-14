import { spawn } from "node:child_process"
import { dirname } from "node:path"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"

const frontend = import.meta.dirname
const repo = dirname(frontend)
const apiPort = 4178
const chatPort = Number(process.env.CHAT_PORT ?? 4179)

// En dev, Vite lance l’API Python et lui transmet /api ; /api/chat (chat, comptes, dashboard) va au serveur de chat (npm run chat).
const pythonApi = (): Plugin => ({
  name: "python-api",
  apply: "serve",
  configureServer(server) {
    const api = spawn("python3", ["-m", "backend", "--port", String(apiPort)], {
      cwd: repo,
      stdio: ["ignore", "ignore", "inherit"],
    })
    server.httpServer?.once("close", () => api.kill())
    process.once("exit", () => api.kill())
  },
})

export default defineConfig({
  root: frontend,
  base: "./",
  publicDir: false,
  plugins: [react(), pythonApi()],
  server: {
    proxy: {
      // changeOrigin: false garde l'en-tête Host du navigateur : server/auth.ts compare Origin et Host
      // pour refuser les requêtes d'un autre site (Caddy fait de même en production).
      "/api/chat": { target: `http://127.0.0.1:${chatPort}`, changeOrigin: false },
      "/api": `http://127.0.0.1:${apiPort}`,
    },
  },
  build: { outDir: `${repo}/dist`, emptyOutDir: true },
})

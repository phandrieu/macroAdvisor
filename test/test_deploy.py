"""Garde-fous des fichiers de production (deploy/) : syntaxe des scripts, ports, secrets hors des images."""

from __future__ import annotations

import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEPLOY = ROOT / "deploy"


class DeployFilesTests(unittest.TestCase):
    def test_scripts_are_valid_bash(self):
        for script in sorted(DEPLOY.glob("*.sh")):
            with self.subTest(script=script.name):
                subprocess.run(["bash", "-n", str(script)], check=True)

    def test_no_public_port(self):
        compose = (DEPLOY / "compose.prod.yml").read_text(encoding="utf-8")
        ports = re.findall(r'^\s*-\s*"([^"]*:\d+)"\s*$', compose, flags=re.M)
        self.assertTrue(ports, "le chat doit publier son port en local")
        for port in ports:
            self.assertTrue(port.startswith("127.0.0.1:"), f"port public : {port}")

    def test_secrets_and_internal_sources_stay_out_of_images(self):
        ignored = (ROOT / ".dockerignore").read_text(encoding="utf-8").split()
        for entry in (".env", "data/local/", "node_modules/", ".venv/"):
            self.assertIn(entry, ignored)
        for dockerfile in DEPLOY.glob("*.Dockerfile"):
            text = dockerfile.read_text(encoding="utf-8")
            with self.subTest(dockerfile=dockerfile.name):
                self.assertNotRegex(text, r"COPY\s+\.\s", "copie de tout le dépôt")
                self.assertNotIn("data/local", text)

    def test_engine_service_runs_from_the_tools_image(self):
        compose = (DEPLOY / "compose.prod.yml").read_text(encoding="utf-8")
        self.assertRegex(compose, r'(?ms)^  engine:\n    <<: \*db-tools\n.*?command: \["python", "-m", "engine", "cycle", "--every", "6"\]')
        self.assertIn("COPY engine/ engine/", (DEPLOY / "db-tools.Dockerfile").read_text(encoding="utf-8"))
        workflow = (ROOT / ".github" / "workflows" / "deploy-server.yml").read_text(encoding="utf-8")
        self.assertRegex(workflow, r"rsync[^\n]*\\\n\s+db engine mcp server deploy ", "engine/ doit partir sur le serveur")
        self.assertIn("chat ingest engine", (DEPLOY / "server-update.sh").read_text(encoding="utf-8"))

    def test_chat_image_skips_install_scripts(self):
        self.assertIn("--ignore-scripts", (DEPLOY / "chat.Dockerfile").read_text(encoding="utf-8"))

    def test_caddy_routes_chat_before_static_files(self):
        caddy = (DEPLOY / "Caddyfile").read_text(encoding="utf-8")
        self.assertLess(caddy.index("handle /api/chat*"), caddy.index("file_server"))
        self.assertIn("reverse_proxy 127.0.0.1:4179", caddy)

    def test_accounts_live_in_a_volume_not_in_the_image(self):
        compose = (DEPLOY / "compose.prod.yml").read_text(encoding="utf-8")
        self.assertIn("accounts:/app/data/accounts", compose)
        self.assertIn("ACCOUNTS_FILE: /app/data/accounts/", compose)
        self.assertNotIn("CHAT_BASIC_AUTH", compose)
        dockerfile = (DEPLOY / "chat.Dockerfile").read_text(encoding="utf-8")
        self.assertIn("chown node:node /app/data/accounts", dockerfile)
        self.assertLess(dockerfile.index("chown node:node"), dockerfile.index("USER node"))


    def test_chat_image_holds_every_local_import(self):
        """L'image du chat ne copie que certains dossiers : chaque module local importé, de proche en proche depuis
        server/chat.ts, doit y être, sinon le serveur plante au démarrage (conteneur « unhealthy »)."""
        dockerfile = (DEPLOY / "chat.Dockerfile").read_text(encoding="utf-8")
        copied = [src.rstrip("/") for src in re.findall(r"^COPY\s+(?!--)(\S+)\s+\S+\s*$", dockerfile, flags=re.M)]
        importer = re.compile(r"""^\s*(?:import|export)\b[^'"]*?from\s+['"](\.{1,2}/[^'"]+)['"]""", re.M)
        seen: set[Path] = set()
        todo = [ROOT / "server" / "chat.ts"]
        while todo:
            module = todo.pop()
            if module in seen:
                continue
            seen.add(module)
            for target in importer.findall(module.read_text(encoding="utf-8")):
                path = (module.parent / target).resolve()
                if path.suffix == ".ts":
                    todo.append(path)
        for module in sorted(seen):
            relative = module.relative_to(ROOT).as_posix()
            with self.subTest(module=relative):
                self.assertTrue(
                    any(relative == src or relative.startswith(f"{src}/") for src in copied),
                    f"{relative} est importé par le chat mais absent de deploy/chat.Dockerfile",
                )

    def test_server_receives_every_image_source(self):
        """Les images se construisent sur le serveur à partir de ce que le workflow y envoie par rsync :
        chaque source d'un COPY doit en faire partie, sinon le build échoue (« not found »)."""
        workflow = (ROOT / ".github" / "workflows" / "deploy-server.yml").read_text(encoding="utf-8")
        match = re.search(r"rsync -azR[^\n]*\\\n\s+(.+?)\s*\\\n", workflow)
        self.assertIsNotNone(match, "ligne rsync du code serveur introuvable")
        sent = [entry.rstrip("/") for entry in match.group(1).split()]
        for dockerfile in sorted(DEPLOY.glob("*.Dockerfile")):
            text = dockerfile.read_text(encoding="utf-8")
            for sources in re.findall(r"^COPY\s+(?!--)(.+)\s+\S+\s*$", text, flags=re.M):
                for src in sources.split():
                    src = src.rstrip("/")
                    with self.subTest(dockerfile=dockerfile.name, source=src):
                        self.assertTrue(
                            any(src == entry or src.startswith(f"{entry}/") for entry in sent),
                            f"{src} est copié par {dockerfile.name} mais n'est pas envoyé sur le serveur par deploy-server.yml",
                        )

if __name__ == "__main__":
    unittest.main()

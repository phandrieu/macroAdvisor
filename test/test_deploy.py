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


if __name__ == "__main__":
    unittest.main()

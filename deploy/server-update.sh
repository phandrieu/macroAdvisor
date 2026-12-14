#!/usr/bin/env bash
# Met à jour la pile Docker de production (base, chat, ingestion, moteur de régime) sur le serveur.
# Lancé par deploy-server.yml, en tant que « deploy », après l'envoi du code dans $APP_DIR.
# Idempotent : on peut le relancer à la main. Voir docs/deployment.md.
set -euo pipefail

APP_DIR=${APP_DIR:-$(cd "$(dirname "$0")/.." && pwd)}
BASE_DIR=${BASE_DIR:-/srv/macroadvisor}
ENV_FILE=${ENV_FILE:-$BASE_DIR/.env}
export SOURCES_DIR=${SOURCES_DIR:-$BASE_DIR/sources}
STATE_DIR=${STATE_DIR:-$BASE_DIR/state}
mkdir -p "$STATE_DIR"

compose() { docker compose -f "$APP_DIR/deploy/compose.prod.yml" --env-file "$ENV_FILE" "$@"; }
# Les commandes ponctuelles tournent sous l'utilisateur courant, qui peut lire les pièces internes.
tools() { compose run --rm --user "$(id -u):$(id -g)" tools python -m db "$@"; }
checksum() { if command -v sha256sum >/dev/null; then sha256sum; else shasum -a 256; fi | cut -d' ' -f1; }

echo "== Images"
compose build --pull

echo "== Base"
compose up -d --wait db
tools migrate
tools agent-user

echo "== Pièces internes"
xlsx="$SOURCES_DIR/CENTRALE_FINAL_QUANT_REVIEW.xlsx"
docx="$SOURCES_DIR/Note_Quant_Centrale.docx"
if [ -r "$xlsx" ] && [ -r "$docx" ]; then
  sum=$(cat "$xlsx" "$docx" | checksum)
  if [ "$(cat "$STATE_DIR/sources.sha256" 2>/dev/null || true)" != "$sum" ]; then
    tools load
    tools verify
    echo "$sum" > "$STATE_DIR/sources.sha256"
  else
    echo "Inchangées depuis le dernier chargement."
  fi
else
  echo "Absentes de $SOURCES_DIR : catalogue et revue non chargés, l'ingestion n'a pas de séries (docs/deployment.md)." >&2
fi

echo "== Chat, ingestion et moteur de régime"
compose up -d --wait --remove-orphans chat ingest engine
curl -fsS --retry 5 --retry-delay 2 --retry-all-errors http://127.0.0.1:4179/api/health
echo
compose ps

#!/usr/bin/env bash
# Préparation unique du serveur, à lancer en root (Debian ou Ubuntu) :
#   scp deploy/bootstrap-server.sh deploy/Caddyfile root@SERVEUR:/tmp/
#   ssh root@SERVEUR bash /tmp/bootstrap-server.sh              # montre ce qui changerait dans Caddy
#   ssh root@SERVEUR bash /tmp/bootstrap-server.sh --write-caddy  # installe aussi le Caddyfile
# Installe Docker et Compose, donne Docker à l'utilisateur « deploy », crée /srv/macroadvisor.
# Voir docs/deployment.md.
set -euo pipefail

DEPLOY_USER=${DEPLOY_USER:-deploy}
BASE_DIR=/srv/macroadvisor
HERE=$(cd "$(dirname "$0")" && pwd)
WRITE_CADDY=false
[ "${1:-}" = "--write-caddy" ] && WRITE_CADDY=true

[ "$(id -u)" -eq 0 ] || { echo "À lancer en root." >&2; exit 1; }
id "$DEPLOY_USER" >/dev/null || { echo "Utilisateur $DEPLOY_USER introuvable." >&2; exit 1; }

echo "== Docker"
if docker compose version >/dev/null 2>&1; then
  echo "Déjà installé : $(docker --version), $(docker compose version --short)"
else
  apt-get update
  # Paquets de la distribution : docker.io, puis le plugin Compose v2 selon son nom.
  apt-get install -y docker.io
  apt-get install -y docker-compose-v2 || apt-get install -y docker-compose-plugin
  systemctl enable --now docker
  docker compose version
fi

echo "== Accès Docker pour $DEPLOY_USER"
# Attention : le groupe docker équivaut à un accès root sur la machine.
usermod -aG docker "$DEPLOY_USER"

echo "== Dossiers"
install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" -m 750 "$BASE_DIR" "$BASE_DIR/app" "$BASE_DIR/state"
install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" -m 700 "$BASE_DIR/sources"

echo "== Caddy"
if [ -f "$HERE/Caddyfile" ]; then
  if diff -u /etc/caddy/Caddyfile "$HERE/Caddyfile"; then
    echo "Caddyfile déjà à jour."
  elif $WRITE_CADDY; then
    cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.$(date +%Y%m%d%H%M%S).bak"
    cp "$HERE/Caddyfile" /etc/caddy/Caddyfile.new
    caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile.new
    mv /etc/caddy/Caddyfile.new /etc/caddy/Caddyfile
    systemctl reload caddy
    echo "Caddyfile installé et rechargé (ancienne version sauvegardée)."
  else
    echo "Le Caddyfile diffère (diff ci-dessus). Relancez avec --write-caddy pour l'installer," >&2
    echo "ou reportez à la main les blocs « handle /api/chat* » et « handle /api/health »." >&2
  fi
else
  echo "Caddyfile absent à côté du script : copiez deploy/Caddyfile dans $HERE." >&2
fi

echo
echo "Ensuite, depuis votre poste, copiez les pièces internes (une fois) :"
echo "  scp data/local/sources/CENTRALE_FINAL_QUANT_REVIEW.xlsx data/local/sources/Note_Quant_Centrale.docx root@SERVEUR:$BASE_DIR/sources/"
echo "  ssh root@SERVEUR chown $DEPLOY_USER: $BASE_DIR/sources/*"
echo "puis relancez le workflow « Déployer sur macroadvisor.centrale.andrieu.pro »."

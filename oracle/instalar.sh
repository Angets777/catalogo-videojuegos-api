#!/usr/bin/env bash
# Instala JETAXX en un servidor Ubuntu de Oracle Cloud (Always Free, Ampere A1).
# Uso:  curl -fsSL https://raw.githubusercontent.com/Angets777/catalogo-videojuegos-api/main/oracle/instalar.sh | sudo bash -s -- [dominio]
# Sin dominio usa <ip-publica>.sslip.io, que ya trae HTTPS gratis.
set -euo pipefail

REPO="https://github.com/Angets777/catalogo-videojuegos-api.git"
DIR=/opt/jetaxx
DOMINIO="${1:-}"

if [ "$(id -u)" -ne 0 ]; then echo "Ejecútalo con sudo."; exit 1; fi
export DEBIAN_FRONTEND=noninteractive

echo "==> Paquetes del sistema"
apt-get update -y
apt-get install -y curl git ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https iptables-persistent

echo "==> Node.js 22"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "==> Caddy (HTTPS automático)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

echo "==> Usuario y código"
id jetaxx >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin jetaxx
if [ ! -d "$DIR/.git" ]; then git clone --depth 1 "$REPO" "$DIR"; fi
chown -R jetaxx:jetaxx "$DIR"
sudo -u jetaxx bash -c "cd $DIR && npm ci --omit=dev || npm install --omit=dev"

echo "==> Servicio de la página"
cat > /etc/systemd/system/jetaxx.service <<UNIT
[Unit]
Description=JETAXX
After=network-online.target
Wants=network-online.target

[Service]
User=jetaxx
WorkingDirectory=$DIR
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=NODE_OPTIONS=--max-old-space-size=3072
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

echo "==> Actualización automática desde GitHub (cada 5 minutos)"
cat > /usr/local/bin/jetaxx-actualizar <<'UPD'
#!/usr/bin/env bash
set -euo pipefail
cd /opt/jetaxx
sudo -u jetaxx git fetch --depth 1 origin main -q
if [ "$(sudo -u jetaxx git rev-parse HEAD)" != "$(sudo -u jetaxx git rev-parse origin/main)" ]; then
  sudo -u jetaxx git reset --hard origin/main -q
  sudo -u jetaxx bash -c "npm ci --omit=dev || npm install --omit=dev"
  systemctl restart jetaxx
  echo "Actualizado a $(sudo -u jetaxx git rev-parse --short HEAD)"
fi
UPD
chmod +x /usr/local/bin/jetaxx-actualizar
cat > /etc/systemd/system/jetaxx-actualizar.service <<'UNIT'
[Unit]
Description=Actualiza JETAXX desde GitHub
[Service]
Type=oneshot
ExecStart=/usr/local/bin/jetaxx-actualizar
UNIT
cat > /etc/systemd/system/jetaxx-actualizar.timer <<'UNIT'
[Unit]
Description=Revisa GitHub cada 5 minutos
[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
UNIT

echo "==> Cortafuegos del servidor (puertos 80 y 443)"
for p in 80 443; do
  iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport $p -j ACCEPT
done
netfilter-persistent save

echo "==> Dominio y HTTPS"
if [ -z "$DOMINIO" ]; then
  IP=$(curl -fsS https://api.ipify.org || curl -fsS https://ifconfig.me)
  DOMINIO="$(echo "$IP" | tr '.' '-').sslip.io"
fi
cat > /etc/caddy/Caddyfile <<CADDY
$DOMINIO {
  encode zstd gzip
  reverse_proxy 127.0.0.1:3000
}
CADDY

systemctl daemon-reload
systemctl enable --now jetaxx jetaxx-actualizar.timer
systemctl restart caddy

echo
echo "Listo. Espera un minuto a que se emita el certificado y abre:"
echo "  https://$DOMINIO"
echo "Agrega '$DOMINIO' en Firebase > Authentication > Settings > Authorized domains."

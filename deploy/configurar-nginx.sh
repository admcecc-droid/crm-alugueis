#!/bin/bash
# Configura o nginx do servidor para o CRM de Aluguéis e emite o certificado HTTPS.
# Cria só um arquivo novo para o subdomínio; os outros sites do nginx não são tocados.
# Se o teste de configuração falhar, o arquivo novo é removido e o nginx não é recarregado.
set -euo pipefail

DOMINIO="alugueis.agenteconsultor.com.br"
EMAIL="admcecc@gmail.com"
PORTA_APP="3010"
MARCA="crm-alugueis (gerado automaticamente)"

echo "== Configurando $DOMINIO"
command -v nginx >/dev/null || { echo "ERRO: nginx não encontrado no servidor. Nada foi alterado."; exit 1; }

if [ -d /etc/nginx/sites-available ] && [ -d /etc/nginx/sites-enabled ]; then
  CONF="/etc/nginx/sites-available/$DOMINIO"
  LINK="/etc/nginx/sites-enabled/$DOMINIO"
else
  CONF="/etc/nginx/conf.d/$DOMINIO.conf"
  LINK=""
fi

if [ -e "$CONF" ] && ! grep -q "$MARCA" "$CONF"; then
  echo "ERRO: já existe $CONF criado por outra pessoa ou sistema. Nada foi alterado."
  exit 1
fi

if [ -e "$CONF" ] && grep -q "ssl_certificate" "$CONF"; then
  echo "Configuração com HTTPS já existe; mantida como está."
else
  cat > "$CONF" <<EOF
# $MARCA
server {
    listen 80;
    listen [::]:80;
    server_name $DOMINIO;
    client_max_body_size 15m;

    location / {
        proxy_pass http://127.0.0.1:$PORTA_APP;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 120s;
    }
}
EOF
  [ -n "$LINK" ] && ln -sf "$CONF" "$LINK"
fi

if ! nginx -t; then
  echo "ERRO: a configuração não passou no teste. Removendo o arquivo novo; o nginx segue como estava."
  rm -f "$CONF"; [ -n "$LINK" ] && rm -f "$LINK"
  exit 1
fi
systemctl reload nginx
echo "== nginx recarregado com o site novo (HTTP)"

if ! command -v certbot >/dev/null || ! certbot plugins 2>/dev/null | grep -q nginx; then
  echo "== Instalando certbot"
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq certbot python3-certbot-nginx
fi

certbot --nginx -d "$DOMINIO" --non-interactive --agree-tos -m "$EMAIL" --redirect --keep-until-expiring

nginx -t && systemctl reload nginx
echo "== CONCLUIDO: https://$DOMINIO"

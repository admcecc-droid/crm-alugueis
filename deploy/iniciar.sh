#!/bin/sh
# Inicia o CRM de Aluguéis no contêiner: instala, compila (só na primeira vez de cada versão) e sobe o servidor.
set -e
cd /app
if [ ! -f ".pronto-$VERSAO" ]; then
  npm ci --no-audit --no-fund
  npm run build
  touch ".pronto-$VERSAO"
fi
exec npx next start -p 3000 -H 0.0.0.0

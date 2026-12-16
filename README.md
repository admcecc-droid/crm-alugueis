# CRM de Aluguéis da Família

Fase 1 (núcleo de regras) concluída e fase 2 (telas) em andamento. Agentes e WhatsApp vêm nas fases 3 e 4 (`docs/plano-implementacao.md`).

## Banco de dados

Projeto Supabase `crm-alugueis-familia` (região São Paulo), com as migrações `0001_schema.sql` e `0002_seguranca_caixa_storage.sql` aplicadas. O assistente de segurança do Supabase não aponta nenhum problema. Os documentos ficam no bucket privado `documentos`.

## Telas (fase 2)

Login do administrador, painel, parcelas, extratos (importação do CSV do Bradesco e crédito lançado à mão para a Caixa), contratos (locadores, ficha de regras, encargos por tipo de cobrança, taxas, garantia, vistorias, ativação e geração das parcelas do mês), despesas com comprovante, imóveis, inquilinos e proprietários.

```bash
npm install
npm run dev      # http://localhost:3000 (usa .env.local com a URL e a chave publicável do Supabase)
npm run build
```

Ainda faltam nas telas: conciliação do comprovante com o extrato e baixa, emissão e envio dos recibos, prestação de contas mensal.

**Caixa:** sem arquivo de extrato, o crédito da Caixa é lançado à mão pelo administrador, que confirma ter visto o valor na conta. Baixas apoiadas nesses lançamentos nunca são automáticas.

## O que tem aqui

| Arquivo | O que faz |
| --- | --- |
| `supabase/migrations/0001_schema.sql` | Banco completo: cadastros, contratos, regras por contrato, garantias, vistorias, parcelas, comprovantes, extrato, recibos, despesas, prestação de contas, auditoria e acesso só do administrador (RLS) |
| `src/dominio/calendario.ts` | Dias úteis bancários: fins de semana, os 13 feriados bancários nacionais e feriados locais cadastrados |
| `src/dominio/encargos.ts` | Multa, juros e correção pela ficha de cada contrato; sem índice oficial, o cálculo fica pendente |
| `src/dominio/extrato.ts` | Leitura de extrato OFX e CSV (colunas configuráveis) |
| `src/dominio/conciliacao.ts` | Casa o comprovante com o crédito do extrato e decide a baixa |
| `src/dominio/recibo.ts` | Recibo discriminado em PDF, com valor por extenso |
| `src/dominio/rateio.ts` | Rateio entre locadores e prestação de contas com despesas |

## Regras de cobrança definidas por Nascimento

- **Recibos separados por tipo:** aluguel, condomínio, IPTU, outras taxas e reembolso de despesa têm, cada um, parcela, regras de encargos (`contrato_encargos`) e recibo próprios, porque os encargos de atraso de cada um são calculados de forma diferente. O banco e o gerador de recibo recusam misturar tipos.
- **Atraso até o último pagamento:** quando a quitação vem em mais de um depósito, multa, juros e correção são calculados até a data do crédito mais recente. O banco confere essa data no momento da quitação.
- **Um PIX, várias parcelas:** um pagamento único é distribuído primeiro ao aluguel e depois às taxas (`comprovante_alocacoes`), e cada parcela recebe o seu recibo.

## Travas no banco de dados

O banco recusa, mesmo que um agente ou uma tela tente:

- quitar parcela sem comprovante do inquilino conciliado com um crédito do extrato de mesmo valor;
- quitar com encargos calculados até uma data que não seja a do último pagamento;
- criar parcela sem regra de encargos aprovada para o seu tipo, ou misturar itens de tipos diferentes numa parcela;
- quitar com valor conferido menor que o devido, ou com encargos esperando índice oficial;
- alterar uma parcela quitada, ou alterar ou apagar os comprovantes que a quitaram;
- usar o mesmo crédito do extrato para dois comprovantes;
- emitir recibo de parcela não quitada;
- confirmar despesa sem comprovante de despesa válido, ou com um comprovante já usado;
- cadastrar uma segunda garantia no contrato (Lei 8.245/1991, art. 37, parágrafo único);
- aceitar caução em dinheiro acima de três aluguéis (art. 38, § 2º);
- ativar contrato sem locadores somando 100%, sem ficha de regras aprovada ou sem vistoria de entrada;
- alterar ou apagar a auditoria.

## Como testar

```bash
npm install
npm test                 # 63 testes do núcleo
npm run typecheck
# Banco (Postgres 16 local):
createdb teste && psql -d teste -f supabase/tests/teste_schema.sql
```

Os dados dos testes são fictícios. A pasta `exemplos/` traz um recibo de aluguel e um de condomínio, separados, com esses dados.

## Pendências conhecidas

- CSV do Bradesco: layout validado com extrato real em 15/12/2026 (`CSV_BRADESCO` em `src/dominio/extrato.ts`). Esse CSV não traz o nome de quem enviou o PIX, então a conciliação usa valor e data; dois créditos de mesmo valor no mesmo período vão para o administrador decidir.
- Extrato da Caixa: ainda falta validar com um arquivo real antes de liberar a baixa automática dessa conta.
- Estorno de parcela quitada ainda não existe: hoje a quitação é definitiva.

## Publicação

O sistema está em https://alugueis.agenteconsultor.com.br, no VPS srv2066831 da Hostinger:

- **Contêiner:** projeto `crm-alugueis` do gerenciador de Docker. Ele baixa do GitHub a versão indicada em `VERSAO`, compila uma vez e atende em 127.0.0.1:3010.
- **nginx e HTTPS:** o nginx do servidor encaminha o subdomínio para esse contêiner, com certificado Let's Encrypt, configurado por `deploy/configurar-nginx.sh`.
- **Nova versão:** para publicar, atualize `VERSAO` e `URL_CODIGO` no projeto do gerenciador de Docker com o commit novo.

## Documentos e leitura pelo agente

Em **Documentos** você anexa contratos e documentos de inquilinos, proprietários e fiadores, em foto ou PDF escaneado, com até 15 MB por envio. O agente lê o documento com o modelo Claude Haiku. Cada campo extraído traz o trecho do documento de onde saiu e o grau de confiança da leitura. Nada vira cadastro sem a revisão do administrador.

A chave da API do Claude fica fora do código, no arquivo `/root/.crm-alugueis-segredos.env` do servidor (`ANTHROPIC_API_KEY=...`, com permissão 600). O contêiner lê esse arquivo quando é recriado.

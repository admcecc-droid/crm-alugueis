# Plano de implementação — CRM de Aluguéis da Família

Base: documento de design aprovado por Nascimento em 15/12/2026.

## Fase 1 — Núcleo de regras (esta entrega)

Tudo o que decide dinheiro e prazo, testado antes de existir qualquer tela.

1. Schema do banco (Postgres/Supabase): cadastros, contratos, regras versionadas, garantias, vistorias, parcelas, comprovantes, extrato, recibos, despesas, prestação de contas, auditoria. Travas da Lei 8.245/1991 no próprio banco.
2. Calendário bancário: fins de semana, feriados bancários nacionais e feriados locais configuráveis.
3. Motor de encargos: multa, juros e correção pelas regras de cada contrato. Índice não publicado deixa o cálculo pendente.
4. Leitura de extrato OFX (Bradesco e Caixa) e CSV com mapeamento de colunas.
5. Conciliação comprovante × extrato e decisão de baixa (automática quando bate, divergência para o administrador).
6. Recibo discriminado em PDF, com valor por extenso.
7. Rateio entre locadores, despesas e prestação de contas mensal.

## Fase 2 — Aplicação web

Next.js na Vercel, login do administrador com segundo fator, telas de cadastro, contratos, parcelas, documentos, despesas e painel. Rotina diária (Vercel Cron).

## Fase 3 — Agentes

Agente Jurídico e Agente Financeiro via API do Claude, agindo só pelas funções da Fase 1. Toda ação registrada na auditoria.

## Fase 4 — WhatsApp e índices oficiais

Ligação do número (71) 98226-6096 à API oficial do WhatsApp (Meta). Busca automática de IPCA e IGP-M nas séries públicas do Banco Central.

## Fase 5 — Validação com dados reais

Importação de um extrato real do Bradesco e outro da Caixa, cadastro do primeiro contrato e ciclo completo de uma parcela antes de liberar a baixa automática.

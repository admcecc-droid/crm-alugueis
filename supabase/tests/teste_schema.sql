-- Teste do schema em Postgres local (sem Supabase).
-- Cria um stub de auth.uid(), aplica a migração e verifica cada trava.
-- Todos os dados abaixo são fictícios.
\set ON_ERROR_STOP on

create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('teste.uid', true), '')::uuid
$$;

\i supabase/migrations/0001_schema.sql

-- Espera que um comando falhe com a mensagem indicada
create or replace function espera_erro(cmd text, trecho text) returns void language plpgsql as $$
begin
  begin
    execute cmd;
  exception when others then
    if position(trecho in sqlerrm) = 0 then
      raise exception 'Erro inesperado. Esperado "%" e veio "%"', trecho, sqlerrm;
    end if;
    raise notice 'OK (bloqueado): %', trecho;
    return;
  end;
  raise exception 'Deveria ter falhado: %', trecho;
end $$;

insert into proprietarios (id, nome, cpf) values
  ('00000000-0000-0000-0000-0000000000a1', 'Locador Teste A', '000.000.000-01'),
  ('00000000-0000-0000-0000-0000000000a2', 'Locador Teste B', '000.000.000-02');
insert into imoveis (id, apelido, endereco, tipo) values
  ('00000000-0000-0000-0000-0000000000b1', 'Imóvel Teste', 'Rua Teste, 1', 'comercial');
insert into inquilinos (id, tipo_pessoa, nome, documento, telefone_whatsapp) values
  ('00000000-0000-0000-0000-0000000000c1', 'PJ', 'Inquilino Teste Ltda', '00.000.000/0001-00', '+5500000000000');
insert into contratos (id, imovel_id, inquilino_id, inicio, fim, valor_aluguel_centavos, finalidade) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1',
   '00000000-0000-0000-0000-0000000000c1', '2027-01-01', '2027-12-31', 300000, 'comercial');

-- 1. Caução em dinheiro acima de 3 aluguéis (art. 38, § 2º)
select espera_erro($$insert into garantias (contrato_id, tipo, modalidade_caucao, valor_centavos)
  values ('00000000-0000-0000-0000-0000000000d1', 'caucao', 'dinheiro', 900001)$$, 'três meses');
insert into garantias (contrato_id, tipo, modalidade_caucao, valor_centavos)
  values ('00000000-0000-0000-0000-0000000000d1', 'caucao', 'dinheiro', 900000);

-- 2. Segunda garantia no mesmo contrato (art. 37, parágrafo único)
select espera_erro($$insert into garantias (contrato_id, tipo, valor_centavos)
  values ('00000000-0000-0000-0000-0000000000d1', 'seguro_fianca', 100)$$, 'garantias_contrato_id_key');

-- 3. Ativação exige locadores somando 100%
insert into contrato_locadores values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', 60);
select espera_erro($$update contratos set status = 'ativo' where id = '00000000-0000-0000-0000-0000000000d1'$$,
  'precisam somar 100');
insert into contrato_locadores values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a2', 40);

-- 4. Ativação exige ficha de regras aprovada
insert into contrato_regras (id, contrato_id, vigente_desde, dia_vencimento, forma_recebimento, banco_recebimento,
  chave_pix, indice_reajuste, mes_reajuste)
values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', '2027-01-01', 10, 'pix',
  'bradesco', 'chave-teste', 'IGPM', 1);
select espera_erro($$update contratos set status = 'ativo' where id = '00000000-0000-0000-0000-0000000000d1'$$,
  'ficha de regras aprovada');
update contrato_regras set aprovado_em = now() where id = '00000000-0000-0000-0000-0000000000e1';

-- 5. Ativação exige regras de encargos do aluguel aprovadas
select espera_erro($$update contratos set status = 'ativo' where id = '00000000-0000-0000-0000-0000000000d1'$$,
  'encargos do aluguel');
insert into contrato_encargos (contrato_id, tipo_cobranca, vigente_desde, multa_percentual, juros_mensal_percentual,
  indice_correcao, aprovado_em)
values ('00000000-0000-0000-0000-0000000000d1', 'aluguel', '2027-01-01', 10, 1, 'IGPM', now());

-- 6. Ativação exige vistoria de entrada
select espera_erro($$update contratos set status = 'ativo' where id = '00000000-0000-0000-0000-0000000000d1'$$,
  'vistoria de entrada');
insert into vistorias (contrato_id, tipo, data, laudo_path)
  values ('00000000-0000-0000-0000-0000000000d1', 'entrada', '2027-01-01', 'laudos/teste.pdf');
update contratos set status = 'ativo' where id = '00000000-0000-0000-0000-0000000000d1';

-- 7. PIX sem chave
select espera_erro($$insert into contrato_regras (contrato_id, vigente_desde, dia_vencimento, forma_recebimento,
  banco_recebimento, indice_reajuste)
  values ('00000000-0000-0000-0000-0000000000d1', '2027-06-01', 10, 'pix', 'caixa', 'IPCA')$$, 'check');

-- 8. Parcela de condomínio sem regra de encargos própria é recusada
select espera_erro($$insert into parcelas (contrato_id, tipo_cobranca, descricao, competencia, vencimento, total_devido_centavos)
  values ('00000000-0000-0000-0000-0000000000d1', 'condominio', 'Condomínio 01/2027', '2027-01-01', '2027-01-11', 50000)$$,
  'Sem regra de encargos aprovada para condominio');
insert into contrato_encargos (contrato_id, tipo_cobranca, vigente_desde, multa_percentual, juros_mensal_percentual,
  aprovado_em)
values ('00000000-0000-0000-0000-0000000000d1', 'condominio', '2027-01-01', 2, 1, now());

-- Parcelas de janeiro: aluguel e condomínio separados
insert into parcelas (id, contrato_id, tipo_cobranca, descricao, competencia, vencimento, total_devido_centavos, status) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000d1', 'aluguel', 'Aluguel 01/2027',
   '2027-01-01', '2027-01-11', 300000, 'aguardando_comprovante'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000d1', 'condominio', 'Condomínio 01/2027',
   '2027-01-01', '2027-01-11', 50000, 'aguardando_comprovante');

-- 9. Não mistura: item de condomínio na parcela de aluguel é recusado
insert into parcela_itens (parcela_id, tipo, descricao, valor_centavos)
  values ('00000000-0000-0000-0000-0000000000f1', 'aluguel', 'Aluguel 01/2027', 300000);
select espera_erro($$insert into parcela_itens (parcela_id, tipo, descricao, valor_centavos)
  values ('00000000-0000-0000-0000-0000000000f1', 'condominio', 'Condomínio 01/2027', 50000)$$,
  'não pode entrar numa parcela de aluguel');

-- 10. Segunda parcela de aluguel na mesma competência
select espera_erro($$insert into parcelas (contrato_id, tipo_cobranca, descricao, competencia, vencimento, total_devido_centavos)
  values ('00000000-0000-0000-0000-0000000000d1', 'aluguel', 'Aluguel 01/2027 duplicado', '2027-01-01', '2027-01-11', 300000)$$,
  'parcelas_uma_por_tipo');

-- 11. Quitação sem comprovante
select espera_erro($$update parcelas set status = 'quitada' where id = '00000000-0000-0000-0000-0000000000f1'$$,
  'sem comprovante conciliado');

-- Extrato fictício: dois créditos (pagamento em duas partes) e um débito
insert into extrato_importacoes (id, banco, conta, formato, arquivo_path, hash_arquivo)
  values ('00000000-0000-0000-0000-000000000101', 'bradesco', '0000-0', 'ofx', 'x.ofx', 'hash1');
insert into extrato_lancamentos (id, importacao_id, banco, conta, data, valor_centavos, identificador) values
  ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000101', 'bradesco', '0000-0', '2027-01-11', 200000, 'FIT1'),
  ('00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-000000000101', 'bradesco', '0000-0', '2027-01-15', 150000, 'FIT2'),
  ('00000000-0000-0000-0000-000000000203', '00000000-0000-0000-0000-000000000101', 'bradesco', '0000-0', '2027-01-15', -350000, 'FIT3');

-- 12. Comprovante "conciliado" sem crédito do extrato
select espera_erro($$insert into comprovantes (origem, tipo, arquivo_path, valor_centavos, status)
  values ('whatsapp', 'pagamento_inquilino', 'c/0.jpg', 350000, 'conciliado')$$, 'mesmo valor');

-- 13. Comprovante do inquilino não concilia com débito
select espera_erro($$insert into comprovantes (origem, tipo, arquivo_path, valor_centavos, status, lancamento_id)
  values ('whatsapp', 'pagamento_inquilino', 'c/x.jpg', 350000, 'conciliado', '00000000-0000-0000-0000-000000000203')$$,
  'mesmo valor');

insert into comprovantes (id, origem, tipo, arquivo_path, valor_centavos, status, lancamento_id) values
  ('00000000-0000-0000-0000-000000000401', 'whatsapp', 'pagamento_inquilino', 'c/1.jpg', 200000, 'conciliado',
   '00000000-0000-0000-0000-000000000201'),
  ('00000000-0000-0000-0000-000000000402', 'whatsapp', 'pagamento_inquilino', 'c/2.jpg', 150000, 'conciliado',
   '00000000-0000-0000-0000-000000000202');

-- 14. O mesmo crédito não serve a dois comprovantes
select espera_erro($$insert into comprovantes (origem, tipo, arquivo_path, valor_centavos, status, lancamento_id)
  values ('whatsapp', 'pagamento_inquilino', 'c/3.jpg', 200000, 'conciliado', '00000000-0000-0000-0000-000000000201')$$,
  'lancamento_id_key');

-- 15. Alocação não pode passar do valor do comprovante
select espera_erro($$insert into comprovante_alocacoes values
  ('00000000-0000-0000-0000-000000000401', '00000000-0000-0000-0000-0000000000f1', 200001)$$, 'passam do valor');

-- Primeiro depósito (11/01) vai todo para o aluguel; o segundo (15/01) completa o aluguel e paga o condomínio
insert into comprovante_alocacoes values
  ('00000000-0000-0000-0000-000000000401', '00000000-0000-0000-0000-0000000000f1', 200000),
  ('00000000-0000-0000-0000-000000000402', '00000000-0000-0000-0000-0000000000f1', 100000),
  ('00000000-0000-0000-0000-000000000402', '00000000-0000-0000-0000-0000000000f2', 50000);

-- 16. Encargos têm de ser calculados até o ÚLTIMO pagamento (15/01), não até o primeiro (11/01)
select espera_erro($$update parcelas set status = 'quitada', data_ultimo_pagamento = '2027-01-11'
  where id = '00000000-0000-0000-0000-0000000000f1'$$, 'até o último pagamento');

-- 17. Valor conferido menor que o devido (aluguel + encargos até 15/01)
select espera_erro($$update parcelas set status = 'quitada', data_ultimo_pagamento = '2027-01-15',
  encargos_centavos = 31400 where id = '00000000-0000-0000-0000-0000000000f1'$$, 'menor que o devido');

-- 18. Recibo antes da quitação
select espera_erro($$insert into recibos (parcela_id, pdf_path)
  values ('00000000-0000-0000-0000-0000000000f2', 'r/1.pdf')$$, 'parcela quitada');

-- Condomínio quita (sem encargos neste cenário de teste); recibo próprio
update parcelas set status = 'quitada', data_ultimo_pagamento = '2027-01-15'
 where id = '00000000-0000-0000-0000-0000000000f2';
insert into recibos (parcela_id, pdf_path) values ('00000000-0000-0000-0000-0000000000f2', 'r/condominio.pdf');
do $$ begin
  if (select pago_centavos from parcelas where id = '00000000-0000-0000-0000-0000000000f2') <> 50000 then
    raise exception 'pago_centavos incorreto';
  end if;
  raise notice 'OK: condomínio quitado com recibo próprio';
end $$;

-- 19. Parcela não pode nascer quitada
select espera_erro($$insert into parcelas (contrato_id, tipo_cobranca, descricao, competencia, vencimento, total_devido_centavos, status)
  values ('00000000-0000-0000-0000-0000000000d1', 'aluguel', 'Aluguel 02/2027', '2027-02-01', '2027-02-10', 300000, 'quitada')$$,
  'sem comprovante conciliado');

-- 20. Parcela quitada, suas alocações e seus comprovantes ficam travados
select espera_erro($$update parcelas set status = 'em_atraso' where id = '00000000-0000-0000-0000-0000000000f2'$$,
  'não pode ser alterada');
select espera_erro($$delete from comprovante_alocacoes where parcela_id = '00000000-0000-0000-0000-0000000000f2'$$,
  'parcela quitada');
select espera_erro($$update comprovantes set status = 'descartado' where id = '00000000-0000-0000-0000-000000000402'$$,
  'parcela quitada');

-- 21. Despesa: comprovante tem de ser de despesa e servir a uma única despesa
insert into comprovantes (id, origem, tipo, arquivo_path, valor_centavos) values
  ('00000000-0000-0000-0000-000000000301', 'whatsapp', 'pagamento_inquilino', 'c/5.jpg', 12000),
  ('00000000-0000-0000-0000-000000000302', 'whatsapp', 'despesa', 'c/6.jpg', 12000);
select espera_erro($$insert into despesas (imovel_id, data, valor_centavos, categoria, descricao, status)
  values ('00000000-0000-0000-0000-0000000000b1', '2027-01-15', 12000, 'manutencao', 'Reparo', 'confirmada')$$,
  'comprovante de despesa válido');
select espera_erro($$insert into despesas (imovel_id, data, valor_centavos, categoria, descricao, status, comprovante_id)
  values ('00000000-0000-0000-0000-0000000000b1', '2027-01-15', 12000, 'manutencao', 'Reparo', 'confirmada',
          '00000000-0000-0000-0000-000000000301')$$, 'comprovante de despesa válido');
insert into despesas (imovel_id, data, valor_centavos, categoria, descricao, status, comprovante_id)
  values ('00000000-0000-0000-0000-0000000000b1', '2027-01-15', 12000, 'manutencao', 'Reparo', 'confirmada',
          '00000000-0000-0000-0000-000000000302');
select espera_erro($$insert into despesas (imovel_id, data, valor_centavos, categoria, descricao, status, comprovante_id)
  values ('00000000-0000-0000-0000-0000000000b1', '2027-01-16', 12000, 'manutencao', 'Duplicada', 'confirmada',
          '00000000-0000-0000-0000-000000000302')$$, 'despesas_comprovante_id_key');
select espera_erro($$update comprovantes set status = 'descartado' where id = '00000000-0000-0000-0000-000000000302'$$,
  'não pode ser descartado');
select espera_erro($$delete from comprovantes where id = '00000000-0000-0000-0000-000000000302'$$,
  'não pode ser apagado');
-- comprovante de despesa não quita parcela
select espera_erro($$insert into comprovante_alocacoes values
  ('00000000-0000-0000-0000-000000000302', '00000000-0000-0000-0000-0000000000f1', 100)$$, 'pagamento do inquilino');

-- 22. Auditoria registra e não pode ser apagada
do $$ begin
  if (select count(*) from auditoria) < 10 then raise exception 'auditoria vazia'; end if;
  raise notice 'OK: auditoria com % registros', (select count(*) from auditoria);
end $$;
select espera_erro($$delete from auditoria$$, 'não pode ser alterada');

-- 23. RLS: quem não é administrador não enxerga nada
insert into administradores values ('00000000-0000-0000-0000-00000000aaaa', 'Administrador');
do $$ begin if not exists (select 1 from pg_roles where rolname = 'usuario_teste') then create role usuario_teste; end if; end $$;
grant usage on schema public, auth to usuario_teste;
grant select on all tables in schema public to usuario_teste;
set role usuario_teste;
select set_config('teste.uid', '00000000-0000-0000-0000-00000000bbbb', false);
do $$ begin
  if (select count(*) from contratos) <> 0 then raise exception 'RLS falhou: não-admin vê contratos'; end if;
  raise notice 'OK: não-admin não vê dados';
end $$;
select set_config('teste.uid', '00000000-0000-0000-0000-00000000aaaa', false);
do $$ begin
  if (select count(*) from contratos) <> 1 then raise exception 'RLS falhou: admin não vê contratos'; end if;
  raise notice 'OK: admin vê dados';
end $$;
reset role;

\echo 'TODOS OS TESTES DO SCHEMA PASSARAM'

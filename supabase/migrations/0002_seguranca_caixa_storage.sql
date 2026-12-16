-- 0002: ajustes de segurança apontados pelo Supabase, índices, lançamentos manuais da Caixa e Storage

-- Funções internas fora do esquema exposto pela API
create schema if not exists privado;
revoke all on schema privado from public, anon;
grant usage on schema privado to authenticated;

alter function public.eh_admin() set schema privado;
revoke all on function privado.eh_admin() from public, anon;
grant execute on function privado.eh_admin() to authenticated;

alter function public.registrar_auditoria() set schema privado;
revoke all on function privado.registrar_auditoria() from public, anon, authenticated;

-- search_path fixo em todas as funções de trigger
do $$
declare f text;
begin
  foreach f in array array['validar_item_parcela', 'validar_caucao', 'validar_avalista_fianca',
                           'validar_ativacao_contrato', 'validar_regra_parcela', 'validar_alocacao',
                           'validar_quitacao', 'validar_comprovante', 'validar_recibo', 'validar_despesa',
                           'bloquear_alteracao_auditoria']
  loop
    execute format('alter function public.%I() set search_path = public', f);
    execute format('revoke all on function public.%I() from public, anon, authenticated', f);
  end loop;
end $$;

-- Autor da auditoria: o usuário logado, quando não informado pela aplicação
alter table auditoria alter column autor
  set default coalesce(current_setting('app.autor', true), auth.uid()::text, 'desconhecido');

-- Índices das chaves estrangeiras
create index on comprovante_alocacoes (parcela_id);
create index on contrato_locadores (proprietario_id);
create index on contrato_taxas (contrato_id);
create index on contratos (imovel_id);
create index on contratos (inquilino_id);
create index on despesas (contrato_id);
create index on despesas (imovel_id);
create index on despesas (parcela_cobranca_id);
create index on extrato_lancamentos (importacao_id);
create index on garantia_avalistas (avalista_id);
create index on imovel_proprietarios (proprietario_id);
create index on parcela_itens (parcela_id);
create index on vistoria_fotos (vistoria_id);
create index on vistorias (contrato_id);
create index on parcelas (status);
create index on extrato_lancamentos (data);

-- Caixa: sem arquivo de extrato, o crédito é lançado à mão pelo administrador, que confirma
-- ter visto o valor na conta. Esses créditos nunca geram baixa automática.
alter table extrato_lancamentos alter column importacao_id drop not null;
alter table extrato_lancamentos
  add column origem text not null default 'arquivo' check (origem in ('arquivo', 'manual_administrador')),
  add column confirmado_por uuid,
  add column confirmado_em timestamptz,
  add constraint lancamento_origem_coerente check (
    (origem = 'arquivo' and importacao_id is not null) or
    (origem = 'manual_administrador' and importacao_id is null and confirmado_por is not null and confirmado_em is not null)
  );
create trigger trg_auditoria after insert or update or delete on extrato_lancamentos
for each row execute function privado.registrar_auditoria();

-- Storage: um bucket privado para contratos, laudos, comprovantes e recibos
insert into storage.buckets (id, name, public) values ('documentos', 'documentos', false)
on conflict (id) do nothing;

create policy documentos_admin on storage.objects for all to authenticated
  using (bucket_id = 'documentos' and privado.eh_admin())
  with check (bucket_id = 'documentos' and privado.eh_admin());

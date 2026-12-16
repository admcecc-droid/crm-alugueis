-- 0003: documentos anexados (fotos e PDFs escaneados) e dados extraídos pelo agente.
-- O agente só propõe: os dados extraídos ficam aqui até o administrador revisar e aplicar.

create table documentos (
  id uuid primary key default gen_random_uuid(),
  tipo_documento text not null check (tipo_documento in (
    'contrato_locacao', 'aditivo', 'documento_identidade', 'cpf', 'cnh', 'comprovante_residencia',
    'cartao_cnpj', 'contrato_social', 'comprovante_renda', 'matricula_imovel', 'iptu', 'laudo_vistoria', 'outro')),
  -- a quem o documento pertence (pode ficar vazio até a revisão criar o cadastro)
  inquilino_id uuid references inquilinos(id),
  proprietario_id uuid references proprietarios(id),
  avalista_id uuid references avalistas(id),
  contrato_id uuid references contratos(id),
  imovel_id uuid references imoveis(id),
  arquivos text[] not null check (cardinality(arquivos) between 1 and 30),   -- caminhos no bucket privado
  descricao text,
  status text not null default 'enviado'
    check (status in ('enviado', 'extraindo', 'extraido', 'falhou', 'aplicado', 'arquivado')),
  dados_extraidos jsonb,              -- campos com valor, trecho de origem e confiança
  erro_extracao text,
  modelo_extracao text,
  extraido_em timestamptz,
  aplicado_em timestamptz,
  aplicado_por uuid,
  criado_em timestamptz not null default now()
);

create index on documentos (inquilino_id);
create index on documentos (proprietario_id);
create index on documentos (avalista_id);
create index on documentos (contrato_id);
create index on documentos (imovel_id);
create index on documentos (status);

alter table documentos enable row level security;
create policy admin_total on documentos for all to authenticated
  using (privado.eh_admin()) with check (privado.eh_admin());

create trigger trg_auditoria after insert or update or delete on documentos
for each row execute function privado.registrar_auditoria();

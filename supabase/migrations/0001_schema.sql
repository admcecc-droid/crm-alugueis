-- CRM de Aluguéis da Família — schema inicial
-- Valores em dinheiro sempre em centavos (bigint). Datas em America/Sao_Paulo.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------
-- Acesso: só o administrador
-- ---------------------------------------------------------------
create table administradores (
  user_id uuid primary key,
  nome text not null
);

create or replace function eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from administradores where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------
-- Cadastros
-- ---------------------------------------------------------------
create table proprietarios (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cpf text not null unique,
  email text,
  telefone text,
  criado_em timestamptz not null default now()
);

create table imoveis (
  id uuid primary key default gen_random_uuid(),
  apelido text not null,
  endereco text not null,
  matricula text,
  inscricao_iptu text,
  tipo text not null check (tipo in ('residencial', 'comercial')),
  administradora_condominio text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- Quem é dono de cada imóvel (usado no rateio de despesas de imóvel vago)
create table imovel_proprietarios (
  imovel_id uuid not null references imoveis(id) on delete cascade,
  proprietario_id uuid not null references proprietarios(id),
  percentual numeric(7,4) not null check (percentual > 0 and percentual <= 100),
  primary key (imovel_id, proprietario_id)
);

create table inquilinos (
  id uuid primary key default gen_random_uuid(),
  tipo_pessoa text not null check (tipo_pessoa in ('PF', 'PJ')),
  nome text not null,
  documento text not null unique,           -- CPF ou CNPJ
  email text,
  telefone_whatsapp text,                   -- formato E.164, ex.: +5571...
  endereco text,
  criado_em timestamptz not null default now()
);

create table avalistas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cpf text not null unique,
  email text,
  telefone text,
  renda_declarada_centavos bigint check (renda_declarada_centavos >= 0),
  patrimonio_declarado text,
  criado_em timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- Contratos e regras
-- ---------------------------------------------------------------
create table contratos (
  id uuid primary key default gen_random_uuid(),
  imovel_id uuid not null references imoveis(id),
  inquilino_id uuid not null references inquilinos(id),
  inicio date not null,
  fim date not null,
  valor_aluguel_centavos bigint not null check (valor_aluguel_centavos > 0),
  finalidade text not null check (finalidade in ('residencial', 'comercial')),
  status text not null default 'rascunho'
    check (status in ('rascunho', 'ativo', 'em_renovacao', 'encerrado')),
  arquivo_contrato_path text,
  criado_em timestamptz not null default now(),
  check (fim > inicio)
);

-- Locadores identificados no contrato e o percentual de cada um no repasse
create table contrato_locadores (
  contrato_id uuid not null references contratos(id) on delete cascade,
  proprietario_id uuid not null references proprietarios(id),
  percentual numeric(7,4) not null check (percentual > 0 and percentual <= 100),
  primary key (contrato_id, proprietario_id)
);

-- Ficha de regras, versionada por data. Mudança vale a partir de vigente_desde.
create table contrato_regras (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references contratos(id) on delete cascade,
  vigente_desde date not null,
  dia_vencimento smallint not null check (dia_vencimento between 1 and 31),
  forma_recebimento text not null check (forma_recebimento in ('pix', 'boleto', 'deposito')),
  banco_recebimento text not null check (banco_recebimento in ('bradesco', 'caixa')),
  conta_recebimento text,
  chave_pix text,
  regra_dia_util text not null default 'prorroga'
    check (regra_dia_util in ('prorroga', 'antecipa', 'nenhuma')),
  indice_reajuste text not null check (indice_reajuste in ('IPCA', 'IGPM', 'INPC', 'nenhum')),
  mes_reajuste smallint check (mes_reajuste between 1 and 12),
  clausulas_origem text,                    -- trecho do contrato de onde a regra saiu
  aprovado_em timestamptz,                  -- só vale depois de aprovada pelo administrador
  criado_em timestamptz not null default now(),
  unique (contrato_id, vigente_desde),
  check (forma_recebimento <> 'pix' or chave_pix is not null)
);

-- Encargos por atraso, separados por TIPO de cobrança: aluguel, condomínio, IPTU, outras taxas e
-- despesas reembolsáveis têm regras próprias, parcela própria e recibo próprio.
-- O atraso é sempre contado até a data do ÚLTIMO pagamento que compõe a quitação.
create table contrato_encargos (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references contratos(id) on delete cascade,
  tipo_cobranca text not null
    check (tipo_cobranca in ('aluguel', 'condominio', 'iptu', 'taxa', 'despesa_reembolsavel')),
  vigente_desde date not null,
  tolerancia_dias smallint not null default 0 check (tolerancia_dias >= 0),
  multa_percentual numeric(6,3) not null check (multa_percentual >= 0),
  juros_mensal_percentual numeric(6,3) not null check (juros_mensal_percentual >= 0),
  juros_pro_rata boolean not null default true,
  base_juros text not null default 'original' check (base_juros in ('original', 'corrigido')),
  indice_correcao text not null default 'nenhum'
    check (indice_correcao in ('IPCA', 'IGPM', 'INPC', 'nenhum')),
  correcao_pro_rata boolean not null default false,
  clausulas_origem text,
  aprovado_em timestamptz,
  criado_em timestamptz not null default now(),
  unique (contrato_id, tipo_cobranca, vigente_desde)
);

-- Taxas cobradas junto com o aluguel (condomínio, IPTU e outras do contrato), cada uma com parcela e recibo próprios
create table contrato_taxas (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references contratos(id) on delete cascade,
  tipo text not null check (tipo in ('condominio', 'iptu', 'outra')),
  descricao text not null,
  valor_centavos bigint not null check (valor_centavos > 0),
  vigente_desde date not null,
  vigente_ate date,
  check (vigente_ate is null or vigente_ate >= vigente_desde)
);

-- ---------------------------------------------------------------
-- Garantias (Lei 8.245/1991, arts. 37 e 38)
-- ---------------------------------------------------------------
create table garantias (
  id uuid primary key default gen_random_uuid(),
  -- art. 37, parágrafo único: uma única modalidade por contrato
  contrato_id uuid not null unique references contratos(id) on delete cascade,
  tipo text not null check (tipo in ('caucao', 'fianca', 'seguro_fianca', 'cessao_fiduciaria_quotas')),
  modalidade_caucao text check (modalidade_caucao in ('dinheiro', 'bens_moveis', 'bens_imoveis')),
  valor_centavos bigint check (valor_centavos >= 0),
  apolice_ou_conta text,
  validade date,
  documento_path text,
  check ((tipo = 'caucao') = (modalidade_caucao is not null))
);

create table garantia_avalistas (
  garantia_id uuid not null references garantias(id) on delete cascade,
  avalista_id uuid not null references avalistas(id),
  primary key (garantia_id, avalista_id)
);

-- art. 38, § 2º: caução em dinheiro não pode passar de três meses de aluguel
create or replace function validar_caucao() returns trigger
language plpgsql as $$
declare aluguel bigint;
begin
  if new.tipo = 'caucao' and new.modalidade_caucao = 'dinheiro' then
    select valor_aluguel_centavos into aluguel from contratos where id = new.contrato_id;
    if new.valor_centavos is null or new.valor_centavos > 3 * aluguel then
      raise exception 'Caução em dinheiro acima de três meses de aluguel (Lei 8.245/1991, art. 38, § 2º)';
    end if;
  end if;
  return new;
end $$;

create trigger trg_validar_caucao before insert or update on garantias
for each row execute function validar_caucao();

create or replace function validar_avalista_fianca() returns trigger
language plpgsql as $$
begin
  if (select tipo from garantias where id = new.garantia_id) <> 'fianca' then
    raise exception 'Avalista só pode ser ligado a garantia do tipo fiança';
  end if;
  return new;
end $$;

create trigger trg_validar_avalista before insert or update on garantia_avalistas
for each row execute function validar_avalista_fianca();

-- ---------------------------------------------------------------
-- Vistorias (art. 22, V; art. 23, III)
-- ---------------------------------------------------------------
create table vistorias (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references contratos(id) on delete cascade,
  tipo text not null check (tipo in ('entrada', 'periodica', 'saida')),
  data date not null,
  laudo_path text not null,
  observacoes text,
  criado_em timestamptz not null default now()
);

create table vistoria_fotos (
  id uuid primary key default gen_random_uuid(),
  vistoria_id uuid not null references vistorias(id) on delete cascade,
  path text not null,
  legenda text
);

-- Ativação do contrato: locadores somam 100%, ficha aprovada, vistoria de entrada
create or replace function validar_ativacao_contrato() returns trigger
language plpgsql as $$
declare soma numeric;
begin
  if new.status = 'ativo' and (old.status is distinct from 'ativo') then
    select coalesce(sum(percentual), 0) into soma from contrato_locadores where contrato_id = new.id;
    if soma <> 100 then
      raise exception 'Percentuais dos locadores somam % e precisam somar 100', soma;
    end if;
    if not exists (select 1 from contrato_regras where contrato_id = new.id and aprovado_em is not null) then
      raise exception 'Contrato sem ficha de regras aprovada';
    end if;
    if not exists (select 1 from contrato_encargos
                    where contrato_id = new.id and tipo_cobranca = 'aluguel' and aprovado_em is not null) then
      raise exception 'Contrato sem regras de encargos do aluguel aprovadas';
    end if;
    if not exists (select 1 from vistorias where contrato_id = new.id and tipo = 'entrada') then
      raise exception 'Contrato sem laudo de vistoria de entrada';
    end if;
  end if;
  return new;
end $$;

create trigger trg_validar_ativacao before update on contratos
for each row execute function validar_ativacao_contrato();

-- ---------------------------------------------------------------
-- Índices oficiais (nunca estimados)
-- ---------------------------------------------------------------
create table indices (
  indice text not null check (indice in ('IPCA', 'IGPM', 'INPC')),
  mes date not null check (extract(day from mes) = 1),
  variacao_percentual numeric(9,6) not null,
  fonte_url text not null,
  obtido_em timestamptz not null default now(),
  primary key (indice, mes)
);

create table feriados_locais (
  data date not null,
  descricao text not null,
  municipio text not null,
  primary key (data, municipio)
);

-- ---------------------------------------------------------------
-- Parcelas
-- ---------------------------------------------------------------
create table parcelas (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references contratos(id),
  tipo_cobranca text not null
    check (tipo_cobranca in ('aluguel', 'condominio', 'iptu', 'taxa', 'despesa_reembolsavel')),
  descricao text not null,                  -- ex.: "Aluguel 01/2027", "Condomínio 01/2027"
  competencia date not null check (extract(day from competencia) = 1),
  vencimento date not null,
  total_devido_centavos bigint not null check (total_devido_centavos >= 0),
  encargos_centavos bigint not null default 0 check (encargos_centavos >= 0),
  encargos_pendentes boolean not null default false,  -- índice ainda não publicado
  pago_centavos bigint not null default 0 check (pago_centavos >= 0),
  status text not null default 'a_vencer'
    check (status in ('a_vencer', 'aguardando_comprovante', 'em_analise', 'divergente', 'em_atraso', 'quitada')),
  data_ultimo_pagamento date,               -- data do último crédito: referência do cálculo de atraso
  quitada_em timestamptz,
  criado_em timestamptz not null default now()
);
-- Uma parcela por tipo e competência (despesas reembolsáveis podem ter várias no mês)
create unique index parcelas_uma_por_tipo on parcelas (contrato_id, competencia, tipo_cobranca)
  where tipo_cobranca <> 'despesa_reembolsavel';

-- Toda parcela precisa de regra de encargos aprovada para o seu tipo de cobrança
create or replace function validar_regra_parcela() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from contrato_encargos
                  where contrato_id = new.contrato_id and tipo_cobranca = new.tipo_cobranca
                    and aprovado_em is not null and vigente_desde <= new.vencimento) then
    raise exception 'Sem regra de encargos aprovada para % neste contrato', new.tipo_cobranca;
  end if;
  return new;
end $$;

create trigger trg_validar_regra_parcela before insert on parcelas
for each row execute function validar_regra_parcela();

-- Discriminação da parcela (art. 22, VI: recibo discriminado)
create table parcela_itens (
  id uuid primary key default gen_random_uuid(),
  parcela_id uuid not null references parcelas(id) on delete cascade,
  tipo text not null check (tipo in ('aluguel', 'condominio', 'iptu', 'taxa', 'despesa_reembolsavel',
                                     'saldo_anterior', 'multa', 'juros', 'correcao')),
  descricao text not null,
  valor_centavos bigint not null check (valor_centavos >= 0)
);

-- Itens da parcela só podem ser do próprio tipo da cobrança e de seus encargos (nada misturado)
create or replace function validar_item_parcela() returns trigger
language plpgsql as $$
declare t text;
begin
  select tipo_cobranca into t from parcelas where id = new.parcela_id;
  if new.tipo not in ('multa', 'juros', 'correcao', 'saldo_anterior')
     and new.tipo is distinct from t then
    raise exception 'Item % não pode entrar numa parcela de %', new.tipo, t;
  end if;
  return new;
end $$;

create trigger trg_validar_item_parcela before insert or update on parcela_itens
for each row execute function validar_item_parcela();

-- ---------------------------------------------------------------
-- Extrato bancário
-- ---------------------------------------------------------------
create table extrato_importacoes (
  id uuid primary key default gen_random_uuid(),
  banco text not null check (banco in ('bradesco', 'caixa')),
  conta text not null,
  formato text not null check (formato in ('ofx', 'csv')),
  arquivo_path text not null,
  hash_arquivo text not null unique,
  importado_em timestamptz not null default now()
);

create table extrato_lancamentos (
  id uuid primary key default gen_random_uuid(),
  importacao_id uuid not null references extrato_importacoes(id),
  banco text not null,
  conta text not null,
  data date not null,
  valor_centavos bigint not null,           -- positivo = crédito, negativo = débito
  identificador text not null,              -- FITID do OFX ou chave montada no CSV
  historico text,
  unique (banco, conta, identificador)
);

-- ---------------------------------------------------------------
-- Comprovantes (todos chegam pelo WhatsApp (71) 98226-6096)
-- ---------------------------------------------------------------
create table comprovantes (
  id uuid primary key default gen_random_uuid(),
  origem text not null check (origem in ('whatsapp', 'administrador')),
  telefone_remetente text,
  recebido_em timestamptz not null default now(),
  arquivo_path text not null,
  tipo text not null default 'indefinido' check (tipo in ('pagamento_inquilino', 'despesa', 'indefinido')),
  valor_centavos bigint check (valor_centavos > 0),
  data_pagamento date,
  pagador text,
  banco_origem text,
  autenticacao text,
  status text not null default 'recebido'
    check (status in ('recebido', 'vinculado', 'conciliado', 'divergente', 'descartado')),
  -- um crédito do extrato não pode quitar dois comprovantes
  lancamento_id uuid unique references extrato_lancamentos(id),
  check (status <> 'conciliado' or (lancamento_id is not null and valor_centavos is not null))
);

-- Um pagamento do inquilino pode cobrir várias parcelas (aluguel, condomínio, IPTU...).
-- A alocação diz quanto dele vai para cada parcela.
create table comprovante_alocacoes (
  comprovante_id uuid not null references comprovantes(id),
  parcela_id uuid not null references parcelas(id),
  valor_centavos bigint not null check (valor_centavos > 0),
  primary key (comprovante_id, parcela_id)
);

create or replace function validar_alocacao() returns trigger
language plpgsql as $$
declare c record; soma bigint;
begin
  if tg_op in ('UPDATE', 'DELETE')
     and exists (select 1 from parcelas where id = old.parcela_id and status = 'quitada') then
    raise exception 'Alocação de parcela quitada não pode ser alterada nem apagada';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if exists (select 1 from parcelas where id = new.parcela_id and status = 'quitada') then
    raise exception 'Parcela já quitada não recebe nova alocação';
  end if;
  select tipo, valor_centavos into c from comprovantes where id = new.comprovante_id;
  if c.tipo <> 'pagamento_inquilino' then
    raise exception 'Só comprovante de pagamento do inquilino pode ser alocado a parcela';
  end if;
  select coalesce(sum(valor_centavos), 0) into soma from comprovante_alocacoes
   where comprovante_id = new.comprovante_id and parcela_id <> new.parcela_id;
  if c.valor_centavos is null or soma + new.valor_centavos > c.valor_centavos then
    raise exception 'Alocações passam do valor do comprovante';
  end if;
  return new;
end $$;

create trigger trg_validar_alocacao before insert or update or delete on comprovante_alocacoes
for each row execute function validar_alocacao();

-- ---------------------------------------------------------------
-- Baixa: nunca sem comprovante conciliado com o extrato
-- ---------------------------------------------------------------
create or replace function validar_quitacao() returns trigger
language plpgsql as $$
declare conferido bigint; ultimo date;
begin
  -- Parcela quitada não muda mais (estorno será um fluxo próprio, com aprovação)
  if tg_op = 'UPDATE' and old.status = 'quitada' then
    raise exception 'Parcela quitada não pode ser alterada';
  end if;
  if new.status = 'quitada' then
    -- Só contam alocações de comprovantes do inquilino conciliados com um CRÉDITO do extrato de mesmo valor
    select coalesce(sum(a.valor_centavos), 0), max(l.data) into conferido, ultimo
      from comprovante_alocacoes a
      join comprovantes c on c.id = a.comprovante_id
      join extrato_lancamentos l on l.id = c.lancamento_id
     where a.parcela_id = new.id
       and c.status = 'conciliado'
       and c.tipo = 'pagamento_inquilino'
       and l.valor_centavos > 0
       and l.valor_centavos = c.valor_centavos;
    if conferido = 0 then
      raise exception 'Parcela sem comprovante conciliado com o extrato não pode ser quitada';
    end if;
    if new.encargos_pendentes then
      raise exception 'Parcela com encargos pendentes de índice oficial não pode ser quitada';
    end if;
    if conferido < new.total_devido_centavos + new.encargos_centavos then
      raise exception 'Valor conferido (%) menor que o devido (%)',
        conferido, new.total_devido_centavos + new.encargos_centavos;
    end if;
    -- O atraso é calculado até o último pagamento; a parcela registra essa data.
    if new.data_ultimo_pagamento is distinct from ultimo then
      raise exception 'Encargos devem ser calculados até o último pagamento (%), não até %',
        ultimo, new.data_ultimo_pagamento;
    end if;
    new.pago_centavos := conferido;
    new.quitada_em := coalesce(new.quitada_em, now());
  end if;
  return new;
end $$;

create trigger trg_validar_quitacao before insert or update on parcelas
for each row execute function validar_quitacao();

-- Comprovantes: coerência com o extrato e proteção de quem já quitou uma parcela
create or replace function validar_comprovante() returns trigger
language plpgsql as $$
declare v_lanc bigint;
begin
  if tg_op in ('UPDATE', 'DELETE')
     and exists (select 1 from comprovante_alocacoes a join parcelas p on p.id = a.parcela_id
                  where a.comprovante_id = old.id and p.status = 'quitada') then
    raise exception 'Comprovante de parcela quitada não pode ser alterado nem apagado';
  end if;
  if tg_op = 'DELETE' then
    if exists (select 1 from despesas where comprovante_id = old.id and status = 'confirmada') then
      raise exception 'Comprovante de despesa confirmada não pode ser apagado';
    end if;
    return old;
  end if;
  if new.status = 'conciliado' and new.tipo = 'pagamento_inquilino' then
    select valor_centavos into v_lanc from extrato_lancamentos where id = new.lancamento_id;
    if v_lanc is null or v_lanc <= 0 or v_lanc <> new.valor_centavos then
      raise exception 'Comprovante do inquilino só concilia com crédito do extrato de mesmo valor';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.status in ('descartado', 'divergente')
     and exists (select 1 from despesas where comprovante_id = new.id and status = 'confirmada') then
    raise exception 'Comprovante de despesa confirmada não pode ser descartado';
  end if;
  return new;
end $$;

create trigger trg_validar_comprovante before insert or update or delete on comprovantes
for each row execute function validar_comprovante();

-- ---------------------------------------------------------------
-- Recibos
-- ---------------------------------------------------------------
create table recibos (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  parcela_id uuid not null unique references parcelas(id),
  emitido_em timestamptz not null default now(),
  pdf_path text not null,
  enviado_em timestamptz
);

create or replace function validar_recibo() returns trigger
language plpgsql as $$
begin
  if (select status from parcelas where id = new.parcela_id) <> 'quitada' then
    raise exception 'Recibo só pode ser emitido para parcela quitada';
  end if;
  return new;
end $$;

create trigger trg_validar_recibo before insert on recibos
for each row execute function validar_recibo();

-- ---------------------------------------------------------------
-- Despesas e prestação de contas
-- ---------------------------------------------------------------
create table despesas (
  id uuid primary key default gen_random_uuid(),
  imovel_id uuid not null references imoveis(id),
  contrato_id uuid references contratos(id),
  data date not null,
  valor_centavos bigint not null check (valor_centavos > 0),
  categoria text not null check (categoria in ('administrativa', 'manutencao', 'tributo', 'seguro',
                                               'taxa', 'honorarios', 'condominio', 'outra')),
  fornecedor text,
  descricao text not null,
  -- um comprovante comprova uma única despesa
  comprovante_id uuid unique references comprovantes(id),
  status text not null default 'pendente_comprovante'
    check (status in ('pendente_comprovante', 'confirmada', 'descartada')),
  cobrar_inquilino boolean not null default false,
  parcela_cobranca_id uuid references parcelas(id),
  criado_em timestamptz not null default now(),
  -- sem comprovante, a despesa não entra na prestação de contas
  check (status <> 'confirmada' or comprovante_id is not null),
  check (not cobrar_inquilino or contrato_id is not null)
);

create or replace function validar_despesa() returns trigger
language plpgsql as $$
declare c record;
begin
  if new.status = 'confirmada' then
    select tipo, status into c from comprovantes where id = new.comprovante_id;
    if c.tipo is distinct from 'despesa' or c.status in ('descartado', 'divergente') then
      raise exception 'Despesa só pode ser confirmada com comprovante de despesa válido';
    end if;
  end if;
  return new;
end $$;

create trigger trg_validar_despesa before insert or update on despesas
for each row execute function validar_despesa();

create table prestacoes_contas (
  id uuid primary key default gen_random_uuid(),
  proprietario_id uuid not null references proprietarios(id),
  competencia date not null check (extract(day from competencia) = 1),
  receitas_centavos bigint not null,
  despesas_centavos bigint not null,
  liquido_centavos bigint not null,
  pdf_path text,
  repassado_em timestamptz,
  criado_em timestamptz not null default now(),
  unique (proprietario_id, competencia),
  check (liquido_centavos = receitas_centavos - despesas_centavos)
);

-- ---------------------------------------------------------------
-- Auditoria (não pode ser alterada nem apagada)
-- ---------------------------------------------------------------
create table auditoria (
  id bigint generated always as identity primary key,
  em timestamptz not null default now(),
  autor text not null default coalesce(current_setting('app.autor', true), 'desconhecido'),
  autor_tipo text not null default coalesce(current_setting('app.autor_tipo', true), 'pessoa')
    check (autor_tipo in ('pessoa', 'agente_juridico', 'agente_financeiro', 'rotina', 'desconhecido')),
  entidade text not null,
  entidade_id text,
  acao text not null,
  antes jsonb,
  depois jsonb,
  regra text default current_setting('app.regra', true)
);

create or replace function bloquear_alteracao_auditoria() returns trigger
language plpgsql as $$
begin
  raise exception 'A auditoria não pode ser alterada nem apagada';
end $$;

create trigger trg_auditoria_imutavel before update or delete on auditoria
for each row execute function bloquear_alteracao_auditoria();

create or replace function registrar_auditoria() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into auditoria (entidade, entidade_id, acao, antes, depois)
  values (tg_table_name,
          coalesce((to_jsonb(new) ->> 'id'), (to_jsonb(old) ->> 'id')),
          lower(tg_op),
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['proprietarios', 'imoveis', 'imovel_proprietarios', 'inquilinos', 'avalistas',
                           'contratos', 'contrato_locadores', 'contrato_regras', 'contrato_encargos', 'contrato_taxas',
                           'garantias', 'garantia_avalistas', 'vistorias', 'parcelas', 'parcela_itens',
                           'comprovantes', 'comprovante_alocacoes', 'recibos', 'despesas', 'prestacoes_contas', 'indices']
  loop
    execute format('create trigger trg_auditoria after insert or update or delete on %I
                    for each row execute function registrar_auditoria()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------
-- RLS: tudo fechado, só o administrador lê e escreve
-- ---------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['administradores', 'proprietarios', 'imoveis', 'imovel_proprietarios', 'inquilinos',
                           'avalistas', 'contratos', 'contrato_locadores', 'contrato_regras', 'contrato_encargos', 'contrato_taxas',
                           'garantias', 'garantia_avalistas', 'vistorias', 'vistoria_fotos', 'indices',
                           'feriados_locais', 'parcelas', 'parcela_itens', 'extrato_importacoes',
                           'extrato_lancamentos', 'comprovantes', 'comprovante_alocacoes', 'recibos', 'despesas',
                           'prestacoes_contas', 'auditoria']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy admin_total on %I for all using (eh_admin()) with check (eh_admin())', t);
  end loop;
end $$;

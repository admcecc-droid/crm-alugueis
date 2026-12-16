import { revalidatePath } from 'next/cache';
import { supabaseServidor } from '@/lib/supabase/server';
import { Aviso, Botao, Campo, Cartao, Grade, Selecao, Selo, Titulo, Vazio, dataBR, reais, ROTULOS } from '@/lib/ui';
import { Busca, centavos, ErroForm, numero, obrig, txt, voltar } from '@/lib/acoes';
import { gerarParcelasDoMes } from '@/lib/parcelas';

type P = { params: Promise<{ id: string }>; searchParams: Busca };

const INDICES: [string, string][] = [['nenhum', 'Nenhum'], ['IGPM', 'IGP-M'], ['IPCA', 'IPCA'], ['INPC', 'INPC']];
const TIPOS_COBRANCA: [string, string][] = [['aluguel', 'Aluguel'], ['condominio', 'Condomínio'], ['iptu', 'IPTU'], ['taxa', 'Outras taxas'], ['despesa_reembolsavel', 'Reembolso de despesa']];

function caminho(f: FormData) {
  return `/contratos/${String(f.get('contrato_id'))}`;
}

// Executa a ação e volta para a ficha com a mensagem do banco, se ele recusar.
async function executar(f: FormData, ok: string, fn: (sb: Awaited<ReturnType<typeof supabaseServidor>>, id: string) => Promise<unknown>) {
  let erro: unknown;
  let msg = ok;
  try {
    const sb = await supabaseServidor();
    const r = await fn(sb, String(f.get('contrato_id')));
    if (typeof r === 'string') msg = r;
  } catch (e) { erro = e; }
  revalidatePath(caminho(f));
  if (erro) voltar(caminho(f), { erro });
  voltar(caminho(f), { ok: msg });
}

const falhou = (r: { error: unknown }) => { if (r.error) throw r.error; };

async function salvarLocador(f: FormData) {
  'use server';
  await executar(f, 'Locador salvo.', async (sb, id) => falhou(await sb.from('contrato_locadores').upsert({
    contrato_id: id, proprietario_id: obrig(f, 'proprietario_id', 'locador'), percentual: numero(f, 'percentual', 'percentual'),
  })));
}

async function removerLocador(f: FormData) {
  'use server';
  await executar(f, 'Locador removido.', async (sb, id) => falhou(await sb.from('contrato_locadores').delete()
    .eq('contrato_id', id).eq('proprietario_id', obrig(f, 'proprietario_id', 'locador'))));
}

async function salvarRegras(f: FormData) {
  'use server';
  await executar(f, 'Ficha de regras salva.', async (sb, id) => {
    if (f.get('conferido') !== 'on') throw new ErroForm('Marque que conferiu as regras com o contrato assinado.');
    falhou(await sb.from('contrato_regras').insert({
      contrato_id: id, vigente_desde: obrig(f, 'vigente_desde', 'vigente desde'),
      dia_vencimento: numero(f, 'dia_vencimento', 'dia de vencimento'), forma_recebimento: obrig(f, 'forma_recebimento', 'forma'),
      banco_recebimento: obrig(f, 'banco_recebimento', 'banco'), conta_recebimento: txt(f, 'conta_recebimento'), chave_pix: txt(f, 'chave_pix'),
      regra_dia_util: obrig(f, 'regra_dia_util', 'dia útil'), indice_reajuste: obrig(f, 'indice_reajuste', 'índice de reajuste'),
      mes_reajuste: txt(f, 'mes_reajuste') ? numero(f, 'mes_reajuste', 'mês de reajuste') : null,
      clausulas_origem: txt(f, 'clausulas_origem'), aprovado_em: new Date().toISOString(),
    }));
  });
}

async function salvarEncargos(f: FormData) {
  'use server';
  await executar(f, 'Regras de encargos salvas.', async (sb, id) => {
    if (f.get('conferido') !== 'on') throw new ErroForm('Marque que conferiu os encargos com o contrato assinado.');
    falhou(await sb.from('contrato_encargos').insert({
      contrato_id: id, tipo_cobranca: obrig(f, 'tipo_cobranca', 'tipo de cobrança'), vigente_desde: obrig(f, 'vigente_desde', 'vigente desde'),
      tolerancia_dias: numero(f, 'tolerancia_dias', 'tolerância'), multa_percentual: numero(f, 'multa_percentual', 'multa'),
      juros_mensal_percentual: numero(f, 'juros_mensal_percentual', 'juros'), juros_pro_rata: f.get('juros_pro_rata') === 'sim',
      base_juros: obrig(f, 'base_juros', 'base dos juros'), indice_correcao: obrig(f, 'indice_correcao', 'índice de correção'),
      correcao_pro_rata: f.get('correcao_pro_rata') === 'sim', clausulas_origem: txt(f, 'clausulas_origem'), aprovado_em: new Date().toISOString(),
    }));
  });
}

async function salvarTaxa(f: FormData) {
  'use server';
  await executar(f, 'Taxa salva.', async (sb, id) => falhou(await sb.from('contrato_taxas').insert({
    contrato_id: id, tipo: obrig(f, 'tipo', 'tipo'), descricao: obrig(f, 'descricao', 'descrição'),
    valor_centavos: centavos(f, 'valor', 'valor'), vigente_desde: obrig(f, 'vigente_desde', 'vigente desde'), vigente_ate: txt(f, 'vigente_ate'),
  })));
}

async function salvarGarantia(f: FormData) {
  'use server';
  await executar(f, 'Garantia salva.', async (sb, id) => {
    const tipo = obrig(f, 'tipo', 'tipo');
    const { data: g, error } = await sb.from('garantias').insert({
      contrato_id: id, tipo, modalidade_caucao: tipo === 'caucao' ? obrig(f, 'modalidade_caucao', 'modalidade da caução') : null,
      valor_centavos: txt(f, 'valor') ? centavos(f, 'valor', 'valor') : null, apolice_ou_conta: txt(f, 'apolice_ou_conta'), validade: txt(f, 'validade'),
    }).select('id').single();
    if (error) throw error;
    if (tipo === 'fianca') {
      const nome = obrig(f, 'avalista_nome', 'nome do fiador');
      const { data: a, error: e1 } = await sb.from('avalistas').upsert({
        nome, cpf: obrig(f, 'avalista_cpf', 'CPF do fiador'), telefone: txt(f, 'avalista_telefone'), email: txt(f, 'avalista_email'),
      }, { onConflict: 'cpf' }).select('id').single();
      if (e1) throw e1;
      falhou(await sb.from('garantia_avalistas').insert({ garantia_id: g.id, avalista_id: a.id }));
    }
  });
}

async function salvarVistoria(f: FormData) {
  'use server';
  await executar(f, 'Vistoria registrada.', async (sb, id) => {
    const arq = f.get('laudo') as File | null;
    if (!arq || !arq.size) throw new ErroForm('Anexe o laudo de vistoria.');
    const path = `contratos/${id}/vistorias/${crypto.randomUUID()}-${arq.name.replace(/[^\w.-]/g, '_')}`;
    const up = await sb.storage.from('documentos').upload(path, arq, { contentType: arq.type || 'application/pdf' });
    if (up.error) throw up.error;
    falhou(await sb.from('vistorias').insert({
      contrato_id: id, tipo: obrig(f, 'tipo', 'tipo'), data: obrig(f, 'data', 'data'), laudo_path: path, observacoes: txt(f, 'observacoes'),
    }));
  });
}

async function ativar(f: FormData) {
  'use server';
  await executar(f, 'Contrato ativado.', async (sb, id) => falhou(await sb.from('contratos').update({ status: 'ativo' }).eq('id', id)));
}

async function gerarParcelas(f: FormData) {
  'use server';
  await executar(f, '', async (sb, id) => {
    const criadas = await gerarParcelasDoMes(sb, id, obrig(f, 'competencia', 'competência'));
    return criadas.length ? `Parcelas criadas: ${criadas.join(', ')}.` : 'As parcelas dessa competência já existiam.';
  });
}

export default async function Contrato({ params, searchParams }: P) {
  const { id } = await params;
  const q = await searchParams;
  const sb = await supabaseServidor();
  const [{ data: c }, { data: locadores }, { data: regras }, { data: encargos }, { data: taxas }, { data: garantia }, { data: vistorias }, { data: parcelas }, { data: donos }] = await Promise.all([
    sb.from('contratos').select('*, imoveis(apelido, endereco), inquilinos(nome, documento)').eq('id', id).single(),
    sb.from('contrato_locadores').select('proprietario_id, percentual, proprietarios(nome)').eq('contrato_id', id),
    sb.from('contrato_regras').select('*').eq('contrato_id', id).order('vigente_desde', { ascending: false }),
    sb.from('contrato_encargos').select('*').eq('contrato_id', id).order('tipo_cobranca').order('vigente_desde', { ascending: false }),
    sb.from('contrato_taxas').select('*').eq('contrato_id', id).order('tipo'),
    sb.from('garantias').select('*, garantia_avalistas(avalistas(nome, cpf))').eq('contrato_id', id).maybeSingle(),
    sb.from('vistorias').select('*').eq('contrato_id', id).order('data', { ascending: false }),
    sb.from('parcelas').select('id, descricao, tipo_cobranca, vencimento, total_devido_centavos, encargos_centavos, status').eq('contrato_id', id).order('competencia', { ascending: false }).order('tipo_cobranca').limit(24),
    sb.from('proprietarios').select('id, nome').order('nome'),
  ]);
  if (!c) return <Vazio>Contrato não encontrado.</Vazio>;
  const imovel = c.imoveis as unknown as { apelido: string; endereco: string };
  const inq = c.inquilinos as unknown as { nome: string; documento: string };
  const soma = (locadores ?? []).reduce((s, l) => s + Number(l.percentual), 0);
  const hoje = new Date().toISOString().slice(0, 10);
  const H = ({ v }: { v?: string }) => <input type="hidden" name="contrato_id" value={id} data-v={v} />;

  return (
    <>
      <Titulo acao={<Selo valor={c.status} />}>{imovel.apelido} · {inq.nome}</Titulo>
      <Aviso erro={q.erro} ok={q.ok} />

      <Cartao titulo="Contrato">
        <p className="text-sm">{imovel.endereco}</p>
        <p className="text-sm text-slate-600">Inquilino: {inq.nome} ({inq.documento})</p>
        <p className="text-sm text-slate-600">Vigência {dataBR(c.inicio)} a {dataBR(c.fim)} · Aluguel {reais(c.valor_aluguel_centavos)}</p>
        {c.status === 'rascunho' && (
          <form action={ativar} className="mt-3">
            <H />
            <p className="mb-2 text-xs text-slate-500">Para ativar: locadores somando 100%, ficha de regras e encargos do aluguel aprovados e laudo de vistoria de entrada.</p>
            <Botao>Ativar contrato</Botao>
          </form>
        )}
      </Cartao>

      {c.status === 'ativo' && (
        <Cartao titulo="Gerar parcelas do mês">
          <form action={gerarParcelas} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <H />
            <Campo rotulo="Competência" nome="competencia" type="month" required defaultValue={hoje.slice(0, 7)} />
            <Botao>Gerar</Botao>
          </form>
          <p className="mt-2 text-xs text-slate-500">Cria uma parcela de aluguel e uma separada para cada taxa do contrato, cada uma com recibo próprio.</p>
        </Cartao>
      )}

      <Cartao titulo={`Locadores (${soma}%)`}>
        <ul className="mb-3 divide-y divide-slate-100">
          {(locadores ?? []).map((l) => (
            <li key={l.proprietario_id} className="flex items-center justify-between py-2 text-sm">
              <span>{(l.proprietarios as unknown as { nome: string })?.nome} · {Number(l.percentual)}%</span>
              {c.status === 'rascunho' && (
                <form action={removerLocador}><H /><input type="hidden" name="proprietario_id" value={l.proprietario_id} />
                  <button className="text-xs text-red-700 underline">remover</button></form>
              )}
            </li>
          ))}
        </ul>
        {c.status === 'rascunho' && (
          <form action={salvarLocador} className="grid grid-cols-3 items-end gap-2">
            <H />
            <div className="col-span-2"><Selecao rotulo="Locador" nome="proprietario_id" opcoes={(donos ?? []).map((d) => [d.id, d.nome])} /></div>
            <Campo rotulo="%" nome="percentual" inputMode="decimal" required />
            <div className="col-span-3"><Botao variante="secundario">Adicionar ou corrigir</Botao></div>
          </form>
        )}
      </Cartao>

      <Cartao titulo="Ficha de regras">
        {regras?.map((r) => (
          <p key={r.id} className="mb-2 text-sm">
            Desde {dataBR(r.vigente_desde)}: vence dia {r.dia_vencimento} ({r.regra_dia_util === 'prorroga' ? 'prorroga para o próximo dia útil' : r.regra_dia_util === 'antecipa' ? 'antecipa para o dia útil anterior' : 'sem ajuste'}),
            {' '}{r.forma_recebimento.toUpperCase()} no {ROTULOS[r.banco_recebimento]}, reajuste {r.indice_reajuste}{r.mes_reajuste ? ` em ${String(r.mes_reajuste).padStart(2, '0')}` : ''}.
          </p>
        ))}
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-medium">{regras?.length ? 'Nova versão da ficha' : 'Preencher ficha'}</summary>
          <form action={salvarRegras} className="mt-3 space-y-3">
            <H />
            <Grade>
              <Campo rotulo="Vale a partir de" nome="vigente_desde" type="date" required defaultValue={c.inicio} />
              <Campo rotulo="Dia de vencimento" nome="dia_vencimento" type="number" min={1} max={31} required />
              <Selecao rotulo="Forma de recebimento" nome="forma_recebimento" opcoes={[['pix', 'PIX'], ['boleto', 'Boleto'], ['deposito', 'Depósito']]} />
              <Selecao rotulo="Banco" nome="banco_recebimento" opcoes={[['bradesco', 'Bradesco'], ['caixa', 'Caixa']]} />
              <Campo rotulo="Conta" nome="conta_recebimento" />
              <Campo rotulo="Chave PIX" nome="chave_pix" />
              <Selecao rotulo="Vencimento em dia sem expediente" nome="regra_dia_util" opcoes={[['prorroga', 'Prorroga para o próximo dia útil'], ['antecipa', 'Antecipa para o dia útil anterior'], ['nenhuma', 'Sem ajuste']]} />
              <Selecao rotulo="Índice de reajuste" nome="indice_reajuste" opcoes={INDICES} />
              <Campo rotulo="Mês do reajuste (1 a 12)" nome="mes_reajuste" type="number" min={1} max={12} />
              <Campo rotulo="Cláusulas de origem" nome="clausulas_origem" placeholder="Ex.: cláusulas 3ª e 5ª" />
            </Grade>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="conferido" /> Conferi com o contrato assinado</label>
            <Botao>Salvar e aprovar</Botao>
          </form>
        </details>
      </Cartao>

      <Cartao titulo="Encargos por tipo de cobrança">
        {!encargos?.length && <Vazio>Nenhuma regra de encargos. O aluguel precisa da sua antes de ativar.</Vazio>}
        <ul className="mb-2 divide-y divide-slate-100">
          {encargos?.map((e) => (
            <li key={e.id} className="py-2 text-sm">
              <span className="font-medium">{ROTULOS[e.tipo_cobranca]}</span> desde {dataBR(e.vigente_desde)}: multa {Number(e.multa_percentual)}%,
              juros {Number(e.juros_mensal_percentual)}% a.m. {e.juros_pro_rata ? 'pro rata dia' : 'por mês iniciado'}, correção {e.indice_correcao}
              {e.tolerancia_dias ? `, tolerância ${e.tolerancia_dias} dia(s)` : ''}.
            </li>
          ))}
        </ul>
        <details>
          <summary className="cursor-pointer text-sm font-medium">Adicionar regra de encargos</summary>
          <form action={salvarEncargos} className="mt-3 space-y-3">
            <H />
            <Grade>
              <Selecao rotulo="Tipo de cobrança" nome="tipo_cobranca" opcoes={TIPOS_COBRANCA} />
              <Campo rotulo="Vale a partir de" nome="vigente_desde" type="date" required defaultValue={c.inicio} />
              <Campo rotulo="Multa (%)" nome="multa_percentual" inputMode="decimal" required />
              <Campo rotulo="Juros ao mês (%)" nome="juros_mensal_percentual" inputMode="decimal" required />
              <Selecao rotulo="Contagem dos juros" nome="juros_pro_rata" opcoes={[['sim', 'Pro rata por dia'], ['nao', 'Mês iniciado conta inteiro']]} />
              <Selecao rotulo="Juros sobre" nome="base_juros" opcoes={[['original', 'Valor original'], ['corrigido', 'Valor corrigido']]} />
              <Selecao rotulo="Índice de correção" nome="indice_correcao" opcoes={INDICES} />
              <Selecao rotulo="Correção do mês incompleto" nome="correcao_pro_rata" opcoes={[['nao', 'Não corrige'], ['sim', 'Corrige pro rata']]} />
              <Campo rotulo="Tolerância (dias)" nome="tolerancia_dias" type="number" min={0} defaultValue={0} />
              <Campo rotulo="Cláusulas de origem" nome="clausulas_origem" />
            </Grade>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="conferido" /> Conferi com o contrato assinado</label>
            <Botao>Salvar e aprovar</Botao>
          </form>
        </details>
      </Cartao>

      <Cartao titulo="Taxas cobradas com o aluguel">
        <ul className="mb-2 divide-y divide-slate-100">
          {taxas?.map((t) => (
            <li key={t.id} className="py-2 text-sm">{t.descricao} · {reais(t.valor_centavos)} · desde {dataBR(t.vigente_desde)}{t.vigente_ate ? ` até ${dataBR(t.vigente_ate)}` : ''}</li>
          ))}
        </ul>
        <details>
          <summary className="cursor-pointer text-sm font-medium">Adicionar taxa</summary>
          <form action={salvarTaxa} className="mt-3 space-y-3">
            <H />
            <Grade>
              <Selecao rotulo="Tipo" nome="tipo" opcoes={[['condominio', 'Condomínio'], ['iptu', 'IPTU'], ['outra', 'Outra']]} />
              <Campo rotulo="Descrição" nome="descricao" required placeholder="Ex.: Condomínio" />
              <Campo rotulo="Valor mensal (R$)" nome="valor" inputMode="decimal" required />
              <Campo rotulo="Vale a partir de" nome="vigente_desde" type="date" required defaultValue={c.inicio} />
              <Campo rotulo="Até (opcional)" nome="vigente_ate" type="date" />
            </Grade>
            <p className="text-xs text-slate-500">Cada tipo de taxa precisa da sua própria regra de encargos para gerar parcela.</p>
            <Botao>Salvar</Botao>
          </form>
        </details>
      </Cartao>

      <Cartao titulo="Garantia">
        {garantia ? (
          <p className="text-sm">
            {({ caucao: 'Caução', fianca: 'Fiança', seguro_fianca: 'Seguro-fiança', cessao_fiduciaria_quotas: 'Cessão fiduciária de quotas' } as Record<string, string>)[garantia.tipo]}
            {garantia.valor_centavos != null ? ` · ${reais(garantia.valor_centavos)}` : ''}{garantia.validade ? ` · válida até ${dataBR(garantia.validade)}` : ''}
            {(garantia.garantia_avalistas as { avalistas: { nome: string; cpf: string } }[]).map((g) => ` · Fiador: ${g.avalistas.nome} (${g.avalistas.cpf})`).join('')}
          </p>
        ) : (
          <form action={salvarGarantia} className="space-y-3">
            <H />
            <Grade>
              <Selecao rotulo="Modalidade (só uma por contrato)" nome="tipo" opcoes={[['caucao', 'Caução'], ['fianca', 'Fiança'], ['seguro_fianca', 'Seguro-fiança'], ['cessao_fiduciaria_quotas', 'Cessão fiduciária de quotas']]} />
              <Selecao rotulo="Caução em" nome="modalidade_caucao" opcoes={[['dinheiro', 'Dinheiro (até 3 aluguéis)'], ['bens_moveis', 'Bens móveis'], ['bens_imoveis', 'Bens imóveis']]} />
              <Campo rotulo="Valor (R$)" nome="valor" inputMode="decimal" />
              <Campo rotulo="Apólice ou conta" nome="apolice_ou_conta" />
              <Campo rotulo="Validade" nome="validade" type="date" />
              <Campo rotulo="Fiador: nome" nome="avalista_nome" />
              <Campo rotulo="Fiador: CPF" nome="avalista_cpf" />
              <Campo rotulo="Fiador: telefone" nome="avalista_telefone" />
            </Grade>
            <Botao>Salvar garantia</Botao>
          </form>
        )}
      </Cartao>

      <Cartao titulo="Vistorias">
        <ul className="mb-2 divide-y divide-slate-100">
          {vistorias?.map((v) => (
            <li key={v.id} className="py-2 text-sm">{({ entrada: 'Entrada', periodica: 'Periódica', saida: 'Saída' } as Record<string, string>)[v.tipo]} · {dataBR(v.data)}{v.observacoes ? ` · ${v.observacoes}` : ''}</li>
          ))}
        </ul>
        <details>
          <summary className="cursor-pointer text-sm font-medium">Registrar vistoria</summary>
          <form action={salvarVistoria} className="mt-3 space-y-3">
            <H />
            <Grade>
              <Selecao rotulo="Tipo" nome="tipo" opcoes={[['entrada', 'Entrada'], ['periodica', 'Periódica'], ['saida', 'Saída']]} />
              <Campo rotulo="Data" nome="data" type="date" required />
              <Campo rotulo="Laudo (PDF ou foto)" nome="laudo" type="file" accept="application/pdf,image/*" required />
              <Campo rotulo="Observações" nome="observacoes" />
            </Grade>
            <Botao>Registrar</Botao>
          </form>
        </details>
      </Cartao>

      <Cartao titulo="Parcelas recentes">
        {!parcelas?.length ? <Vazio>Nenhuma parcela gerada.</Vazio> : (
          <ul className="divide-y divide-slate-100">
            {parcelas.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span>{p.descricao} · vence {dataBR(p.vencimento)} · {reais(Number(p.total_devido_centavos) + Number(p.encargos_centavos))}</span>
                <Selo valor={p.status} />
              </li>
            ))}
          </ul>
        )}
      </Cartao>
    </>
  );
}

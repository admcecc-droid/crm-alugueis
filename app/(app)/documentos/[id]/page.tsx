import Link from 'next/link';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { supabaseServidor } from '@/lib/supabase/server';
import { Aviso, Botao, Campo, Cartao, Grade, Selecao, Titulo, Vazio } from '@/lib/ui';
import { Busca, ErroForm, obrig, voltar } from '@/lib/acoes';
import { criarContrato, criarPessoa } from '@/lib/aplicar';
import { NOMES_DOCUMENTO, type Campo as CampoExtraido, type TipoDocumento } from '@/src/extracao/esquemas';
import { centavosDe, dataISO, documentoValido, escolha, percentual, reaisCampo, valor } from '@/src/extracao/normalizar';
import { ErroExtracao, extrairDados } from '@/src/extracao/cliente';

type P = { params: Promise<{ id: string }>; searchParams: Busca };
const PESSOA: TipoDocumento[] = ['documento_identidade', 'cpf', 'cnh', 'comprovante_residencia', 'cartao_cnpj', 'contrato_social', 'comprovante_renda'];
const CONTRATO: TipoDocumento[] = ['contrato_locacao'];
const INDICES: [string, string][] = [['IGPM', 'IGP-M'], ['IPCA', 'IPCA'], ['INPC', 'INPC'], ['nenhum', 'Nenhum']];
const caminho = (f: FormData) => `/documentos/${String(f.get('documento_id'))}`;

async function releitura(f: FormData) {
  'use server';
  const sb = await supabaseServidor();
  const id = String(f.get('documento_id'));
  const { data: d } = await sb.from('documentos').select('tipo_documento, arquivos').eq('id', id).single();
  if (!d) voltar('/documentos', { erro: 'Documento não encontrado.' });
  try {
    const lidos = await Promise.all(d.arquivos.map(async (p: string) => {
      const { data, error } = await sb.storage.from('documentos').download(p);
      if (error || !data) throw new ErroExtracao('Não consegui abrir um dos arquivos guardados.');
      return { nome: p, tipoMime: data.type || (p.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'), bytes: new Uint8Array(await data.arrayBuffer()) };
    }));
    const { dados, modelo } = await extrairDados(d.tipo_documento as TipoDocumento, lidos);
    await sb.from('documentos').update({ status: 'extraido', dados_extraidos: dados, modelo_extracao: modelo, extraido_em: new Date().toISOString(), erro_extracao: null }).eq('id', id);
  } catch (e) {
    await sb.from('documentos').update({ status: 'falhou', erro_extracao: e instanceof ErroExtracao ? e.message : 'Falha inesperada na leitura.' }).eq('id', id);
  }
  revalidatePath(caminho(f));
  redirect(caminho(f));
}

async function aplicarPessoa(f: FormData) {
  'use server';
  let erro: unknown;
  try {
    const sb = await supabaseServidor();
    const destino = obrig(f, 'destino', 'destino') as 'inquilino' | 'proprietario' | 'avalista';
    const r = await criarPessoa(sb, f, destino);
    const { error } = await sb.from('documentos').update({ [r.campo]: r.id, status: 'aplicado', aplicado_em: new Date().toISOString() }).eq('id', String(f.get('documento_id')));
    erro = error;
  } catch (e) { erro = e; }
  if (erro) voltar(caminho(f), { erro });
  voltar(caminho(f), { ok: 'Cadastro criado a partir do documento.' });
}

async function vincular(f: FormData) {
  'use server';
  let erro: unknown;
  try {
    const [campo, id] = obrig(f, 'vinculo', 'cadastro').split(':');
    if (!['inquilino_id', 'proprietario_id', 'avalista_id', 'contrato_id', 'imovel_id'].includes(campo)) throw new ErroForm('Vínculo inválido.');
    const sb = await supabaseServidor();
    const { error } = await sb.from('documentos').update({ [campo]: id, status: 'aplicado', aplicado_em: new Date().toISOString() }).eq('id', String(f.get('documento_id')));
    erro = error;
  } catch (e) { erro = e; }
  if (erro) voltar(caminho(f), { erro });
  voltar(caminho(f), { ok: 'Documento vinculado ao cadastro.' });
}

async function aplicarContrato(f: FormData) {
  'use server';
  let erro: unknown;
  let contratoId = '';
  try {
    const sb = await supabaseServidor();
    const docId = String(f.get('documento_id'));
    const { data: d } = await sb.from('documentos').select('arquivos').eq('id', docId).single();
    contratoId = await criarContrato(sb, f, d?.arquivos?.[0] ?? null);
    const { error } = await sb.from('documentos').update({ contrato_id: contratoId, status: 'aplicado', aplicado_em: new Date().toISOString() }).eq('id', docId);
    erro = error;
  } catch (e) { erro = e; }
  if (erro) voltar(caminho(f), { erro });
  redirect(`/contratos/${contratoId}?ok=${encodeURIComponent('Contrato criado em rascunho a partir do documento. Falta anexar a vistoria de entrada para ativar.')}`);
}

const CORES = { alta: 'text-emerald-700', media: 'text-amber-700', baixa: 'text-red-700' };
const ROTULO_CAMPO = (k: string) => k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

function ehCampo(v: unknown): v is CampoExtraido<unknown> {
  return !!v && typeof v === 'object' && 'confianca' in (v as object);
}

function TabelaDados({ dados }: { dados: Record<string, unknown> }) {
  const linhas = Object.entries(dados).filter(([k]) => k !== 'clausulas' && k !== 'observacoes');
  return (
    <dl className="divide-y divide-slate-100 text-sm">
      {linhas.map(([k, v]) => {
        if (Array.isArray(v)) {
          return (
            <div key={k} className="py-2">
              <dt className="text-slate-500">{ROTULO_CAMPO(k)}</dt>
              <dd>{v.length ? v.map((p, i) => <span key={i} className="block">{(p as { nome: string }).nome} {(p as { documento?: string }).documento ? `· ${(p as { documento: string }).documento}` : ''}{(p as { percentual?: number }).percentual ? ` · ${(p as { percentual: number }).percentual}%` : ''}</span>) : '—'}</dd>
            </div>
          );
        }
        if (!ehCampo(v)) return null;
        return (
          <div key={k} className="py-2">
            <dt className="flex justify-between text-slate-500"><span>{ROTULO_CAMPO(k)}</span>{v.valor != null && <span className={`text-xs ${CORES[v.confianca]}`}>confiança {v.confianca}</span>}</dt>
            <dd className="font-medium">{v.valor == null ? <span className="font-normal text-slate-400">não consta no documento</span> : String(v.valor)}</dd>
            {v.trecho && <dd className="mt-0.5 text-xs italic text-slate-500">“{v.trecho}”</dd>}
          </div>
        );
      })}
    </dl>
  );
}

export default async function Documento({ params, searchParams }: P) {
  const { id } = await params;
  const q = await searchParams;
  const sb = await supabaseServidor();
  const { data: d } = await sb.from('documentos').select('*').eq('id', id).single();
  if (!d) return <Vazio>Documento não encontrado.</Vazio>;
  const tipo = d.tipo_documento as TipoDocumento;
  const dados = (d.dados_extraidos ?? {}) as Record<string, unknown>;
  const { data: urls } = await sb.storage.from('documentos').createSignedUrls(d.arquivos, 600);
  const H = () => <input type="hidden" name="documento_id" value={id} />;

  const [{ data: inquilinos }, { data: donos }, { data: imoveis }, { data: avalistas }, { data: contratos }] = await Promise.all([
    sb.from('inquilinos').select('id, nome, documento').order('nome'),
    sb.from('proprietarios').select('id, nome, cpf').order('nome'),
    sb.from('imoveis').select('id, apelido, endereco').order('apelido'),
    sb.from('avalistas').select('id, nome').order('nome'),
    sb.from('contratos').select('id, imoveis(apelido), inquilinos(nome)'),
  ]);
  const opVinculo: [string, string][] = [
    ...(inquilinos ?? []).map((i) => [`inquilino_id:${i.id}`, `Inquilino: ${i.nome}`] as [string, string]),
    ...(donos ?? []).map((p) => [`proprietario_id:${p.id}`, `Proprietário: ${p.nome}`] as [string, string]),
    ...(avalistas ?? []).map((a) => [`avalista_id:${a.id}`, `Fiador: ${a.nome}`] as [string, string]),
    ...(contratos ?? []).map((c) => [`contrato_id:${c.id}`, `Contrato: ${(c.imoveis as unknown as { apelido: string })?.apelido} · ${(c.inquilinos as unknown as { nome: string })?.nome}`] as [string, string]),
    ...(imoveis ?? []).map((i) => [`imovel_id:${i.id}`, `Imóvel: ${i.apelido}`] as [string, string]),
  ];

  // Contrato: pré-preenchimento só com o que foi lido e passou na validação
  const locs = (Array.isArray(dados.locadores) ? dados.locadores : []) as { nome: string; documento: string | null; percentual: number | null }[];
  const locat = ((Array.isArray(dados.locatarios) ? dados.locatarios : []) as { nome: string; documento: string | null }[])[0];
  const fiadores = (Array.isArray(dados.fiadores) ? dados.fiadores : []) as { nome: string; documento: string | null }[];
  const docInq = documentoValido(locat?.documento ?? null);
  const inqExistente = docInq ? inquilinos?.find((i) => i.documento === docInq.doc) : undefined;
  const v = (k: string) => valor<string | number>(dados[k]);
  const s = (k: string) => (v(k) == null ? '' : String(v(k)));

  return (
    <>
      <Titulo>{NOMES_DOCUMENTO[tipo]}</Titulo>
      <Aviso erro={q.erro} ok={q.ok} />

      <Cartao titulo="Arquivos">
        <ul className="text-sm">
          {(urls ?? []).map((u, i) => (
            <li key={i}><a href={u.signedUrl ?? '#'} target="_blank" className="underline">Página/arquivo {i + 1}</a></li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-slate-500">Links válidos por 10 minutos.</p>
      </Cartao>

      {d.status === 'falhou' && (
        <Cartao titulo="A leitura falhou">
          <p className="mb-3 text-sm text-red-700">{d.erro_extracao}</p>
          <form action={releitura}><H /><Botao>Tentar ler de novo</Botao></form>
        </Cartao>
      )}

      {d.dados_extraidos && (
        <Cartao titulo="Dados lidos pelo agente">
          {typeof dados.observacoes === 'string' && dados.observacoes && (
            <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Observações da leitura: {dados.observacoes}</p>
          )}
          <TabelaDados dados={dados} />
          {Array.isArray(dados.clausulas) && dados.clausulas.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-medium">Cláusulas ({dados.clausulas.length})</summary>
              <ul className="mt-2 space-y-1 text-sm">
                {(dados.clausulas as { numero: string; assunto: string; resumo: string }[]).map((c, i) => (
                  <li key={i}><span className="font-medium">{c.numero} · {c.assunto}:</span> {c.resumo}</li>
                ))}
              </ul>
            </details>
          )}
          <form action={releitura} className="mt-3"><H /><Botao variante="secundario">Ler de novo</Botao></form>
          <p className="mt-2 text-xs text-slate-500">Lido por {d.modelo_extracao}. Confira cada valor com o documento antes de aplicar.</p>
        </Cartao>
      )}

      {d.status === 'aplicado' && <Cartao><p className="text-sm text-emerald-700">Dados já aplicados ao cadastro.</p></Cartao>}

      {d.status === 'extraido' && PESSOA.includes(tipo) && (
        <Cartao titulo="Criar cadastro com estes dados">
          <form action={aplicarPessoa} className="space-y-3">
            <H />
            <Grade>
              <Selecao rotulo="Cadastrar como" nome="destino" opcoes={[['inquilino', 'Inquilino'], ['proprietario', 'Proprietário'], ['avalista', 'Fiador']]} />
              <Campo rotulo="Nome ou razão social" nome="nome" defaultValue={s('nome')} required />
              <Campo rotulo="CPF ou CNPJ" nome="documento" defaultValue={documentoValido(s('cpf') || s('cnpj'))?.doc ?? ''} required ajuda={(s('cpf') || s('cnpj')) && !documentoValido(s('cpf') || s('cnpj')) ? `O número lido (${s('cpf') || s('cnpj')}) não passa na verificação. Digite conferindo o documento.` : undefined} />
              <Campo rotulo="E-mail" nome="email" defaultValue={s('email')} />
              <Campo rotulo="Telefone / WhatsApp" nome="telefone" defaultValue={s('telefone')} />
              <Campo rotulo="Endereço" nome="endereco" defaultValue={[s('endereco'), s('cidade'), s('uf'), s('cep')].filter(Boolean).join(', ')} />
              <Campo rotulo="Renda mensal (R$, fiador)" nome="renda" defaultValue={reaisCampo(centavosDe(s('renda_mensal')))} />
            </Grade>
            <Botao>Criar cadastro</Botao>
          </form>
        </Cartao>
      )}

      {d.status === 'extraido' && CONTRATO.includes(tipo) && (
        <Cartao titulo="Criar contrato em rascunho">
          <form action={aplicarContrato} className="space-y-4">
            <H />
            <p className="text-sm font-medium">Imóvel</p>
            <Grade>
              <Selecao rotulo="Imóvel" nome="imovel_id" opcoes={[['', 'Novo imóvel (preencha abaixo)'], ...(imoveis ?? []).map((i) => [i.id, i.apelido] as [string, string])]} />
              <Campo rotulo="Apelido (imóvel novo)" nome="imovel_apelido" placeholder="Ex.: Loja da avenida" />
              <Campo rotulo="Endereço (imóvel novo)" nome="imovel_endereco" defaultValue={s('imovel_endereco')} />
              <Campo rotulo="Matrícula" nome="imovel_matricula" defaultValue={s('imovel_matricula')} />
            </Grade>

            <p className="text-sm font-medium">Locadores e participação</p>
            {(locs.length ? locs : [{ nome: '', documento: null, percentual: null }]).concat([{ nome: '', documento: null, percentual: null }]).map((l, i) => {
              const dl = documentoValido(l.documento);
              const ex = dl ? donos?.find((p) => p.cpf === dl.doc) : undefined;
              return (
                <div key={i} className="grid grid-cols-1 gap-2 rounded-lg border border-slate-100 p-2 sm:grid-cols-4">
                  <Selecao rotulo="Cadastro" nome="loc_id" defaultValue={ex?.id ?? ''} opcoes={[['', 'Novo / não usar'], ...(donos ?? []).map((p) => [p.id, p.nome] as [string, string])]} />
                  <Campo rotulo="Nome (novo)" nome="loc_nome" defaultValue={ex ? '' : l.nome} />
                  <Campo rotulo="CPF (novo)" nome="loc_doc" defaultValue={ex ? '' : (dl?.doc ?? l.documento ?? '')} />
                  <Campo rotulo="%" nome="loc_perc" inputMode="decimal" defaultValue={percentual(l.percentual)?.toString() ?? ''} ajuda={l.nome && l.percentual == null ? 'O contrato não informa' : undefined} />
                </div>
              );
            })}

            <p className="text-sm font-medium">Inquilino</p>
            <Grade>
              <Selecao rotulo="Inquilino" nome="inquilino_id" defaultValue={inqExistente?.id ?? ''} opcoes={[['', 'Novo (preencha abaixo)'], ...(inquilinos ?? []).map((i) => [i.id, i.nome] as [string, string])]} />
              <Campo rotulo="Nome (novo)" nome="inq_nome" defaultValue={inqExistente ? '' : (locat?.nome ?? '')} />
              <Campo rotulo="CPF/CNPJ (novo)" nome="inq_doc" defaultValue={inqExistente ? '' : (docInq?.doc ?? locat?.documento ?? '')} />
            </Grade>

            <p className="text-sm font-medium">Vigência e valor</p>
            <Grade>
              <Campo rotulo="Início" nome="inicio" type="date" defaultValue={dataISO(s('inicio')) ?? ''} required />
              <Campo rotulo="Fim" nome="fim" type="date" defaultValue={dataISO(s('fim')) ?? ''} required />
              <Campo rotulo="Aluguel (R$)" nome="valor_aluguel" defaultValue={reaisCampo(centavosDe(s('valor_aluguel')))} required />
              <Selecao rotulo="Finalidade" nome="finalidade" defaultValue={escolha(s('finalidade'), ['comercial', 'residencial'] as const) ?? 'comercial'} opcoes={[['comercial', 'Comercial'], ['residencial', 'Residencial']]} />
              <Campo rotulo="Dia de vencimento" nome="dia_vencimento" type="number" min={1} max={31} defaultValue={s('dia_vencimento')} required />
              <Selecao rotulo="Vencimento em dia sem expediente" nome="dia_util" defaultValue={escolha(s('dia_util'), ['prorroga', 'antecipa', 'nenhuma'] as const) ?? 'prorroga'} opcoes={[['prorroga', 'Prorroga'], ['antecipa', 'Antecipa'], ['nenhuma', 'Sem ajuste']]} />
              <Selecao rotulo="Forma de recebimento" nome="forma_recebimento" defaultValue={escolha(s('forma_pagamento'), ['pix', 'boleto', 'deposito'] as const) ?? 'pix'} opcoes={[['pix', 'PIX'], ['boleto', 'Boleto'], ['deposito', 'Depósito']]} />
              <Selecao rotulo="Banco" nome="banco_recebimento" defaultValue={/caixa/i.test(s('banco')) ? 'caixa' : 'bradesco'} opcoes={[['bradesco', 'Bradesco'], ['caixa', 'Caixa']]} />
              <Campo rotulo="Conta" nome="conta" defaultValue={s('conta')} />
              <Campo rotulo="Chave PIX" nome="chave_pix" defaultValue={s('chave_pix')} />
              <Selecao rotulo="Índice de reajuste" nome="indice_reajuste" defaultValue={escolha(s('indice_reajuste'), ['IGPM', 'IPCA', 'INPC', 'nenhum'] as const) ?? 'nenhum'} opcoes={INDICES} />
              <Campo rotulo="Mês do reajuste" nome="mes_reajuste" type="number" min={1} max={12} defaultValue={s('mes_reajuste')} />
            </Grade>

            <p className="text-sm font-medium">Encargos do aluguel</p>
            <Grade>
              <Campo rotulo="Multa (%)" nome="multa" defaultValue={percentual(v('multa_percentual'))?.toString() ?? ''} required />
              <Campo rotulo="Juros ao mês (%)" nome="juros" defaultValue={percentual(v('juros_mensal_percentual'))?.toString() ?? ''} required />
              <Selecao rotulo="Juros" nome="juros_pro_rata" defaultValue={/n[aã]o/i.test(s('juros_pro_rata')) ? 'nao' : 'sim'} opcoes={[['sim', 'Pro rata por dia'], ['nao', 'Mês iniciado conta inteiro']]} />
              <Selecao rotulo="Correção" nome="indice_correcao" defaultValue={escolha(s('indice_correcao'), ['IGPM', 'IPCA', 'INPC', 'nenhum'] as const) ?? 'nenhum'} opcoes={INDICES} />
              <Campo rotulo="Tolerância (dias)" nome="tolerancia_dias" type="number" min={0} defaultValue={s('tolerancia_dias')} />
            </Grade>

            <p className="text-sm font-medium">Taxas cobradas com o aluguel (cada uma com encargos e recibo próprios)</p>
            <Grade>
              <Campo rotulo="Condomínio (R$/mês)" nome="condominio_valor" defaultValue={reaisCampo(centavosDe(s('condominio_valor')))} />
              <Campo rotulo="Multa do condomínio (%)" nome="condominio_multa" defaultValue={percentual(v('encargos_condominio_multa'))?.toString() ?? ''} />
              <Campo rotulo="Juros do condomínio (% a.m.)" nome="condominio_juros" defaultValue={percentual(v('encargos_condominio_juros'))?.toString() ?? ''} />
              <Campo rotulo="IPTU (R$/mês)" nome="iptu_valor" defaultValue={reaisCampo(centavosDe(s('iptu_valor')))} />
              <Campo rotulo="Multa do IPTU (%)" nome="iptu_multa" />
              <Campo rotulo="Juros do IPTU (% a.m.)" nome="iptu_juros" />
            </Grade>

            <p className="text-sm font-medium">Garantia</p>
            <Grade>
              <Selecao rotulo="Modalidade" nome="garantia_tipo" defaultValue={escolha(s('garantia_tipo'), ['caucao', 'fianca', 'seguro_fianca', 'cessao_fiduciaria_quotas', 'nenhuma'] as const) ?? 'nenhuma'}
                opcoes={[['nenhuma', 'Nenhuma'], ['caucao', 'Caução'], ['fianca', 'Fiança'], ['seguro_fianca', 'Seguro-fiança'], ['cessao_fiduciaria_quotas', 'Cessão fiduciária de quotas']]} />
              <Selecao rotulo="Caução em" nome="modalidade_caucao" opcoes={[['dinheiro', 'Dinheiro'], ['bens_moveis', 'Bens móveis'], ['bens_imoveis', 'Bens imóveis']]} />
              <Campo rotulo="Valor (R$)" nome="garantia_valor" defaultValue={reaisCampo(centavosDe(s('garantia_valor')))} />
              <Campo rotulo="Apólice / conta / detalhe" nome="garantia_detalhe" defaultValue={s('garantia_detalhe')} />
              {fiadores.concat([{ nome: '', documento: null }]).map((fi, i) => (
                <div key={i} className="contents">
                  <Campo rotulo={`Fiador ${i + 1}: nome`} nome="fia_nome" defaultValue={fi.nome} />
                  <Campo rotulo={`Fiador ${i + 1}: CPF`} nome="fia_doc" defaultValue={documentoValido(fi.documento)?.doc ?? fi.documento ?? ''} />
                </div>
              ))}
            </Grade>

            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="conferido" className="mt-1" /> Conferi todos os dados com o contrato assinado.</label>
            <Botao>Criar contrato em rascunho</Botao>
          </form>
        </Cartao>
      )}

      {d.status === 'extraido' && (
        <Cartao titulo="Só vincular a um cadastro existente">
          <form action={vincular} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <H />
            <Selecao rotulo="Cadastro" nome="vinculo" opcoes={opVinculo.length ? opVinculo : [['', 'Nenhum cadastro ainda']]} />
            <Botao variante="secundario">Vincular</Botao>
          </form>
        </Cartao>
      )}

      <p className="text-sm"><Link href="/documentos" className="underline">Voltar aos documentos</Link></p>
    </>
  );
}

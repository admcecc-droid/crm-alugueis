// Aplica os dados revisados de um documento: cria cadastros e o contrato em rascunho.
// Tudo o que é gravado vem do formulário que o administrador conferiu, não direto da leitura.
import type { SupabaseClient } from '@supabase/supabase-js';
import { centavos, ErroForm, numero, obrig, txt } from './acoes';
import { documentoValido } from '@/src/extracao/normalizar';

function doc(f: FormData, k: string, nome: string) {
  const d = documentoValido(obrig(f, k, nome));
  if (!d) throw new ErroForm(`${nome} inválido: confira os dígitos.`);
  return d;
}

export async function criarPessoa(sb: SupabaseClient, f: FormData, destino: 'inquilino' | 'proprietario' | 'avalista') {
  const nome = obrig(f, 'nome', 'nome');
  const d = doc(f, 'documento', 'CPF ou CNPJ');
  const email = txt(f, 'email');
  const telefone = txt(f, 'telefone');
  if (destino === 'inquilino') {
    const zap = telefone ? telefone.replace(/\D/g, '') : '';
    const { data, error } = await sb.from('inquilinos').insert({
      tipo_pessoa: d.tipo, nome, documento: d.doc, email, endereco: txt(f, 'endereco'),
      telefone_whatsapp: zap.length >= 10 ? (zap.startsWith('55') ? `+${zap}` : `+55${zap}`) : null,
    }).select('id').single();
    if (error) throw error;
    return { campo: 'inquilino_id', id: data.id as string };
  }
  if (d.tipo !== 'PF') throw new ErroForm('Proprietário e fiador precisam de CPF.');
  if (destino === 'proprietario') {
    const { data, error } = await sb.from('proprietarios').insert({ nome, cpf: d.doc, email, telefone }).select('id').single();
    if (error) throw error;
    return { campo: 'proprietario_id', id: data.id as string };
  }
  const renda = txt(f, 'renda') ? centavos(f, 'renda', 'renda') : null;
  const { data, error } = await sb.from('avalistas').insert({ nome, cpf: d.doc, email, telefone, renda_declarada_centavos: renda }).select('id').single();
  if (error) throw error;
  return { campo: 'avalista_id', id: data.id as string };
}

/** Cria (se preciso) imóvel, inquilino e proprietários, e o contrato em rascunho com regras, encargos, taxas e garantia. */
export async function criarContrato(sb: SupabaseClient, f: FormData, arquivoContrato: string | null) {
  if (f.get('conferido') !== 'on') throw new ErroForm('Marque que conferiu os dados com o contrato assinado.');
  const inicio = obrig(f, 'inicio', 'início');
  // Valida tudo antes de gravar qualquer coisa, para não deixar cadastro pela metade
  obrig(f, 'fim', 'fim'); centavos(f, 'valor_aluguel', 'valor do aluguel'); obrig(f, 'finalidade', 'finalidade');
  numero(f, 'dia_vencimento', 'dia de vencimento'); obrig(f, 'forma_recebimento', 'forma de recebimento');
  numero(f, 'multa', 'multa do aluguel'); numero(f, 'juros', 'juros do aluguel'); obrig(f, 'indice_correcao', 'índice de correção');
  if (!txt(f, 'imovel_id')) { obrig(f, 'imovel_apelido', 'apelido do imóvel'); obrig(f, 'imovel_endereco', 'endereço do imóvel'); }
  if (!txt(f, 'inquilino_id')) { obrig(f, 'inq_nome', 'nome do inquilino'); doc(f, 'inq_doc', 'CPF/CNPJ do inquilino'); }
  for (const [tipo, k, desc] of [['condominio', 'condominio_valor', 'Condomínio'], ['iptu', 'iptu_valor', 'IPTU']] as const) {
    if (txt(f, k)) { centavos(f, k, desc); numero(f, `${tipo}_multa`, `multa do ${desc}`); numero(f, `${tipo}_juros`, `juros do ${desc}`); }
  }

  // Locadores: existentes ou novos a partir do contrato
  const nomes = f.getAll('loc_nome').map(String);
  const docs = f.getAll('loc_doc').map(String);
  const ids = f.getAll('loc_id').map(String);
  const percs = f.getAll('loc_perc').map((v) => Number(String(v).replace(',', '.')));
  const locadores: { id: string; percentual: number }[] = [];
  for (let i = 0; i < nomes.length; i++) {
    if (!nomes[i] && !ids[i]) continue;
    if (!(percs[i] > 0)) throw new ErroForm(`Informe o percentual do locador ${nomes[i] || i + 1}.`);
    let id = ids[i];
    if (!id) {
      const d = documentoValido(docs[i]);
      if (!d || d.tipo !== 'PF') throw new ErroForm(`CPF inválido para o locador ${nomes[i]}.`);
      const { data: ex } = await sb.from('proprietarios').select('id').eq('cpf', d.doc).maybeSingle();
      if (ex) id = ex.id;
      else {
        const { data, error } = await sb.from('proprietarios').insert({ nome: nomes[i], cpf: d.doc }).select('id').single();
        if (error) throw error;
        id = data.id;
      }
    }
    locadores.push({ id, percentual: percs[i] });
  }
  const soma = locadores.reduce((s, l) => s + l.percentual, 0);
  if (!locadores.length || Math.abs(soma - 100) > 0.0001) throw new ErroForm(`Os percentuais dos locadores somam ${soma}% e precisam somar 100%.`);

  // Imóvel
  let imovelId = txt(f, 'imovel_id');
  if (!imovelId) {
    const { data, error } = await sb.from('imoveis').insert({
      apelido: obrig(f, 'imovel_apelido', 'apelido do imóvel'), endereco: obrig(f, 'imovel_endereco', 'endereço do imóvel'),
      tipo: obrig(f, 'finalidade', 'finalidade'), matricula: txt(f, 'imovel_matricula'),
    }).select('id').single();
    if (error) throw error;
    imovelId = data.id as string;
    const { error: e2 } = await sb.from('imovel_proprietarios').insert(locadores.map((l) => ({ imovel_id: imovelId, proprietario_id: l.id, percentual: l.percentual })));
    if (e2) throw e2;
  }

  // Inquilino
  let inquilinoId = txt(f, 'inquilino_id');
  if (!inquilinoId) {
    const d = doc(f, 'inq_doc', 'CPF/CNPJ do inquilino');
    const { data: ex } = await sb.from('inquilinos').select('id').eq('documento', d.doc).maybeSingle();
    if (ex) inquilinoId = ex.id;
    else {
      const { data, error } = await sb.from('inquilinos').insert({ tipo_pessoa: d.tipo, nome: obrig(f, 'inq_nome', 'nome do inquilino'), documento: d.doc }).select('id').single();
      if (error) throw error;
      inquilinoId = data.id as string;
    }
  }

  const { data: c, error } = await sb.from('contratos').insert({
    imovel_id: imovelId, inquilino_id: inquilinoId, inicio, fim: obrig(f, 'fim', 'fim'),
    valor_aluguel_centavos: centavos(f, 'valor_aluguel', 'valor do aluguel'), finalidade: obrig(f, 'finalidade', 'finalidade'),
    arquivo_contrato_path: arquivoContrato,
  }).select('id').single();
  if (error) throw error;
  const contratoId = c.id as string;
  const agora = new Date().toISOString();
  const falhou = (r: { error: unknown }) => { if (r.error) throw r.error; };

  falhou(await sb.from('contrato_locadores').insert(locadores.map((l) => ({ contrato_id: contratoId, proprietario_id: l.id, percentual: l.percentual }))));
  falhou(await sb.from('contrato_regras').insert({
    contrato_id: contratoId, vigente_desde: inicio, dia_vencimento: numero(f, 'dia_vencimento', 'dia de vencimento'),
    forma_recebimento: obrig(f, 'forma_recebimento', 'forma de recebimento'), banco_recebimento: obrig(f, 'banco_recebimento', 'banco'),
    conta_recebimento: txt(f, 'conta'), chave_pix: txt(f, 'chave_pix'), regra_dia_util: obrig(f, 'dia_util', 'regra de dia útil'),
    indice_reajuste: obrig(f, 'indice_reajuste', 'índice de reajuste'), mes_reajuste: txt(f, 'mes_reajuste') ? numero(f, 'mes_reajuste', 'mês de reajuste') : null,
    clausulas_origem: 'Extraído do contrato anexado e conferido pelo administrador', aprovado_em: agora,
  }));
  falhou(await sb.from('contrato_encargos').insert({
    contrato_id: contratoId, tipo_cobranca: 'aluguel', vigente_desde: inicio, tolerancia_dias: txt(f, 'tolerancia_dias') ? numero(f, 'tolerancia_dias', 'tolerância') : 0,
    multa_percentual: numero(f, 'multa', 'multa do aluguel'), juros_mensal_percentual: numero(f, 'juros', 'juros do aluguel'),
    juros_pro_rata: f.get('juros_pro_rata') !== 'nao', indice_correcao: obrig(f, 'indice_correcao', 'índice de correção'), aprovado_em: agora,
  }));

  for (const [tipo, k, desc] of [['condominio', 'condominio_valor', 'Condomínio'], ['iptu', 'iptu_valor', 'IPTU']] as const) {
    if (!txt(f, k)) continue;
    falhou(await sb.from('contrato_taxas').insert({ contrato_id: contratoId, tipo, descricao: desc, valor_centavos: centavos(f, k, desc), vigente_desde: inicio }));
    // Regra de encargos própria da taxa (cada cobrança tem a sua); vem conferida no formulário
    falhou(await sb.from('contrato_encargos').insert({
      contrato_id: contratoId, tipo_cobranca: tipo, vigente_desde: inicio,
      multa_percentual: numero(f, `${tipo}_multa`, `multa do ${desc}`), juros_mensal_percentual: numero(f, `${tipo}_juros`, `juros do ${desc}`),
      juros_pro_rata: true, indice_correcao: 'nenhum', aprovado_em: agora,
    }));
  }

  const gTipo = txt(f, 'garantia_tipo');
  if (gTipo && gTipo !== 'nenhuma') {
    const { data: g, error: eg } = await sb.from('garantias').insert({
      contrato_id: contratoId, tipo: gTipo, modalidade_caucao: gTipo === 'caucao' ? obrig(f, 'modalidade_caucao', 'modalidade da caução') : null,
      valor_centavos: txt(f, 'garantia_valor') ? centavos(f, 'garantia_valor', 'valor da garantia') : null, apolice_ou_conta: txt(f, 'garantia_detalhe'),
    }).select('id').single();
    if (eg) throw eg;
    if (gTipo === 'fianca') {
      const fn = f.getAll('fia_nome').map(String);
      const fd = f.getAll('fia_doc').map(String);
      for (let i = 0; i < fn.length; i++) {
        if (!fn[i]) continue;
        const d = documentoValido(fd[i]);
        if (!d || d.tipo !== 'PF') throw new ErroForm(`CPF inválido para o fiador ${fn[i]}.`);
        const { data: a, error: ea } = await sb.from('avalistas').upsert({ nome: fn[i], cpf: d.doc }, { onConflict: 'cpf' }).select('id').single();
        if (ea) throw ea;
        falhou(await sb.from('garantia_avalistas').insert({ garantia_id: g.id, avalista_id: a.id }));
      }
    }
  }
  return contratoId;
}

// Geração das parcelas de uma competência: uma para o aluguel e uma para cada tipo de taxa,
// sempre separadas, porque cada tipo tem encargos e recibo próprios.
import type { SupabaseClient } from '@supabase/supabase-js';
import { dataNoMes } from '@/src/dominio/datas';
import { ErroForm } from './acoes';

const TIPO_TAXA: Record<string, 'condominio' | 'iptu' | 'taxa'> = { condominio: 'condominio', iptu: 'iptu', outra: 'taxa' };
const NOME: Record<string, string> = { aluguel: 'Aluguel', condominio: 'Condomínio', iptu: 'IPTU', taxa: 'Taxa' };

export async function gerarParcelasDoMes(sb: SupabaseClient, contratoId: string, competencia: string) {
  if (!/^\d{4}-\d{2}$/.test(competencia)) throw new ErroForm('Competência inválida.');
  const [ano, mes] = competencia.split('-').map(Number);
  const inicioMes = `${competencia}-01`;
  const fimMes = dataNoMes(ano, mes, 31);

  const { data: c, error } = await sb.from('contratos').select('id, status, inicio, fim, valor_aluguel_centavos').eq('id', contratoId).single();
  if (error) throw error;
  if (c.status !== 'ativo') throw new ErroForm('Só contrato ativo gera parcelas.');
  if (fimMes < c.inicio || inicioMes > c.fim) throw new ErroForm('Competência fora da vigência do contrato.');

  const { data: regras } = await sb.from('contrato_regras').select('dia_vencimento, vigente_desde')
    .eq('contrato_id', contratoId).not('aprovado_em', 'is', null).lte('vigente_desde', fimMes)
    .order('vigente_desde', { ascending: false }).limit(1);
  if (!regras?.length) throw new ErroForm('Sem ficha de regras aprovada para esta competência.');
  const vencimento = dataNoMes(ano, mes, regras[0].dia_vencimento);
  const rotulo = `${String(mes).padStart(2, '0')}/${ano}`;

  const { data: taxas } = await sb.from('contrato_taxas').select('tipo, descricao, valor_centavos, vigente_desde, vigente_ate')
    .eq('contrato_id', contratoId).lte('vigente_desde', fimMes);
  const vigentes = (taxas ?? []).filter((t) => !t.vigente_ate || t.vigente_ate >= inicioMes);

  const grupos = new Map<string, { descricao: string; valor: number }[]>();
  grupos.set('aluguel', [{ descricao: `Aluguel ${rotulo}`, valor: Number(c.valor_aluguel_centavos) }]);
  for (const t of vigentes) {
    const tipo = TIPO_TAXA[t.tipo];
    if (!grupos.has(tipo)) grupos.set(tipo, []);
    grupos.get(tipo)!.push({ descricao: `${t.descricao} ${rotulo}`, valor: Number(t.valor_centavos) });
  }

  // Se a geração for repetida, só cria o que ainda falta
  const { data: existentes } = await sb.from('parcelas').select('tipo_cobranca')
    .eq('contrato_id', contratoId).eq('competencia', inicioMes);
  const jaTem = new Set((existentes ?? []).map((e) => e.tipo_cobranca));

  const criadas: string[] = [];
  for (const [tipo, itens] of grupos) {
    if (jaTem.has(tipo)) continue;
    const total = itens.reduce((s, i) => s + i.valor, 0);
    const { data: p, error: e1 } = await sb.from('parcelas').insert({
      contrato_id: contratoId, tipo_cobranca: tipo, descricao: `${NOME[tipo]} ${rotulo}`,
      competencia: inicioMes, vencimento, total_devido_centavos: total, status: 'a_vencer',
    }).select('id').single();
    if (e1) throw e1;
    const { error: e2 } = await sb.from('parcela_itens').insert(itens.map((i) => ({ parcela_id: p.id, tipo, descricao: i.descricao, valor_centavos: i.valor })));
    if (e2) throw e2;
    criadas.push(`${NOME[tipo]} ${rotulo}`);
  }
  return criadas;
}

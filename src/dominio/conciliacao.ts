// Conciliação: o comprovante enviado pelo WhatsApp precisa corresponder a um crédito real do extrato.
// Só depois disso a parcela pode ser quitada (a trava final está no banco de dados).

import { CalendarioBancario } from './calendario';
import { Data, somarDias } from './datas';
import { Lancamento } from './extrato';
import { TipoCobranca } from './encargos';

export interface DadosComprovante {
  valorCentavos: number;
  dataPagamento: Data;
  pagador?: string;
  autenticacao?: string;
}

export interface LancamentoDisponivel extends Lancamento {
  id: string;
}

export type ResultadoConciliacao =
  | { situacao: 'conciliado'; lancamento: LancamentoDisponivel; criterio: string }
  | { situacao: 'ambiguo'; candidatos: LancamentoDisponivel[] }
  | { situacao: 'nao_encontrado' };

/** Dias úteis aceitos entre a data do comprovante e a do crédito (compensação de boleto e depósito). */
export const JANELA_DIAS_UTEIS = 2;

function normalizar(t: string): string {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
}

function palavrasDoNome(nome: string): string[] {
  const ignorar = new Set(['DA', 'DE', 'DO', 'DAS', 'DOS', 'E', 'LTDA', 'ME', 'EPP', 'SA', 'S/A']);
  return normalizar(nome).split(/[^A-Z0-9]+/).filter((p) => p.length >= 3 && !ignorar.has(p));
}

export function conciliar(
  c: DadosComprovante,
  disponiveis: LancamentoDisponivel[],
  cal = new CalendarioBancario(),
): ResultadoConciliacao {
  // Até N dias úteis depois da data do comprovante
  let limite = c.dataPagamento;
  for (let i = 0; i < JANELA_DIAS_UTEIS; i++) limite = cal.proximoDiaUtil(somarDias(limite, 1));
  const candidatos = disponiveis.filter(
    (l) => l.valorCentavos === c.valorCentavos && l.data >= c.dataPagamento && l.data <= limite,
  );
  if (candidatos.length === 0) return { situacao: 'nao_encontrado' };

  if (c.autenticacao) {
    const aut = normalizar(c.autenticacao).replace(/[^A-Z0-9]/g, '');
    const porAut = candidatos.filter((l) =>
      normalizar(`${l.identificador} ${l.historico}`).replace(/[^A-Z0-9]/g, '').includes(aut),
    );
    if (porAut.length === 1) return { situacao: 'conciliado', lancamento: porAut[0], criterio: 'valor, data e autenticação' };
  }
  if (c.pagador) {
    const palavras = palavrasDoNome(c.pagador);
    const porNome = candidatos.filter((l) => {
      const h = normalizar(l.historico);
      return palavras.length > 0 && palavras.some((p) => h.includes(p));
    });
    if (porNome.length === 1) return { situacao: 'conciliado', lancamento: porNome[0], criterio: 'valor, data e nome do pagador' };
  }
  if (candidatos.length === 1) return { situacao: 'conciliado', lancamento: candidatos[0], criterio: 'valor e data' };
  return { situacao: 'ambiguo', candidatos };
}

export interface ParcelaEmAberto {
  id: string;
  tipoCobranca: TipoCobranca;
  devidoCentavos: number;          // principal + encargos calculados até o último pagamento
  encargosPendentes: boolean;
  mesesIndiceFaltando?: string[];
}

export interface PagamentoConciliado {
  comprovanteId: string;
  valorCentavos: number;
  data: Data;                      // data do crédito no extrato
}

export interface Alocacao {
  comprovanteId: string;
  parcelaId: string;
  valorCentavos: number;
}

export type DecisaoBaixa =
  | { acao: 'quitar'; alocacoes: Alocacao[]; dataUltimoPagamento: Data }
  | { acao: 'aguardar_indice'; meses: string[] }
  | { acao: 'divergente'; motivo: 'pago_a_menor' | 'pago_a_maior'; diferencaCentavos: number }
  | { acao: 'aguardar_extrato' };

// Ordem em que um pagamento único cobre as parcelas do mês: primeiro o aluguel, depois as taxas.
const ORDEM: TipoCobranca[] = ['aluguel', 'condominio', 'iptu', 'taxa', 'despesa_reembolsavel'];

/**
 * Decide a baixa das parcelas em aberto de um contrato com os pagamentos já conciliados.
 * Cada parcela tem encargos próprios, calculados até a data do último pagamento.
 * Só quita sozinho quando a soma conferida é exatamente a soma devida; qualquer diferença vai ao administrador.
 */
export function decidirBaixa(parcelas: ParcelaEmAberto[], pagamentos: PagamentoConciliado[]): DecisaoBaixa {
  if (!pagamentos.length) return { acao: 'aguardar_extrato' };
  const faltando = parcelas.filter((p) => p.encargosPendentes).flatMap((p) => p.mesesIndiceFaltando ?? []);
  if (parcelas.some((p) => p.encargosPendentes)) return { acao: 'aguardar_indice', meses: [...new Set(faltando)] };
  const conferido = pagamentos.reduce((s, p) => s + p.valorCentavos, 0);
  const devido = parcelas.reduce((s, p) => s + p.devidoCentavos, 0);
  const dif = conferido - devido;
  if (dif !== 0) return { acao: 'divergente', motivo: dif < 0 ? 'pago_a_menor' : 'pago_a_maior', diferencaCentavos: Math.abs(dif) };

  // Distribui os pagamentos, do mais antigo ao mais novo, pelas parcelas na ordem aluguel → taxas
  const fila = [...parcelas]
    .sort((a, b) => ORDEM.indexOf(a.tipoCobranca) - ORDEM.indexOf(b.tipoCobranca))
    .map((p) => ({ id: p.id, falta: p.devidoCentavos }));
  const alocacoes: Alocacao[] = [];
  for (const pg of [...pagamentos].sort((a, b) => a.data.localeCompare(b.data))) {
    let resto = pg.valorCentavos;
    for (const p of fila) {
      if (!resto) break;
      const v = Math.min(resto, p.falta);
      if (v > 0) {
        alocacoes.push({ comprovanteId: pg.comprovanteId, parcelaId: p.id, valorCentavos: v });
        p.falta -= v;
        resto -= v;
      }
    }
  }
  const dataUltimo = [...pagamentos].map((p) => p.data).sort().at(-1)!;
  return { acao: 'quitar', alocacoes, dataUltimoPagamento: dataUltimo };
}

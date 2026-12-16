// Motor de encargos por atraso. Segue as regras de cada contrato, separadas por tipo de cobrança:
// aluguel, condomínio, IPTU, outras taxas e despesas reembolsáveis são calculados cada um com as suas regras,
// em parcelas e recibos próprios. Nunca há mistura de tipos num mesmo cálculo.
// O atraso é sempre contado até a data do ÚLTIMO pagamento que compõe a quitação.
// Nunca estima índice: se faltar a variação oficial de algum mês, o cálculo fica pendente.

import { CalendarioBancario } from './calendario';
import { Data, diferencaDias, diasNoMes, mesDe, mesesCompletos, somarDias, somarMeses, somarMesesData } from './datas';
import { arredondar } from './dinheiro';

export type Indice = 'IPCA' | 'IGPM' | 'INPC' | 'nenhum';

export type TipoCobranca = 'aluguel' | 'condominio' | 'iptu' | 'taxa' | 'despesa_reembolsavel';

export interface RegrasEncargos {
  regraDiaUtil: 'prorroga' | 'antecipa' | 'nenhuma';
  toleranciaDias: number;
  multaPercentual: number;          // ex.: 10 = 10%, sobre o valor desta cobrança
  jurosMensalPercentual: number;    // ex.: 1 = 1% ao mês
  jurosProRata: boolean;            // true: dias/30; false: cada mês iniciado conta inteiro
  baseJuros: 'original' | 'corrigido';
  indiceCorrecao: Indice;
  correcaoProRata: boolean;         // corrige também a fração do mês incompleto
}

export interface ItemCobranca {
  tipo: TipoCobranca | 'saldo_anterior';
  descricao: string;
  valorCentavos: number;
}

/** Data de referência do atraso: a do último pagamento. */
export function dataUltimoPagamento(datas: Data[]): Data {
  if (!datas.length) throw new Error('Nenhuma data de pagamento informada');
  return [...datas].sort().at(-1)!;
}

/** Variação mensal oficial em %, por mês 'AAAA-MM'. Ex.: { '2027-01': 0.42 } */
export type TabelaIndice = Record<string, number>;

export interface EntradaEncargos {
  tipoCobranca: TipoCobranca;
  itens: ItemCobranca[];     // só itens deste tipo (e saldo anterior do mesmo tipo)
  vencimento: Data;          // vencimento contratual (antes do ajuste de dia útil)
  datasPagamento: Data[];    // datas dos créditos no extrato; vale a última
  regras: RegrasEncargos;
  indice?: TabelaIndice;     // obrigatório se indiceCorrecao != 'nenhum'
  calendario?: CalendarioBancario;
}

export interface ResultadoEncargos {
  tipoCobranca: TipoCobranca;
  dataReferencia: Data;           // último pagamento
  vencimentoEfetivo: Data;
  diasAtraso: number;
  emAtraso: boolean;
  principalCentavos: number;
  multaCentavos: number;
  correcaoCentavos: number;
  jurosCentavos: number;
  encargosCentavos: number;
  totalCentavos: number;
  pendente: boolean;              // true quando falta índice oficial
  mesesIndiceFaltando: string[];
  memoria: string[];              // passo a passo do cálculo, para o recibo e a auditoria
}

export function calcularEncargos(e: EntradaEncargos): ResultadoEncargos {
  const r = e.regras;
  const cal = e.calendario ?? new CalendarioBancario();
  const memoria: string[] = [];

  for (const i of e.itens) {
    if (!Number.isInteger(i.valorCentavos) || i.valorCentavos < 0) {
      throw new Error(`Valor inválido no item "${i.descricao}"`);
    }
    if (i.tipo !== e.tipoCobranca && i.tipo !== 'saldo_anterior') {
      throw new Error(`Item "${i.descricao}" (${i.tipo}) não pode ser calculado junto com ${e.tipoCobranca}`);
    }
  }
  const principal = e.itens.reduce((s, i) => s + i.valorCentavos, 0);
  const dataPagamento = dataUltimoPagamento(e.datasPagamento);
  if (e.datasPagamento.length > 1) memoria.push(`Pagamento em ${e.datasPagamento.length} partes; atraso contado até o último pagamento, ${dataPagamento}.`);

  const vencEf = cal.ajustarVencimento(e.vencimento, r.regraDiaUtil);
  if (vencEf !== e.vencimento) memoria.push(`Vencimento ${e.vencimento} ajustado para ${vencEf} (dia útil: ${r.regraDiaUtil}).`);
  const limite = somarDias(vencEf, r.toleranciaDias);
  const emAtraso = dataPagamento > limite;
  const diasAtraso = emAtraso ? diferencaDias(vencEf, dataPagamento) : 0;

  const base: ResultadoEncargos = {
    tipoCobranca: e.tipoCobranca,
    dataReferencia: dataPagamento,
    vencimentoEfetivo: vencEf,
    diasAtraso,
    emAtraso,
    principalCentavos: principal,
    multaCentavos: 0,
    correcaoCentavos: 0,
    jurosCentavos: 0,
    encargosCentavos: 0,
    totalCentavos: principal,
    pendente: false,
    mesesIndiceFaltando: [],
    memoria,
  };
  if (!emAtraso) {
    memoria.push(`Pago em ${dataPagamento}, dentro do prazo (limite ${limite}). Sem encargos.`);
    return base;
  }
  memoria.push(`Pago em ${dataPagamento}: ${diasAtraso} dia(s) após o vencimento efetivo ${vencEf}.`);

  // Multa
  const multa = arredondar((principal * r.multaPercentual) / 100);
  memoria.push(`Multa: ${r.multaPercentual}% sobre ${principal} centavos = ${multa}.`);

  // Correção monetária
  let correcao = 0;
  const faltando: string[] = [];
  if (r.indiceCorrecao !== 'nenhum') {
    const tabela = e.indice ?? {};
    const n = mesesCompletos(vencEf, dataPagamento);
    const mesInicial = mesDe(vencEf);
    let fator = 1;
    for (let k = 0; k < n; k++) {
      const m = somarMeses(mesInicial, k);
      if (tabela[m] === undefined) faltando.push(m);
      else fator *= 1 + tabela[m] / 100;
    }
    if (r.correcaoProRata) {
      const inicioFracao = somarMesesData(vencEf, n);
      const diasFracao = diferencaDias(inicioFracao, dataPagamento);
      if (diasFracao > 0) {
        const m = somarMeses(mesInicial, n);
        const [a, mm] = m.split('-').map(Number);
        if (tabela[m] === undefined) faltando.push(m);
        else fator *= 1 + (tabela[m] / 100) * (diasFracao / diasNoMes(a, mm));
      }
    }
    if (faltando.length === 0) {
      // Correção negativa (deflação) não reduz o débito.
      correcao = Math.max(0, arredondar(principal * (fator - 1)));
      memoria.push(`Correção ${r.indiceCorrecao}: fator ${fator.toFixed(8)} sobre ${principal} centavos = ${correcao}.`);
    } else {
      memoria.push(`Correção ${r.indiceCorrecao} pendente: índice oficial ainda não disponível para ${faltando.join(', ')}.`);
    }
  }

  // Juros de mora
  const baseJuros = r.baseJuros === 'corrigido' ? principal + correcao : principal;
  const periodos = r.jurosProRata ? diasAtraso / 30 : Math.ceil(diasAtraso / 30);
  const juros = arredondar((baseJuros * r.jurosMensalPercentual * periodos) / 100);
  memoria.push(
    `Juros: ${r.jurosMensalPercentual}% ao mês × ${r.jurosProRata ? `${diasAtraso}/30` : `${periodos} mês(es)`} sobre ${baseJuros} centavos = ${juros}.`,
  );

  const pendente = faltando.length > 0;
  const encargos = multa + correcao + juros;
  return {
    ...base,
    multaCentavos: multa,
    correcaoCentavos: correcao,
    jurosCentavos: juros,
    encargosCentavos: encargos,
    totalCentavos: principal + encargos,
    pendente,
    mesesIndiceFaltando: faltando,
  };
}

// Rateio entre locadores e prestação de contas mensal.

export interface Cota {
  proprietarioId: string;
  percentual: number; // os percentuais de um contrato ou imóvel somam 100
}

/** Divide um valor em centavos pelos percentuais, sem perder nem criar centavos (maiores restos). */
export function ratear(totalCentavos: number, cotas: Cota[]): Map<string, number> {
  if (!Number.isInteger(totalCentavos)) throw new Error('Total precisa ser inteiro em centavos');
  const soma = cotas.reduce((s, c) => s + c.percentual, 0);
  if (Math.abs(soma - 100) > 1e-6) throw new Error(`Percentuais somam ${soma}, e precisam somar 100`);
  const sinal = totalCentavos < 0 ? -1 : 1;
  const abs = Math.abs(totalCentavos);
  const partes = cotas.map((c, i) => {
    const exato = (abs * c.percentual) / 100;
    const base = Math.floor(exato + 1e-9);
    return { id: c.proprietarioId, base, resto: exato - base, i };
  });
  let sobra = abs - partes.reduce((s, p) => s + p.base, 0);
  [...partes].sort((a, b) => b.resto - a.resto || a.i - b.i).forEach((p) => {
    if (sobra > 0) {
      p.base += 1;
      sobra -= 1;
    }
  });
  return new Map(partes.map((p) => [p.id, sinal * p.base]));
}

export interface ReceitaRecebida {
  descricao: string;            // ex.: "Imóvel X — aluguel 01/2027 (recibo nº 12)"
  valorCentavos: number;        // valor efetivamente recebido, com encargos
  cotas: Cota[];                // locadores do contrato
}

export interface DespesaConfirmada {
  descricao: string;
  valorCentavos: number;
  cotas: Cota[];                // locadores do contrato, ou donos do imóvel se estiver vago
}

export interface LinhaPrestacao {
  descricao: string;
  totalCentavos: number;
  cotaCentavos: number;
  percentual: number;
}

export interface PrestacaoContas {
  proprietarioId: string;
  receitas: LinhaPrestacao[];
  despesas: LinhaPrestacao[];
  receitasCentavos: number;
  despesasCentavos: number;
  liquidoCentavos: number;
}

export function montarPrestacoes(receitas: ReceitaRecebida[], despesas: DespesaConfirmada[]): PrestacaoContas[] {
  const porDono = new Map<string, PrestacaoContas>();
  const obter = (id: string) => {
    if (!porDono.has(id)) {
      porDono.set(id, { proprietarioId: id, receitas: [], despesas: [], receitasCentavos: 0, despesasCentavos: 0, liquidoCentavos: 0 });
    }
    return porDono.get(id)!;
  };
  for (const r of receitas) {
    const div = ratear(r.valorCentavos, r.cotas);
    for (const c of r.cotas) {
      const p = obter(c.proprietarioId);
      const v = div.get(c.proprietarioId)!;
      p.receitas.push({ descricao: r.descricao, totalCentavos: r.valorCentavos, cotaCentavos: v, percentual: c.percentual });
      p.receitasCentavos += v;
    }
  }
  for (const d of despesas) {
    const div = ratear(d.valorCentavos, d.cotas);
    for (const c of d.cotas) {
      const p = obter(c.proprietarioId);
      const v = div.get(c.proprietarioId)!;
      p.despesas.push({ descricao: d.descricao, totalCentavos: d.valorCentavos, cotaCentavos: v, percentual: c.percentual });
      p.despesasCentavos += v;
    }
  }
  for (const p of porDono.values()) p.liquidoCentavos = p.receitasCentavos - p.despesasCentavos;
  return [...porDono.values()];
}

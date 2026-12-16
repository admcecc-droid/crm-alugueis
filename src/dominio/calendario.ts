// Calendário bancário.
// Dias sem expediente bancário nacional, conforme calendário da Febraban (base: Resolução CMN 4.880/2020):
// 1º/1, segunda e terça de Carnaval, Sexta-feira Santa, 21/4, 1º/5, Corpus Christi, 7/9, 12/10, 2/11,
// 15/11, 20/11 e 25/12, além de sábados e domingos. Feriados municipais entram pela lista de feriados locais.
// O dia 31/12 não tem expediente ao público, mas a Febraban o trata como dia útil para compensação,
// por isso não entra aqui.

import { Data, deDate, paraDate, somarDias } from './datas';

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano). */
export function pascoa(ano: number): Data {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return deDate(new Date(Date.UTC(ano, mes - 1, dia)));
}

export function feriadosBancariosNacionais(ano: number): Map<Data, string> {
  const p = pascoa(ano);
  const fixos: [string, string][] = [
    ['01-01', 'Confraternização Universal'],
    ['04-21', 'Tiradentes'],
    ['05-01', 'Dia do Trabalho'],
    ['09-07', 'Independência do Brasil'],
    ['10-12', 'Nossa Senhora Aparecida'],
    ['11-02', 'Finados'],
    ['11-15', 'Proclamação da República'],
    ['11-20', 'Dia Nacional de Zumbi e da Consciência Negra'],
    ['12-25', 'Natal'],
  ];
  const r = new Map<Data, string>(fixos.map(([md, nome]) => [`${ano}-${md}`, nome]));
  r.set(somarDias(p, -48), 'Carnaval (segunda-feira)');
  r.set(somarDias(p, -47), 'Carnaval (terça-feira)');
  r.set(somarDias(p, -2), 'Sexta-feira Santa');
  r.set(somarDias(p, 60), 'Corpus Christi');
  return r;
}

export class CalendarioBancario {
  private cache = new Map<number, Map<Data, string>>();
  constructor(private feriadosLocais: Data[] = []) {}

  ehDiaUtil(d: Data): boolean {
    const dia = paraDate(d).getUTCDay();
    if (dia === 0 || dia === 6) return false;
    if (this.feriadosLocais.includes(d)) return false;
    const ano = Number(d.slice(0, 4));
    if (!this.cache.has(ano)) this.cache.set(ano, feriadosBancariosNacionais(ano));
    return !this.cache.get(ano)!.has(d);
  }

  proximoDiaUtil(d: Data): Data {
    let x = d;
    while (!this.ehDiaUtil(x)) x = somarDias(x, 1);
    return x;
  }

  diaUtilAnterior(d: Data): Data {
    let x = d;
    while (!this.ehDiaUtil(x)) x = somarDias(x, -1);
    return x;
  }

  /** Vencimento efetivo conforme a regra de dia útil do contrato. */
  ajustarVencimento(d: Data, regra: 'prorroga' | 'antecipa' | 'nenhuma'): Data {
    if (regra === 'prorroga') return this.proximoDiaUtil(d);
    if (regra === 'antecipa') return this.diaUtilAnterior(d);
    return d;
  }
}

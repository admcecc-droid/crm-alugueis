// Datas como texto 'AAAA-MM-DD', calculadas em UTC para não sofrer com fuso horário.

export type Data = string;

export function paraDate(d: Data): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error(`Data inválida: ${d}`);
  const [a, m, dia] = d.split('-').map(Number);
  const r = new Date(Date.UTC(a, m - 1, dia));
  if (r.getUTCMonth() !== m - 1) throw new Error(`Data inexistente: ${d}`);
  return r;
}

export function deDate(d: Date): Data {
  return d.toISOString().slice(0, 10);
}

export function somarDias(d: Data, dias: number): Data {
  const x = paraDate(d);
  x.setUTCDate(x.getUTCDate() + dias);
  return deDate(x);
}

export function diferencaDias(inicio: Data, fim: Data): number {
  return Math.round((paraDate(fim).getTime() - paraDate(inicio).getTime()) / 86_400_000);
}

export function diasNoMes(ano: number, mes: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

/** Monta a data de vencimento de uma competência. Dia 31 em mês de 30 dias cai no último dia do mês. */
export function dataNoMes(ano: number, mes: number, dia: number): Data {
  const d = Math.min(dia, diasNoMes(ano, mes));
  return `${ano}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Chave de mês 'AAAA-MM'. */
export function mesDe(d: Data): string {
  return d.slice(0, 7);
}

export function somarMeses(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** Meses completos entre duas datas (aniversário de dia). Ex.: 10/01 → 09/02 = 0; 10/01 → 10/02 = 1. */
export function mesesCompletos(inicio: Data, fim: Data): number {
  const a = paraDate(inicio);
  const b = paraDate(fim);
  let n = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  const diaAlvo = Math.min(a.getUTCDate(), diasNoMes(b.getUTCFullYear(), b.getUTCMonth() + 1));
  if (b.getUTCDate() < diaAlvo) n -= 1;
  return Math.max(0, n);
}

/** Soma n meses a uma data, ajustando para o último dia quando o mês é mais curto. */
export function somarMesesData(d: Data, n: number): Data {
  const x = paraDate(d);
  const [a, m] = somarMeses(mesDe(d), n).split('-').map(Number);
  return dataNoMes(a, m, x.getUTCDate());
}

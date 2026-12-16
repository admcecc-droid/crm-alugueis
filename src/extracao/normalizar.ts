// Converte os valores extraídos para o formato que o banco aceita.
// Valor que não passa na validação volta como null (para o administrador preencher), nunca "consertado".

import { textoParaCentavos } from '../dominio/dinheiro';
import type { Campo } from './esquemas';

export function valor<T>(c: unknown): T | null {
  if (c && typeof c === 'object' && 'valor' in c) return ((c as Campo<T>).valor ?? null) as T | null;
  return null;
}

export function digitos(v: string | null | undefined): string {
  return (v ?? '').replace(/\D/g, '');
}

/** CPF com dígitos verificadores válidos, formatado 000.000.000-00; senão null. */
export function cpfValido(v: string | null | undefined): string | null {
  const d = digitos(v);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return null;
  const dv = (base: string, peso: number) => {
    const s = [...base].reduce((t, n, i) => t + Number(n) * (peso - i), 0);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  if (dv(d.slice(0, 9), 10) !== Number(d[9]) || dv(d.slice(0, 10), 11) !== Number(d[10])) return null;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

/** CNPJ com dígitos verificadores válidos, formatado 00.000.000/0000-00; senão null. */
export function cnpjValido(v: string | null | undefined): string | null {
  const d = digitos(v);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return null;
  const calc = (base: string) => {
    const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = [...base].reduce((t, n, i) => t + Number(n) * pesos[i], 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  if (calc(d.slice(0, 12)) !== Number(d[12]) || calc(d.slice(0, 13)) !== Number(d[13])) return null;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

export function documentoValido(v: string | null | undefined): { doc: string; tipo: 'PF' | 'PJ' } | null {
  const cpf = cpfValido(v);
  if (cpf) return { doc: cpf, tipo: 'PF' };
  const cnpj = cnpjValido(v);
  if (cnpj) return { doc: cnpj, tipo: 'PJ' };
  return null;
}

export function dataISO(v: string | null | undefined): string | null {
  if (!v) return null;
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    const br = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (br) m = [v, br[3], br[2], br[1]] as unknown as RegExpMatchArray;
  }
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCDate() === Number(m[3]) && d.getUTCMonth() === Number(m[2]) - 1 ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Aceita "3000.00", "3.000,00" ou número; devolve centavos ou null. */
export function centavosDe(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  try {
    const c = typeof v === 'number' ? Math.round(v * 100) : textoParaCentavos(String(v));
    return c > 0 ? c : null;
  } catch {
    return null;
  }
}

/** Valor em reais para preencher um campo de formulário: 300000 → "3.000,00". */
export function reaisCampo(c: number | null): string {
  if (c == null) return '';
  const r = Math.floor(c / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${r},${String(c % 100).padStart(2, '0')}`;
}

export function percentual(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.').replace('%', ''));
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

export function escolha<T extends string>(v: unknown, opcoes: readonly T[]): T | null {
  const s = String(v ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\s-]/g, '');
  return opcoes.find((o) => o.toLowerCase().replace(/[\s_-]/g, '') === s.replace(/_/g, '')) ?? null;
}

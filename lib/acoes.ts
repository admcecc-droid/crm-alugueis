// Utilidades das server actions: leitura de formulário e retorno com mensagem.
import { redirect } from 'next/navigation';
import { textoParaCentavos } from '@/src/dominio/dinheiro';
import { mensagemErro } from './ui';

export function txt(f: FormData, k: string): string | null {
  const v = String(f.get(k) ?? '').trim();
  return v || null;
}

export function obrig(f: FormData, k: string, nome: string): string {
  const v = txt(f, k);
  if (!v) throw new ErroForm(`Preencha: ${nome}`);
  return v;
}

export function centavos(f: FormData, k: string, nome: string): number {
  const v = obrig(f, k, nome);
  try {
    return Math.abs(textoParaCentavos(v));
  } catch {
    throw new ErroForm(`Valor inválido em ${nome}. Use o formato 1.234,56`);
  }
}

export function numero(f: FormData, k: string, nome: string): number {
  const v = obrig(f, k, nome).replace(',', '.');
  const n = Number(v);
  if (!Number.isFinite(n)) throw new ErroForm(`Número inválido em ${nome}`);
  return n;
}

export class ErroForm extends Error {}

/** Volta para a página com ?erro= ou ?ok= na URL. */
export function voltar(caminho: string, r: { erro?: unknown; ok?: string }): never {
  const p = new URLSearchParams();
  if (r.erro) {
    const e = r.erro as { message?: string };
    p.set('erro', r.erro instanceof ErroForm ? e.message! : mensagemErro(e as { message?: string }));
  }
  if (r.ok) p.set('ok', r.ok);
  redirect(`${caminho}?${p.toString()}`);
}

export type Busca = Promise<Record<string, string | undefined>>;

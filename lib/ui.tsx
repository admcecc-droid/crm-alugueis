// Componentes de interface compartilhados. Pensados primeiro para o celular.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { formatarReais } from '@/src/dominio/dinheiro';

export const reais = (c: number | null | undefined) => (c == null ? '—' : formatarReais(Number(c)));

export function dataBR(d: string | null | undefined) {
  if (!d) return '—';
  const [a, m, dia] = d.slice(0, 10).split('-');
  return `${dia}/${m}/${a}`;
}

export function Titulo({ children, acao }: { children: ReactNode; acao?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h1 className="text-xl font-semibold text-slate-900">{children}</h1>
      {acao}
    </div>
  );
}

export function Cartao({ children, titulo }: { children: ReactNode; titulo?: string }) {
  return (
    <section className="mb-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      {titulo && <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">{titulo}</h2>}
      {children}
    </section>
  );
}

export function BotaoLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white">
      {children}
    </Link>
  );
}

export function Botao({ children, variante = 'principal', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variante?: 'principal' | 'secundario' }) {
  const cls = variante === 'principal' ? 'bg-slate-900 text-white' : 'border border-slate-300 bg-white text-slate-800';
  return (
    <button {...p} className={`w-full rounded-lg px-4 py-2.5 text-sm font-medium sm:w-auto ${cls} ${p.className ?? ''}`}>
      {children}
    </button>
  );
}

const estiloCampo = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-base';

export function Campo({ rotulo, nome, ajuda, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { rotulo: string; nome: string; ajuda?: string }) {
  return (
    <label className="block text-sm text-slate-700">
      {rotulo}
      <input name={nome} {...p} className={estiloCampo} />
      {ajuda && <span className="mt-1 block text-xs text-slate-500">{ajuda}</span>}
    </label>
  );
}

export function Selecao({ rotulo, nome, opcoes, ...p }: React.SelectHTMLAttributes<HTMLSelectElement> & { rotulo: string; nome: string; opcoes: [string, string][] }) {
  return (
    <label className="block text-sm text-slate-700">
      {rotulo}
      <select name={nome} {...p} className={estiloCampo}>
        {opcoes.map(([v, t]) => (
          <option key={v} value={v}>{t}</option>
        ))}
      </select>
    </label>
  );
}

export function Grade({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>;
}

export function Aviso({ erro, ok }: { erro?: string; ok?: string }) {
  if (erro) return <p className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{erro}</p>;
  if (ok) return <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{ok}</p>;
  return null;
}

export function Vazio({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-slate-500">{children}</p>;
}

const CORES: Record<string, string> = {
  quitada: 'bg-emerald-100 text-emerald-800',
  ativo: 'bg-emerald-100 text-emerald-800',
  em_atraso: 'bg-red-100 text-red-800',
  divergente: 'bg-amber-100 text-amber-900',
  em_analise: 'bg-sky-100 text-sky-800',
  aguardando_comprovante: 'bg-slate-100 text-slate-700',
  a_vencer: 'bg-slate-100 text-slate-700',
  rascunho: 'bg-slate-100 text-slate-700',
};

export const ROTULOS: Record<string, string> = {
  a_vencer: 'A vencer', aguardando_comprovante: 'Aguardando comprovante', em_analise: 'Em análise',
  divergente: 'Divergente', em_atraso: 'Em atraso', quitada: 'Quitada', rascunho: 'Rascunho', ativo: 'Ativo',
  em_renovacao: 'Em renovação', encerrado: 'Encerrado', aluguel: 'Aluguel', condominio: 'Condomínio', iptu: 'IPTU',
  taxa: 'Taxa', despesa_reembolsavel: 'Reembolso de despesa', bradesco: 'Bradesco', caixa: 'Caixa',
};

export function Selo({ valor }: { valor: string }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${CORES[valor] ?? 'bg-slate-100 text-slate-700'}`}>{ROTULOS[valor] ?? valor}</span>;
}

/** Mensagem do banco (trigger ou restrição) em português simples para a tela. */
export function mensagemErro(e: { message?: string; code?: string } | null): string {
  if (!e) return 'Erro desconhecido';
  const m = e.message ?? '';
  if (m.includes('duplicate key')) return 'Já existe um registro com esses dados.';
  if (m.includes('row-level security')) return 'Seu usuário não tem acesso de administrador.';
  if (m.includes('violates check constraint')) return 'Algum campo tem um valor que o sistema não aceita. Confira os dados.';
  if (m.includes('violates foreign key')) return 'Esse registro está ligado a outro e não pode ser alterado assim.';
  return m;
}

'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseNavegador } from '@/lib/supabase/cliente';

export default function Login() {
  const router = useRouter();
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function entrar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEnviando(true);
    setErro('');
    const f = new FormData(e.currentTarget);
    const { error } = await supabaseNavegador().auth.signInWithPassword({
      email: String(f.get('email')),
      password: String(f.get('senha')),
    });
    setEnviando(false);
    if (error) return setErro('E-mail ou senha incorretos.');
    router.replace('/');
    router.refresh();
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center p-6">
      <h1 className="mb-1 text-2xl font-semibold">Aluguéis da Família</h1>
      <p className="mb-6 text-sm text-slate-500">Acesso restrito ao administrador.</p>
      <form onSubmit={entrar} className="space-y-3">
        <input name="email" type="email" required placeholder="E-mail" autoComplete="email"
          className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-base" />
        <input name="senha" type="password" required placeholder="Senha" autoComplete="current-password"
          className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-base" />
        {erro && <p className="text-sm text-red-700">{erro}</p>}
        <button disabled={enviando} className="w-full rounded-lg bg-slate-900 py-2.5 font-medium text-white disabled:opacity-60">
          {enviando ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </main>
  );
}

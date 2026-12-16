import Link from 'next/link';
import { redirect } from 'next/navigation';
import { supabaseServidor } from '@/lib/supabase/server';

const MENU: [string, string][] = [
  ['/', 'Painel'],
  ['/parcelas', 'Parcelas'],
  ['/extratos', 'Extratos'],
  ['/contratos', 'Contratos'],
  ['/documentos', 'Documentos'],
  ['/despesas', 'Despesas'],
  ['/imoveis', 'Imóveis'],
  ['/inquilinos', 'Inquilinos'],
  ['/proprietarios', 'Proprietários'],
];

async function sair() {
  'use server';
  const sb = await supabaseServidor();
  await sb.auth.signOut();
  redirect('/login');
}

export default async function LayoutApp({ children }: { children: React.ReactNode }) {
  const sb = await supabaseServidor();
  const { data } = await sb.auth.getUser();
  if (!data.user) redirect('/login');
  const { data: admin } = await sb.from('administradores').select('nome').eq('user_id', data.user.id).maybeSingle();

  if (!admin) {
    return (
      <main className="mx-auto max-w-md p-6">
        <h1 className="mb-2 text-xl font-semibold">Acesso ainda não liberado</h1>
        <p className="mb-4 text-sm text-slate-600">
          Seu login funcionou, mas este usuário ainda não é administrador do sistema. Envie o código abaixo para liberar o acesso:
        </p>
        <code className="block break-all rounded-lg bg-slate-100 p-3 text-sm">{data.user.id}</code>
        <form action={sair} className="mt-6"><button className="text-sm underline">Sair</button></form>
      </main>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link href="/" className="font-semibold">Aluguéis da Família</Link>
          <form action={sair}><button className="text-sm text-slate-500">Sair</button></form>
        </div>
        <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-2 pb-2">
          {MENU.map(([href, nome]) => (
            <Link key={href} href={href} className="whitespace-nowrap rounded-full px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100">
              {nome}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-5xl p-4">{children}</main>
    </div>
  );
}

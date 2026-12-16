import { supabaseServidor } from '@/lib/supabase/server';
import { Aviso, Botao, Campo, Cartao, Grade, Titulo, Vazio } from '@/lib/ui';
import { Busca, obrig, txt, voltar } from '@/lib/acoes';

const CAMINHO = '/proprietarios';

async function salvar(f: FormData) {
  'use server';
  let erro: unknown;
  try {
    const sb = await supabaseServidor();
    const { error } = await sb.from('proprietarios').insert({
      nome: obrig(f, 'nome', 'nome'), cpf: obrig(f, 'cpf', 'CPF'), email: txt(f, 'email'), telefone: txt(f, 'telefone'),
    });
    erro = error;
  } catch (e) { erro = e; }
  if (erro) voltar(CAMINHO, { erro });
  voltar(CAMINHO, { ok: 'Proprietário cadastrado.' });
}

export default async function Proprietarios({ searchParams }: { searchParams: Busca }) {
  const q = await searchParams;
  const sb = await supabaseServidor();
  const { data } = await sb.from('proprietarios').select('*').order('nome');
  return (
    <>
      <Titulo>Proprietários</Titulo>
      <Aviso erro={q.erro} ok={q.ok} />
      <Cartao titulo="Novo proprietário">
        <form action={salvar} className="space-y-3">
          <Grade>
            <Campo rotulo="Nome completo" nome="nome" required />
            <Campo rotulo="CPF" nome="cpf" required inputMode="numeric" />
            <Campo rotulo="E-mail" nome="email" type="email" />
            <Campo rotulo="Telefone" nome="telefone" inputMode="tel" />
          </Grade>
          <Botao>Cadastrar</Botao>
        </form>
      </Cartao>
      <Cartao titulo="Cadastrados">
        {!data?.length ? <Vazio>Nenhum proprietário cadastrado.</Vazio> : (
          <ul className="divide-y divide-slate-100">
            {data.map((p) => (
              <li key={p.id} className="py-2">
                <p className="font-medium">{p.nome}</p>
                <p className="text-sm text-slate-500">CPF {p.cpf}{p.telefone ? ` · ${p.telefone}` : ''}</p>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
    </>
  );
}

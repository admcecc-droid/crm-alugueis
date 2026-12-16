import { supabaseServidor } from '@/lib/supabase/server';
import { Aviso, Botao, Campo, Cartao, Grade, Selecao, Titulo, Vazio } from '@/lib/ui';
import { Busca, obrig, txt, voltar, ErroForm } from '@/lib/acoes';

const CAMINHO = '/inquilinos';

/** Normaliza o WhatsApp para o formato +55DDDNÚMERO, usado para reconhecer quem mandou o comprovante. */
function whatsapp(v: string | null): string | null {
  if (!v) return null;
  const d = v.replace(/\D/g, '');
  if (d.length < 10) throw new ErroForm('WhatsApp incompleto: informe DDD e número.');
  return d.startsWith('55') ? `+${d}` : `+55${d}`;
}

async function salvar(f: FormData) {
  'use server';
  let erro: unknown;
  try {
    const sb = await supabaseServidor();
    const { error } = await sb.from('inquilinos').insert({
      tipo_pessoa: obrig(f, 'tipo_pessoa', 'tipo de pessoa'),
      nome: obrig(f, 'nome', 'nome'),
      documento: obrig(f, 'documento', 'CPF ou CNPJ'),
      email: txt(f, 'email'),
      telefone_whatsapp: whatsapp(txt(f, 'telefone_whatsapp')),
      endereco: txt(f, 'endereco'),
    });
    erro = error;
  } catch (e) { erro = e; }
  if (erro) voltar(CAMINHO, { erro });
  voltar(CAMINHO, { ok: 'Inquilino cadastrado.' });
}

export default async function Inquilinos({ searchParams }: { searchParams: Busca }) {
  const q = await searchParams;
  const sb = await supabaseServidor();
  const { data } = await sb.from('inquilinos').select('*').order('nome');
  return (
    <>
      <Titulo>Inquilinos</Titulo>
      <Aviso erro={q.erro} ok={q.ok} />
      <Cartao titulo="Novo inquilino">
        <form action={salvar} className="space-y-3">
          <Grade>
            <Selecao rotulo="Tipo" nome="tipo_pessoa" opcoes={[['PF', 'Pessoa física'], ['PJ', 'Pessoa jurídica']]} />
            <Campo rotulo="Nome ou razão social" nome="nome" required />
            <Campo rotulo="CPF ou CNPJ" nome="documento" required />
            <Campo rotulo="WhatsApp" nome="telefone_whatsapp" inputMode="tel" ajuda="É por este número que o sistema reconhece os comprovantes do inquilino." />
            <Campo rotulo="E-mail" nome="email" type="email" />
            <Campo rotulo="Endereço para correspondência" nome="endereco" />
          </Grade>
          <Botao>Cadastrar</Botao>
        </form>
      </Cartao>
      <Cartao titulo="Cadastrados">
        {!data?.length ? <Vazio>Nenhum inquilino cadastrado.</Vazio> : (
          <ul className="divide-y divide-slate-100">
            {data.map((i) => (
              <li key={i.id} className="py-2">
                <p className="font-medium">{i.nome}</p>
                <p className="text-sm text-slate-500">{i.tipo_pessoa} {i.documento}{i.telefone_whatsapp ? ` · ${i.telefone_whatsapp}` : ''}</p>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
    </>
  );
}

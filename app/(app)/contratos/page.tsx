import Link from 'next/link';
import { supabaseServidor } from '@/lib/supabase/server';
import { Aviso, Botao, Campo, Cartao, Grade, Selecao, Selo, Titulo, Vazio, dataBR, reais } from '@/lib/ui';
import { Busca, centavos, obrig, voltar } from '@/lib/acoes';
import { redirect } from 'next/navigation';

const CAMINHO = '/contratos';

async function criar(f: FormData) {
  'use server';
  let erro: unknown;
  let id = '';
  try {
    const sb = await supabaseServidor();
    const imovel = obrig(f, 'imovel_id', 'imóvel');
    const { data: c, error } = await sb.from('contratos').insert({
      imovel_id: imovel, inquilino_id: obrig(f, 'inquilino_id', 'inquilino'),
      inicio: obrig(f, 'inicio', 'início'), fim: obrig(f, 'fim', 'fim'),
      valor_aluguel_centavos: centavos(f, 'valor', 'valor do aluguel'), finalidade: obrig(f, 'finalidade', 'finalidade'),
    }).select('id').single();
    if (error) throw error;
    id = c.id;
    // Locadores sugeridos: os donos do imóvel. Ajuste na ficha do contrato se o contrato disser outra coisa.
    const { data: donos } = await sb.from('imovel_proprietarios').select('proprietario_id, percentual').eq('imovel_id', imovel);
    if (donos?.length) {
      const { error: e2 } = await sb.from('contrato_locadores').insert(donos.map((d) => ({ contrato_id: id, ...d })));
      if (e2) throw e2;
    }
  } catch (e) { erro = e; }
  if (erro) voltar(CAMINHO, { erro });
  redirect(`/contratos/${id}?ok=${encodeURIComponent('Contrato criado como rascunho. Complete a ficha abaixo para ativar.')}`);
}

export default async function Contratos({ searchParams }: { searchParams: Busca }) {
  const q = await searchParams;
  const sb = await supabaseServidor();
  const [{ data: contratos }, { data: imoveis }, { data: inquilinos }] = await Promise.all([
    sb.from('contratos').select('id, status, inicio, fim, valor_aluguel_centavos, imoveis(apelido), inquilinos(nome)').order('criado_em', { ascending: false }),
    sb.from('imoveis').select('id, apelido').order('apelido'),
    sb.from('inquilinos').select('id, nome').order('nome'),
  ]);
  return (
    <>
      <Titulo>Contratos</Titulo>
      <Aviso erro={q.erro} ok={q.ok} />
      <Cartao titulo="Contratos">
        {!contratos?.length ? <Vazio>Nenhum contrato cadastrado.</Vazio> : (
          <ul className="divide-y divide-slate-100">
            {contratos.map((c) => (
              <li key={c.id}>
                <Link href={`/contratos/${c.id}`} className="flex items-center justify-between gap-2 py-2">
                  <span>
                    <span className="block font-medium">{(c.imoveis as unknown as { apelido: string })?.apelido} · {(c.inquilinos as unknown as { nome: string })?.nome}</span>
                    <span className="text-sm text-slate-500">{dataBR(c.inicio)} a {dataBR(c.fim)} · {reais(c.valor_aluguel_centavos)}</span>
                  </span>
                  <Selo valor={c.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
      <Cartao titulo="Novo contrato">
        {!imoveis?.length || !inquilinos?.length ? <Vazio>Cadastre antes o imóvel e o inquilino.</Vazio> : (
          <form action={criar} className="space-y-3">
            <Grade>
              <Selecao rotulo="Imóvel" nome="imovel_id" opcoes={imoveis.map((i) => [i.id, i.apelido])} />
              <Selecao rotulo="Inquilino" nome="inquilino_id" opcoes={inquilinos.map((i) => [i.id, i.nome])} />
              <Campo rotulo="Início" nome="inicio" type="date" required />
              <Campo rotulo="Fim" nome="fim" type="date" required />
              <Campo rotulo="Valor do aluguel (R$)" nome="valor" inputMode="decimal" required placeholder="3.000,00" />
              <Selecao rotulo="Finalidade" nome="finalidade" opcoes={[['comercial', 'Comercial'], ['residencial', 'Residencial']]} />
            </Grade>
            <Botao>Criar rascunho</Botao>
          </form>
        )}
      </Cartao>
    </>
  );
}

import { supabaseServidor } from '@/lib/supabase/server';
import { Aviso, Botao, Campo, Cartao, Grade, Selecao, Titulo, Vazio } from '@/lib/ui';
import { Busca, ErroForm, obrig, txt, voltar } from '@/lib/acoes';

const CAMINHO = '/imoveis';

async function salvar(f: FormData) {
  'use server';
  let erro: unknown;
  try {
    const donos = f.getAll('dono_id').map(String);
    const percs = f.getAll('dono_perc').map((v) => Number(String(v).replace(',', '.')));
    const cotas = donos.map((id, i) => ({ id, p: percs[i] })).filter((c) => c.id && c.p > 0);
    const soma = cotas.reduce((s, c) => s + c.p, 0);
    if (!cotas.length || Math.abs(soma - 100) > 0.0001) throw new ErroForm(`As participações dos proprietários somam ${soma}% e precisam somar 100%.`);
    const sb = await supabaseServidor();
    const { data: im, error } = await sb.from('imoveis').insert({
      apelido: obrig(f, 'apelido', 'apelido'), endereco: obrig(f, 'endereco', 'endereço'), tipo: obrig(f, 'tipo', 'tipo'),
      matricula: txt(f, 'matricula'), inscricao_iptu: txt(f, 'inscricao_iptu'), administradora_condominio: txt(f, 'administradora_condominio'),
    }).select('id').single();
    if (error) throw error;
    const { error: e2 } = await sb.from('imovel_proprietarios').insert(cotas.map((c) => ({ imovel_id: im.id, proprietario_id: c.id, percentual: c.p })));
    erro = e2;
  } catch (e) { erro = e; }
  if (erro) voltar(CAMINHO, { erro });
  voltar(CAMINHO, { ok: 'Imóvel cadastrado.' });
}

export default async function Imoveis({ searchParams }: { searchParams: Busca }) {
  const q = await searchParams;
  const sb = await supabaseServidor();
  const [{ data: imoveis }, { data: donos }] = await Promise.all([
    sb.from('imoveis').select('*, imovel_proprietarios(percentual, proprietarios(nome))').order('apelido'),
    sb.from('proprietarios').select('id, nome').order('nome'),
  ]);
  const opDonos: [string, string][] = [['', '—'], ...(donos ?? []).map((d) => [d.id, d.nome] as [string, string])];
  return (
    <>
      <Titulo>Imóveis</Titulo>
      <Aviso erro={q.erro} ok={q.ok} />
      <Cartao titulo="Novo imóvel">
        {!donos?.length ? <Vazio>Cadastre primeiro os proprietários.</Vazio> : (
          <form action={salvar} className="space-y-3">
            <Grade>
              <Campo rotulo="Apelido" nome="apelido" required placeholder="Ex.: Loja da avenida" />
              <Selecao rotulo="Tipo" nome="tipo" opcoes={[['comercial', 'Comercial'], ['residencial', 'Residencial']]} />
              <Campo rotulo="Endereço completo" nome="endereco" required />
              <Campo rotulo="Matrícula" nome="matricula" />
              <Campo rotulo="Inscrição do IPTU" nome="inscricao_iptu" />
              <Campo rotulo="Administradora do condomínio" nome="administradora_condominio" />
            </Grade>
            <p className="pt-2 text-sm font-medium">Proprietários e participação (%)</p>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="grid grid-cols-3 gap-2">
                <div className="col-span-2"><Selecao rotulo={`Proprietário ${i + 1}`} nome="dono_id" opcoes={opDonos} /></div>
                <Campo rotulo="%" nome="dono_perc" inputMode="decimal" />
              </div>
            ))}
            <Botao>Cadastrar</Botao>
          </form>
        )}
      </Cartao>
      <Cartao titulo="Cadastrados">
        {!imoveis?.length ? <Vazio>Nenhum imóvel cadastrado.</Vazio> : (
          <ul className="divide-y divide-slate-100">
            {imoveis.map((im) => (
              <li key={im.id} className="py-2">
                <p className="font-medium">{im.apelido} <span className="text-xs text-slate-500">({im.tipo})</span></p>
                <p className="text-sm text-slate-500">{im.endereco}</p>
                <p className="text-xs text-slate-500">
                  {(im.imovel_proprietarios as { percentual: number; proprietarios: { nome: string } | null }[])
                    .map((d) => `${d.proprietarios?.nome} ${Number(d.percentual)}%`).join(' · ')}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
    </>
  );
}

import { revalidatePath } from 'next/cache';
import { supabaseServidor } from '@/lib/supabase/server';
import { Aviso, Botao, Campo, Cartao, Grade, Selecao, Titulo, Vazio, dataBR, reais } from '@/lib/ui';
import { Busca, centavos, obrig, txt, voltar } from '@/lib/acoes';

const CAMINHO = '/despesas';
const CATEGORIAS: [string, string][] = [['manutencao', 'Manutenção'], ['administrativa', 'Administrativa'], ['tributo', 'Tributo'], ['seguro', 'Seguro'], ['taxa', 'Taxa'], ['honorarios', 'Honorários'], ['condominio', 'Condomínio'], ['outra', 'Outra']];

async function salvar(f: FormData) {
  'use server';
  let erro: unknown;
  let ok = '';
  try {
    const sb = await supabaseServidor();
    const valor = centavos(f, 'valor', 'valor');
    const arq = f.get('comprovante') as File | null;
    let comprovanteId: string | null = null;
    if (arq && arq.size) {
      const path = `despesas/${crypto.randomUUID()}-${arq.name.replace(/[^\w.-]/g, '_')}`;
      const up = await sb.storage.from('documentos').upload(path, arq, { contentType: arq.type || 'application/octet-stream' });
      if (up.error) throw up.error;
      const { data: c, error } = await sb.from('comprovantes').insert({
        origem: 'administrador', tipo: 'despesa', arquivo_path: path, valor_centavos: valor, data_pagamento: obrig(f, 'data', 'data'),
      }).select('id').single();
      if (error) throw error;
      comprovanteId = c.id;
    }
    const contrato = txt(f, 'contrato_id');
    const { error } = await sb.from('despesas').insert({
      imovel_id: obrig(f, 'imovel_id', 'imóvel'), contrato_id: contrato, data: obrig(f, 'data', 'data'), valor_centavos: valor,
      categoria: obrig(f, 'categoria', 'categoria'), fornecedor: txt(f, 'fornecedor'), descricao: obrig(f, 'descricao', 'descrição'),
      comprovante_id: comprovanteId, status: comprovanteId ? 'confirmada' : 'pendente_comprovante',
      cobrar_inquilino: f.get('cobrar_inquilino') === 'on',
    });
    if (error) throw error;
    ok = comprovanteId ? 'Despesa confirmada com comprovante.' : 'Despesa registrada. Ela só entra na prestação de contas depois que o comprovante for anexado.';
  } catch (e) { erro = e; }
  revalidatePath(CAMINHO);
  if (erro) voltar(CAMINHO, { erro });
  voltar(CAMINHO, { ok });
}

export default async function Despesas({ searchParams }: { searchParams: Busca }) {
  const q = await searchParams;
  const sb = await supabaseServidor();
  const [{ data: despesas }, { data: imoveis }, { data: contratos }] = await Promise.all([
    sb.from('despesas').select('id, data, valor_centavos, categoria, fornecedor, descricao, status, cobrar_inquilino, imoveis(apelido)').order('data', { ascending: false }).limit(100),
    sb.from('imoveis').select('id, apelido').order('apelido'),
    sb.from('contratos').select('id, imoveis(apelido), inquilinos(nome)').eq('status', 'ativo'),
  ]);
  const opContratos: [string, string][] = [['', 'Nenhum (despesa do proprietário)'],
    ...(contratos ?? []).map((c) => [c.id, `${(c.imoveis as unknown as { apelido: string }).apelido} · ${(c.inquilinos as unknown as { nome: string }).nome}`] as [string, string])];
  return (
    <>
      <Titulo>Despesas</Titulo>
      <Aviso erro={q.erro} ok={q.ok} />
      <Cartao titulo="Nova despesa">
        {!imoveis?.length ? <Vazio>Cadastre um imóvel primeiro.</Vazio> : (
          <form action={salvar} className="space-y-3">
            <Grade>
              <Selecao rotulo="Imóvel" nome="imovel_id" opcoes={imoveis.map((i) => [i.id, i.apelido])} />
              <Selecao rotulo="Contrato" nome="contrato_id" opcoes={opContratos} />
              <Campo rotulo="Data" nome="data" type="date" required />
              <Campo rotulo="Valor (R$)" nome="valor" inputMode="decimal" required />
              <Selecao rotulo="Categoria" nome="categoria" opcoes={CATEGORIAS} />
              <Campo rotulo="Fornecedor" nome="fornecedor" />
              <Campo rotulo="Descrição" nome="descricao" required />
              <Campo rotulo="Comprovante ou nota" nome="comprovante" type="file" accept="application/pdf,image/*" />
            </Grade>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="cobrar_inquilino" /> A cobrar do inquilino (gera cobrança e recibo separados)</label>
            <Botao>Registrar</Botao>
          </form>
        )}
      </Cartao>
      <Cartao titulo="Registradas">
        {!despesas?.length ? <Vazio>Nenhuma despesa registrada.</Vazio> : (
          <ul className="divide-y divide-slate-100">
            {despesas.map((d) => (
              <li key={d.id} className="py-2 text-sm">
                <span className="block font-medium">{d.descricao} · {reais(d.valor_centavos)}</span>
                <span className="text-slate-500">{dataBR(d.data)} · {(d.imoveis as unknown as { apelido: string }).apelido}{d.fornecedor ? ` · ${d.fornecedor}` : ''}</span>
                <span className={`block text-xs ${d.status === 'confirmada' ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {d.status === 'confirmada' ? 'Confirmada com comprovante' : d.status === 'descartada' ? 'Descartada' : 'Aguardando comprovante'}
                  {d.cobrar_inquilino ? ' · a cobrar do inquilino' : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
    </>
  );
}

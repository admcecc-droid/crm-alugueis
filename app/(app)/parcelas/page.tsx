import Link from 'next/link';
import { supabaseServidor } from '@/lib/supabase/server';
import { Cartao, Selo, Titulo, Vazio, dataBR, reais, ROTULOS } from '@/lib/ui';
import { Busca } from '@/lib/acoes';

const FILTROS: [string, string][] = [['abertas', 'Em aberto'], ['vencidas', 'Vencidas'], ['quitada', 'Quitadas'], ['todas', 'Todas']];

export default async function Parcelas({ searchParams }: { searchParams: Busca }) {
  const q = await searchParams;
  const filtro = q.filtro ?? 'abertas';
  const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bahia' });
  const sb = await supabaseServidor();
  let consulta = sb.from('parcelas')
    .select('id, descricao, tipo_cobranca, vencimento, total_devido_centavos, encargos_centavos, status, contratos(id, imoveis(apelido), inquilinos(nome))')
    .order('vencimento', { ascending: filtro !== 'quitada' }).limit(200);
  if (filtro === 'abertas') consulta = consulta.neq('status', 'quitada');
  if (filtro === 'vencidas') consulta = consulta.neq('status', 'quitada').lt('vencimento', hoje);
  if (filtro === 'quitada') consulta = consulta.eq('status', 'quitada');
  const { data } = await consulta;
  return (
    <>
      <Titulo>Parcelas</Titulo>
      <div className="mb-3 flex gap-2 overflow-x-auto">
        {FILTROS.map(([v, t]) => (
          <Link key={v} href={`/parcelas?filtro=${v}`} className={`rounded-full px-3 py-1 text-sm ${filtro === v ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 border border-slate-200'}`}>{t}</Link>
        ))}
      </div>
      <Cartao>
        {!data?.length ? <Vazio>Nenhuma parcela neste filtro.</Vazio> : (
          <ul className="divide-y divide-slate-100">
            {data.map((p) => {
              const c = p.contratos as unknown as { id: string; imoveis: { apelido: string }; inquilinos: { nome: string } };
              const vencida = p.status !== 'quitada' && p.vencimento < hoje;
              return (
                <li key={p.id} className="py-2">
                  <Link href={`/contratos/${c.id}`} className="flex items-center justify-between gap-2">
                    <span>
                      <span className="block font-medium">{p.descricao} <span className="text-xs text-slate-500">({ROTULOS[p.tipo_cobranca]})</span></span>
                      <span className="text-sm text-slate-500">{c.imoveis.apelido} · {c.inquilinos.nome}</span>
                      <span className={`block text-sm ${vencida ? 'text-red-700' : 'text-slate-500'}`}>
                        vence {dataBR(p.vencimento)} · {reais(Number(p.total_devido_centavos) + Number(p.encargos_centavos))}{vencida ? ' · vencida' : ''}
                      </span>
                    </span>
                    <Selo valor={p.status} />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Cartao>
    </>
  );
}

import Link from 'next/link';
import { supabaseServidor } from '@/lib/supabase/server';
import { Cartao, Titulo, dataBR, reais } from '@/lib/ui';

function somarDias(d: string, n: number) {
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

export default async function Painel() {
  const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bahia' });
  const sb = await supabaseServidor();
  const [vencidas, proximas, divergentes, despesasPend, contratosFim, creditosSemComp] = await Promise.all([
    sb.from('parcelas').select('total_devido_centavos', { count: 'exact' }).neq('status', 'quitada').lt('vencimento', hoje),
    sb.from('parcelas').select('total_devido_centavos', { count: 'exact' }).neq('status', 'quitada').gte('vencimento', hoje).lte('vencimento', somarDias(hoje, 7)),
    sb.from('parcelas').select('id', { count: 'exact', head: true }).eq('status', 'divergente'),
    sb.from('despesas').select('id', { count: 'exact', head: true }).eq('status', 'pendente_comprovante'),
    sb.from('contratos').select('id, fim, imoveis(apelido)').eq('status', 'ativo').lte('fim', somarDias(hoje, 90)).order('fim'),
    sb.from('extrato_lancamentos').select('id, comprovantes(id)').gt('valor_centavos', 0).gte('data', somarDias(hoje, -60)),
  ]);
  const soma = (r: { data: { total_devido_centavos: number }[] | null }) => (r.data ?? []).reduce((s, p) => s + Number(p.total_devido_centavos), 0);
  const semComp = (creditosSemComp.data ?? []).filter((l) => (Array.isArray(l.comprovantes) ? !l.comprovantes.length : !l.comprovantes)).length;

  const Indicador = ({ href, titulo, valor, detalhe, alerta }: { href: string; titulo: string; valor: string | number; detalhe?: string; alerta?: boolean }) => (
    <Link href={href} className={`rounded-xl border bg-white p-4 shadow-sm ${alerta ? 'border-red-200' : 'border-slate-200'}`}>
      <p className="text-xs uppercase tracking-wide text-slate-500">{titulo}</p>
      <p className={`mt-1 text-2xl font-semibold ${alerta ? 'text-red-700' : ''}`}>{valor}</p>
      {detalhe && <p className="text-sm text-slate-500">{detalhe}</p>}
    </Link>
  );

  return (
    <>
      <Titulo>Painel</Titulo>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Indicador href="/parcelas?filtro=vencidas" titulo="Parcelas vencidas" valor={vencidas.count ?? 0} detalhe={reais(soma(vencidas))} alerta={!!vencidas.count} />
        <Indicador href="/parcelas" titulo="Vencem em 7 dias" valor={proximas.count ?? 0} detalhe={reais(soma(proximas))} />
        <Indicador href="/parcelas" titulo="Divergentes" valor={divergentes.count ?? 0} detalhe="esperam sua decisão" alerta={!!divergentes.count} />
        <Indicador href="/extratos" titulo="Créditos sem comprovante" valor={semComp} detalhe="últimos 60 dias" />
        <Indicador href="/despesas" titulo="Despesas sem comprovante" valor={despesasPend.count ?? 0} />
      </div>
      <Cartao titulo="Contratos que terminam em até 90 dias">
        {!contratosFim.data?.length ? <p className="text-sm text-slate-500">Nenhum.</p> : (
          <ul className="text-sm">
            {contratosFim.data.map((c) => (
              <li key={c.id}><Link href={`/contratos/${c.id}`} className="underline">{(c.imoveis as unknown as { apelido: string }).apelido}</Link> termina em {dataBR(c.fim)}</li>
            ))}
          </ul>
        )}
      </Cartao>
    </>
  );
}

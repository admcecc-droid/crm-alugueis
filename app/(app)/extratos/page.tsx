import { revalidatePath } from 'next/cache';
import { supabaseServidor } from '@/lib/supabase/server';
import { Aviso, Botao, Campo, Cartao, Grade, Selecao, Titulo, Vazio, dataBR, reais, ROTULOS } from '@/lib/ui';
import { Busca, centavos, ErroForm, obrig, txt, voltar } from '@/lib/acoes';
import { CSV_BRADESCO, hashArquivo, lerCSV, lerOFX } from '@/src/dominio/extrato';

const CAMINHO = '/extratos';
// O vínculo é 1 para 1: a API pode devolver objeto ou lista
const temComprovante = (v: unknown) => (Array.isArray(v) ? v.length > 0 : !!v);

async function importar(f: FormData) {
  'use server';
  let erro: unknown;
  let ok = '';
  try {
    const banco = obrig(f, 'banco', 'banco');
    const arq = f.get('arquivo') as File | null;
    if (!arq || !arq.size) throw new ErroForm('Escolha o arquivo do extrato.');
    const buf = Buffer.from(await arq.arrayBuffer());
    const ofx = /\.ofx$/i.test(arq.name) || buf.subarray(0, 200).toString('latin1').includes('OFXHEADER');
    if (!ofx && banco !== 'bradesco') throw new ErroForm('Só o CSV do Bradesco está validado. Para a Caixa, use OFX ou o lançamento manual.');
    const extrato = ofx ? lerOFX(buf) : lerCSV(buf, CSV_BRADESCO);
    if (!extrato.lancamentos.length) throw new ErroForm('Nenhum lançamento encontrado no arquivo.');
    const conta = txt(f, 'conta') ?? extrato.conta ?? 'não informada';
    const sb = await supabaseServidor();
    const hash = hashArquivo(buf);
    const path = `extratos/${banco}/${hash}-${arq.name.replace(/[^\w.-]/g, '_')}`;
    const up = await sb.storage.from('documentos').upload(path, buf, { contentType: arq.type || 'text/plain', upsert: true });
    if (up.error) throw up.error;
    const { data: imp, error } = await sb.from('extrato_importacoes').insert({
      banco, conta, formato: ofx ? 'ofx' : 'csv', arquivo_path: path, hash_arquivo: hash,
    }).select('id').single();
    if (error) {
      if (error.message.includes('hash_arquivo')) throw new ErroForm('Este arquivo de extrato já foi importado.');
      throw error;
    }
    // Lançamentos já importados em outro arquivo (mesmo banco, conta e identificador) são ignorados
    const { data: novos, error: e2 } = await sb.from('extrato_lancamentos').upsert(
      extrato.lancamentos.map((l) => ({ importacao_id: imp.id, banco, conta, data: l.data, valor_centavos: l.valorCentavos, identificador: l.identificador, historico: l.historico })),
      { onConflict: 'banco,conta,identificador', ignoreDuplicates: true },
    ).select('id');
    if (e2) throw e2;
    const creditos = extrato.lancamentos.filter((l) => l.valorCentavos > 0).length;
    ok = `Extrato importado: ${extrato.lancamentos.length} lançamentos lidos (${creditos} créditos), ${novos?.length ?? 0} novos gravados.`;
  } catch (e) { erro = e; }
  revalidatePath(CAMINHO);
  if (erro) voltar(CAMINHO, { erro });
  voltar(CAMINHO, { ok });
}

async function lancarManual(f: FormData) {
  'use server';
  let erro: unknown;
  try {
    if (f.get('confirmo') !== 'on') throw new ErroForm('Confirme que viu o crédito na conta.');
    const sb = await supabaseServidor();
    const { data: u } = await sb.auth.getUser();
    const { error } = await sb.from('extrato_lancamentos').insert({
      importacao_id: null, origem: 'manual_administrador', banco: obrig(f, 'banco', 'banco'), conta: obrig(f, 'conta', 'conta'),
      data: obrig(f, 'data', 'data'), valor_centavos: centavos(f, 'valor', 'valor'), historico: txt(f, 'historico'),
      identificador: `MANUAL-${crypto.randomUUID()}`, confirmado_por: u.user!.id, confirmado_em: new Date().toISOString(),
    });
    erro = error;
  } catch (e) { erro = e; }
  revalidatePath(CAMINHO);
  if (erro) voltar(CAMINHO, { erro });
  voltar(CAMINHO, { ok: 'Crédito lançado. Baixas com lançamento manual sempre passam pela sua aprovação.' });
}

export default async function Extratos({ searchParams }: { searchParams: Busca }) {
  const q = await searchParams;
  const sb = await supabaseServidor();
  const { data: creditos } = await sb.from('extrato_lancamentos')
    .select('id, banco, conta, data, valor_centavos, historico, origem, comprovantes(id)')
    .gt('valor_centavos', 0).order('data', { ascending: false }).limit(60);
  return (
    <>
      <Titulo>Extratos</Titulo>
      <Aviso erro={q.erro} ok={q.ok} />
      <Cartao titulo="Importar extrato">
        <form action={importar} className="space-y-3">
          <Grade>
            <Selecao rotulo="Banco" nome="banco" opcoes={[['bradesco', 'Bradesco'], ['caixa', 'Caixa']]} />
            <Campo rotulo="Conta (se o arquivo não informar)" nome="conta" />
            <Campo rotulo="Arquivo CSV ou OFX" nome="arquivo" type="file" accept=".csv,.ofx,text/csv" required />
          </Grade>
          <p className="text-xs text-slate-500">CSV do Bradesco validado com extrato real. Lançamentos repetidos entre arquivos não são duplicados.</p>
          <Botao>Importar</Botao>
        </form>
      </Cartao>
      <Cartao titulo="Crédito sem extrato (Caixa)">
        <form action={lancarManual} className="space-y-3">
          <Grade>
            <Selecao rotulo="Banco" nome="banco" opcoes={[['caixa', 'Caixa'], ['bradesco', 'Bradesco']]} />
            <Campo rotulo="Conta" nome="conta" required />
            <Campo rotulo="Data do crédito" nome="data" type="date" required />
            <Campo rotulo="Valor (R$)" nome="valor" inputMode="decimal" required />
            <Campo rotulo="Histórico" nome="historico" placeholder="Ex.: PIX recebido de ..." />
          </Grade>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirmo" className="mt-1" /> Confirmo que vi este crédito na conta, com esta data e este valor.</label>
          <Botao>Lançar crédito</Botao>
        </form>
      </Cartao>
      <Cartao titulo="Créditos recentes">
        {!creditos?.length ? <Vazio>Nenhum crédito importado.</Vazio> : (
          <ul className="divide-y divide-slate-100">
            {creditos.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span>
                  <span className="block">{dataBR(l.data)} · {reais(l.valor_centavos)}</span>
                  <span className="text-xs text-slate-500">{ROTULOS[l.banco] ?? l.banco} · {l.historico}{l.origem === 'manual_administrador' ? ' · lançado à mão' : ''}</span>
                </span>
                <span className={`text-xs ${temComprovante(l.comprovantes) ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {temComprovante(l.comprovantes) ? 'com comprovante' : 'sem comprovante'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
    </>
  );
}

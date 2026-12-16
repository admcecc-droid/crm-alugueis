import Link from 'next/link';
import { redirect } from 'next/navigation';
import { supabaseServidor } from '@/lib/supabase/server';
import { Aviso, Botao, Campo, Cartao, Grade, Selecao, Titulo, Vazio, dataBR } from '@/lib/ui';
import { Busca, ErroForm, obrig, txt, voltar } from '@/lib/acoes';
import { NOMES_DOCUMENTO, type TipoDocumento } from '@/src/extracao/esquemas';
import { ErroExtracao, extrairDados } from '@/src/extracao/cliente';

const CAMINHO = '/documentos';
const STATUS: Record<string, string> = {
  enviado: 'Enviado', extraindo: 'Lendo', extraido: 'Pronto para revisar', falhou: 'Leitura falhou', aplicado: 'Aplicado', arquivado: 'Arquivado',
};

const mime = (f: File) => {
  if (f.type) return f.type;
  if (/\.pdf$/i.test(f.name)) return 'application/pdf';
  if (/\.png$/i.test(f.name)) return 'image/png';
  if (/\.webp$/i.test(f.name)) return 'image/webp';
  return 'image/jpeg';
};

async function enviar(f: FormData) {
  'use server';
  let erro: unknown;
  let id = '';
  try {
    const tipo = obrig(f, 'tipo_documento', 'tipo de documento') as TipoDocumento;
    const arquivos = (f.getAll('arquivos') as File[]).filter((a) => a && a.size);
    if (!arquivos.length) throw new ErroForm('Anexe pelo menos um arquivo (foto ou PDF).');
    if (arquivos.some((a) => /\.(heic|heif)$/i.test(a.name))) throw new ErroForm('Fotos HEIC do iPhone não são aceitas. Envie em JPG ou PDF.');
    const sb = await supabaseServidor();
    id = crypto.randomUUID();
    const caminhos: string[] = [];
    for (const [i, a] of arquivos.entries()) {
      const p = `documentos/${id}/${String(i + 1).padStart(2, '0')}-${a.name.replace(/[^\w.-]/g, '_')}`;
      const up = await sb.storage.from('documentos').upload(p, a, { contentType: mime(a) });
      if (up.error) throw up.error;
      caminhos.push(p);
    }
    const vinculo = txt(f, 'vinculo');
    const [campoV, idV] = vinculo ? vinculo.split(':') : [null, null];
    if (campoV && !['inquilino_id', 'proprietario_id', 'contrato_id', 'imovel_id', 'avalista_id'].includes(campoV)) throw new ErroForm('Vínculo inválido.');
    const { error } = await sb.from('documentos').insert({
      id, tipo_documento: tipo, arquivos: caminhos, descricao: txt(f, 'descricao'), status: 'extraindo',
      ...(campoV && idV ? { [campoV]: idV } : {}),
    });
    if (error) throw error;

    // O agente lê o documento e propõe os dados; nada é cadastrado sem a revisão.
    try {
      const lidos = await Promise.all(arquivos.map(async (a) => ({ nome: a.name, tipoMime: mime(a), bytes: new Uint8Array(await a.arrayBuffer()) })));
      const { dados, modelo } = await extrairDados(tipo, lidos);
      await sb.from('documentos').update({ status: 'extraido', dados_extraidos: dados, modelo_extracao: modelo, extraido_em: new Date().toISOString(), erro_extracao: null }).eq('id', id);
    } catch (e) {
      const msg = e instanceof ErroExtracao ? e.message : 'Falha inesperada na leitura do documento.';
      await sb.from('documentos').update({ status: 'falhou', erro_extracao: msg }).eq('id', id);
    }
  } catch (e) { erro = e; }
  if (erro) voltar(CAMINHO, { erro });
  redirect(`/documentos/${id}`);
}

export default async function Documentos({ searchParams }: { searchParams: Busca }) {
  const q = await searchParams;
  const sb = await supabaseServidor();
  const [{ data: docs }, { data: inquilinos }, { data: donos }, { data: contratos }, { data: imoveis }] = await Promise.all([
    sb.from('documentos').select('id, tipo_documento, status, descricao, criado_em, arquivos, inquilinos(nome), proprietarios(nome), contratos(id, imoveis(apelido))').order('criado_em', { ascending: false }).limit(100),
    sb.from('inquilinos').select('id, nome').order('nome'),
    sb.from('proprietarios').select('id, nome').order('nome'),
    sb.from('contratos').select('id, imoveis(apelido), inquilinos(nome)'),
    sb.from('imoveis').select('id, apelido').order('apelido'),
  ]);
  const vinculos: [string, string][] = [
    ['', 'Nenhum: vou criar o cadastro a partir do documento'],
    ...(inquilinos ?? []).map((i) => [`inquilino_id:${i.id}`, `Inquilino: ${i.nome}`] as [string, string]),
    ...(donos ?? []).map((p) => [`proprietario_id:${p.id}`, `Proprietário: ${p.nome}`] as [string, string]),
    ...(contratos ?? []).map((c) => [`contrato_id:${c.id}`, `Contrato: ${(c.imoveis as unknown as { apelido: string })?.apelido} · ${(c.inquilinos as unknown as { nome: string })?.nome}`] as [string, string]),
    ...(imoveis ?? []).map((i) => [`imovel_id:${i.id}`, `Imóvel: ${i.apelido}`] as [string, string]),
  ];
  return (
    <>
      <Titulo>Documentos</Titulo>
      <Aviso erro={q.erro} ok={q.ok} />
      <Cartao titulo="Anexar documento">
        <form action={enviar} className="space-y-3">
          <Grade>
            <Selecao rotulo="Tipo de documento" nome="tipo_documento" opcoes={Object.entries(NOMES_DOCUMENTO) as [string, string][]} />
            <Selecao rotulo="Pertence a" nome="vinculo" opcoes={vinculos} />
            <Campo rotulo="Arquivos (fotos de cada página ou PDF escaneado)" nome="arquivos" type="file" multiple required
              accept="application/pdf,image/jpeg,image/png,image/webp" />
            <Campo rotulo="Descrição (opcional)" nome="descricao" />
          </Grade>
          <p className="text-xs text-slate-500">
            Para contratos fotografados, envie todas as páginas de uma vez, na ordem. O agente lê o documento e mostra os dados para você conferir.
            Nada é cadastrado sem a sua revisão. Até 15 MB por envio. A leitura pode levar até um minuto.
          </p>
          <Botao>Enviar e ler</Botao>
        </form>
      </Cartao>
      <Cartao titulo="Enviados">
        {!docs?.length ? <Vazio>Nenhum documento anexado.</Vazio> : (
          <ul className="divide-y divide-slate-100">
            {docs.map((d) => {
              const dono = (d.inquilinos as unknown as { nome: string })?.nome ?? (d.proprietarios as unknown as { nome: string })?.nome
                ?? (d.contratos as unknown as { imoveis: { apelido: string } })?.imoveis?.apelido;
              return (
                <li key={d.id}>
                  <Link href={`/documentos/${d.id}`} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span>
                      <span className="block font-medium">{NOMES_DOCUMENTO[d.tipo_documento as TipoDocumento]}{dono ? ` · ${dono}` : ''}</span>
                      <span className="text-slate-500">{dataBR(d.criado_em)} · {d.arquivos.length} arquivo(s){d.descricao ? ` · ${d.descricao}` : ''}</span>
                    </span>
                    <span className={`text-xs ${d.status === 'falhou' ? 'text-red-700' : d.status === 'extraido' ? 'text-amber-700' : 'text-slate-600'}`}>{STATUS[d.status]}</span>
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

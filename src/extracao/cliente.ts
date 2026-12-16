// Chamada à API do Claude para ler documentos (imagens e PDFs, inclusive escaneados).
// Usa o modelo Haiku por padrão: extração é tarefa mecânica. Pode ser trocado por ANTHROPIC_MODELO_EXTRACAO.

import { ferramentaExtracao, instrucoesExtracao, NOME_FERRAMENTA, type TipoDocumento } from './esquemas';

export interface ArquivoParaLer {
  nome: string;
  tipoMime: string;      // image/jpeg, image/png, image/webp, image/gif ou application/pdf
  bytes: Uint8Array;
}

export const MODELO_PADRAO = 'claude-haiku-5-5';
const LIMITE_TOTAL_BYTES = 20 * 1024 * 1024;   // margem abaixo do limite de requisição da API
const LIMITE_IMAGEM_BYTES = 5 * 1024 * 1024;

export class ErroExtracao extends Error {}

export function montarRequisicao(tipo: TipoDocumento, arquivos: ArquivoParaLer[], modelo = MODELO_PADRAO) {
  if (!arquivos.length) throw new ErroExtracao('Nenhum arquivo para ler.');
  const total = arquivos.reduce((s, a) => s + a.bytes.byteLength, 0);
  if (total > LIMITE_TOTAL_BYTES) throw new ErroExtracao('Os arquivos somam mais de 20 MB. Envie em partes ou com resolução menor.');
  const blocos = arquivos.map((a) => {
    const data = Buffer.from(a.bytes).toString('base64');
    if (a.tipoMime === 'application/pdf') {
      return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } };
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(a.tipoMime)) {
      throw new ErroExtracao(`Formato não aceito: ${a.nome}. Use JPG, PNG, WEBP ou PDF.`);
    }
    if (a.bytes.byteLength > LIMITE_IMAGEM_BYTES) throw new ErroExtracao(`A imagem ${a.nome} passa de 5 MB. Reduza a resolução.`);
    return { type: 'image', source: { type: 'base64', media_type: a.tipoMime, data } };
  });
  return {
    model: modelo,
    max_tokens: 8000,
    system: instrucoesExtracao(tipo),
    tools: [ferramentaExtracao(tipo)],
    tool_choice: { type: 'tool', name: NOME_FERRAMENTA },
    messages: [{
      role: 'user',
      content: [
        ...blocos,
        { type: 'text', text: `Leia ${arquivos.length > 1 ? `as ${arquivos.length} páginas/arquivos acima, na ordem,` : 'o documento acima'} e registre os dados.` },
      ],
    }],
  };
}

export function lerResposta(json: unknown): Record<string, unknown> {
  const r = json as { content?: { type: string; name?: string; input?: Record<string, unknown> }[]; stop_reason?: string };
  const uso = r.content?.find((c) => c.type === 'tool_use' && c.name === NOME_FERRAMENTA);
  if (!uso?.input) throw new ErroExtracao(`A leitura não devolveu dados (${r.stop_reason ?? 'sem motivo informado'}).`);
  if (r.stop_reason === 'max_tokens') throw new ErroExtracao('O documento é longo demais para uma leitura. Envie em partes.');
  return uso.input;
}

/**
 * Terminais web costumam colar a chave com espaços, quebra de linha ou códigos de "colagem"
 * (ex.: ESC[200~ ... ESC[201~). Aqui só a chave em si é aproveitada.
 */
export function limparChave(bruta: string | undefined): string | null {
  const m = (bruta ?? '').match(/sk-ant-[A-Za-z0-9_-]+/);
  return m ? m[0] : null;
}

export async function extrairDados(tipo: TipoDocumento, arquivos: ArquivoParaLer[]) {
  const chave = limparChave(process.env.ANTHROPIC_API_KEY);
  if (!chave) throw new ErroExtracao('A chave da API do Claude ainda não foi configurada no servidor (ou não está no formato sk-ant-...).');
  const modelo = process.env.ANTHROPIC_MODELO_EXTRACAO || MODELO_PADRAO;
  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': chave, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(montarRequisicao(tipo, arquivos, modelo)),
  });
  const json = await resp.json().catch(() => null);
  if (!resp.ok) {
    const msg = (json as { error?: { message?: string } })?.error?.message ?? `HTTP ${resp.status}`;
    throw new ErroExtracao(`A API do Claude recusou a leitura: ${msg}`);
  }
  return { dados: lerResposta(json), modelo };
}

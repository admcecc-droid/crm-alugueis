// Leitura de extratos bancários: OFX (Bradesco e Caixa exportam OFX 1.x em SGML) e CSV com colunas mapeadas.
// O formato exato de cada banco precisa ser confirmado com um extrato real antes de liberar a baixa automática.

import { createHash } from 'node:crypto';
import { textoParaCentavos } from './dinheiro';
import { Data } from './datas';

export interface Lancamento {
  data: Data;
  valorCentavos: number;     // positivo = crédito, negativo = débito
  identificador: string;     // FITID no OFX; no CSV, documento ou chave estável montada
  historico: string;
}

export interface ExtratoLido {
  formato: 'ofx' | 'csv';
  banco?: string;            // código do banco (OFX BANKID), quando houver
  conta?: string;
  lancamentos: Lancamento[];
}

/**
 * Decodifica o arquivo: UTF-8 com BOM (o CSV do Bradesco vem assim), UTF-8 declarado no cabeçalho OFX,
 * UTF-8 válido, ou Windows-1252/Latin-1 (o mais comum em OFX no Brasil).
 */
export function decodificar(buf: Buffer): string {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString('utf8');
  const inicio = buf.subarray(0, 400).toString('latin1');
  if (/ENCODING:\s*UTF-?8/i.test(inicio) || /encoding="utf-8"/i.test(inicio)) return buf.toString('utf8');
  if (/CHARSET:\s*1252/i.test(inicio)) return buf.toString('latin1');
  const utf8 = buf.toString('utf8');
  return utf8.includes('\uFFFD') ? buf.toString('latin1') : utf8;
}

function dataOFX(v: string): Data {
  const m = v.trim().match(/^(\d{4})(\d{2})(\d{2})/);
  if (!m) throw new Error(`Data OFX inválida: ${v}`);
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function campo(bloco: string, tag: string): string | undefined {
  const m = bloco.match(new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i'));
  return m ? m[1].trim() : undefined;
}

export function lerOFX(conteudo: string | Buffer): ExtratoLido {
  const texto = typeof conteudo === 'string' ? conteudo : decodificar(conteudo);
  if (!/<OFX>/i.test(texto)) throw new Error('Arquivo não parece ser OFX');
  const blocos = texto.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi) ?? [];
  const lancamentos = blocos.map((b, i) => {
    const dt = campo(b, 'DTPOSTED');
    const valor = campo(b, 'TRNAMT');
    if (!dt || !valor) throw new Error(`Lançamento ${i + 1} sem data ou valor`);
    const fitid = campo(b, 'FITID');
    const historico = [campo(b, 'NAME'), campo(b, 'MEMO')].filter(Boolean).join(' — ');
    const data = dataOFX(dt);
    const valorCentavos = textoParaCentavos(valor);
    return {
      data,
      valorCentavos,
      identificador: fitid || chaveEstavel(data, valorCentavos, historico, i),
      historico,
    };
  });
  return { formato: 'ofx', banco: campo(texto, 'BANKID'), conta: campo(texto, 'ACCTID'), lancamentos };
}

export interface MapeamentoCSV {
  separador: ';' | ',' | '\t';
  linhasIgnoradasNoInicio: number;     // cabeçalhos e títulos antes dos dados
  colunaData: number;                  // índices começando em 0
  formatoData: 'DD/MM/AAAA' | 'AAAA-MM-DD';
  colunaValor?: number;                // valor com sinal
  colunaCredito?: number;              // ou crédito e débito em colunas separadas
  colunaDebito?: number;
  colunaHistorico: number;
  colunaDocumento?: number;
  padraoConta?: RegExp;                // lê agência e conta do cabeçalho, quando o banco informa
}

/**
 * Layout do CSV exportado pelo internet banking do Bradesco, conferido com um extrato real em 15/12/2026:
 * linha 1 "Extrato de: Ag: NNNN | Conta: NNNNNN-N", linha 2 com os títulos
 * Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$), datas DD/MM/AAAA, valores 1.234,56,
 * coluna vazia preenchida com espaço, e um rodapé ("Os dados acima...", "Lançamentos periódicos", "Total")
 * sem data, que é ignorado.
 */
export const CSV_BRADESCO: MapeamentoCSV = {
  separador: ';',
  linhasIgnoradasNoInicio: 2,
  colunaData: 0,
  formatoData: 'DD/MM/AAAA',
  colunaHistorico: 1,
  colunaDocumento: 2,
  colunaCredito: 3,
  colunaDebito: 4,
  padraoConta: /Ag:\s*(\d+)\s*\|\s*Conta:\s*([\d-]+)/,
};

function dividirLinha(linha: string, sep: string): string[] {
  const r: string[] = [];
  let atual = '';
  let aspas = false;
  for (const ch of linha) {
    if (ch === '"') aspas = !aspas;
    else if (ch === sep && !aspas) {
      r.push(atual);
      atual = '';
    } else atual += ch;
  }
  r.push(atual);
  return r.map((c) => c.trim());
}

function chaveEstavel(data: Data, valor: number, historico: string, ocorrencia: number): string {
  return 'H' + createHash('sha256').update(`${data}|${valor}|${historico}|${ocorrencia}`).digest('hex').slice(0, 24);
}

export function lerCSV(conteudo: string | Buffer, map: MapeamentoCSV): ExtratoLido {
  const texto = (typeof conteudo === 'string' ? conteudo : decodificar(conteudo)).replace(/^\uFEFF/, '');
  const todas = texto.split(/\r?\n/);
  let conta: string | undefined;
  if (map.padraoConta) {
    const m = todas.slice(0, 5).join('\n').match(map.padraoConta);
    if (m) conta = `${m[1]}/${m[2]}`;
  }
  const linhas = todas.slice(map.linhasIgnoradasNoInicio).filter((l) => l.trim());
  const vistos = new Map<string, number>();
  const lancamentos: Lancamento[] = [];
  for (const [n, linha] of linhas.entries()) {
    const c = dividirLinha(linha, map.separador);
    const bruta = c[map.colunaData];
    let data: Data;
    if (map.formatoData === 'DD/MM/AAAA') {
      const m = bruta?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (!m) continue; // linhas de saldo e totais não têm data: são ignoradas
      data = `${m[3]}-${m[2]}-${m[1]}`;
    } else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(bruta ?? '')) continue;
      data = bruta;
    }
    let valor: number;
    if (map.colunaValor !== undefined) valor = textoParaCentavos(c[map.colunaValor]);
    else {
      const cr = c[map.colunaCredito!] ? textoParaCentavos(c[map.colunaCredito!]) : 0;
      const db = c[map.colunaDebito!] ? textoParaCentavos(c[map.colunaDebito!]) : 0;
      valor = Math.abs(cr) - Math.abs(db);
    }
    const historico = c[map.colunaHistorico] ?? '';
    const doc = map.colunaDocumento !== undefined ? c[map.colunaDocumento] : '';
    const base = `${data}|${valor}|${historico}`;
    const oc = (vistos.get(base) ?? 0) + 1;
    vistos.set(base, oc);
    if (!valor) throw new Error(`Linha ${n + 1 + map.linhasIgnoradasNoInicio} com valor zero ou ilegível`);
    lancamentos.push({ data, valorCentavos: valor, identificador: doc ? `D${doc}|${data}|${valor}` : chaveEstavel(data, valor, historico, oc), historico });
  }
  return { formato: 'csv', conta, lancamentos };
}

export function hashArquivo(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

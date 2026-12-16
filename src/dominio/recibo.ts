// Recibo em PDF, discriminado (Lei 8.245/1991, art. 22, VI: vedada a quitação genérica).
// Regra de Nascimento: o recibo de aluguel é sempre separado do recibo de qualquer outra cobrança
// (condomínio, IPTU, taxas, despesas), porque os encargos de atraso de cada uma são calculados de forma diferente.

import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib';
import { formatarReais } from './dinheiro';
import { reaisPorExtenso } from './extenso';
import { TipoCobranca } from './encargos';

export const TITULO_RECIBO: Record<TipoCobranca, { titulo: string; referente: string; documento: string }> = {
  aluguel: { titulo: 'RECIBO DE ALUGUEL', referente: 'ao aluguel', documento: 'Recibo de aluguel' },
  condominio: { titulo: 'RECIBO DE CONDOMÍNIO', referente: 'à taxa de condomínio', documento: 'Recibo de condomínio' },
  iptu: { titulo: 'RECIBO DE IPTU', referente: 'ao IPTU', documento: 'Recibo de IPTU' },
  taxa: { titulo: 'RECIBO DE TAXA', referente: 'à taxa', documento: 'Recibo de taxa' },
  despesa_reembolsavel: { titulo: 'RECIBO DE REEMBOLSO DE DESPESA', referente: 'ao reembolso de despesa', documento: 'Recibo de reembolso' },
};

export type TipoItemRecibo = TipoCobranca | 'saldo_anterior' | 'multa' | 'juros' | 'correcao';

export interface DadosRecibo {
  numero: number;
  tipoCobranca: TipoCobranca;
  competencia: string;               // 'AAAA-MM'
  inquilino: { nome: string; documento: string };
  imovel: { endereco: string };
  locadores: { nome: string; documento: string }[];
  itens: { tipo: TipoItemRecibo; descricao: string; valorCentavos: number }[];  // só desta cobrança e seus encargos
  dataCredito: string;               // 'AAAA-MM-DD'
  formaPagamento: string;            // 'PIX', 'Boleto', 'Depósito'
  identificacaoCredito: string;      // banco + identificador do lançamento no extrato
  emitidoEm: string;                 // 'AAAA-MM-DD'
  cidade: string;
}

function dataBR(d: string): string {
  const [a, m, dia] = d.split('-');
  return `${dia}/${m}/${a}`;
}

function quebrar(texto: string, fonte: PDFFont, tamanho: number, largura: number): string[] {
  const linhas: string[] = [];
  let atual = '';
  for (const palavra of texto.split(' ')) {
    const teste = atual ? `${atual} ${palavra}` : palavra;
    if (fonte.widthOfTextAtSize(teste, tamanho) > largura && atual) {
      linhas.push(atual);
      atual = palavra;
    } else atual = teste;
  }
  if (atual) linhas.push(atual);
  return linhas;
}

export function totalRecibo(d: DadosRecibo): number {
  return d.itens.reduce((s, i) => s + i.valorCentavos, 0);
}

export async function gerarReciboPDF(d: DadosRecibo): Promise<Uint8Array> {
  if (!d.itens.length) throw new Error('Recibo sem itens discriminados');
  for (const i of d.itens) {
    if (!['saldo_anterior', 'multa', 'juros', 'correcao', d.tipoCobranca].includes(i.tipo)) {
      throw new Error(`O item "${i.descricao}" (${i.tipo}) não pode entrar num recibo de ${d.tipoCobranca}: emita recibo separado`);
    }
  }
  const rot = TITULO_RECIBO[d.tipoCobranca];
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${rot.documento} nº ${d.numero}`);
  pdf.setLanguage('pt-BR');
  const pag = pdf.addPage([595.28, 841.89]); // A4
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);
  const margem = 56;
  const largura = 595.28 - margem * 2;
  const cinza = rgb(0.35, 0.35, 0.35);
  let y = 785;

  const escrever = (t: string, opts: { fonte?: PDFFont; tam?: number; x?: number; cor?: ReturnType<typeof rgb> } = {}) => {
    const fonte = opts.fonte ?? normal;
    const tam = opts.tam ?? 10.5;
    // espaço inquebrável entre "R$" e o número, para o valor não se partir entre linhas
    const texto = t.replace(/R\$ /g, 'R$ ');
    for (const linha of quebrar(texto, fonte, tam, largura - ((opts.x ?? margem) - margem))) {
      pag.drawText(linha, { x: opts.x ?? margem, y, size: tam, font: fonte, color: opts.cor ?? rgb(0, 0, 0) });
      y -= tam * 1.45;
    }
  };

  const total = totalRecibo(d);
  const [ano, mes] = d.competencia.split('-');

  pag.drawText(rot.titulo, { x: margem, y, size: 16, font: negrito });
  const nTxt = `Nº ${String(d.numero).padStart(6, '0')}`;
  pag.drawText(nTxt, { x: margem + largura - negrito.widthOfTextAtSize(nTxt, 12), y: y + 2, size: 12, font: negrito });
  y -= 24;
  const vTxt = formatarReais(total);
  pag.drawText(vTxt, { x: margem + largura - negrito.widthOfTextAtSize(vTxt, 14), y, size: 14, font: negrito });
  escrever(`Competência ${mes}/${ano}`, { cor: cinza });
  y -= 10;

  const locadores = d.locadores.map((l) => `${l.nome} (${l.documento})`).join(', ');
  escrever(
    `${d.locadores.length > 1 ? 'Recebemos' : 'Recebi'} de ${d.inquilino.nome}, inscrito(a) sob o nº ${d.inquilino.documento}, ` +
      `a importância de ${formatarReais(total)} (${reaisPorExtenso(total)}), referente ${rot.referente} do imóvel locado situado em ` +
      `${d.imovel.endereco}, competência ${mes}/${ano}, conforme a discriminação abaixo.`,
  );
  y -= 8;

  // Tabela de itens
  pag.drawLine({ start: { x: margem, y: y + 4 }, end: { x: margem + largura, y: y + 4 }, thickness: 0.6, color: cinza });
  y -= 10;
  pag.drawText('Discriminação', { x: margem, y, size: 10, font: negrito });
  pag.drawText('Valor', { x: margem + largura - negrito.widthOfTextAtSize('Valor', 10), y, size: 10, font: negrito });
  y -= 16;
  for (const i of d.itens) {
    pag.drawText(i.descricao, { x: margem, y, size: 10.5, font: normal });
    const v = formatarReais(i.valorCentavos);
    pag.drawText(v, { x: margem + largura - normal.widthOfTextAtSize(v, 10.5), y, size: 10.5, font: normal });
    y -= 16;
  }
  pag.drawLine({ start: { x: margem, y: y + 8 }, end: { x: margem + largura, y: y + 8 }, thickness: 0.6, color: cinza });
  y -= 6;
  pag.drawText('Total', { x: margem, y, size: 11, font: negrito });
  pag.drawText(vTxt, { x: margem + largura - negrito.widthOfTextAtSize(vTxt, 11), y, size: 11, font: negrito });
  y -= 28;

  escrever(`Pagamento creditado em ${dataBR(d.dataCredito)}, por ${d.formaPagamento}.`);
  escrever(`Identificação do crédito: ${d.identificacaoCredito}.`, { cor: cinza, tam: 9.5 });
  y -= 6;
  escrever(
    'A quitação refere-se exclusivamente aos valores e à competência discriminados neste recibo, ' +
      'não abrangendo débitos de outras competências.',
    { tam: 9.5, cor: cinza },
  );
  y -= 20;
  escrever(`${d.cidade}, ${dataBR(d.emitidoEm)}.`);
  y -= 34;
  pag.drawLine({ start: { x: margem, y: y + 12 }, end: { x: margem + 260, y: y + 12 }, thickness: 0.6 });
  escrever(`Locador(es): ${locadores}`, { tam: 9.5 });
  escrever('Recibo emitido eletronicamente pelo sistema de gestão de locações.', { tam: 8.5, cor: cinza });

  return pdf.save();
}

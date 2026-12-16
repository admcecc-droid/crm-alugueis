import { describe, expect, it } from 'vitest';
import { CSV_BRADESCO, lerCSV, lerOFX } from '../src/dominio/extrato';
import { conciliar, decidirBaixa, LancamentoDisponivel } from '../src/dominio/conciliacao';

// Arquivo de teste montado à mão no padrão OFX 1.x (SGML). Não é extrato real de nenhum banco.
const ofxTeste = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
ENCODING:USASCII
CHARSET:1252

<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>BRL
<BANKACCTFROM><BANKID>0237<ACCTID>12345-6<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20270101<DTEND>20270131
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20270111120000[-3:BRT]<TRNAMT>3500.00<FITID>A001<MEMO>PIX RECEBIDO INQUILINO TESTE LTDA</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20270112<TRNAMT>-120,50<FITID>A002<MEMO>PAGTO FORNECEDOR</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20270113<TRNAMT>3500.00<FITID>A003<NAME>TED<MEMO>OUTRO PAGADOR</STMTTRN>
</BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;

describe('leitura de extrato', () => {
  it('lê OFX em SGML com valores em ponto e vírgula', () => {
    const e = lerOFX(Buffer.from(ofxTeste, 'latin1'));
    expect(e.banco).toBe('0237');
    expect(e.conta).toBe('12345-6');
    expect(e.lancamentos).toHaveLength(3);
    expect(e.lancamentos[0]).toMatchObject({ data: '2027-01-11', valorCentavos: 350000, identificador: 'A001' });
    expect(e.lancamentos[1].valorCentavos).toBe(-12050);
    expect(e.lancamentos[2].historico).toBe('TED — OUTRO PAGADOR');
  });

  it('recusa arquivo que não é OFX', () => {
    expect(() => lerOFX('data;valor')).toThrow();
  });

  it('lê CSV com crédito e débito em colunas separadas e ignora linhas de saldo', () => {
    const csv = `Extrato de teste\nData;Histórico;Docto;Crédito;Débito\n11/01/2027;PIX RECEBIDO TESTE;778;3.500,00;\n12/01/2027;TARIFA;;;12,50\nSALDO;;;;\n`;
    const e = lerCSV(csv, {
      separador: ';', linhasIgnoradasNoInicio: 2, colunaData: 0, formatoData: 'DD/MM/AAAA',
      colunaCredito: 3, colunaDebito: 4, colunaHistorico: 1, colunaDocumento: 2,
    });
    expect(e.lancamentos).toHaveLength(2);
    expect(e.lancamentos[0].valorCentavos).toBe(350000);
    expect(e.lancamentos[1].valorCentavos).toBe(-1250);
  });

  it('lê o layout do CSV do Bradesco (estrutura real, valores fictícios)', () => {
    const csv =
      '\uFEFFExtrato de: Ag: 0000 | Conta: 000000-0;;;;;\n' +
      'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)\n' +
      '16/11/2026;PIX ENVIADO;111; ;400,00;1.000,00\n' +
      '18/11/2026;PIX RECEBIDO;222;1.234,56; ;2.234,56\n' +
      '25/11/2026;PAGTO ELETRON  COBRANCA;333; ;2.004,06;230,50\n' +
      ';;;;;\n' +
      'Os dados acima tem como base 15/12/2026 às 13:39 e estão sujeitos a alterações.;;;;;\n' +
      'Lançamentos periódicos;;;;;\n' +
      'Data;Histórico;Docto.;Crédito (R$);Débito (R$);\n' +
      ';;;;Não há lançamentos disponíveis;;;;\n' +
      ';;Total;0,00;0,00;0,00;\n';
    const e = lerCSV(Buffer.from(csv, 'utf8'), CSV_BRADESCO);
    expect(e.conta).toBe('0000/000000-0');
    expect(e.lancamentos.map((l) => l.valorCentavos)).toEqual([-40000, 123456, -200406]);
    expect(e.lancamentos[1]).toMatchObject({ data: '2026-11-18', historico: 'PIX RECEBIDO', identificador: 'D222|2026-11-18|123456' });
  });

  it('gera identificadores diferentes para lançamentos iguais no mesmo dia', () => {
    const csv = `01/02/2027;PIX;100,00\n01/02/2027;PIX;100,00\n`;
    const e = lerCSV(csv, { separador: ';', linhasIgnoradasNoInicio: 0, colunaData: 0, formatoData: 'DD/MM/AAAA', colunaValor: 2, colunaHistorico: 1 });
    expect(e.lancamentos[0].identificador).not.toBe(e.lancamentos[1].identificador);
  });
});

const creditos: LancamentoDisponivel[] = lerOFX(ofxTeste)
  .lancamentos.filter((l) => l.valorCentavos > 0)
  .map((l) => ({ ...l, id: l.identificador }));

describe('conciliação', () => {
  it('desempata pelo nome do pagador', () => {
    const r = conciliar({ valorCentavos: 350000, dataPagamento: '2027-01-11', pagador: 'Inquilino Teste Ltda' }, creditos);
    expect(r.situacao).toBe('conciliado');
    if (r.situacao === 'conciliado') expect(r.lancamento.id).toBe('A001');
  });

  it('desempata pela autenticação', () => {
    const r = conciliar({ valorCentavos: 350000, dataPagamento: '2027-01-11', autenticacao: 'A003' }, creditos);
    expect(r.situacao === 'conciliado' && r.lancamento.id).toBe('A003');
  });

  it('marca como ambíguo quando não há como desempatar', () => {
    const r = conciliar({ valorCentavos: 350000, dataPagamento: '2027-01-11' }, creditos);
    expect(r.situacao).toBe('ambiguo');
  });

  it('não encontra crédito fora da janela de dois dias úteis', () => {
    // comprovante de sexta 08/01; janela vai até terça 12/01; crédito de 13/01 fica fora
    const r = conciliar({ valorCentavos: 350000, dataPagamento: '2027-01-08' }, [creditos[1]]);
    expect(r.situacao).toBe('nao_encontrado');
  });

  it('não concilia valor diferente', () => {
    const r = conciliar({ valorCentavos: 349999, dataPagamento: '2027-01-11' }, creditos);
    expect(r.situacao).toBe('nao_encontrado');
  });
});

describe('decisão de baixa', () => {
  const aluguel = { id: 'p-aluguel', tipoCobranca: 'aluguel' as const, devidoCentavos: 300000, encargosPendentes: false };
  const condominio = { id: 'p-cond', tipoCobranca: 'condominio' as const, devidoCentavos: 50000, encargosPendentes: false };

  it('um PIX único quita aluguel e condomínio em parcelas separadas', () => {
    const d = decidirBaixa([condominio, aluguel], [{ comprovanteId: 'c1', valorCentavos: 350000, data: '2027-01-11' }]);
    expect(d).toEqual({
      acao: 'quitar',
      dataUltimoPagamento: '2027-01-11',
      alocacoes: [
        { comprovanteId: 'c1', parcelaId: 'p-aluguel', valorCentavos: 300000 },
        { comprovanteId: 'c1', parcelaId: 'p-cond', valorCentavos: 50000 },
      ],
    });
  });

  it('pagamento em duas partes usa a data do último pagamento', () => {
    const d = decidirBaixa([aluguel, condominio], [
      { comprovanteId: 'c2', valorCentavos: 150000, data: '2027-01-15' },
      { comprovanteId: 'c1', valorCentavos: 200000, data: '2027-01-11' },
    ]);
    expect(d.acao === 'quitar' && d.dataUltimoPagamento).toBe('2027-01-15');
    expect(d.acao === 'quitar' && d.alocacoes).toEqual([
      { comprovanteId: 'c1', parcelaId: 'p-aluguel', valorCentavos: 200000 },
      { comprovanteId: 'c2', parcelaId: 'p-aluguel', valorCentavos: 100000 },
      { comprovanteId: 'c2', parcelaId: 'p-cond', valorCentavos: 50000 },
    ]);
  });

  it('manda para o administrador quando falta ou sobra dinheiro', () => {
    expect(decidirBaixa([aluguel, condominio], [{ comprovanteId: 'c1', valorCentavos: 300000, data: '2027-01-11' }]))
      .toEqual({ acao: 'divergente', motivo: 'pago_a_menor', diferencaCentavos: 50000 });
    expect(decidirBaixa([aluguel], [{ comprovanteId: 'c1', valorCentavos: 310000, data: '2027-01-11' }]))
      .toMatchObject({ motivo: 'pago_a_maior' });
  });

  it('espera o índice oficial antes de quitar', () => {
    expect(decidirBaixa([{ ...aluguel, encargosPendentes: true, mesesIndiceFaltando: ['2027-03'] }],
      [{ comprovanteId: 'c1', valorCentavos: 300000, data: '2027-04-12' }]))
      .toEqual({ acao: 'aguardar_indice', meses: ['2027-03'] });
  });

  it('sem pagamento conciliado, espera o extrato', () => {
    expect(decidirBaixa([aluguel], [])).toEqual({ acao: 'aguardar_extrato' });
  });
});

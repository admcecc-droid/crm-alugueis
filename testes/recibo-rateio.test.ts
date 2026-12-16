import { describe, expect, it } from 'vitest';
import { inteiroPorExtenso, reaisPorExtenso } from '../src/dominio/extenso';
import { montarPrestacoes, ratear } from '../src/dominio/rateio';
import { gerarReciboPDF, totalRecibo } from '../src/dominio/recibo';
import { PDFDocument } from 'pdf-lib';

describe('valor por extenso', () => {
  it.each([
    [1, 'um'], [15, 'quinze'], [21, 'vinte e um'], [100, 'cem'], [101, 'cento e um'], [110, 'cento e dez'],
    [999, 'novecentos e noventa e nove'], [1000, 'mil'], [1001, 'mil e um'], [1100, 'mil e cem'],
    [1234, 'mil duzentos e trinta e quatro'], [2500, 'dois mil e quinhentos'], [10050, 'dez mil e cinquenta'],
    [1000000, 'um milhão'], [2300000, 'dois milhões e trezentos mil'], [1000001, 'um milhão e um'],
    [1001050, 'um milhão, mil e cinquenta'], [1200001, 'um milhão, duzentos mil e um'], [1001000, 'um milhão e mil'],
  ])('%i → %s', (n, txt) => expect(inteiroPorExtenso(n)).toBe(txt));

  it('reais e centavos', () => {
    expect(reaisPorExtenso(386750)).toBe('três mil oitocentos e sessenta e sete reais e cinquenta centavos');
    expect(reaisPorExtenso(100)).toBe('um real');
    expect(reaisPorExtenso(1)).toBe('um centavo');
    expect(reaisPorExtenso(100000000)).toBe('um milhão de reais');
  });
});

describe('rateio', () => {
  it('não perde nem cria centavos', () => {
    const r = ratear(100, [
      { proprietarioId: 'a', percentual: 33.3333 },
      { proprietarioId: 'b', percentual: 33.3333 },
      { proprietarioId: 'c', percentual: 33.3334 },
    ]);
    expect([...r.values()].reduce((s, v) => s + v, 0)).toBe(100);
  });
  it('divide 60/40', () => {
    const r = ratear(386750, [{ proprietarioId: 'a', percentual: 60 }, { proprietarioId: 'b', percentual: 40 }]);
    expect(r.get('a')).toBe(232050);
    expect(r.get('b')).toBe(154700);
  });
  it('recusa percentuais que não somam 100', () => {
    expect(() => ratear(100, [{ proprietarioId: 'a', percentual: 90 }])).toThrow();
  });
});

describe('prestação de contas', () => {
  it('soma receitas, desconta despesas e fecha o líquido por proprietário', () => {
    const cotas = [{ proprietarioId: 'a', percentual: 60 }, { proprietarioId: 'b', percentual: 40 }];
    const p = montarPrestacoes(
      [{ descricao: 'Aluguel 01/2027', valorCentavos: 350000, cotas }],
      [
        { descricao: 'Reparo hidráulico', valorCentavos: 25000, cotas },
        { descricao: 'IPTU imóvel vago', valorCentavos: 10000, cotas: [{ proprietarioId: 'b', percentual: 100 }] },
      ],
    );
    const a = p.find((x) => x.proprietarioId === 'a')!;
    const b = p.find((x) => x.proprietarioId === 'b')!;
    expect(a).toMatchObject({ receitasCentavos: 210000, despesasCentavos: 15000, liquidoCentavos: 195000 });
    expect(b).toMatchObject({ receitasCentavos: 140000, despesasCentavos: 20000, liquidoCentavos: 120000 });
    expect(a.liquidoCentavos + b.liquidoCentavos).toBe(350000 - 35000);
  });
});

describe('recibo em PDF', () => {
  const dados = {
    numero: 12,
    tipoCobranca: 'aluguel' as const,
    competencia: '2027-02',
    inquilino: { nome: 'Inquilino Teste Ltda', documento: '00.000.000/0001-00' },
    imovel: { endereco: 'Rua Teste, 1 — Centro' },
    locadores: [{ nome: 'Locador Teste A', documento: '000.000.000-01' }, { nome: 'Locador Teste B', documento: '000.000.000-02' }],
    itens: [
      { tipo: 'aluguel' as const, descricao: 'Aluguel 02/2027', valorCentavos: 300000 },
      { tipo: 'multa' as const, descricao: 'Multa por atraso (10%)', valorCentavos: 30000 },
      { tipo: 'juros' as const, descricao: 'Juros de mora (1% a.m., 15 dias)', valorCentavos: 1500 },
    ],
    dataCredito: '2027-02-25',
    formaPagamento: 'PIX',
    identificacaoCredito: 'Bradesco, lançamento A001',
    emitidoEm: '2027-02-25',
    cidade: 'Salvador',
  };

  it('gera um PDF válido com o total discriminado', async () => {
    expect(totalRecibo(dados)).toBe(331500);
    const bytes = await gerarReciboPDF(dados);
    const lido = await PDFDocument.load(bytes);
    expect(lido.getPageCount()).toBe(1);
    expect(lido.getTitle()).toBe('Recibo de aluguel nº 12');
  });

  it('recusa condomínio dentro do recibo de aluguel', async () => {
    await expect(gerarReciboPDF({ ...dados, itens: [...dados.itens, { tipo: 'condominio' as const, descricao: 'Condomínio', valorCentavos: 50000 }] }))
      .rejects.toThrow(/recibo separado/);
  });

  it('emite recibo de condomínio separado, com título próprio', async () => {
    const bytes = await gerarReciboPDF({ ...dados, numero: 13, tipoCobranca: 'condominio',
      itens: [{ tipo: 'condominio', descricao: 'Condomínio 02/2027', valorCentavos: 50000 }, { tipo: 'multa', descricao: 'Multa (2%)', valorCentavos: 1000 }] });
    expect((await PDFDocument.load(bytes)).getTitle()).toBe('Recibo de condomínio nº 13');
  });

  it('recusa recibo sem discriminação', async () => {
    await expect(gerarReciboPDF({ ...dados, itens: [] })).rejects.toThrow();
  });
});

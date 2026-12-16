import { describe, expect, it } from 'vitest';
import { CalendarioBancario, feriadosBancariosNacionais, pascoa } from '../src/dominio/calendario';
import { calcularEncargos, RegrasEncargos } from '../src/dominio/encargos';
import { arredondar, formatarReais, textoParaCentavos } from '../src/dominio/dinheiro';
import { mesesCompletos } from '../src/dominio/datas';

describe('calendário bancário', () => {
  it('reproduz os 13 feriados bancários nacionais de 2026 divulgados pela Febraban', () => {
    const f = feriadosBancariosNacionais(2026);
    expect([...f.keys()].sort()).toEqual([
      '2026-01-01', '2026-02-16', '2026-02-17', '2026-04-03', '2026-04-21', '2026-05-01', '2026-06-04',
      '2026-09-07', '2026-10-12', '2026-11-02', '2026-11-15', '2026-11-20', '2026-12-25',
    ]);
  });

  it('calcula a Páscoa', () => {
    expect(pascoa(2026)).toBe('2026-04-05');
    expect(pascoa(2027)).toBe('2027-03-28');
  });

  it('prorroga vencimento em fim de semana e feriado', () => {
    const cal = new CalendarioBancario();
    expect(cal.ajustarVencimento('2027-01-10', 'prorroga')).toBe('2027-01-11'); // domingo → segunda
    expect(cal.ajustarVencimento('2026-02-16', 'prorroga')).toBe('2026-02-18'); // carnaval → quarta de cinzas
    expect(cal.ajustarVencimento('2027-01-10', 'antecipa')).toBe('2027-01-08');
    expect(cal.ajustarVencimento('2027-01-10', 'nenhuma')).toBe('2027-01-10');
  });

  it('respeita feriado local cadastrado', () => {
    const cal = new CalendarioBancario(['2027-07-02']);
    expect(cal.ehDiaUtil('2027-07-02')).toBe(false);
    expect(cal.proximoDiaUtil('2027-07-02')).toBe('2027-07-05');
  });
});

describe('dinheiro e datas', () => {
  it('arredonda meio centavo para cima', () => {
    expect(arredondar(10.5)).toBe(11);
    expect(arredondar(10.4999)).toBe(10);
  });
  it('formata e lê valores em reais', () => {
    expect(formatarReais(123456)).toBe('R$ 1.234,56');
    expect(textoParaCentavos('1.234,56')).toBe(123456);
    expect(textoParaCentavos('-89,9')).toBe(-8990);
    expect(textoParaCentavos('3500.00')).toBe(350000);
  });
  it('conta meses completos', () => {
    expect(mesesCompletos('2027-01-10', '2027-02-09')).toBe(0);
    expect(mesesCompletos('2027-01-10', '2027-02-10')).toBe(1);
    expect(mesesCompletos('2027-01-31', '2027-02-28')).toBe(1);
  });
});

const regrasBase: RegrasEncargos = {
  regraDiaUtil: 'prorroga',
  toleranciaDias: 0,
  multaPercentual: 10,
  jurosMensalPercentual: 1,
  jurosProRata: true,
  baseJuros: 'original',
  indiceCorrecao: 'nenhum',
  correcaoProRata: false,
};

const itens = [{ tipo: 'aluguel' as const, descricao: 'Aluguel', valorCentavos: 350000 }];
const T = { tipoCobranca: 'aluguel' as const };

describe('encargos', () => {
  it('sem encargos quando pago no vencimento prorrogado', () => {
    // 10/01/2027 é domingo; pagamento na segunda 11/01 está no prazo
    const r = calcularEncargos({ ...T, itens, vencimento: '2027-01-10', datasPagamento: ['2027-01-11'], regras: regrasBase });
    expect(r.emAtraso).toBe(false);
    expect(r.totalCentavos).toBe(350000);
  });

  it('respeita a tolerância do contrato', () => {
    const regras = { ...regrasBase, toleranciaDias: 3 };
    const r = calcularEncargos({ ...T, itens, vencimento: '2027-02-10', datasPagamento: ['2027-02-13'], regras });
    expect(r.emAtraso).toBe(false);
  });

  it('multa e juros pro rata sobre o total', () => {
    // vence quarta 10/02/2027, paga 25/02: 15 dias
    const r = calcularEncargos({ ...T, itens, vencimento: '2027-02-10', datasPagamento: ['2027-02-25'], regras: regrasBase });
    expect(r.diasAtraso).toBe(15);
    expect(r.multaCentavos).toBe(35000);        // 10% de 3.500,00
    expect(r.jurosCentavos).toBe(1750);         // 1% × 15/30 × 3.500,00
    expect(r.totalCentavos).toBe(386750);
  });

  it('multa de 2% e juros por mês iniciado', () => {
    const regras = { ...regrasBase, multaPercentual: 2, jurosProRata: false };
    const r = calcularEncargos({ ...T, itens, vencimento: '2027-02-10', datasPagamento: ['2027-03-20'], regras });
    expect(r.diasAtraso).toBe(38);
    expect(r.multaCentavos).toBe(7000);          // 2% de 3.500,00
    expect(r.jurosCentavos).toBe(7000);          // 1% × 2 meses × 3.500,00
  });

  it('correção por meses completos com índice informado', () => {
    const regras = { ...regrasBase, indiceCorrecao: 'IGPM' as const };
    const indice = { '2027-02': 0.5, '2027-03': 1.0 };
    const r = calcularEncargos({ ...T, itens, vencimento: '2027-02-10', datasPagamento: ['2027-04-12'], regras, indice });
    // 2 meses completos (10/02 → 10/04); fator 1,005 × 1,01 = 1,01505
    expect(r.correcaoCentavos).toBe(arredondar(350000 * 0.01505));
    expect(r.pendente).toBe(false);
  });

  it('fica pendente quando falta o índice oficial, sem estimar', () => {
    const regras = { ...regrasBase, indiceCorrecao: 'IPCA' as const };
    const r = calcularEncargos({ ...T, itens, vencimento: '2027-02-10', datasPagamento: ['2027-04-12'], regras, indice: { '2027-02': 0.3 } });
    expect(r.pendente).toBe(true);
    expect(r.mesesIndiceFaltando).toEqual(['2027-03']);
    expect(r.correcaoCentavos).toBe(0);
  });

  it('correção negativa não reduz o débito', () => {
    const regras = { ...regrasBase, indiceCorrecao: 'IGPM' as const };
    const r = calcularEncargos({ ...T, itens, vencimento: '2027-02-10', datasPagamento: ['2027-03-15'], regras, indice: { '2027-02': -0.8 } });
    expect(r.correcaoCentavos).toBe(0);
  });

  it('juros sobre o valor corrigido quando o contrato manda', () => {
    const regras = { ...regrasBase, indiceCorrecao: 'IGPM' as const, baseJuros: 'corrigido' as const };
    const r = calcularEncargos({ ...T, itens, vencimento: '2027-02-10', datasPagamento: ['2027-03-10'], regras, indice: { '2027-02': 2 } });
    expect(r.correcaoCentavos).toBe(7000);
    expect(r.jurosCentavos).toBe(arredondar((357000 * 1 * (28 / 30)) / 100));
  });

  it('correção pro rata do mês incompleto', () => {
    const regras = { ...regrasBase, indiceCorrecao: 'IPCA' as const, correcaoProRata: true };
    // 10/02 → 25/02: 0 meses completos, 15 dias de fevereiro (28 dias) com índice de fevereiro 1%
    const r = calcularEncargos({ ...T, itens, vencimento: '2027-02-10', datasPagamento: ['2027-02-25'], regras, indice: { '2027-02': 1 } });
    expect(r.correcaoCentavos).toBe(arredondar(350000 * 0.01 * (15 / 28)));
  });

  it('recusa misturar condomínio no cálculo do aluguel', () => {
    expect(() =>
      calcularEncargos({ ...T, itens: [...itens, { tipo: 'condominio', descricao: 'Condomínio', valorCentavos: 50000 }],
        vencimento: '2027-02-10', datasPagamento: ['2027-02-10'], regras: regrasBase }),
    ).toThrow(/não pode ser calculado junto/);
  });

  it('pagamento em partes: atraso contado até o último pagamento', () => {
    // vence 10/02; pagou parte em 12/02 e o restante em 25/02 → 15 dias de atraso, não 2
    const r = calcularEncargos({ ...T, itens, vencimento: '2027-02-10', datasPagamento: ['2027-02-25', '2027-02-12'], regras: regrasBase });
    expect(r.dataReferencia).toBe('2027-02-25');
    expect(r.diasAtraso).toBe(15);
    expect(r.jurosCentavos).toBe(1750);
  });

  it('condomínio com regras próprias, diferentes das do aluguel', () => {
    const regrasCondominio = { ...regrasBase, multaPercentual: 2, jurosProRata: true };
    const r = calcularEncargos({ tipoCobranca: 'condominio', itens: [{ tipo: 'condominio', descricao: 'Condomínio', valorCentavos: 50000 }],
      vencimento: '2027-02-10', datasPagamento: ['2027-02-25'], regras: regrasCondominio });
    expect(r.multaCentavos).toBe(1000);   // 2% de 500,00
    expect(r.jurosCentavos).toBe(250);    // 1% × 15/30 × 500,00
  });

  it('rejeita valor não inteiro', () => {
    expect(() =>
      calcularEncargos({ ...T, itens: [{ tipo: 'aluguel', descricao: 'x', valorCentavos: 10.5 }], vencimento: '2027-02-10', datasPagamento: ['2027-02-10'], regras: regrasBase }),
    ).toThrow();
  });
});

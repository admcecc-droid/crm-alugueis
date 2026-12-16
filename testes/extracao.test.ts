import { describe, expect, it } from 'vitest';
import { centavosDe, cnpjValido, cpfValido, dataISO, documentoValido, escolha, percentual, reaisCampo, valor } from '../src/extracao/normalizar';
import { ErroExtracao, lerResposta, limparChave, montarRequisicao } from '../src/extracao/cliente';
import { ferramentaExtracao, NOME_FERRAMENTA } from '../src/extracao/esquemas';

// Números de documento abaixo são exemplos fictícios que apenas passam no cálculo do dígito verificador.
describe('normalização dos dados extraídos', () => {
  it('valida CPF e CNPJ pelos dígitos verificadores', () => {
    expect(cpfValido('52998224725')).toBe('529.982.247-25');
    expect(cpfValido('529.982.247-24')).toBeNull();
    expect(cpfValido('111.111.111-11')).toBeNull();
    expect(cnpjValido('11222333000181')).toBe('11.222.333/0001-81');
    expect(cnpjValido('11.222.333/0001-80')).toBeNull();
    expect(documentoValido('11.222.333/0001-81')).toEqual({ doc: '11.222.333/0001-81', tipo: 'PJ' });
  });

  it('aceita só datas reais', () => {
    expect(dataISO('2027-01-31')).toBe('2027-01-31');
    expect(dataISO('31/01/2027')).toBe('2027-01-31');
    expect(dataISO('2027-02-30')).toBeNull();
    expect(dataISO('janeiro de 2027')).toBeNull();
  });

  it('converte valores em reais', () => {
    expect(centavosDe('3000.00')).toBe(300000);
    expect(centavosDe('3.000,00')).toBe(300000);
    expect(centavosDe(1156.15)).toBe(115615);
    expect(centavosDe('três mil')).toBeNull();
    expect(reaisCampo(300000)).toBe('3.000,00');
  });

  it('lê campo, percentual e opção sem inventar', () => {
    expect(valor({ valor: 'x', trecho: 'x', confianca: 'alta' })).toBe('x');
    expect(valor(null)).toBeNull();
    expect(percentual('10%')).toBe(10);
    expect(percentual(250)).toBeNull();
    expect(escolha('IGP-M', ['IGPM', 'IPCA', 'INPC', 'nenhum'] as const)).toBe('IGPM');
    expect(escolha('seguro fiança', ['caucao', 'fianca', 'seguro_fianca'] as const)).toBe('seguro_fianca');
    expect(escolha('qualquer', ['pix', 'boleto'] as const)).toBeNull();
  });
});

describe('requisição à API de leitura', () => {
  const pdf = { nome: 'contrato.pdf', tipoMime: 'application/pdf', bytes: new Uint8Array([37, 80, 68, 70]) };
  const foto = { nome: 'pag2.jpg', tipoMime: 'image/jpeg', bytes: new Uint8Array([255, 216, 255]) };

  it('monta PDF e fotos na ordem, com ferramenta obrigatória', () => {
    const r = montarRequisicao('contrato_locacao', [pdf, foto]);
    expect(r.model).toBe('claude-haiku-5-5');
    expect(r.messages[0].content.map((c: { type: string }) => c.type)).toEqual(['document', 'image', 'text']);
    expect(r.tool_choice).toEqual({ type: 'tool', name: NOME_FERRAMENTA });
    expect(r.system).toContain('Nunca invente');
  });

  it('recusa formato não aceito e excesso de tamanho', () => {
    expect(() => montarRequisicao('cpf', [{ nome: 'a.tiff', tipoMime: 'image/tiff', bytes: new Uint8Array(1) }])).toThrow(ErroExtracao);
    expect(() => montarRequisicao('cpf', [{ ...foto, bytes: new Uint8Array(6 * 1024 * 1024) }])).toThrow(/5 MB/);
    expect(() => montarRequisicao('cpf', [])).toThrow();
  });

  it('o esquema do contrato exige todos os campos (ausentes voltam null)', () => {
    const f = ferramentaExtracao('contrato_locacao');
    expect(f.input_schema.required).toContain('multa_percentual');
    expect(f.input_schema.required).toContain('locadores');
    expect(f.input_schema.required).toContain('observacoes');
  });

  it('aproveita só a chave quando o terminal cola lixo junto', () => {
    expect(limparChave('\u001b[200~sk-ant-api03-AbC_d-9\u001b[201~\r\n')).toBe('sk-ant-api03-AbC_d-9');
    expect(limparChave('  sk-ant-xyz  ')).toBe('sk-ant-xyz');
    expect(limparChave('chave errada')).toBeNull();
    expect(limparChave(undefined)).toBeNull();
  });

  it('lê a resposta da ferramenta e recusa resposta sem dados', () => {
    expect(lerResposta({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: NOME_FERRAMENTA, input: { nome: { valor: 'A', trecho: 'A', confianca: 'alta' } } }] }))
      .toEqual({ nome: { valor: 'A', trecho: 'A', confianca: 'alta' } });
    expect(() => lerResposta({ stop_reason: 'end_turn', content: [{ type: 'text' }] })).toThrow(ErroExtracao);
    expect(() => lerResposta({ stop_reason: 'max_tokens', content: [{ type: 'tool_use', name: NOME_FERRAMENTA, input: {} }] })).toThrow(/longo demais/);
  });
});

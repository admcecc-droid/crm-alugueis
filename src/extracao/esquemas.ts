// Esquemas de extração por tipo de documento.
// Cada campo volta com: valor (ou null), o trecho literal do documento de onde saiu e a confiança.
// Regra central: o agente NUNCA inventa. Campo que não aparece no documento volta com valor null.

export type Confianca = 'alta' | 'media' | 'baixa';
export interface Campo<T = string> {
  valor: T | null;
  trecho: string | null;     // cópia literal do documento
  confianca: Confianca;
}

export type TipoDocumento =
  | 'contrato_locacao' | 'aditivo' | 'documento_identidade' | 'cpf' | 'cnh' | 'comprovante_residencia'
  | 'cartao_cnpj' | 'contrato_social' | 'comprovante_renda' | 'matricula_imovel' | 'iptu' | 'laudo_vistoria' | 'outro';

export const NOMES_DOCUMENTO: Record<TipoDocumento, string> = {
  contrato_locacao: 'Contrato de locação', aditivo: 'Aditivo de contrato', documento_identidade: 'RG / documento de identidade',
  cpf: 'CPF', cnh: 'CNH', comprovante_residencia: 'Comprovante de residência', cartao_cnpj: 'Cartão CNPJ',
  contrato_social: 'Contrato social', comprovante_renda: 'Comprovante de renda', matricula_imovel: 'Matrícula do imóvel',
  iptu: 'Carnê ou certidão de IPTU', laudo_vistoria: 'Laudo de vistoria', outro: 'Outro documento',
};

const campo = (descricao: string, tipo: 'string' | 'number' = 'string') => ({
  type: 'object',
  description: descricao,
  properties: {
    valor: { type: [tipo, 'null'] },
    trecho: { type: ['string', 'null'], description: 'Trecho copiado literalmente do documento que contém o valor. null se o valor for null.' },
    confianca: { type: 'string', enum: ['alta', 'media', 'baixa'] },
  },
  required: ['valor', 'trecho', 'confianca'],
});

const pessoaContrato = {
  type: 'object',
  properties: {
    nome: { type: 'string' },
    documento: { type: ['string', 'null'], description: 'CPF ou CNPJ como aparece no documento' },
    tipo_pessoa: { type: 'string', enum: ['PF', 'PJ'] },
    percentual: { type: ['number', 'null'], description: 'Participação do locador no aluguel, se o contrato disser' },
    trecho: { type: 'string', description: 'Trecho literal que identifica esta parte' },
  },
  required: ['nome', 'documento', 'tipo_pessoa', 'trecho'],
};

const CAMPOS_PESSOA = {
  nome: campo('Nome completo da pessoa ou razão social da empresa'),
  cpf: campo('CPF, no formato do documento'),
  cnpj: campo('CNPJ, no formato do documento'),
  rg: campo('Número do RG ou registro geral'),
  orgao_emissor: campo('Órgão emissor e UF do documento'),
  data_nascimento: campo('Data de nascimento no formato AAAA-MM-DD'),
  data_emissao: campo('Data de emissão do documento no formato AAAA-MM-DD'),
  validade: campo('Data de validade no formato AAAA-MM-DD'),
  endereco: campo('Endereço completo (logradouro, número, complemento, bairro)'),
  cep: campo('CEP'),
  cidade: campo('Cidade'),
  uf: campo('UF com duas letras'),
  email: campo('E-mail'),
  telefone: campo('Telefone com DDD'),
  renda_mensal: campo('Renda ou salário mensal em reais, com ponto decimal, ex.: 4500.00', 'string'),
  socios: campo('Sócios ou administradores, separados por ponto e vírgula (contrato social ou cartão CNPJ)'),
};

const CAMPOS_CONTRATO = {
  locadores: { type: 'array', items: pessoaContrato, description: 'Todos os locadores (proprietários) identificados no contrato' },
  locatarios: { type: 'array', items: pessoaContrato, description: 'Todos os locatários (inquilinos)' },
  fiadores: { type: 'array', items: pessoaContrato, description: 'Fiadores ou avalistas, se houver' },
  imovel_endereco: campo('Endereço completo do imóvel locado'),
  imovel_matricula: campo('Matrícula do imóvel, se citada'),
  finalidade: campo('residencial ou comercial'),
  inicio: campo('Data de início da locação, AAAA-MM-DD'),
  fim: campo('Data de término da locação, AAAA-MM-DD'),
  prazo_meses: campo('Prazo em meses', 'number'),
  valor_aluguel: campo('Valor mensal do aluguel em reais com ponto decimal, ex.: 3000.00'),
  dia_vencimento: campo('Dia do mês de vencimento do aluguel', 'number'),
  forma_pagamento: campo('pix, boleto ou deposito'),
  banco: campo('Banco indicado para pagamento'),
  conta: campo('Agência e conta indicadas'),
  chave_pix: campo('Chave PIX indicada'),
  multa_percentual: campo('Multa moratória por atraso no aluguel, em %', 'number'),
  juros_mensal_percentual: campo('Juros de mora ao mês, em %', 'number'),
  juros_pro_rata: campo('O contrato manda calcular juros pro rata dia? sim ou nao'),
  indice_correcao: campo('Índice de correção monetária de valores em atraso: IGPM, IPCA, INPC ou nenhum'),
  tolerancia_dias: campo('Dias de carência ou tolerância para pagamento sem encargos', 'number'),
  indice_reajuste: campo('Índice de reajuste anual: IGPM, IPCA, INPC ou nenhum'),
  mes_reajuste: campo('Mês do reajuste, de 1 a 12, quando dedutível do texto (ex.: aniversário do contrato)', 'number'),
  dia_util: campo('Regra para vencimento em dia não útil: prorroga, antecipa ou nenhuma'),
  garantia_tipo: campo('caucao, fianca, seguro_fianca, cessao_fiduciaria_quotas ou nenhuma'),
  garantia_valor: campo('Valor da garantia em reais com ponto decimal'),
  garantia_detalhe: campo('Apólice, conta da caução ou descrição da garantia'),
  condominio_valor: campo('Valor do condomínio cobrado junto com o aluguel, se houver, com ponto decimal'),
  iptu_valor: campo('Valor mensal do IPTU cobrado junto com o aluguel, se houver, com ponto decimal'),
  outras_taxas: campo('Outras taxas cobradas junto com o aluguel, com valores'),
  encargos_condominio_multa: campo('Multa por atraso do condomínio em %, se o contrato der regra própria', 'number'),
  encargos_condominio_juros: campo('Juros por atraso do condomínio em % ao mês, se o contrato der regra própria', 'number'),
  clausulas: {
    type: 'array',
    description: 'Lista das cláusulas do contrato',
    items: {
      type: 'object',
      properties: { numero: { type: 'string' }, assunto: { type: 'string' }, resumo: { type: 'string', description: 'Resumo fiel em até 2 frases' } },
      required: ['numero', 'assunto', 'resumo'],
    },
  },
  data_assinatura: campo('Data de assinatura, AAAA-MM-DD'),
  cidade_foro: campo('Foro eleito'),
};

const CAMPOS_IMOVEL = {
  endereco: campo('Endereço completo do imóvel'),
  matricula: campo('Número da matrícula'),
  cartorio: campo('Cartório de registro'),
  inscricao_iptu: campo('Inscrição imobiliária / IPTU'),
  proprietarios: campo('Proprietários atuais com CPF/CNPJ e fração, separados por ponto e vírgula'),
  area: campo('Área do imóvel'),
  valor_iptu_anual: campo('Valor anual do IPTU com ponto decimal'),
};

export function camposDoTipo(tipo: TipoDocumento): Record<string, unknown> {
  if (tipo === 'contrato_locacao' || tipo === 'aditivo') return CAMPOS_CONTRATO;
  if (tipo === 'matricula_imovel' || tipo === 'iptu') return CAMPOS_IMOVEL;
  if (tipo === 'laudo_vistoria' || tipo === 'outro') {
    return {
      resumo: campo('Resumo fiel do documento em até 5 frases'),
      data: campo('Data principal do documento, AAAA-MM-DD'),
      partes: campo('Pessoas ou empresas citadas, com documento quando houver'),
    };
  }
  return CAMPOS_PESSOA;
}

export const NOME_FERRAMENTA = 'registrar_dados_extraidos';

export function ferramentaExtracao(tipo: TipoDocumento) {
  const props = { ...camposDoTipo(tipo), observacoes: { type: 'string', description: 'Problemas de leitura: páginas ilegíveis, rasuras, campos divergentes entre páginas' } };
  return {
    name: NOME_FERRAMENTA,
    description: 'Registra os dados lidos do documento. Campo ausente ou ilegível vai com valor null.',
    input_schema: { type: 'object', properties: props, required: Object.keys(props) },
  };
}

export function instrucoesExtracao(tipo: TipoDocumento): string {
  return [
    `Você extrai dados de um documento brasileiro do tipo "${NOMES_DOCUMENTO[tipo]}" para um sistema de gestão de locações.`,
    'As páginas vêm como imagens ou PDF, possivelmente fotografadas ou escaneadas.',
    'Regras obrigatórias:',
    '1. Nunca invente, deduza ou complete dados. Se a informação não estiver escrita no documento, use valor null e trecho null.',
    '2. Em "trecho", copie literalmente o texto do documento que comprova o valor.',
    '3. Confiança "alta" só quando o texto está nítido e inequívoco; "media" quando há leitura difícil; "baixa" quando houver dúvida real.',
    '4. Datas em AAAA-MM-DD. Valores em reais com ponto decimal (3000.00). Percentuais só o número (10 para 10%).',
    '5. Se o mesmo dado aparece diferente em lugares distintos, use o da cláusula específica e registre a divergência em "observacoes".',
    `Responda chamando a ferramenta ${NOME_FERRAMENTA}.`,
  ].join('\n');
}

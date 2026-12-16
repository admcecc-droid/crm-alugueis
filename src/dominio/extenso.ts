// Valor por extenso em reais, para o recibo.

const UNIDADES = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze',
  'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const DEZENAS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CENTENAS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos',
  'oitocentos', 'novecentos'];

function ate999(n: number): string {
  if (n === 0) return '';
  if (n === 100) return 'cem';
  const c = Math.floor(n / 100);
  const resto = n % 100;
  const partes: string[] = [];
  if (c) partes.push(CENTENAS[c]);
  if (resto) {
    if (resto < 20) partes.push(UNIDADES[resto]);
    else {
      const d = Math.floor(resto / 10);
      const u = resto % 10;
      partes.push(u ? `${DEZENAS[d]} e ${UNIDADES[u]}` : DEZENAS[d]);
    }
  }
  return partes.join(' e ');
}

const ESCALAS: [string, string][] = [
  ['', ''],
  ['mil', 'mil'],
  ['milhão', 'milhões'],
  ['bilhão', 'bilhões'],
];

/** Número inteiro por extenso (até 999 bilhões). */
export function inteiroPorExtenso(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n >= 1e12) throw new Error(`Número fora do intervalo: ${n}`);
  if (n === 0) return 'zero';
  const grupos: number[] = [];
  let x = n;
  while (x > 0) {
    grupos.push(x % 1000);
    x = Math.floor(x / 1000);
  }
  const partes: { texto: string; valor: number }[] = [];
  for (let i = grupos.length - 1; i >= 0; i--) {
    const g = grupos[i];
    if (!g) continue;
    let texto: string;
    if (i === 0) texto = ate999(g);
    else if (i === 1) texto = g === 1 ? 'mil' : `${ate999(g)} mil`;
    else texto = `${ate999(g)} ${g === 1 ? ESCALAS[i][0] : ESCALAS[i][1]}`;
    partes.push({ texto, valor: g });
  }
  // "e" antes do último grupo quando ele é menor que 100 ou centena exata;
  // entre as classes de milhão/bilhão e a seguinte, sem "e", usa-se vírgula ("um milhão, mil e cem").
  let r = partes[0].texto;
  for (let k = 1; k < partes.length; k++) {
    const p = partes[k];
    const ultimo = k === partes.length - 1;
    const usaE = ultimo && (p.valor < 100 || p.valor % 100 === 0);
    const anteriorEhMilhao = /milh|bilh/.test(partes[k - 1].texto);
    r += usaE ? ` e ${p.texto}` : anteriorEhMilhao ? `, ${p.texto}` : ` ${p.texto}`;
  }
  return r;
}

export function reaisPorExtenso(centavos: number): string {
  if (!Number.isInteger(centavos) || centavos < 0) throw new Error('Valor inválido');
  const reais = Math.floor(centavos / 100);
  const cent = centavos % 100;
  const partes: string[] = [];
  if (reais) {
    const txt = inteiroPorExtenso(reais);
    const de = reais % 1_000_000 === 0 ? ' de' : '';
    partes.push(`${txt}${de} ${reais === 1 ? 'real' : 'reais'}`);
  }
  if (cent) partes.push(`${inteiroPorExtenso(cent)} ${cent === 1 ? 'centavo' : 'centavos'}`);
  if (!partes.length) return 'zero real';
  return partes.join(' e ');
}

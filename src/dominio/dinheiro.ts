// Dinheiro sempre em centavos inteiros.

/** Arredonda para o centavo mais próximo; meio centavo sobe (valores não negativos). */
export function arredondar(valor: number): number {
  if (valor < 0) return -arredondar(-valor);
  return Math.floor(valor + 0.5 + 1e-9);
}

export function formatarReais(centavos: number): string {
  const negativo = centavos < 0;
  const abs = Math.abs(centavos);
  const reais = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cent = String(abs % 100).padStart(2, '0');
  return `${negativo ? '-' : ''}R$ ${reais},${cent}`;
}

/** Converte '1.234,56', '1234.56' ou '-89,90' em centavos. */
export function textoParaCentavos(texto: string): number {
  let t = texto.trim().replace(/R\$\s?/, '').replace(/\s/g, '');
  if (!t) throw new Error('Valor vazio');
  const temVirgula = t.includes(',');
  if (temVirgula) t = t.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d{1,2})?$/.test(t)) throw new Error(`Valor inválido: ${texto}`);
  const [inteiro, frac = ''] = t.replace('-', '').split('.');
  const c = Number(inteiro) * 100 + Number(frac.padEnd(2, '0'));
  return t.startsWith('-') ? -c : c;
}

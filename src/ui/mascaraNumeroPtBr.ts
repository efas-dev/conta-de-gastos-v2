/**
 * Máscara de número pt-BR para os campos do form de rendimentos: ponto de milhar, vírgula
 * decimal, e (quando pedido) sinal de menos. Funções puras — o componente só aplica o
 * resultado no `value` controlado e reposiciona o cursor.
 */

export interface OpcoesMascaraNumeroPtBr {
  /** Conta corrente pode ser negativa (cheque especial); aplicações, não. */
  permitirNegativo?: boolean
  /** Casas decimais máximas depois da vírgula. Default 2 (centavos). */
  casasDecimais?: number
}

const CASAS_DECIMAIS_PADRAO = 2

function nucleoSignificativo(texto: string): string {
  return texto.replace(/[^\d,+\-−]/g, '')
}

function formatarMilhar(digitos: string): string {
  const semZeros = digitos.replace(/^0+(?=\d)/, '')
  return semZeros.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/**
 * Interpreta o texto bruto (digitado ou colado) e devolve as partes que a máscara formata.
 * Ponto é milhar quando há vírgula ou agrupamento `1.234`; ponto decimal (`1234.56`) vira
 * vírgula para a exibição pt-BR.
 */
function partirNumero(
  texto: string,
  permitirNegativo: boolean,
): { negativo: boolean; inteiro: string; decimal: string | null; temVirgula: boolean } {
  let limpo = texto.trim().replace(/^R\$\s*/i, '')
  let negativo = false

  if (permitirNegativo && (limpo.startsWith('-') || limpo.startsWith('−'))) {
    negativo = true
    limpo = limpo.slice(1)
  }

  limpo = limpo.replace(/[^\d.,]/g, '')

  const temVirgula = limpo.includes(',')
  let inteiroBruto: string
  let decimalBruto: string | null = null

  if (temVirgula) {
    const [antes, ...resto] = limpo.split(',')
    inteiroBruto = antes.replace(/\./g, '')
    decimalBruto = resto.join('').replace(/\D/g, '')
  } else if (/^\d{1,3}(\.\d{3})+$/.test(limpo.replace(/[^\d.]/g, '')) && limpo.includes('.')) {
    inteiroBruto = limpo.replace(/\./g, '')
  } else if (/^\d+\.\d{1,2}$/.test(limpo)) {
    const [antes, depois] = limpo.split('.')
    inteiroBruto = antes
    decimalBruto = depois
  } else {
    inteiroBruto = limpo.replace(/\./g, '')
  }

  const inteiro = inteiroBruto.replace(/\D/g, '')
  return {
    negativo,
    inteiro,
    decimal: decimalBruto,
    temVirgula: temVirgula || decimalBruto !== null,
  }
}

/**
 * Formata um número para o campo: `1234,5` → `1.234,5`; `1234` → `1.234`. Mantém a vírgula
 * recém-digitada (`1.234,`) para o usuário continuar os centavos. Texto sem dígito devolve
 * `''`, ou `'-'` quando o negativo é permitido e o usuário só digitou o sinal.
 */
export function mascararNumeroPtBr(texto: string, opcoes: OpcoesMascaraNumeroPtBr = {}): string {
  const permitirNegativo = opcoes.permitirNegativo ?? false
  const casasDecimais = opcoes.casasDecimais ?? CASAS_DECIMAIS_PADRAO

  if (texto.trim() === '') return ''

  const soSinal = permitirNegativo && /^\s*[-−]\s*$/.test(texto)
  if (soSinal) return '-'

  const { negativo, inteiro, decimal, temVirgula } = partirNumero(texto, permitirNegativo)

  if (inteiro === '' && !temVirgula) {
    return negativo ? '-' : ''
  }

  const inteiroFmt = formatarMilhar(inteiro === '' ? '0' : inteiro)
  let resultado = inteiroFmt

  if (temVirgula) {
    const dec = (decimal ?? '').slice(0, casasDecimais)
    resultado += `,${dec}`
  }

  return negativo ? `-${resultado}` : resultado
}

/**
 * Máscara do campo "aplicações": cada termo separado por `+` recebe a máscara de número.
 * Preserva `+` no fim (`1.000+`) para o usuário seguir somando.
 */
export function mascararSomaInlinePtBr(texto: string): string {
  if (texto === '') return ''

  return texto
    .split('+')
    .map((termo) => (termo.trim() === '' ? '' : mascararNumeroPtBr(termo)))
    .join('+')
}

/**
 * Quando o usuário apaga só um separador de milhar, o browser remove o ponto e a máscara o
 * recoloca — o backspace parece travado. Esta função detecta essa edição e apaga também o
 * dígito imediatamente à esquerda do separador.
 */
export function ajustarEdicaoSeparador(anterior: string, novo: string): string {
  if (novo.length >= anterior.length) return novo
  if (nucleoSignificativo(novo) !== nucleoSignificativo(anterior)) return novo

  let i = 0
  const limite = Math.min(anterior.length, novo.length)
  while (i < limite && anterior[i] === novo[i]) i += 1

  if (i > 0 && /\d/.test(novo[i - 1] ?? '')) {
    return novo.slice(0, i - 1) + novo.slice(i)
  }
  if (/\d/.test(novo[i] ?? '')) {
    return novo.slice(0, i) + novo.slice(i + 1)
  }
  return novo
}

/** Quantos dígitos, vírgulas e `+` existem antes do cursor — âncora para reposicioná-lo. */
export function contarSignificativosAntes(texto: string, cursor: number): number {
  let n = 0
  const limite = Math.max(0, Math.min(cursor, texto.length))
  for (let i = 0; i < limite; i += 1) {
    if (/[\d,+]/.test(texto[i])) n += 1
  }
  return n
}

/** Posição do cursor depois de `quantidade` caracteres significativos no texto mascarado. */
export function cursorAposSignificativos(texto: string, quantidade: number): number {
  if (quantidade <= 0) {
    return texto.startsWith('-') ? 1 : 0
  }

  let n = 0
  for (let i = 0; i < texto.length; i += 1) {
    if (/[\d,+]/.test(texto[i])) {
      n += 1
      if (n >= quantidade) return i + 1
    }
  }
  return texto.length
}

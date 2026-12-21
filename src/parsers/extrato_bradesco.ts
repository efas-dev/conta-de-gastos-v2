import type { Lancamento, ResultadoParse } from '../types'
import { parsearLinhaCsv } from './csv'
import { ErroArquivoNaoReconhecido } from './extrato_nubank'
import { atribuirIds } from './idSerial'

/**
 * Cabeçalho da tabela do extrato de conta corrente do Bradesco (CSV `;`).
 * O arquivo real não traz a palavra "Bradesco"; o discriminador é este header
 * (e, em conjunto, a linha de metadados `Extrato de: Ag: … | Conta: …`).
 * Os acentos dependem da decodificação (`decodificar.ts`) — o parser recebe
 * texto já em Unicode.
 */
const CABECALHO =
  'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)'

/**
 * Metadados da primeira linha: `Extrato de: Ag: 0001 | Conta: 123456-7;;;;;`.
 * Aceita `Agência:` / `Agencia:` e espaçamento irregular.
 */
const METADADOS = /^Extrato de:\s*Ag(?:[eê]ncia)?\.?:.+\|\s*Conta:/i

/** Fim do extrato principal: disclaimer e a seção `Lançamentos periódicos`. */
const FIM_DO_EXTRATO = /^(?:Os dados acima tem como base|Lan[cç]amentos peri[oó]dicos)/i

const COL_DATA = 0
const COL_HISTORICO = 1
const COL_CREDITO = 3
const COL_DEBITO = 4
const COLUNAS = 6

const DATA_BR = /^(\d{2})\/(\d{2})\/(\d{4})$/
const VALOR_BR = /^-?\d{1,3}(?:\.\d{3})*,\d{2}$|^-?\d+,\d{2}$/

function linhasDoArquivo(conteudo: string): string[] {
  return conteudo.replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n')
}

function ehCabecalho(linha: string): boolean {
  return linha.trim() === CABECALHO
}

function ehMetadados(linha: string): boolean {
  return METADADOS.test(linha.trim())
}

/**
 * Aceita o extrato Bradesco pelo cabeçalho distintivo nas primeiras linhas,
 * ou pela combinação metadados + cabeçalho. Não depende da palavra "Bradesco".
 */
function aceita(conteudo: string): boolean {
  const linhas = linhasDoArquivo(conteudo)
  const primeiras = linhas.slice(0, 20)
  if (primeiras.some(ehCabecalho)) return true

  const primeiraNaoVazia = linhas.find((linha) => linha.trim())
  return Boolean(primeiraNaoVazia && ehMetadados(primeiraNaoVazia) && linhas.some(ehCabecalho))
}

/** `dd/mm/aaaa` → `YYYY-MM-DD`, ou null se a data não existe. */
function dataIso(dataStr: string): string | null {
  const casado = DATA_BR.exec(dataStr.trim())
  if (!casado) return null
  const iso = `${casado[3]}-${casado[2]}-${casado[1]}`
  const data = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(data.getTime()) || data.toISOString().slice(0, 10) !== iso) return null
  return iso
}

/** Número pt-BR (`2.500,00`, `-60,00`). Célula vazia ou só espaço → null. */
function numeroBr(texto: string): number | null {
  const limpo = texto.trim()
  if (!limpo) return null
  if (!VALOR_BR.test(limpo)) return null
  const valor = Number(limpo.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(valor) ? valor : null
}

/**
 * Crédito e débito vêm em colunas separadas, ambos positivos no export típico;
 * a coluna não usada traz um espaço ou fica vazia. Débito com minus (variante)
 * continua débito: o sinal da coluna manda, o minus extra não inverte.
 * Zero conta como coluna vazia.
 */
function valorDe(creditoStr: string, debitoStr: string): number | null {
  const credito = numeroBr(creditoStr)
  const debito = numeroBr(debitoStr)
  const temCredito = credito !== null && credito !== 0
  const temDebito = debito !== null && debito !== 0

  if (temCredito && temDebito) return null
  if (temCredito) return Math.abs(credito)
  if (temDebito) return -Math.abs(debito)
  return null
}

function ehLinhaDeSaldoOuTotal(historico: string): boolean {
  const texto = historico.trim().toLowerCase()
  return texto === 'saldo anterior' || texto === 'total'
}

/**
 * Parseia o extrato de conta corrente do Bradesco em lançamentos.
 *
 * - Transcrição = Histórico (Docto. distingue linhas iguais no mesmo dia e
 *   não entra na chave do dicionário).
 * - Sem deduplicação: duas linhas com o mesmo dia, histórico e valor, mas
 *   Docto. diferente, viram dois lançamentos.
 * - Para no disclaimer / `Lançamentos periódicos`; ignora `;;;;;`,
 *   `Saldo Anterior`, `Total` e linhas sem data de movimento.
 */
function parsear(conteudo: string): ResultadoParse {
  const linhas = linhasDoArquivo(conteudo)
  const indiceCabecalho = linhas.findIndex(ehCabecalho)
  if (indiceCabecalho === -1) {
    throw new ErroArquivoNaoReconhecido(
      `Cabeçalho não reconhecido. Esperado: "${CABECALHO}"`,
    )
  }

  const lancamentos: Omit<Lancamento, 'id'>[] = []
  let linhasIgnoradas = 0

  for (let i = 0; i < indiceCabecalho; i++) {
    if (linhas[i].trim()) linhasIgnoradas++
  }
  linhasIgnoradas++ // cabeçalho

  for (let i = indiceCabecalho + 1; i < linhas.length; i++) {
    const linha = linhas[i].trim()
    if (!linha) continue
    if (FIM_DO_EXTRATO.test(linha)) break

    const campos = parsearLinhaCsv(linha, ';')
    if (campos.length < COLUNAS) {
      linhasIgnoradas++
      continue
    }

    const data = dataIso(campos[COL_DATA])
    const historico = campos[COL_HISTORICO].trim()
    if (!data || !historico || ehLinhaDeSaldoOuTotal(historico)) {
      linhasIgnoradas++
      continue
    }

    const valor = valorDe(campos[COL_CREDITO], campos[COL_DEBITO])
    if (valor === null) {
      linhasIgnoradas++
      continue
    }

    lancamentos.push({
      fonte: 'extrato_bradesco',
      data,
      transcricao: historico,
      valor: Math.round(valor * 100) / 100,
      iniciais: '',
      natureza: '',
      descricao: '',
    })
  }

  return { lancamentos: atribuirIds(lancamentos), linhasIgnoradas, excluidosPendentes: [] }
}

export const extratoBradesco = { aceita, parsear }

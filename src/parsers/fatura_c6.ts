import type { Lancamento, ResultadoParse } from '../types'
import { normalizarParaBusca } from '../dominio/normalizacao'
import { parsearLinhaCsv } from './csv'
import type { ContextoParse } from './contexto'
import { atribuirIds } from './idSerial'

/**
 * Cabeçalho da fatura de cartão do C6 (CSV `;`, sem preâmbulo).
 * Nome no cartão, final do cartão, categoria, valor em US$ e cotação não
 * entram no lançamento: a categoria do banco não é natureza, e o valor usado
 * é sempre `Valor (em R$)`.
 */
const CABECALHO =
  'Data de Compra;Nome no Cartão;Final do Cartão;Categoria;Descrição;Parcela;Valor (em US$);Cotação (em R$);Valor (em R$)'

const TITULO_PAGAMENTO = normalizarParaBusca('Inclusao de Pagamento')

const COL_DATA = 0
const COL_DESCRICAO = 4
const COL_PARCELA = 5
const COL_VALOR_REAIS = 8
const COLUNAS = 9

/** Vencimento impresso só no nome do arquivo: `Fatura_AAAA-MM-DD.csv`. */
const VENCIMENTO_NO_NOME = /Fatura_(\d{4})-(\d{2})-(\d{2})/i

function linhasDoArquivo(conteudo: string): string[] {
  return conteudo.replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n')
}

function aceita(conteudo: string): boolean {
  const primeira = linhasDoArquivo(conteudo).find((linha) => linha.trim())
  return primeira?.trim() === CABECALHO
}

function dataIso(dataStr: string): string | null {
  const casado = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dataStr.trim())
  if (!casado) return null
  const iso = `${casado[3]}-${casado[2]}-${casado[1]}`
  const data = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(data.getTime()) || data.toISOString().slice(0, 10) !== iso) return null
  return iso
}

function numero(texto: string): number | null {
  const limpo = texto.trim()
  if (!/^-?\d+(?:\.\d+)?$/.test(limpo)) return null
  const valor = Number(limpo)
  return Number.isFinite(valor) ? valor : null
}

function limparTexto(texto: string): string {
  return texto.replace(/\s+/g, ' ').trim()
}

function mesAnterior(mes: string): string {
  const ano = Number(mes.slice(0, 4))
  const mesNumero = Number(mes.slice(5, 7))
  return mesNumero === 1 ? `${ano - 1}-12` : `${ano}-${String(mesNumero - 1).padStart(2, '0')}`
}

function vencimentoDoNome(nomeArquivo: string | undefined): string | null {
  if (!nomeArquivo) return null
  const casado = nomeArquivo.match(VENCIMENTO_NO_NOME)
  if (!casado) return null
  return dataIso(`${casado[3]}/${casado[2]}/${casado[1]}`)
}

/**
 * Data da linha, com a mesma regra de parcela antiga da fatura Itaú.
 *
 * No C6 `Data de Compra` é a data da compra original: uma parcela 6/10 traz
 * um mês bem anterior ao da fatura. Compra no mês do vencimento ou no mês
 * anterior permanece com a data da compra (é o ciclo corrente, como a fatura
 * Nubank já entrega). O que é mais antigo recebe a data de vencimento — lida
 * do nome `Fatura_AAAA-MM-DD` — para cair no fechamento desta fatura. Sem
 * vencimento no nome, o mês de referência da tela cumpre o mesmo papel
 * (`YYYY-MM-01`). Sem nenhum dos dois, a data da compra fica como está.
 */
function dataEfetiva(dataCompra: string, contexto: ContextoParse | undefined): string {
  const vencimento = vencimentoDoNome(contexto?.nomeArquivo)
  const mesFatura = vencimento
    ? vencimento.slice(0, 7)
    : contexto?.mesReferencia && /^\d{4}-\d{2}$/.test(contexto.mesReferencia)
      ? contexto.mesReferencia
      : null
  if (!mesFatura) return dataCompra

  const mesCompra = dataCompra.slice(0, 7)
  if (mesCompra === mesFatura || mesCompra === mesAnterior(mesFatura)) return dataCompra
  return vencimento ?? `${mesFatura}-01`
}

/**
 * `Única` não entra na transcrição. `n/m` vira o sufixo `Parcela n/m`, o
 * mesmo texto que a fatura Nubank já traz no título e que o dicionário
 * mascara (`Parcela #/m`) para juntar as parcelas do mesmo plano.
 */
function transcricaoDe(descricao: string, parcela: string): string {
  const texto = limparTexto(descricao)
  const parcelaLimpa = parcela.trim()
  if (!parcelaLimpa || normalizarParaBusca(parcelaLimpa) === 'unica') return texto
  return `${texto} - Parcela ${parcelaLimpa}`
}

/**
 * Parseia a fatura de cartão do C6.
 *
 * Sinal, igual à fatura Nubank e à fatura Itaú: o arquivo traz compra
 * positiva e pagamento/estorno negativo; no app o débito é negativo, então
 * o sinal é invertido (compra → negativo, estorno → positivo, pagamento da
 * fatura → positivo).
 *
 * "Inclusao de Pagamento" entra em `lancamentos` com
 * `origemEspecial: 'pagamento-recebido'` — a mesma marca de "Pagamento
 * recebido" (Nubank) e "Pagamento Debito Automatico" (Itaú), para a
 * detecção já existente propor a remoção. Estorno não é pagamento e não
 * recebe a marca. Nada é descartado em silêncio: `excluidosPendentes` fica
 * vazio.
 */
function parsear(conteudo: string, contexto?: ContextoParse): ResultadoParse {
  const lancamentos: Omit<Lancamento, 'id'>[] = []
  let linhasIgnoradas = 0
  let cabecalhoVisto = false

  for (const bruta of linhasDoArquivo(conteudo)) {
    const linha = bruta.trim()
    if (!linha) continue
    if (!cabecalhoVisto && linha === CABECALHO) {
      cabecalhoVisto = true
      continue
    }

    const campos = parsearLinhaCsv(linha, ';')
    if (campos.length < COLUNAS) {
      linhasIgnoradas++
      continue
    }

    const dataCompra = dataIso(campos[COL_DATA])
    const valorArquivo = numero(campos[COL_VALOR_REAIS])
    if (!dataCompra || valorArquivo === null) {
      linhasIgnoradas++
      continue
    }

    const descricao = limparTexto(campos[COL_DESCRICAO])
    const transcricao = transcricaoDe(campos[COL_DESCRICAO], campos[COL_PARCELA])
    // A marca olha a descrição do banco, não a transcrição já com "Parcela n/m".
    const origemEspecial: Lancamento['origemEspecial'] =
      normalizarParaBusca(descricao) === TITULO_PAGAMENTO ? 'pagamento-recebido' : undefined

    lancamentos.push({
      fonte: 'fatura_c6_cc',
      data: dataEfetiva(dataCompra, contexto),
      transcricao,
      valor: Math.round(-valorArquivo * 100) / 100,
      iniciais: '',
      natureza: '',
      descricao: '',
      ...(origemEspecial ? { origemEspecial } : {}),
    })
  }

  return { lancamentos: atribuirIds(lancamentos), linhasIgnoradas, excluidosPendentes: [] }
}

export const faturaC6 = { aceita, parsear }

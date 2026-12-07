import type { Lancamento, ResultadoParse } from '../types'
import { parsearLinhaCsv } from './csv'
import { ErroArquivoNaoReconhecido } from './extrato_nubank'
import { atribuirIds } from './idSerial'

/**
 * Cabeçalho da tabela do extrato de conta corrente do C6.
 * O arquivo traz um preâmbulo de 8 linhas antes desta; a detecção procura o
 * cabeçalho nas primeiras linhas, não a posição fixa.
 */
const CABECALHO =
  'Data Lançamento,Data Contábil,Título,Descrição,Entrada(R$),Saída(R$),Saldo do Dia(R$)'

/**
 * Data usada no lançamento: a **Data Contábil**.
 *
 * Os outros extratos (Nubank, Itaú, Inter, BB) têm uma data só, e ela já é a
 * data em que o movimento entra no período do extrato. O C6 separa o
 * lançamento da data contábil, e as duas divergem nos dois sentidos (fim de
 * semana, compensação). O saldo do dia e o intervalo impresso no preâmbulo
 * ("Extrato de … a …") seguem a data contábil — é ela que decide em qual mês
 * o valor efetivamente mexeu na conta. A data de lançamento ficaria de fora
 * dessa janela.
 *
 * `Saldo do Dia` é repetido em todas as linhas do mesmo dia contábil e não
 * entra no lançamento. O valor é Entrada − Saída. O arquivo real pode ter o
 * último saldo divergindo da soma das linhas; este parser não confere nem
 * ajusta nada por causa disso.
 */
const COL_DATA_CONTABIL = 1
const COL_TITULO = 2
const COL_DESCRICAO = 3
const COL_ENTRADA = 4
const COL_SAIDA = 5
const COLUNAS = 7

function linhasDoArquivo(conteudo: string): string[] {
  return conteudo.replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n')
}

function aceita(conteudo: string): boolean {
  return linhasDoArquivo(conteudo)
    .slice(0, 20)
    .some((linha) => linha.trim() === CABECALHO)
}

/** `dd/mm/aaaa` → `YYYY-MM-DD`, ou null se a data não existe. */
function dataIso(dataStr: string): string | null {
  const casado = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dataStr.trim())
  if (!casado) return null
  const iso = `${casado[3]}-${casado[2]}-${casado[1]}`
  const data = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(data.getTime()) || data.toISOString().slice(0, 10) !== iso) return null
  return iso
}

/** Número com ponto decimal, sem milhar (`200.00`, `0.00`). */
function numero(texto: string): number | null {
  const limpo = texto.trim()
  if (!/^-?\d+(?:\.\d+)?$/.test(limpo)) return null
  const valor = Number(limpo)
  return Number.isFinite(valor) ? valor : null
}

function limparTexto(texto: string): string {
  return texto.replace(/\s+/g, ' ').trim()
}

/**
 * Título e descrição juntos, no mesmo formato "verbo - detalhe" do Inter e do BB.
 * Quando a descrição repete o título (comum no Pix) ou vem vazia (IOF, juros),
 * fica só o título — a chave do dicionário não carrega a frase duas vezes.
 */
function transcricaoDe(titulo: string, descricao: string): string {
  const tituloLimpo = limparTexto(titulo)
  const descricaoLimpa = limparTexto(descricao)
  if (!descricaoLimpa || descricaoLimpa === tituloLimpo) return tituloLimpo
  return `${tituloLimpo} - ${descricaoLimpa}`
}

function parsear(conteudo: string): ResultadoParse {
  const linhas = linhasDoArquivo(conteudo)
  const indiceCabecalho = linhas.findIndex((linha) => linha.trim() === CABECALHO)
  if (indiceCabecalho === -1) {
    throw new ErroArquivoNaoReconhecido(
      `Cabeçalho não reconhecido. Esperado: "${CABECALHO}"`,
    )
  }

  const lancamentos: Omit<Lancamento, 'id'>[] = []
  let linhasIgnoradas = 0

  for (let i = indiceCabecalho + 1; i < linhas.length; i++) {
    const linha = linhas[i].trim()
    if (!linha) continue

    const campos = parsearLinhaCsv(linha)
    if (campos.length < COLUNAS) {
      linhasIgnoradas++
      continue
    }

    const data = dataIso(campos[COL_DATA_CONTABIL])
    const entrada = numero(campos[COL_ENTRADA])
    const saida = numero(campos[COL_SAIDA])
    if (!data || entrada === null || saida === null) {
      linhasIgnoradas++
      continue
    }

    // Entrada e Saída já vêm com o sinal separado. O saldo do dia (última
    // coluna) não é lido: não vira lançamento e não reconcilia a soma.
    const valor = Math.round((entrada - saida) * 100) / 100

    lancamentos.push({
      fonte: 'extrato_c6',
      data,
      transcricao: transcricaoDe(campos[COL_TITULO], campos[COL_DESCRICAO]),
      valor,
      iniciais: '',
      natureza: '',
      descricao: '',
    })
  }

  return { lancamentos: atribuirIds(lancamentos), linhasIgnoradas, excluidosPendentes: [] }
}

export const extratoC6 = { aceita, parsear }

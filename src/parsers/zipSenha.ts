import {
  configure,
  ERR_INVALID_PASSWORD,
  TextWriter,
  Uint8ArrayReader,
  ZipReader,
} from '@zip.js/zip.js'

// CSV de extrato/fatura cabe na memória da aba. Sem worker, a biblioteca não
// precisa de um script extra servido à parte — e a senha não atravessa uma
// fronteira de thread. Nada aqui persiste a senha: ela só existe no argumento
// da chamada e não entra em mensagem de erro.
configure({ useWebWorkers: false })

/** Senha rejeitada pelo ZIP. A mensagem não repete a senha tentada. */
export class ErroSenhaZip extends Error {
  constructor() {
    super('Senha incorreta.')
    this.name = 'ErroSenhaZip'
  }
}

/** Bytes que não são um ZIP legível. */
export class ErroZipInvalido extends Error {
  constructor() {
    super('ZIP inválido.')
    this.name = 'ErroZipInvalido'
  }
}

/** ZIP aberto, mas sem nenhum `.csv` ou `.txt`. */
export class ErroZipSemCsv extends Error {
  constructor() {
    super('ZIP sem CSV.')
    this.name = 'ErroZipSemCsv'
  }
}

export interface CsvExtraido {
  /** Nome do CSV dentro do ZIP, sem diretório. */
  nomeArquivo: string
  texto: string
}

function nomeBase(filename: string): string {
  const base = filename.split(/[/\\]/).filter(Boolean).pop() ?? ''
  if (!base || base === '.' || base === '..') throw new ErroZipSemCsv()
  return base
}

function senhaIncorreta(erro: unknown): boolean {
  return erro instanceof Error && erro.message === ERR_INVALID_PASSWORD
}

/**
 * `true` quando alguma entrada de arquivo do ZIP está criptografada.
 * Ler o diretório central não exige senha. ZIP ilegível lança `ErroZipInvalido`.
 */
export async function zipExigeSenha(bytes: Uint8Array): Promise<boolean> {
  const leitor = new ZipReader(new Uint8ArrayReader(bytes))
  try {
    const entradas = await leitor.getEntries()
    return entradas.some((entrada) => !entrada.directory && entrada.encrypted)
  } catch (erro) {
    if (erro instanceof ErroZipSemCsv) throw erro
    throw new ErroZipInvalido()
  } finally {
    await leitor.close()
  }
}

/**
 * Extrai o primeiro `.csv` ou `.txt` do ZIP.
 *
 * Roda inteiramente no navegador. `senha` só é necessária quando a entrada
 * está criptografada (ZipCrypto ou AES); senha errada lança `ErroSenhaZip`.
 * ZIP sem esses arquivos lança `ErroZipSemCsv`.
 */
export async function extrairCsvDoZip(bytes: Uint8Array, senha?: string): Promise<CsvExtraido> {
  const leitor = new ZipReader(new Uint8ArrayReader(bytes))
  try {
    const entradas = await leitor.getEntries()
    const arquivos = entradas.filter((entrada) => !entrada.directory && !entrada.filename.startsWith('__MACOSX/'))
    const csvs = arquivos.filter((entrada) => /\.(csv|txt)$/i.test(nomeBase(entrada.filename)))
    const escolhido = csvs[0]
    if (!escolhido || escolhido.directory) throw new ErroZipSemCsv()

    const texto = await escolhido.getData(
      new TextWriter(),
      escolhido.encrypted ? { password: senha ?? '' } : undefined,
    )
    return { nomeArquivo: nomeBase(escolhido.filename), texto }
  } catch (erro) {
    if (erro instanceof ErroZipSemCsv) throw erro
    if (senhaIncorreta(erro)) throw new ErroSenhaZip()
    throw new ErroZipInvalido()
  } finally {
    await leitor.close()
  }
}

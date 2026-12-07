/**
 * Contexto opcional de um parse de texto.
 *
 * O contrato `Parser` continua chamável com só o conteúdo. Quem conhece o
 * arquivo de origem (a tela de upload, o pipeline) repassa o nome e o mês
 * escolhido para o parser que precisar — hoje a fatura C6, cujo vencimento
 * só existe no nome `Fatura_AAAA-MM-DD`.
 */
export interface ContextoParse {
  /** Nome do CSV (o arquivo solto ou o CSV interno do ZIP). */
  nomeArquivo?: string
  /** Mês de referência escolhido na tela, `YYYY-MM`. */
  mesReferencia?: string
}

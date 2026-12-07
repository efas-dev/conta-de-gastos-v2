// ADR: see Docs/specs/fundacao-operacoes.adr.md
// ADR: see Docs/specs/fatura-itau-xlsx.adr.md
// ADR: see Docs/specs/dicionario-chave-canonica.adr.md
import {
  produzirLancamentos,
  gerarAPartirDosRevisados,
  computarNomeArquivo,
  reproduzirAvisos,
} from './PipelineState'
import { lerNaturezas } from '../excel/reader/leitor'
import { decodificarCsv } from '../parsers/decodificar'
import type { Aviso, DicEntry, Lancamento, NaturezaRica } from '../types'

/**
 * Lê um arquivo CSV/TXT como texto, decodificando o encoding de forma robusta.
 *
 * Não usa `File.text()` (que assume UTF-8): alguns bancos exportam em ISO-8859-1
 * (ex.: Banco do Brasil), e a decodificação com fallback (`decodificarCsv`)
 * evita acentos corrompidos. Ver `parsers/decodificar.ts`.
 *
 * Task T11 (spec `fundacao-operacoes`): extraído de `App.tsx` — usado tanto pelo
 * upload (`processarArquivos`, permanece em `App.tsx`) quanto por `handleProduzir`
 * (abaixo).
 */
export async function lerTextoArquivo(arquivo: File): Promise<string> {
  const bytes = new Uint8Array(await arquivo.arrayBuffer())
  return decodificarCsv(bytes)
}

/**
 * Constrói um `Aviso` informativo dispensável para os avisos legados migrados ao
 * canal único (sheet `PainelLateral`/aba Avisos, D18 do ADR `inspecao-proposta-conciliacao`
 * — Task T9). Convive com o canal legado `avisos: string[]` (`addAviso`/`clearAvisos`)
 * nos call-sites que ainda o alimentam — este helper só adiciona a via nova.
 *
 * Task T11 (spec `fundacao-operacoes`): extraído de `App.tsx` — usado tanto pelo
 * upload (`processarArquivos`, permanece em `App.tsx`) quanto por `handleProduzir`
 * (abaixo).
 */
export function criarAvisoInformativo(id: string, origem: string, mensagem: string): Aviso {
  return {
    id,
    tipo: 'informativo',
    origem,
    mensagem,
    alvo: [],
    permanece: [],
    estado: 'pendente',
  }
}

/** Dependências de `handleProduzir` — estado/setters do `App.tsx` que a Etapa 1 precisa. */
export interface DepsHandleProduzir {
  csvArquivos: File[]
  dicEntries: DicEntry[]
  iniciais: string
  nomeUsuario: string
  mesEscolhido: string
  addAviso: (mensagem: string) => void
  adicionarAvisosAcionaveis: (avisos: Aviso[]) => void
  /**
   * Ação do avisosSlice (T09) que zera `avisosAcionaveis` por inteiro — chamada por
   * `reproduzirAvisos` (política D8) antes de re-rodar o registry. Task T14: novo campo,
   * único jeito de o cutover ficar OBSERVÁVEL em produção (sem ele, `reproduzirAvisos`
   * não tem como limpar o canal real do store).
   */
  limparAvisos: () => void
  setLancamentos: (lancamentos: Lancamento[]) => void
  setNaturezasRicas: (naturezas: NaturezaRica[]) => void
  setNaturezasValidas: (siglas: string[]) => void
  setModeloBytes: (bytes: Uint8Array | null) => void
}

/**
 * Etapa 1 — Parse + enriquecimento.
 *
 * Lê CSV como texto, carrega dicionário opcional como bytes,
 * busca Modelo.xlsx, chama `produzirLancamentos` e povoa o store.
 * Também lê `lerNaturezas` do modelo e grava `naturezasValidas` no store.
 *
 * Task T11 (spec `fundacao-operacoes`): extraído de `App.tsx::handleProduzir`.
 * Task T14 (spec `fundacao-operacoes`): cutover — as detecções diretas de
 * valor-pendente/pagamento-recebido/conciliação foram substituídas por uma única
 * chamada a `reproduzirAvisos` (política D8/T09: zera `avisosAcionaveis` e roda os 5
 * detectores do registry sobre `todosLancamentos`).
 */
export async function handleProduzir(deps: DepsHandleProduzir): Promise<void> {
  const {
    csvArquivos,
    dicEntries,
    iniciais,
    nomeUsuario,
    mesEscolhido,
    addAviso,
    adicionarAvisosAcionaveis,
    limparAvisos,
    setLancamentos,
    setNaturezasRicas,
    setNaturezasValidas,
    setModeloBytes,
  } = deps

  // Task T9 (spec `fatura-itau-xlsx`, Decisão 6 do ADR): antes desta task, `csvArquivos` só
  // recebia extratos CSV/TXT — uma fatura `.xlsx` reconhecida nunca entrava aqui (ficava fora
  // da lista em `TelaImportacao.tsx`), então uma seleção só de fatura sempre batia este retorno
  // antecipado. Agora `TelaImportacao.tsx` também acumula a fatura reconhecida na mesma lista,
  // e esta checagem — inalterada — já basta: fatura sozinha deixa a lista com 1 item, não 0.
  if (csvArquivos.length === 0) return

  let modelo: Uint8Array
  try {
    // BASE_URL resolve o subcaminho do GitHub Pages ('/' em dev)
    const resp = await fetch(`${import.meta.env.BASE_URL}Modelo.xlsx`)
    // `fetch` só REJEITA em falha de rede — um 404/500 resolve normalmente, com o HTML da página
    // de erro no corpo. Sem esta checagem o `catch` abaixo nunca via nada: `modeloBytes` ficava
    // com o HTML, `lerNaturezas` engolia a exceção do zip inválido e devolvia `[]`
    // (`src/excel/reader/leitor.ts`), e o app seguia com a colinha vazia e um Modelo que só
    // falharia na exportação — sem um único aviso. O `throw` cai no mesmo caminho de erro já
    // existente, sem uma segunda mensagem para o usuário decifrar.
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} ao buscar Modelo.xlsx`)
    }
    modelo = new Uint8Array(await resp.arrayBuffer())
  } catch (err) {
    console.error('[handlersPipeline] Falha ao carregar Modelo.xlsx:', err)
    const mensagem = 'Erro ao carregar Modelo.xlsx: verifique o servidor'
    addAviso(mensagem)
    adicionarAvisosAcionaveis([
      criarAvisoInformativo(crypto.randomUUID(), 'erro-modelo-xlsx', mensagem),
    ])
    return
  }

  // Cada arquivo é parseado independentemente (pode ser de banco/formato
  // diferente — `detectar` roda por arquivo) e os lançamentos são concatenados
  // na ordem dos arquivos selecionados. O dicionário (dicEntries do store,
  // carregado pelo upload unificado) e as naturezas são os mesmos para todos.
  const todosLancamentos: Lancamento[] = []
  for (const arquivo of csvArquivos) {
    // Task T9 (spec `fatura-itau-xlsx`): arquivo `.xlsx` reconhecido (fatura de primeira
    // classe, já roteada por `TelaImportacao.tsx`) é lido como bytes, não texto —
    // `produzirLancamentos` decide o pipeline (binário × texto) pelo tipo do valor recebido
    // (`Uint8Array` × `string`), sem exigir nenhum parâmetro extra de "tipo de arquivo".
    const ehXlsx = arquivo.name.toLowerCase().endsWith('.xlsx')
    const entrada: string | Uint8Array = ehXlsx
      ? new Uint8Array(await arquivo.arrayBuffer())
      : await lerTextoArquivo(arquivo)
    const { lancamentos: lans, avisos: avs } = produzirLancamentos(
      entrada,
      dicEntries,
      iniciais,
      [],
      adicionarAvisosAcionaveis,
      mesEscolhido,
      arquivo.name,
    )
    todosLancamentos.push(...lans)
    for (const av of avs) {
      addAviso(`${arquivo.name}: ${av}`)
    }

    // Task T7 (spec `fatura-itau-xlsx`, Decisão 9 do ADR): um arquivo `.xlsx` só chega a
    // `csvArquivos` (e portanto a este loop) depois de já ter sido reconhecido por algum
    // `parsersBinarios[i].aceita` (T8/T9) — o que nenhum parser binário reconhece nunca sai do
    // estado local de `TelaImportacao.tsx` e mantém apenas o aviso `xlsx-nao-reconhecido`
    // existente. Logo, `ehXlsx && lans.length === 0` aqui significa exatamente "reconhecido, mas
    // a tabela não produziu nenhum lançamento" — sinal distinto de "não reconhecido", sem exigir
    // nenhum campo novo em `ResultadoParse` (KISS).
    if (ehXlsx && lans.length === 0) {
      const mensagem = `${arquivo.name}: fatura reconhecida, mas nenhum lançamento foi extraído`
      addAviso(mensagem)
      adicionarAvisosAcionaveis([
        criarAvisoInformativo(crypto.randomUUID(), 'fatura-reconhecida-sem-lancamentos', mensagem),
      ])
    }
  }

  // Task T14 (spec `fundacao-operacoes`): cutover para o registry — política D8 (T09):
  // `reproduzirAvisos` zera `avisosAcionaveis` por inteiro (incluindo decisões de rodadas
  // anteriores E os informativos já emitidos acima nesta mesma rodada, ex.: "linhas
  // ignoradas" — D8 não filtra por origem/rodada, ver Test List de T09) e roda os 5
  // detectores registrados (`src/dominio/registry.ts`: valor-pendente, pagamento-recebido,
  // conciliação, investimento, transferência interna) sobre `todosLancamentos` já
  // concatenado. Substitui as 3 chamadas legadas diretas
  // (`detectarValorPendente`/`detectarPagamentoRecebido`/`detectarConciliacao`) e o
  // remapeamento manual de índice que viviam aqui — o wrapper de conciliação do registry
  // (`registry.ts::detectarConciliacaoRegistry`) já reproduz essa mesma lógica de
  // classificação/agrupamento/remapeamento (ver iteração-log de T06).
  reproduzirAvisos(
    todosLancamentos,
    nomeUsuario || undefined,
    mesEscolhido,
    limparAvisos,
    adicionarAvisosAcionaveis,
    // Spec `dicionario-chave-canonica`: o dicionário carregado alimenta o detector
    // `classificacao-similaridade`, que propõe (nunca aplica) classificação para linhas que o
    // casamento por chave não resolveu.
    dicEntries,
  )

  // Parseia naturezas uma única vez e deriva ambos os campos (D2 do ADR colinha-naturezas).
  const ricas = lerNaturezas(modelo)

  setLancamentos(todosLancamentos)
  setNaturezasRicas(ricas)
  // `naturezasValidas` derivado das siglas — sem parse adicional (D2 do ADR colinha-naturezas).
  // `App.tsx` original chamava `useAppStore.setState(...)` diretamente; aqui o módulo de
  // pipeline recebe `setNaturezasValidas` como dependência explícita para não acoplar a
  // `useAppStore` (mesma disciplina de `PipelineState.ts`, que também não conhece o store).
  setNaturezasValidas(ricas.map((n) => n.sigla))

  setModeloBytes(modelo)
}

/** Dependências de `handleGerar` — estado/refs do `App.tsx` que a Etapa 3 precisa. */
export interface DepsHandleGerar {
  modeloBytes: Uint8Array | null
  lancamentos: Lancamento[]
  iniciais: string
  dicEntries: DicEntry[]
  mesEscolhido: string
  /**
   * Saldo final do mês anterior lido do .xlsx importado (`lerSaldoAnterior`/B5).
   * Vai para B4 do gerado — o saldo INICIAL do mês (item 49 do TODO).
   * `null` quando o usuário não carregou o .xlsx do mês passado.
   */
  saldoAnterior: number | null
  anchorRef: { current: HTMLAnchorElement | null }
  marcarLimpo: () => void
}

/**
 * Etapa 3 — Aprendizado do dicionário + geração do .xlsx.
 *
 * Chama `gerarAPartirDosRevisados` com os lançamentos revisados do store,
 * cria o Blob, dispara o download via `<a download>` e revoga o objectURL
 * imediatamente — zero-retenção (invariante do projeto).
 *
 * Task T11 (spec `fundacao-operacoes`): extraído de `App.tsx::handleGerar`,
 * comportamento preservado byte-a-byte.
 */
export function handleGerar(deps: DepsHandleGerar): void {
  const {
    modeloBytes,
    lancamentos,
    iniciais,
    dicEntries,
    mesEscolhido,
    saldoAnterior,
    anchorRef,
    marcarLimpo,
  } = deps

  if (!modeloBytes || lancamentos.length === 0) return

  const xlsxBytes = gerarAPartirDosRevisados(
    modeloBytes,
    iniciais,
    lancamentos,
    dicEntries,
    mesEscolhido,
    saldoAnterior,
  )

  // `.slice()` materializa Uint8Array<ArrayBuffer> puro a partir do
  // Uint8Array<ArrayBufferLike> do fflate — necessário para BlobPart no TS ≥ 5.7.
  const blob = new Blob([xlsxBytes.slice()], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  // Nome pelo mês de REFERÊNCIA (mesma autoridade de B3/Ref.), nunca pela data
  // do primeiro lançamento — que numa fatura é do mês anterior (daria M-1).
  const nome = computarNomeArquivo(lancamentos, iniciais, mesEscolhido)

  const url = URL.createObjectURL(blob)
  const a = anchorRef.current
  if (!a) return
  a.href = url
  a.download = nome
  a.click()
  marcarLimpo() // seta sujo=false imediatamente após exportação — D6 do ADR
  URL.revokeObjectURL(url) // revoke imediato — zero-retenção
}

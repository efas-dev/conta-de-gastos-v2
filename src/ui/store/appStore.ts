// ADR: see Docs/specs/grid-revisao.adr.md
// ADR: see Docs/specs/grid-ux-filtros.adr.md
// ADR: see Docs/specs/colinha-naturezas.adr.md
// ADR: see Docs/specs/avisos-acionaveis.adr.md
// ADR: see Docs/specs/fundacao-operacoes.adr.md
// ADR: see Docs/specs/rendimentos.adr.md

import { create } from 'zustand'
import { enablePatches, produceWithPatches, applyPatches, type Patch } from 'immer'
import type { Lancamento, DicEntry, NaturezaRica } from '../../types'
import { ratearSplit, type AlvoSplit } from '../../dominio/split'
import { corrigirNatureza } from '../../dominio/natureza'
import { interpretarValorMonetario } from '../../dominio/normalizacao'
import { detectarReplicacao, type SugestaoReplicacao } from '../../dominio/replicacao'
import { validarLinha } from '../../dominio/validacao'
import { defaultMes, FONTE_MANUAL } from '../../dominio/mes'
import { atribuirIds } from '../../parsers/idSerial'
import {
  criarAvisosSlice,
  estadoInicialAvisos,
  type AcoesAvisosSlice,
  type EstadoAvisosSlice,
} from './avisosSlice'

// NaturezaRica importado de ../../types (unificado em T3 — D2 do ADR colinha-naturezas)

/**
 * Habilita o suporte a patches do Immer (necessário para undo por patches — D3 do ADR).
 * Chamado uma vez no carregamento do módulo — idempotente.
 */
enablePatches()

// ---------------------------------------------------------------------------
// Campos editáveis na grid (D7 do ADR grid-revisao)
// ---------------------------------------------------------------------------

/**
 * Campos de Lancamento que o usuário pode editar na grid.
 * Fonte, Data e Transcrição são somente leitura (D7 do ADR grid-revisao).
 */
export type CampoEditavel = 'iniciais' | 'natureza' | 'descricao' | 'valor'

/**
 * Colunas somente leitura — não podem ser preenchidas por preencherIntervalo.
 * Decisão D14 do ADR grid-ux-filtros: fill handle aplica só nas colunas editáveis.
 */
const COLUNAS_SOMENTE_LEITURA = new Set(['fonte', 'data', 'transcricao'])

// ---------------------------------------------------------------------------
// Tipos de filtro/ordenação (D7 e D9 do ADR grid-ux-filtros)
// ---------------------------------------------------------------------------

/** Colunas que podem ser usadas para ordenação visual (todas as colunas da grid). */
export type ColunaOrdenavel = keyof Pick<
  Lancamento,
  'fonte' | 'data' | 'transcricao' | 'valor' | 'natureza' | 'iniciais' | 'descricao'
>

/** Direção da ordenação. */
export type DirecaoOrdenacao = 'asc' | 'desc'

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

/** Estado completo do store de UI. */
export interface EstadoApp {
  /** Lançamentos parseados + enriquecidos, editáveis na grid. */
  lancamentos: Lancamento[]
  /** Iniciais do usuário logado (padrão para novos lançamentos). */
  iniciais: string
  /**
   * Saldo do mês anterior, lido de B5 da aba Extrato do xlsx-dicionário
   * (`lerSaldoAnterior`). `null` quando não há xlsx carregado ou a leitura
   * falhou. Consumido pelo cálculo do rendimento (spec rendimentos, Task 5).
   */
  saldoAnterior: number | null
  /** Nome do usuário para detecção de Pix nominais. */
  nomeUsuario: string
  /** Naturezas válidas lidas do Modelo.xlsx (aba Naturezas B3:B32). */
  naturezasValidas: string[]
  /** Naturezas com dados ricos (sigla, nome, descrição) lidas do Modelo.xlsx. */
  naturezasRicas: NaturezaRica[]
  /** Entradas do dicionário lidas do .xlsx anterior. */
  dicEntries: DicEntry[]
  /** Mensagens de aviso acumuladas para exibição. */
  avisos: string[]
  /**
   * Estado do módulo de avisos acionáveis (Decisão 5 do ADR `avisos-acionaveis`) —
   * central de propostas/informativos consultável separadamente do array legado
   * `avisos: string[]` acima. Namespace escolhido para não colidir com esse campo
   * legado: o slice próprio (`avisosSlice.ts`) declara `avisos: Aviso[]` no seu
   * contrato isolado; aqui ele é exposto como sub-objeto para coexistir com o
   * legado sem renomeá-lo (fora de escopo desta task — ver `App.tsx`/`AvisoList.tsx`,
   * Task 6). Fora do histórico de undo/redo do grid (ver `EstadoMutavel` abaixo):
   * `aplicar`/`desfazer` têm seu próprio mecanismo de reversão.
   */
  avisosAcionaveis: EstadoAvisosSlice
  /**
   * Pilha de undo. Cada entrada guarda os patches diretos e inversos de uma
   * mutação, permitindo tanto desfazer (aplicar `inversas`) quanto refazer
   * (reaplicar `diretas`). A última posição é a mutação mais recente.
   */
  historico: EntradaHistorico[]
  /**
   * Pilha de redo. Recebe as entradas desempilhadas de `historico` pelo `undo`;
   * é zerada por qualquer nova mutação (uma edição nova invalida o redo).
   */
  futuro: EntradaHistorico[]
  /** Arquivo CSV selecionado pelo usuário (null = nenhum). */
  csvArquivo: File | null
  /**
   * Flag de estado "sujo": `true` quando há mutações não exportadas.
   * Liga em qualquer chamada de `mutarComHistorico` e em `setLancamentos`
   * com array não-vazio. Desliga via `marcarLimpo()` (chamado após exportação).
   * Fica fora de `EstadoMutavel` para não ser afetada por patches de undo/redo
   * (D6 do ADR — flag sujo).
   */
  sujo: boolean

  /**
   * Sugestão de replicar a classificação recém-dada para linhas de transcrição
   * idêntica ainda sem Natureza (item 36). `null` quando não há sugestão ativa.
   * Passa incólume pelas mutações (nunca é mexida dentro de um recipe); limpa em
   * undo/redo, aplicar/dispensar e `setLancamentos`. Hint de UI — fora do histórico.
   */
  sugestaoReplicacao: SugestaoReplicacao | null

  // -------------------------------------------------------------------------
  // Slice de filtro/ordenação — D7, D9 do ADR grid-ux-filtros
  // Fora do histórico de undo/redo: filtro é navegação, não edição de dados.
  // -------------------------------------------------------------------------

  /** Fontes selecionadas para filtro; array vazio = sem filtro por fonte. */
  filtroFontes: string[]
  /** Naturezas selecionadas para filtro; array vazio = sem filtro por natureza. */
  filtroNaturezas: string[]
  /**
   * Quando true, exibe apenas os lançamentos que `validarLinha`
   * (`src/dominio/validacao.ts`) considera pendentes — exatamente os que a
   * `ToolbarRevisao` conta em "X de Y classificados" (item 39.2 do TODO).
   */
  filtroSoIncompletos: boolean
  /** Coluna usada para ordenação; null = ordem original dos parsers (D5). */
  ordenacaoColuna: ColunaOrdenavel | null
  /** Direção da ordenação ativa. */
  ordenacaoDirecao: DirecaoOrdenacao

  // -------------------------------------------------------------------------
  // Seletores derivados — D7 do ADR grid-ux-filtros
  // Recalculados reativamente; não entram no historico.
  // -------------------------------------------------------------------------

  /**
   * Subconjunto de `lancamentos` que passa pelos filtros e ordenação ativos.
   * Usado pela grid em vez de `lancamentos` para exibir a visão filtrada.
   * A exportação NUNCA usa este seletor (D4 do ADR grid-ux-filtros).
   */
  lancamentosVisiveis: Lancamento[]

  /**
   * Mapa de tradução: posição visual (índice em `lancamentosVisiveis`) →
   * posição real (índice em `lancamentos`).
   * Permite que `onCellEdited` e `preencherIntervalo` encontrem o lançamento
   * correto mesmo com filtro ativo (D14 do ADR grid-ux-filtros).
   */
  mapaIndiceVisualReal: number[]
}

/** Entrada de histórico: patches diretos (redo) e inversos (undo) de uma mutação. */
export interface EntradaHistorico {
  diretas: Patch[]
  inversas: Patch[]
}

/**
 * Sub-estado que pode ser mutado via `produceWithPatches`.
 * Exclui `historico`/`futuro` porque são gerenciados fora do ciclo de patches.
 * Exclui `sujo` para que patches de undo/redo não restaurem o flag (D6).
 * Exclui os campos de filtro/ordenação e seletores derivados porque são
 * navegação, não dados — não devem entrar no histórico (D9 do ADR grid-ux-filtros).
 */
type EstadoMutavel = Omit<
  EstadoApp,
  | 'historico'
  | 'futuro'
  | 'sujo'
  | 'filtroFontes'
  | 'filtroNaturezas'
  | 'filtroSoIncompletos'
  | 'ordenacaoColuna'
  | 'ordenacaoDirecao'
  | 'lancamentosVisiveis'
  | 'mapaIndiceVisualReal'
  | 'avisosAcionaveis'
>

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/** Actions expostas pelo store. */
export interface AcoesApp extends AcoesAvisosSlice {
  /**
   * Edita um campo editável de um lançamento na posição `indice`.
   *
   * Para o campo `valor`, valida que o resultado é um número finito
   * antes de aplicar a mutação (D7 do ADR — edição de Valor é numérica).
   * Empilha os patches inversos em `historico` para permitir undo.
   */
  editarCelula: (indice: number, campo: CampoEditavel, valor: string | number) => void

  /**
   * Remove o lançamento na posição `indice`.
   * Empilha os patches inversos em `historico`.
   */
  excluirLinha: (indice: number) => void

  /**
   * Move o lançamento na posição `indice` uma posição para cima ou para baixo.
   * Sem efeito se `indice` já estiver no limite do array.
   * Empilha os patches inversos em `historico`.
   */
  moverLinha: (indice: number, direcao: 'cima' | 'baixo') => void

  /**
   * Insere uma linha em branco `'acima'` ou `'abaixo'` da posição `indice` (item 38 do TODO).
   *
   * Uma única entrada no `historico` — um Ctrl+Z apaga a linha inteira, como no
   * `aplicarSplit`, que é o outro caso de mutação que muda a contagem de linhas.
   *
   * A linha nasce com `fonte: 'manual'` (ver `FONTE_MANUAL`, `src/dominio/mes.ts`), id serial
   * novo, valor `0`, iniciais da sessão e `data` no primeiro dia de `mesRef`.
   *
   * Ela nasce sem natureza, então aparece no filtro "só incompletos" da grid. No contador
   * "X de Y classificados" e no aviso do modal de exportação, porém, ela NÃO conta como pendente
   * enquanto estiver totalmente vazia: os dois usam `validarLinha` (`src/dominio/validacao.ts`),
   * que só cobra natureza de linha que já tem dados. Vira pendente no instante em que o usuário
   * digita um valor ou uma transcrição — verificado no app em 2026-09-09.
   *
   * @param indice - Índice REAL (não visual) da linha de referência.
   * @param posicao - `'acima'` ou `'abaixo'` da linha de referência.
   * @param mesRef - Mês de referência (`YYYY-MM`); ausente ou malformado cai em `defaultMes()`.
   */
  inserirLinha: (indice: number, posicao: 'acima' | 'abaixo', mesRef?: string) => void

  /**
   * Substitui o lançamento na posição `indice` pelo resultado de
   * `ratearSplit(lancamento, alvos)` — pode expandir de 1 para N linhas.
   * Empilha os patches inversos em `historico`.
   */
  aplicarSplit: (indice: number, alvos: AlvoSplit[]) => void

  /**
   * Reverte a última mutação aplicando os patches inversos do Immer.
   * Move a entrada do topo do `historico` para o `futuro` (para permitir redo).
   * Sem efeito se o histórico estiver vazio.
   */
  undo: () => void

  /**
   * Refaz a última mutação desfeita, reaplicando os patches diretos.
   * Move a entrada do topo do `futuro` de volta para o `historico`.
   * Sem efeito se o `futuro` estiver vazio.
   */
  redo: () => void

  /**
   * Aplica a sugestão de replicação corrente: preenche Natureza+Descrição nas
   * linhas-alvo (transcrição idêntica sem classificação) numa única entrada de
   * histórico (Ctrl+Z desfaz tudo), e limpa a sugestão. Sem efeito se não há
   * sugestão ativa (item 36).
   */
  aplicarReplicacao: () => void

  /** Dispensa a sugestão de replicação corrente, sem alterar lançamentos (item 36). */
  dispensarReplicacao: () => void

  /** Substitui a lista de lançamentos (sem rastreamento de undo). */
  setLancamentos: (lancamentos: Lancamento[]) => void

  /** Atualiza as iniciais do usuário (sem rastreamento de undo). */
  setIniciais: (iniciais: string) => void

  /** Atualiza o saldo do mês anterior (sem rastreamento de undo). */
  setSaldoAnterior: (saldo: number | null) => void

  /** Atualiza o nome do usuário para detecção de Pix nominais (sem rastreamento de undo). */
  setNomeUsuario: (nomeUsuario: string) => void

  /** Armazena o arquivo CSV selecionado pelo usuário (sem rastreamento de undo). */
  setCSV: (arquivo: File | null) => void

  /**
   * Substitui as entradas do dicionário.
   * Sem rastreamento de undo — este setter é chamado no carregamento do dicionário.
   */
  setDic: (entries: DicEntry[]) => void

  /**
   * Substitui a lista de naturezas ricas (sem rastreamento de undo).
   * Chamado no carregamento do Modelo.xlsx.
   */
  setNaturezasRicas: (lista: NaturezaRica[]) => void

  /** Adiciona uma mensagem de aviso ao fim da lista. */
  addAviso: (aviso: string) => void

  /** Remove todas as mensagens de aviso. */
  clearAvisos: () => void

  /**
   * Seta `sujo: false` — chamado após exportação bem-sucedida para indicar
   * que não há mutações pendentes (D6 do ADR).
   */
  marcarLimpo: () => void

  // -------------------------------------------------------------------------
  // Actions de filtro/ordenação — D9 do ADR grid-ux-filtros
  // Não geram entradas no histórico de undo/redo.
  // -------------------------------------------------------------------------

  /** Define o conjunto de fontes selecionadas para filtro. */
  setFiltroFontes: (fontes: string[]) => void

  /** Define o conjunto de naturezas selecionadas para filtro. */
  setFiltroNaturezas: (naturezas: string[]) => void

  /** Ativa ou desativa o filtro "só incompletos". */
  setFiltroSoIncompletos: (ativo: boolean) => void

  /** Define a coluna e direção de ordenação. */
  setOrdenacao: (coluna: ColunaOrdenavel | null, direcao: DirecaoOrdenacao) => void

  /**
   * Cicla a ordenação de `coluna` (clique no cabeçalho): sem ordenação → asc →
   * desc → sem ordenação. Clicar em outra coluna reinicia o ciclo em asc.
   * Fora do histórico de undo (D9 do ADR).
   */
  ciclarOrdenacao: (coluna: ColunaOrdenavel) => void

  /** Remove todos os filtros e ordenação (retorna à ordem original). */
  limparFiltros: () => void

  /**
   * Preenche o campo `colId` com `valor` em todas as linhas visíveis no
   * intervalo visual `[startRow, endRow]` (coordenadas em `lancamentosVisiveis`).
   *
   * Colunas somente leitura (fonte, data, transcricao) são silenciosamente
   * ignoradas — D14 do ADR grid-ux-filtros.
   *
   * Cada célula modificada empilha sua própria entrada de undo, permitindo
   * desfazer granularmente.
   */
  preencherIntervalo: (startRow: number, endRow: number, colId: string, valor: string | number) => void

  /**
   * Aplica um lote de edições vindas de uma colagem (Ctrl/Cmd+V) como **uma única** mutação —
   * um Ctrl+Z desfaz a colagem inteira (item 40 do TODO). Os índices são REAIS (a tradução
   * visual→real acontece em `montarColagem`, na grid). Cada campo passa pelas mesmas
   * normalizações da edição avulsa. Lote vazio é no-op e não empilha histórico.
   */
  aplicarColagem: (edicoes: { indice: number; campo: CampoEditavel; valor: string }[]) => void
}

/** Tipo completo do store — estado + actions. */
export type AppStore = EstadoApp & AcoesApp

// ---------------------------------------------------------------------------
// Estado inicial
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Helper — calcula visão derivada (lancamentosVisiveis + mapa)
// ---------------------------------------------------------------------------

/**
 * Computa o par `(lancamentosVisiveis, mapaIndiceVisualReal)` a partir do
 * estado atual de filtros/ordenação.
 *
 * - Filtros são cumulativos (AND lógico).
 * - Ordenação é aplicada após a filtragem.
 * - O mapa guarda os índices originais de `lancamentos` para tradução visual→real.
 * D7, D8, D14 do ADR grid-ux-filtros.
 */
/**
 * Escreve um campo editável num lançamento (já dentro de um draft do Immer), aplicando as
 * normalizações que valem para TODOS os caminhos de entrada da grid — digitação, GhostEditor,
 * fill handle e colagem.
 *
 * Choke point único: antes, cada action repetia o mesmo `if (valor) / else if (natureza)` e as
 * regras iam divergindo (a interpretação do valor monetário do item 40 nasceu só no
 * `editarCelula`, deixando o fill handle e a colagem para trás).
 */
function escreverCampoNoDraft(
  l: Lancamento,
  campo: string,
  valor: string | number,
  naturezasValidas: string[],
): void {
  if (campo === 'valor') {
    // Texto vem formatado quando a origem é colagem ou fill (`-R$ 1.083,06`) — ver
    // `interpretarValorMonetario` (item 40). Valor irreconhecível não altera a célula.
    const num = typeof valor === 'number' ? valor : (interpretarValorMonetario(valor) ?? NaN)
    if (Number.isFinite(num)) l.valor = num
  } else if (campo === 'natureza') {
    // Item 28 + hotfix UX: caixa alta e correção de sigla com caractere acidental.
    l.natureza = corrigirNatureza(String(valor), naturezasValidas)
  } else {
    ;(l as unknown as Record<string, unknown>)[campo] = valor
  }
}

/**
 * Recalcula a visão derivada da grid (filtros + ordenação).
 *
 * `naturezasValidas` entra aqui por causa do filtro "só incompletos" (item 39.2 do TODO):
 * ele é o **localizador** do contador "X de Y classificados" da `ToolbarRevisao`, então
 * precisa responder à mesma pergunta que o contador — e o contador é `validarLinha`
 * (`src/dominio/validacao.ts`), que depende da lista de naturezas do Modelo. O critério
 * anterior era próprio deste filtro (`!natureza || !iniciais`) e divergia em três pontos:
 * cobrava iniciais (que nenhum contador cobra, e que VR/rendimentos deixam vazias de
 * propósito — `src/dominio/vr.ts`, `src/dominio/rendimentos.ts`), escondia natureza fora
 * da lista válida (que o contador cobra) e mostrava a linha em branco recém-inserida
 * (item 38), que `validarLinha` não cobra por não ter transcrição nem valor.
 *
 * Parâmetro **obrigatório** de propósito: um default silencioso (`[]`) faria toda natureza
 * preenchida parecer inválida nos call-sites esquecidos, e o compilador não avisaria.
 */
function calcularVisao(
  lancamentos: Lancamento[],
  filtroFontes: string[],
  filtroNaturezas: string[],
  filtroSoIncompletos: boolean,
  ordenacaoColuna: ColunaOrdenavel | null,
  ordenacaoDirecao: DirecaoOrdenacao,
  naturezasValidas: string[],
): { lancamentosVisiveis: Lancamento[]; mapaIndiceVisualReal: number[] } {
  // Monta lista de (indiceReal, lancamento) para preservar o índice original
  let pares: Array<{ indice: number; lancamento: Lancamento }> = lancamentos.map(
    (l, i) => ({ indice: i, lancamento: l }),
  )

  if (filtroFontes.length > 0) {
    pares = pares.filter(({ lancamento: l }) => filtroFontes.includes(l.fonte))
  }

  if (filtroNaturezas.length > 0) {
    pares = pares.filter(({ lancamento: l }) => filtroNaturezas.includes(l.natureza))
  }

  if (filtroSoIncompletos) {
    pares = pares.filter(({ lancamento: l }) => validarLinha(l, naturezasValidas))
  }

  if (ordenacaoColuna !== null) {
    const col = ordenacaoColuna
    const fator = ordenacaoDirecao === 'asc' ? 1 : -1
    pares = [...pares].sort((a, b) => {
      const va = a.lancamento[col]
      const vb = b.lancamento[col]
      if (typeof va === 'number' && typeof vb === 'number') {
        return (va - vb) * fator
      }
      const sa = String(va ?? '')
      const sb = String(vb ?? '')
      return sa.localeCompare(sb, 'pt-BR') * fator
    })
  }

  return {
    lancamentosVisiveis: pares.map((p) => p.lancamento),
    mapaIndiceVisualReal: pares.map((p) => p.indice),
  }
}

// ---------------------------------------------------------------------------
// Estado inicial
// ---------------------------------------------------------------------------

const estadoInicial: EstadoApp = {
  lancamentos: [],
  iniciais: '',
  saldoAnterior: null,
  nomeUsuario: '',
  naturezasValidas: [],
  naturezasRicas: [],
  dicEntries: [],
  avisos: [],
  avisosAcionaveis: estadoInicialAvisos,
  historico: [],
  futuro: [],
  csvArquivo: null,
  sujo: false,
  sugestaoReplicacao: null,
  filtroFontes: [],
  filtroNaturezas: [],
  filtroSoIncompletos: false,
  ordenacaoColuna: null,
  ordenacaoDirecao: 'asc',
  lancamentosVisiveis: [],
  mapaIndiceVisualReal: [],
}

// ---------------------------------------------------------------------------
// Helper — extrai apenas os campos de EstadoApp do store completo
// ---------------------------------------------------------------------------

function extrairEstado(store: AppStore): EstadoApp {
  return {
    lancamentos: store.lancamentos,
    iniciais: store.iniciais,
    saldoAnterior: store.saldoAnterior,
    nomeUsuario: store.nomeUsuario,
    naturezasValidas: store.naturezasValidas,
    naturezasRicas: store.naturezasRicas,
    dicEntries: store.dicEntries,
    avisos: store.avisos,
    avisosAcionaveis: store.avisosAcionaveis,
    historico: store.historico,
    futuro: store.futuro,
    csvArquivo: store.csvArquivo,
    sujo: store.sujo,
    sugestaoReplicacao: store.sugestaoReplicacao,
    filtroFontes: store.filtroFontes,
    filtroNaturezas: store.filtroNaturezas,
    filtroSoIncompletos: store.filtroSoIncompletos,
    ordenacaoColuna: store.ordenacaoColuna,
    ordenacaoDirecao: store.ordenacaoDirecao,
    lancamentosVisiveis: store.lancamentosVisiveis,
    mapaIndiceVisualReal: store.mapaIndiceVisualReal,
  }
}

/**
 * Monta a linha em branco que `inserirLinha` insere na grid (item 38 do TODO), ainda **sem id**
 * — quem o atribui é `atribuirIds` (`src/parsers/idSerial.ts`), o mesmo ponto central usado
 * pelos parsers e pelo verbo `adicionar` dos forms de VR/rendimentos.
 *
 * `data` é o **primeiro dia do mês de referência**, não uma string vazia nem a data de hoje.
 * Três motivos: a coluna Data é somente leitura na grid (`CampoEditavel` não a inclui), então
 * a data de nascimento é a definitiva; `data` é escrita direto na planilha e lida por
 * `detectarMesSugerido`, que exige `YYYY-MM-DD`; e o app fecha um mês já concluído, então
 * "hoje" pode cair fora do mês que está sendo fechado, enquanto o dia 1 nunca cai. Sem `mesRef`
 * utilizável, cai em `defaultMes()` — o mesmo default que a tela de importação oferece.
 */
function criarLinhaEmBranco(iniciais: string, mesRef?: string): Omit<Lancamento, 'id'> {
  const mes = mesRef !== undefined && /^\d{4}-\d{2}$/.test(mesRef) ? mesRef : defaultMes()
  return {
    fonte: FONTE_MANUAL,
    data: `${mes}-01`,
    transcricao: '',
    valor: 0,
    iniciais,
    natureza: '',
    descricao: '',
  }
}


// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

/**
 * Store central de UI do app — Zustand com Immer para undo por patches (D3 do ADR).
 *
 * Mutações rastreadas: `editarCelula`, `excluirLinha`, `moverLinha`, `aplicarSplit`
 * empilham `inversePatches` em `historico`; `undo` os aplica via `applyPatches`.
 *
 * Setters simples (`setLancamentos`, `setIniciais`, `setNomeUsuario`, `setCSV`,
 * `setDic`, `addAviso`, `clearAvisos`) não rastreiam undo — são chamados no
 * carregamento/setup, não durante a edição interativa.
 */
export const useAppStore = create<AppStore>()((set, get) => {
  /**
   * Aplica uma mutação com rastreamento de patches para undo.
   *
   * Usa `produceWithPatches` do Immer sobre o `EstadoMutavel` (sem `historico`)
   * e empilha os `inversePatches` resultantes no `historico` do store.
   */
  function mutarComHistorico(recipe: (draft: EstadoMutavel) => void): void {
    // `sujo`, filtros, ordenação e seletores derivados são excluídos do estadoMutavel
    // para que patches não os restaurem no undo/redo (D6, D9 do ADR).
    const {
      historico,
      futuro: _futuro,
      sujo: _sujo,
      filtroFontes: _ff,
      filtroNaturezas: _fn,
      filtroSoIncompletos: _fsi,
      ordenacaoColuna: _oc,
      ordenacaoDirecao: _od,
      lancamentosVisiveis: _lv,
      mapaIndiceVisualReal: _miv,
      avisosAcionaveis: _av,
      ...estadoMutavel
    } = extrairEstado(get())
    const [novoEstado, diretas, inversas] = produceWithPatches(
      estadoMutavel as EstadoMutavel,
      recipe,
    )
    // Após mutação, recalcula a visão derivada com base nos filtros atuais (imutáveis na mutação)
    const { filtroFontes, filtroNaturezas, filtroSoIncompletos, ordenacaoColuna, ordenacaoDirecao } = get()
    const visao = calcularVisao(
      novoEstado.lancamentos,
      filtroFontes,
      filtroNaturezas,
      filtroSoIncompletos,
      ordenacaoColuna,
      ordenacaoDirecao,
      novoEstado.naturezasValidas,
    )
    set({
      ...novoEstado,
      historico: [...historico, { diretas, inversas }],
      futuro: [],
      sujo: true,
      ...visao,
    })
  }

  // Ações do slice de avisos acionáveis (avisosSlice.ts) — não rastreiam undo
  // do grid; `aplicar`/`desfazer` têm mecanismo de reversão próprio (D4 do ADR).
  const acoesAvisos = criarAvisosSlice(set, get)

  // `aplicar`/`desfazer` do slice mutam `lancamentos`, mas o slice é genérico
  // (só conhece `lancamentos` e `avisosAcionaveis`) e não recomputa a visão
  // derivada `lancamentosVisiveis`/`mapaIndiceVisualReal` de que a grid depende
  // — ao contrário de `setLancamentos`/`mutarComHistorico`. Sem isso a linha some
  // de `lancamentos` mas continua desenhada na grid. Envolvemos as duas ações
  // aqui, onde `calcularVisao` e os campos de filtro são acessíveis.
  function recalcularVisaoAposAviso() {
    const s = get()
    set(
      calcularVisao(
        s.lancamentos,
        s.filtroFontes,
        s.filtroNaturezas,
        s.filtroSoIncompletos,
        s.ordenacaoColuna,
        s.ordenacaoDirecao,
        s.naturezasValidas,
      ) as Partial<AppStore>,
    )
  }

  return {
    // Estado inicial
    ...estadoInicial,

    // -------------------------------------------------------------------
    // Ações do slice de avisos acionáveis — ver avisosSlice.ts
    // -------------------------------------------------------------------
    ...acoesAvisos,

    // Sobrescreve aplicar/desfazer para propagar a remoção/reinserção de
    // lançamentos para a visão derivada que a grid renderiza.
    aplicar: (id: string) => {
      acoesAvisos.aplicar(id)
      recalcularVisaoAposAviso()
    },
    desfazer: (id: string) => {
      acoesAvisos.desfazer(id)
      recalcularVisaoAposAviso()
    },

    // -------------------------------------------------------------------
    // Actions mutativas — rastreiam patches para undo
    // -------------------------------------------------------------------

    editarCelula: (indice, campo, valor) => {
      mutarComHistorico((draft) => {
        const l = draft.lancamentos[indice]
        if (!l) return
        escreverCampoNoDraft(l, campo, valor, get().naturezasValidas)
      })
      // Item 36: ao classificar (Natureza/Descrição), sugere replicar para as
      // linhas de transcrição idêntica ainda sem Natureza. `indice` é o índice
      // real; a sugestão fica fora do histórico (hint de UI).
      if (campo === 'natureza' || campo === 'descricao') {
        set({ sugestaoReplicacao: detectarReplicacao(get().lancamentos, indice) })
      }
    },

    excluirLinha: (indice) => {
      mutarComHistorico((draft) => {
        draft.lancamentos.splice(indice, 1)
      })
      // Emenda de escopo da Task T12 (ADR fundacao-operacoes, Decisão 7): gatilho
      // real de `reconciliarObsoletos` (ação materializada pela T08 no
      // avisosSlice) — avisos pendentes cujo alvo por id sumiu de `lancamentos`
      // transicionam para 'obsoleto'. `mutarComHistorico` já aplicou a remoção
      // via `set`, então `get().lancamentos` reflete o estado pós-exclusão.
      get().reconciliarObsoletos(get().lancamentos)
    },

    moverLinha: (indice, direcao) => {
      mutarComHistorico((draft) => {
        const lans = draft.lancamentos
        const alvo = direcao === 'cima' ? indice - 1 : indice + 1
        if (alvo < 0 || alvo >= lans.length) return
        const temp = lans[indice]
        lans[indice] = lans[alvo]
        lans[alvo] = temp
      })
    },

    inserirLinha: (indice, posicao, mesRef) => {
      // `atribuirIds` incrementa um contador de módulo: precisa rodar UMA vez, fora do recipe
      // do Immer (que não é o lugar de efeito colateral) e antes do splice.
      const [nova] = atribuirIds([criarLinhaEmBranco(get().iniciais, mesRef)])
      const destino = posicao === 'acima' ? indice : indice + 1
      mutarComHistorico((draft) => {
        // `splice` satura o índice nas bordas por conta própria — inserir "abaixo" da última
        // linha ou "acima" da primeira já cai no lugar certo sem guarda extra.
        draft.lancamentos.splice(destino, 0, nova)
      })
    },

    aplicarSplit: (indice, alvos) => {
      const atual = get().lancamentos[indice]
      if (!atual) return
      const partes = ratearSplit(atual, alvos)
      const [primeira, ...resto] = partes
      if (!primeira) return
      // A primeira parte conserva o id, para um aviso gerado antes do rateio
      // ainda achar esta linha. As demais nascem com id novo: copiar o id (o
      // que `ratearSplit` faz, via spread) fazia `aplicar` apagar toda parte
      // e qualquer outra linha que tivesse o mesmo número.
      const comIds = [{ ...primeira, id: atual.id }, ...atribuirIds(resto)]
      mutarComHistorico((draft) => {
        if (!draft.lancamentos[indice]) return
        draft.lancamentos.splice(indice, 1, ...comIds)
      })
    },

    undo: () => {
      // `sujo` é preservado do estado corrente — undo não limpa o flag (D6 do ADR).
      const {
        historico,
        futuro,
        sujo: _sujo,
        filtroFontes,
        filtroNaturezas,
        filtroSoIncompletos,
        ordenacaoColuna,
        ordenacaoDirecao,
        lancamentosVisiveis: _lv,
        mapaIndiceVisualReal: _miv,
        ...estadoMutavel
      } = extrairEstado(get())
      if (historico.length === 0) return
      const entrada = historico[historico.length - 1]
      const estadoRestaurado = applyPatches(estadoMutavel as EstadoMutavel, entrada.inversas)
      const visao = calcularVisao(
        estadoRestaurado.lancamentos,
        filtroFontes,
        filtroNaturezas,
        filtroSoIncompletos,
        ordenacaoColuna,
        ordenacaoDirecao,
        estadoRestaurado.naturezasValidas,
      )
      set({
        ...estadoRestaurado,
        historico: historico.slice(0, historico.length - 1),
        futuro: [...futuro, entrada],
        sugestaoReplicacao: null,
        ...visao,
      })
    },

    redo: () => {
      // `sujo` é preservado do estado corrente — redo não altera o flag.
      const {
        historico,
        futuro,
        sujo: _sujo,
        filtroFontes,
        filtroNaturezas,
        filtroSoIncompletos,
        ordenacaoColuna,
        ordenacaoDirecao,
        lancamentosVisiveis: _lv,
        mapaIndiceVisualReal: _miv,
        ...estadoMutavel
      } = extrairEstado(get())
      if (futuro.length === 0) return
      const entrada = futuro[futuro.length - 1]
      const estadoRefeito = applyPatches(estadoMutavel as EstadoMutavel, entrada.diretas)
      const visao = calcularVisao(
        estadoRefeito.lancamentos,
        filtroFontes,
        filtroNaturezas,
        filtroSoIncompletos,
        ordenacaoColuna,
        ordenacaoDirecao,
        estadoRefeito.naturezasValidas,
      )
      set({
        ...estadoRefeito,
        historico: [...historico, entrada],
        futuro: futuro.slice(0, futuro.length - 1),
        sugestaoReplicacao: null,
        ...visao,
      })
    },

    aplicarReplicacao: () => {
      const sug = get().sugestaoReplicacao
      if (!sug) return
      // Preenche todos os alvos numa única entrada de histórico → um Ctrl+Z desfaz tudo.
      mutarComHistorico((draft) => {
        for (const i of sug.alvos) {
          const l = draft.lancamentos[i]
          if (!l) continue
          l.natureza = sug.natureza
          l.descricao = sug.descricao
        }
      })
      set({ sugestaoReplicacao: null })
    },

    dispensarReplicacao: () => set({ sugestaoReplicacao: null }),

    // -------------------------------------------------------------------
    // Setters simples — sem rastreamento de undo
    // -------------------------------------------------------------------

    // `setLancamentos` suja o estado quando o array é não-vazio e recalcula a visão.
    setLancamentos: (lancamentos) => {
      const s = get()
      const visao = calcularVisao(
        lancamentos,
        s.filtroFontes,
        s.filtroNaturezas,
        s.filtroSoIncompletos,
        s.ordenacaoColuna,
        s.ordenacaoDirecao,
        s.naturezasValidas,
      )
      set({ lancamentos, ...(lancamentos.length > 0 ? { sujo: true } : {}), sugestaoReplicacao: null, ...visao })
    },
    setIniciais: (iniciais) => set({ iniciais }),
    setSaldoAnterior: (saldo) => set({ saldoAnterior: saldo }),
    setNomeUsuario: (nomeUsuario) => set({ nomeUsuario }),
    setCSV: (arquivo) => set({ csvArquivo: arquivo }),
    setDic: (entries) => set({ dicEntries: entries }),
    setNaturezasRicas: (lista) => set({ naturezasRicas: lista }),
    addAviso: (aviso) => set((state) => ({ avisos: [...state.avisos, aviso] })),
    clearAvisos: () => set({ avisos: [] }),
    marcarLimpo: () => set({ sujo: false }),

    // -----------------------------------------------------------------------
    // Actions de filtro/ordenação — não entram no histórico (D9)
    // -----------------------------------------------------------------------

    setFiltroFontes: (fontes) => {
      const s = get()
      const visao = calcularVisao(s.lancamentos, fontes, s.filtroNaturezas, s.filtroSoIncompletos, s.ordenacaoColuna, s.ordenacaoDirecao, s.naturezasValidas)
      set({ filtroFontes: fontes, ...visao })
    },

    setFiltroNaturezas: (naturezas) => {
      const s = get()
      const visao = calcularVisao(s.lancamentos, s.filtroFontes, naturezas, s.filtroSoIncompletos, s.ordenacaoColuna, s.ordenacaoDirecao, s.naturezasValidas)
      set({ filtroNaturezas: naturezas, ...visao })
    },

    setFiltroSoIncompletos: (ativo) => {
      const s = get()
      const visao = calcularVisao(s.lancamentos, s.filtroFontes, s.filtroNaturezas, ativo, s.ordenacaoColuna, s.ordenacaoDirecao, s.naturezasValidas)
      set({ filtroSoIncompletos: ativo, ...visao })
    },

    setOrdenacao: (coluna, direcao) => {
      const s = get()
      const visao = calcularVisao(s.lancamentos, s.filtroFontes, s.filtroNaturezas, s.filtroSoIncompletos, coluna, direcao, s.naturezasValidas)
      set({ ordenacaoColuna: coluna, ordenacaoDirecao: direcao, ...visao })
    },

    ciclarOrdenacao: (coluna) => {
      const s = get()
      // Ciclo por coluna: outra coluna → asc; mesma coluna asc → desc; desc → remove.
      let novaColuna: ColunaOrdenavel | null = coluna
      let novaDirecao: DirecaoOrdenacao = 'asc'
      if (s.ordenacaoColuna === coluna) {
        if (s.ordenacaoDirecao === 'asc') {
          novaDirecao = 'desc'
        } else {
          novaColuna = null
        }
      }
      const visao = calcularVisao(s.lancamentos, s.filtroFontes, s.filtroNaturezas, s.filtroSoIncompletos, novaColuna, novaDirecao, s.naturezasValidas)
      set({ ordenacaoColuna: novaColuna, ordenacaoDirecao: novaDirecao, ...visao })
    },

    limparFiltros: () => {
      const s = get()
      const visao = calcularVisao(s.lancamentos, [], [], false, null, 'asc', s.naturezasValidas)
      set({
        filtroFontes: [],
        filtroNaturezas: [],
        filtroSoIncompletos: false,
        ordenacaoColuna: null,
        ordenacaoDirecao: 'asc',
        ...visao,
      })
    },

    // -----------------------------------------------------------------------
    // preencherIntervalo — D14 do ADR grid-ux-filtros
    // -----------------------------------------------------------------------

    preencherIntervalo: (startRow, endRow, colId, valor) => {
      // Colunas somente leitura são ignoradas silenciosamente (D14)
      if (COLUNAS_SOMENTE_LEITURA.has(colId)) return

      const mapa = get().mapaIndiceVisualReal
      // Filtra os índices visuais no intervalo [startRow, endRow]
      const indicesReais: number[] = []
      for (let visual = startRow; visual <= endRow; visual++) {
        const real = mapa[visual]
        if (real !== undefined) {
          indicesReais.push(real)
        }
      }
      if (indicesReais.length === 0) return

      // Aplica uma mutação por célula, cada uma com sua própria entrada de undo
      for (const indiceReal of indicesReais) {
        mutarComHistorico((draft) => {
          const l = draft.lancamentos[indiceReal]
          if (!l) return
          escreverCampoNoDraft(l, colId, valor, get().naturezasValidas)
        })
      }
    },

    aplicarColagem: (edicoes) => {
      if (edicoes.length === 0) return
      // UMA entrada de histórico para o lote inteiro (item 40): aplicando célula a célula via
      // `editarCelula`, desfazer uma colagem de 2×3 exigia seis Ctrl+Z.
      mutarComHistorico((draft) => {
        for (const { indice, campo, valor } of edicoes) {
          const l = draft.lancamentos[indice]
          if (!l) continue
          escreverCampoNoDraft(l, campo, valor, get().naturezasValidas)
        }
      })
      // Item 36: a sugestão de replicação segue a última célula de classificação do lote —
      // mesmo critério de `editarCelula`, que a colagem antes herdava por acidente do loop.
      const ultimaClassificacao = [...edicoes]
        .reverse()
        .find((e) => e.campo === 'natureza' || e.campo === 'descricao')
      if (ultimaClassificacao) {
        set({
          sugestaoReplicacao: detectarReplicacao(get().lancamentos, ultimaClassificacao.indice),
        })
      }
    },
  }
})

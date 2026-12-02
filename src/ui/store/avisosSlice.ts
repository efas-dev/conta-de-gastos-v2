// ADR: see Docs/specs/avisos-acionaveis.adr.md
// ADR: see Docs/specs/inspecao-proposta-conciliacao.adr.md
// ADR: see Docs/specs/fundacao-operacoes.adr.md
// ADR: see Docs/specs/vr-despesas.adr.md
// ADR: see Docs/specs/dicionario-chave-canonica.adr.md

import type { Aviso, Lancamento } from '../../types'
import { atribuirIds } from '../../parsers/idSerial'
import { linhasDoAviso } from '../../dominio/referenciasRemocao'

/**
 * Registro de um lançamento removido por `aplicar`, guardando uma âncora por
 * `id` — o `id` do lançamento que o precedia em `lancamentos` no momento da
 * remoção, ou `null` quando o removido era o primeiro — para que `desfazer`
 * consiga reinseri-lo na posição relativa correta (Task T13, ADR
 * `fundacao-operacoes`). Substitui o antigo `indice` posicional: um índice
 * numérico fica obsoleto assim que a lista muda de tamanho ou é reordenada
 * (ex.: drag-and-drop na grid) entre a remoção e o desfazer; a âncora por id
 * sobrevive a ambos porque aponta para uma identidade, não para uma posição.
 */
export interface LancamentoRemovido {
  ancoraId: number | null
  lancamento: Lancamento
}

/**
 * Estado próprio do slice de avisos acionáveis (Decisão 5 do ADR
 * `avisos-acionaveis`). Vive inteiramente em memória — zero `localStorage`
 * (D0 do ADR, invariante de zero-retenção do projeto).
 *
 * Este é o contrato literal pedido pela Task 4 do spec: `avisos: Aviso[]`.
 * A integração ao `AppStore` (`appStore.ts`) expõe este objeto sob o
 * campo-namespace `avisosAcionaveis` para não colidir com o campo legado
 * `EstadoApp.avisos: string[]` (avisos de linha ignorada exibidos por
 * `AvisoList.tsx`) — ver `Docs/.harness/iteracao-log-spec-20260720-avisos-acionaveis.md`,
 * bloco "iteracao 2 — Task 4 — Plan".
 */
/**
 * Classificação de um lançamento antes de `aplicar` sobrescrevê-la, para que `desfazer` restaure o
 * estado exato — inclusive quando os campos estavam vazios, que é o caso comum.
 */
export interface ClassificacaoAnterior {
  id: number
  natureza: string
  descricao: string
  iniciais: string
}

export interface EstadoAvisosSlice {
  avisos: Aviso[]
  /** Lançamentos removidos por `aplicar` (verbo `'remover'`), indexados pelo id do aviso — usado por `desfazer`. */
  removidos: Record<string, LancamentoRemovido[]>
  /**
   * Ids seriais de nascimento atribuídos por `aplicar` (verbo `'adicionar'`, Task 3 do ADR
   * `vr-despesas`), indexados pelo id do aviso — usado por `desfazer` para saber exatamente
   * quais lançamentos remover. Estrutura irmã de `removidos` (mesmo padrão keyed-by-aviso-id),
   * não um terceiro mecanismo de estado: `removidos` guarda lançamentos completos com âncora de
   * reinserção (verbo `'remover'`); `adicionados` guarda só os ids recém-criados a apagar (verbo
   * `'adicionar'`) — os dois verbos precisam desfazer coisas estruturalmente diferentes.
   */
  adicionados: Record<string, number[]>
  /**
   * Classificação anterior dos lançamentos tocados por `aplicar` (verbo `'classificar'`, spec
   * `dicionario-chave-canonica`), indexada pelo id do aviso — usada por `desfazer` para restaurar
   * exatamente o que havia antes.
   *
   * Terceira estrutura irmã de `removidos`/`adicionados`, pelo mesmo motivo que as outras duas
   * existem separadas: cada verbo desfaz algo estruturalmente diferente. `classificar` não tira
   * nem põe linhas — ele sobrescreve três campos de linhas que continuam lá —, então o que precisa
   * ser guardado é o valor anterior desses campos, não a linha nem o id.
   */
  classificados: Record<string, ClassificacaoAnterior[]>
  /**
   * Id do aviso atualmente em modo inspeção, ou `null` quando nenhum está
   * ativo. No máximo 1 ativo por vez — entrar em inspeção de outro aviso
   * troca a ativa (D5/D14 do ADR `inspecao-proposta-conciliacao`).
   */
  avisoEmInspecao: string | null
  /**
   * Contador monotônico de **pedidos de foco** na linha-âncora da inspeção ativa (resíduo do item
   * 39.1 do TODO). O auto-scroll da grid é um efeito que reage a mudança de estado; pedir foco na
   * mesma linha que já está em inspeção não mudaria `avisoEmInspecao` e o efeito não re-rodaria.
   * Este contador dá ao pedido uma identidade nova a cada chamada. Nunca é lido como quantidade —
   * só a mudança importa.
   */
  focoInspecao: number
  /**
   * `Lancamento.id` do **candidato** para o qual a grid deve rolar, ou `null`. Existe separado de
   * `avisoEmInspecao` porque o aviso que lista candidatos (`Aviso.candidatos`, ver ADR
   * `conciliacao-robusta`) é informativo e tem `alvo: []` — não há proposta a destacar, só uma
   * linha para a qual levar o usuário. Nunca afirma nada sobre o lançamento: rolar até uma linha
   * não é dizer que ela sai.
   */
  candidatoEmFoco: string | null
}

/** Ações do slice de avisos acionáveis. */
export interface AcoesAvisosSlice {
  /** Adiciona avisos ao fim da lista existente (append, nunca substitui). */
  adicionarAvisos: (novos: Aviso[]) => void
  /**
   * Aplica uma proposta pendente: interpreta `aviso.mutacaoProposta` de forma
   * genérica por verbo (Decisão 1 do ADR `fundacao-operacoes`; verbo
   * `'adicionar'` estreado pela Decisão 1 do ADR `vr-despesas`, Task 3).
   * Verbo `'remover'` (ou aviso legado sem `mutacaoProposta`) remove de
   * `lancamentos` os itens cujo `id` está no alvo da mutação (ver
   * `resolverAlvoParaRemocao`). Verbo `'adicionar'` atribui ids seriais novos
   * (`atribuirIds`) aos `mutacaoProposta.lancamentos` e os insere ao final de
   * `lancamentos`, registrando os ids inseridos em `adicionados[id]` para que
   * `desfazer` saiba o que remover. Em ambos os casos o aviso é marcado
   * `'aplicado'`. Sem efeito em avisos informativos, avisos inexistentes ou
   * avisos que já não estão `'pendente'` (idempotente).
   */
  aplicar: (id: string) => void
  /**
   * Reverte um `aplicar`. Para o verbo `'remover'`: reinsere em `lancamentos`
   * os itens removidos, nas posições originais (via `removidos[id]`). Para o
   * verbo `'adicionar'` (Task 3, ADR `vr-despesas`): remove de `lancamentos`
   * exatamente os ids registrados em `adicionados[id]`. Em ambos os casos o
   * aviso volta ao estado `'pendente'`. Sem efeito em avisos que não estão
   * `'aplicado'` (idempotente).
   */
  desfazer: (id: string) => void
  /**
   * Marca uma proposta pendente como `'dispensado'`, sem alterar `lancamentos`.
   * Sem efeito em avisos que não estão `'pendente'`.
   */
  dispensar: (id: string) => void
  /**
   * Entra em modo inspeção do aviso `id`. No máximo 1 ativo por vez — chamar
   * de novo com outro id troca a inspeção ativa, nunca acumula duas.
   */
  entrarInspecao: (id: string) => void
  /** Sai do modo inspeção, independentemente de qual aviso estava ativo. */
  sairInspecao: () => void
  /**
   * Pede foco na linha-âncora da inspeção **já ativa**, sem trocar nem encerrar a inspeção —
   * incrementa `focoInspecao`. É o que o botão "Ir para a linha" usa para trazer a grid de volta
   * depois que o usuário rolou à mão: o card é um toggle, então re-clicar nele sairia da inspeção
   * em vez de rolar. Sem inspeção ativa é no-op (não há âncora para onde rolar).
   */
  focarInspecao: () => void
  /**
   * Reconcilia avisos `'pendente'` cujos alvos (por `Lancamento.id`, via
   * `mutacaoProposta.alvo`) deixaram de existir em `lancamentosAtuais`, transicionando-os
   * para `'obsoleto'` (ver ADR `fundacao-operacoes`, Decisão 7). Basta que UM dos ids-alvo
   * esteja ausente para o aviso inteiro virar obsoleto — nunca aplicável pela metade.
   * Só afeta avisos `'pendente'` com `mutacaoProposta` de verbo `'remover'` (caminho
   * definitivo, T03); avisos já `'aplicado'`/`'dispensado'`, avisos legados sem
   * `mutacaoProposta` e avisos de verbo `'adicionar'` (Task 3, ADR `vr-despesas` — não
   * referenciam lançamentos existentes, então não há alvo a ficar obsoleto) não são
   * tocados. Idempotente. O gatilho real (chamar isto após uma exclusão manual de linha na grid)
   * é responsabilidade de quem manipula `lancamentos` (ex.: `excluirLinha` no
   * `appStore.ts`) — fora do escopo desta ação, que só materializa a transição.
   */
  reconciliarObsoletos: (lancamentosAtuais: Lancamento[]) => void
  /**
   * Zera `avisos`, `removidos`, `adicionados` e `avisoEmInspecao` por inteiro (Decisão 8 do
   * ADR `fundacao-operacoes`, T09): cada chamada de "produzir" limpa o estado de avisos do
   * zero, incluindo decisões já tomadas (`'aplicado'`/`'dispensado'`) — previsibilidade sobre
   * memória, decisão humana explícita que contrariou a recomendação do agente na captura.
   * `removidos`/`adicionados` somem junto porque um registro de remoção/inserção só faz
   * sentido enquanto o aviso que o originou ainda existir para ser desfeito; `avisoEmInspecao`
   * volta a `null` para não deixar uma inspeção pendurada num aviso que não existe mais.
   * Idempotente.
   */
  limparAvisos: () => void
  /**
   * Pede que a grid role até o lançamento `idLancamento`, um dos candidatos listados por um aviso
   * (ver `EstadoAvisosSlice.candidatoEmFoco`). Incrementa `focoInspecao` para que pedir a MESMA
   * linha de novo continue re-disparando o scroll — mesmo raciocínio de `focarInspecao`.
   */
  focarCandidato: (idLancamento: string) => void
}

/** Estado mínimo do store completo do qual o slice de avisos depende. */
export interface StoreComAvisos {
  lancamentos: Lancamento[]
  avisosAcionaveis: EstadoAvisosSlice
}

/** Estado inicial do slice — sem avisos, sem remoções pendentes. */
export const estadoInicialAvisos: EstadoAvisosSlice = {
  avisos: [],
  removidos: {},
  adicionados: {},
  classificados: {},
  avisoEmInspecao: null,
  focoInspecao: 0,
  candidatoEmFoco: null,
}

/**
 * Seletor de contagem de propostas pendentes (`tipo==='proposta' &&
 * estado==='pendente'`), usado para alimentar o badge do sheet de avisos
 * (D15 do ADR `inspecao-proposta-conciliacao`).
 */
export function selecionarContagemPendentes(state: StoreComAvisos): number {
  return state.avisosAcionaveis.avisos.filter(
    (a) => a.tipo === 'proposta' && a.estado === 'pendente',
  ).length
}

/**
 * Resolve os `Lancamento`s-alvo de `aviso` para remoção, de forma genérica —
 * sem `switch` por `origem`/detector (Decisão 1 do ADR `fundacao-operacoes`).
 *
 * Caminho definitivo: quando `aviso.mutacaoProposta` está presente com verbo
 * `'remover'`, a remoção casa os objetos capturados na detecção
 * (`linhasDoAviso`). O id sozinho não basta — um id repetido (o rateio copia o
 * da linha original para cada parte) fazia o filtro `ids.has(lancamento.id)`
 * apagar toda linha com aquele número, inclusive uma que o cartão não nomeou.
 * Se o objeto capturado já não está no array (a célula foi editada e o Immer
 * trocou a instância), entra no máximo uma linha por id, de preferência a que
 * ainda tem a mesma transcrição, data e valor.
 *
 * Sem esse registro (aviso montado à mão nos testes, ou proposta anterior a
 * esta âncora), vale a mesma regra de uma linha por id — nunca "todas com esse
 * id". O verbo `'adicionar'` tem caminho próprio em `aplicar` e não passa aqui.
 *
 * Ponte de compatibilidade: avisos sem `mutacaoProposta` carregam `alvo` como
 * índice posicional textual e resolvem a linha que ocupa essa posição agora.
 * A remoção em `aplicar` casa por referência de objeto contra o resultado
 * desta função — nunca por índice.
 */
function resolverAlvoParaRemocao(aviso: Aviso, lancamentos: Lancamento[]): Lancamento[] {
  if (aviso.mutacaoProposta && aviso.mutacaoProposta.verbo === 'remover') {
    const capturadas = linhasDoAviso(aviso)
    if (capturadas && capturadas.length > 0) {
      return resolverLinhasCapturadas(capturadas, lancamentos)
    }
    return umaLinhaPorId(aviso.mutacaoProposta.alvo, lancamentos)
  }

  return aviso.alvo
    .map((indicePosicional) => lancamentos[Number(indicePosicional)])
    .filter((lancamento): lancamento is Lancamento => lancamento !== undefined)
}

/** No máximo uma linha por id, na ordem do alvo. Um id repetido não multiplica a remoção. */
function umaLinhaPorId(ids: readonly number[], lancamentos: Lancamento[]): Lancamento[] {
  const escolhidos: Lancamento[] = []
  const usados = new Set<Lancamento>()
  for (const id of ids) {
    const linha = lancamentos.find((l) => l.id === id && !usados.has(l))
    if (!linha) continue
    usados.add(linha)
    escolhidos.push(linha)
  }
  return escolhidos
}

/**
 * Remove os objetos capturados. Para os que já saíram do array, substitui por
 * uma única linha livre com o mesmo id — primeiro a que ainda carrega a mesma
 * transcrição, data e valor, senão a primeira livre com esse id.
 */
function resolverLinhasCapturadas(
  capturadas: readonly Lancamento[],
  lancamentos: Lancamento[],
): Lancamento[] {
  const presentes = new Set(lancamentos)
  const escolhidos: Lancamento[] = []
  const usados = new Set<Lancamento>()

  for (const capturada of capturadas) {
    if (presentes.has(capturada) && !usados.has(capturada)) {
      usados.add(capturada)
      escolhidos.push(capturada)
      continue
    }
    const substituto =
      lancamentos.find(
        (l) =>
          !usados.has(l) &&
          l.id === capturada.id &&
          l.transcricao === capturada.transcricao &&
          l.data === capturada.data &&
          l.valor === capturada.valor,
      ) ?? lancamentos.find((l) => !usados.has(l) && l.id === capturada.id)
    if (!substituto) continue
    usados.add(substituto)
    escolhidos.push(substituto)
  }

  return escolhidos
}

/**
 * Reinsere os lançamentos removidos de volta em `base`, na posição relativa
 * original, usando a âncora por `id` de cada `LancamentoRemovido` (Task T13).
 *
 * Cada removido é reinserido logo após o lançamento cujo `id` é sua âncora
 * (`ancoraId`), ou no início quando `ancoraId` é `null`. Como uma remoção em
 * lote pode conter lançamentos adjacentes entre si (a âncora de um é outro
 * removido, não um lançamento que sobrou em `base`), o processamento é
 * iterativo: a cada volta, insere quem já tem âncora disponível em
 * `resultado`, o que libera a âncora do próximo da cadeia na volta seguinte.
 *
 * Busca a âncora pela ÚLTIMA ocorrência de `id` em `resultado` (não a
 * primeira). Para dados reais (`Lancamento.id` único, garantido por T01)
 * isso não faz diferença — há no máximo uma ocorrência. É o que torna o
 * comportamento correto também sob fixtures de teste degeneradas de outros
 * módulos fora desta task que constroem `Lancamento` sem atribuir `id`
 * (ficando `undefined` em runtime, ver iteração-log, Task T03, "Debugging
 * gate"): ao reinserir do fim da cadeia para o começo, a última ocorrência de
 * um `id` duplicado/indefinido em `resultado` é sempre o lançamento mais à
 * direita ainda presente — exatamente onde a inserção original ocorreria — o
 * que preserva a ordem correta sem exigir que os `id`s sejam distintos.
 */
function reinserirRemovidos(
  base: Lancamento[],
  removidosDoAviso: LancamentoRemovido[],
): Lancamento[] {
  let resultado = base
  const pendentes = [...removidosDoAviso]

  while (pendentes.length > 0) {
    const indiceProcessavel = pendentes.findIndex(
      (removido) =>
        removido.ancoraId === null || resultado.some((l) => l.id === removido.ancoraId),
    )

    if (indiceProcessavel === -1) {
      // Âncoras ausentes de `resultado` (ex.: o lançamento-âncora foi excluído
      // por fora deste ciclo aplicar/desfazer) — insere os remanescentes ao
      // final, preservando a ordem relativa entre si em vez de perder dados.
      resultado = [...resultado, ...pendentes.map((r) => r.lancamento)]
      break
    }

    const [removido] = pendentes.splice(indiceProcessavel, 1)
    if (removido.ancoraId === null) {
      resultado = [removido.lancamento, ...resultado]
      continue
    }

    const posicaoAncora = resultado.reduce(
      (ultimaOcorrencia, l, i) => (l.id === removido.ancoraId ? i : ultimaOcorrencia),
      -1,
    )
    resultado = [
      ...resultado.slice(0, posicaoAncora + 1),
      removido.lancamento,
      ...resultado.slice(posicaoAncora + 1),
    ]
  }

  return resultado
}

/**
 * Cria as ações do slice de avisos acionáveis, ligadas a um `set`/`get` de
 * um store Zustand que contenha ao menos `lancamentos` e `avisosAcionaveis`
 * (`StoreComAvisos`). Genérico sobre o tipo do store completo para evitar
 * import circular com `appStore.ts` (que integra este slice).
 */
export function criarAvisosSlice<TStore extends StoreComAvisos>(
  set: (partial: Partial<TStore> | ((state: TStore) => Partial<TStore>)) => void,
  get: () => TStore,
): AcoesAvisosSlice {
  return {
    adicionarAvisos: (novos) => {
      set((state) => ({
        avisosAcionaveis: {
          ...state.avisosAcionaveis,
          avisos: [...state.avisosAcionaveis.avisos, ...novos],
        },
      }) as Partial<TStore>)
    },

    aplicar: (id) => {
      const state = get()
      const { avisos, removidos, adicionados } = state.avisosAcionaveis
      const aviso = avisos.find((a) => a.id === id)
      if (!aviso || aviso.tipo !== 'proposta' || aviso.estado !== 'pendente') {
        return
      }

      if (aviso.mutacaoProposta && aviso.mutacaoProposta.verbo === 'adicionar') {
        const novosLancamentos = atribuirIds(aviso.mutacaoProposta.lancamentos)

        set({
          lancamentos: [...state.lancamentos, ...novosLancamentos],
          avisosAcionaveis: {
            ...state.avisosAcionaveis,
            avisos: avisos.map((a) => (a.id === id ? { ...a, estado: 'aplicado' as const } : a)),
            adicionados: { ...adicionados, [id]: novosLancamentos.map((l) => l.id) },
            avisoEmInspecao: encerrarInspecaoSeForAviso(state.avisosAcionaveis, id),
          },
        } as Partial<TStore>)
        return
      }

      if (aviso.mutacaoProposta && aviso.mutacaoProposta.verbo === 'classificar') {
        const mutacao = aviso.mutacaoProposta
        const alvoIds = new Set(mutacao.alvo)
        const anterior: ClassificacaoAnterior[] = []

        const lancamentosClassificados = state.lancamentos.map((lancamento) => {
          if (!alvoIds.has(lancamento.id)) return lancamento

          anterior.push({
            id: lancamento.id,
            natureza: lancamento.natureza,
            descricao: lancamento.descricao,
            iniciais: lancamento.iniciais,
          })
          return {
            ...lancamento,
            natureza: mutacao.natureza,
            descricao: mutacao.descricao,
            iniciais: mutacao.iniciais,
          }
        })

        set({
          lancamentos: lancamentosClassificados,
          avisosAcionaveis: {
            ...state.avisosAcionaveis,
            avisos: avisos.map((a) => (a.id === id ? { ...a, estado: 'aplicado' as const } : a)),
            classificados: { ...state.avisosAcionaveis.classificados, [id]: anterior },
            avisoEmInspecao: encerrarInspecaoSeForAviso(state.avisosAcionaveis, id),
          },
        } as Partial<TStore>)
        return
      }

      const alvos = new Set(resolverAlvoParaRemocao(aviso, state.lancamentos))
      const removidosDoAviso: LancamentoRemovido[] = []
      const lancamentosRestantes = state.lancamentos.filter((lancamento, indice) => {
        if (alvos.has(lancamento)) {
          const anterior = indice > 0 ? state.lancamentos[indice - 1] : undefined
          const ancoraId = anterior !== undefined ? anterior.id : null
          removidosDoAviso.push({ ancoraId, lancamento })
          return false
        }
        return true
      })

      set({
        lancamentos: lancamentosRestantes,
        avisosAcionaveis: {
          avisos: avisos.map((a) => (a.id === id ? { ...a, estado: 'aplicado' as const } : a)),
          removidos: { ...removidos, [id]: removidosDoAviso },
          avisoEmInspecao: encerrarInspecaoSeForAviso(state.avisosAcionaveis, id),
        },
      } as Partial<TStore>)
    },

    desfazer: (id) => {
      const state = get()
      const { avisos, removidos, adicionados } = state.avisosAcionaveis
      const aviso = avisos.find((a) => a.id === id)
      if (!aviso) {
        return
      }

      if (aviso.estado === 'aplicado' && aviso.mutacaoProposta?.verbo === 'classificar') {
        const { classificados } = state.avisosAcionaveis
        const anterior = classificados[id] ?? []
        const porId = new Map(anterior.map((c) => [c.id, c]))

        const lancamentosRestaurados = state.lancamentos.map((lancamento) => {
          const anteriorDoLancamento = porId.get(lancamento.id)
          if (!anteriorDoLancamento) return lancamento
          return {
            ...lancamento,
            natureza: anteriorDoLancamento.natureza,
            descricao: anteriorDoLancamento.descricao,
            iniciais: anteriorDoLancamento.iniciais,
          }
        })

        const { [id]: _classificadoDoAviso, ...classificadosSemAviso } = classificados

        set({
          lancamentos: lancamentosRestaurados,
          avisosAcionaveis: {
            ...state.avisosAcionaveis,
            avisos: avisos.map((a) => (a.id === id ? { ...a, estado: 'pendente' as const } : a)),
            classificados: classificadosSemAviso,
            avisoEmInspecao: encerrarInspecaoSeForAviso(state.avisosAcionaveis, id),
          },
        } as Partial<TStore>)
        return
      }

      if (aviso.estado === 'aplicado' && aviso.mutacaoProposta?.verbo === 'adicionar') {
        const idsAdicionados = new Set(adicionados[id] ?? [])
        const lancamentosRestantes = state.lancamentos.filter(
          (lancamento) => !idsAdicionados.has(lancamento.id),
        )
        const { [id]: _adicionadoDoAviso, ...adicionadosSemAviso } = adicionados

        set({
          lancamentos: lancamentosRestantes,
          avisosAcionaveis: {
            ...state.avisosAcionaveis,
            avisos: avisos.map((a) => (a.id === id ? { ...a, estado: 'pendente' as const } : a)),
            adicionados: adicionadosSemAviso,
            avisoEmInspecao: encerrarInspecaoSeForAviso(state.avisosAcionaveis, id),
          },
        } as Partial<TStore>)
        return
      }

      if (aviso.estado === 'aplicado') {
        const removidosDoAviso = removidos[id] ?? []
        const lancamentosRestaurados = reinserirRemovidos(state.lancamentos, removidosDoAviso)

        const { [id]: _removidoDoAviso, ...removidosSemAviso } = removidos

        set({
          lancamentos: lancamentosRestaurados,
          avisosAcionaveis: {
            avisos: avisos.map((a) => (a.id === id ? { ...a, estado: 'pendente' as const } : a)),
            removidos: removidosSemAviso,
            avisoEmInspecao: encerrarInspecaoSeForAviso(state.avisosAcionaveis, id),
          },
        } as Partial<TStore>)
        return
      }

      if (aviso.estado === 'dispensado') {
        // Transição pura de estado (D14 do ADR `inspecao-proposta-conciliacao`):
        // `dispensar` nunca alterou `lancamentos`, então desfazê-la também não deve.
        set({
          avisosAcionaveis: {
            ...state.avisosAcionaveis,
            avisos: avisos.map((a) => (a.id === id ? { ...a, estado: 'pendente' as const } : a)),
            avisoEmInspecao: encerrarInspecaoSeForAviso(state.avisosAcionaveis, id),
          },
        } as Partial<TStore>)
      }
    },

    dispensar: (id) => {
      const state = get()
      const { avisos } = state.avisosAcionaveis
      const aviso = avisos.find((a) => a.id === id)
      if (!aviso || aviso.estado !== 'pendente') {
        return
      }

      set({
        avisosAcionaveis: {
          ...state.avisosAcionaveis,
          avisos: avisos.map((a) => (a.id === id ? { ...a, estado: 'dispensado' as const } : a)),
          avisoEmInspecao: encerrarInspecaoSeForAviso(state.avisosAcionaveis, id),
        },
      } as Partial<TStore>)
    },

    entrarInspecao: (id) => {
      // Entrar em inspeção já é, por si, um pedido de foco: a grid deve rolar até a âncora.
      set((state) => ({
        avisosAcionaveis: {
          ...state.avisosAcionaveis,
          avisoEmInspecao: id,
          focoInspecao: state.avisosAcionaveis.focoInspecao + 1,
        },
      }) as Partial<TStore>)
    },

    sairInspecao: () => {
      set((state) => ({
        avisosAcionaveis: {
          ...state.avisosAcionaveis,
          avisoEmInspecao: null,
          candidatoEmFoco: null,
        },
      }) as Partial<TStore>)
    },

    focarInspecao: () => {
      set((state) =>
        state.avisosAcionaveis.avisoEmInspecao === null
          ? {}
          : ({
              avisosAcionaveis: {
                ...state.avisosAcionaveis,
                focoInspecao: state.avisosAcionaveis.focoInspecao + 1,
              },
            } as Partial<TStore>),
      )
    },

    focarCandidato: (idLancamento) => {
      set((state) => ({
        avisosAcionaveis: {
          ...state.avisosAcionaveis,
          candidatoEmFoco: idLancamento,
          focoInspecao: state.avisosAcionaveis.focoInspecao + 1,
        },
      }) as Partial<TStore>)
    },

    reconciliarObsoletos: (lancamentosAtuais) => {
      const state = get()
      const { avisos } = state.avisosAcionaveis
      const idsAtuais = new Set(lancamentosAtuais.map((l) => l.id))

      set({
        avisosAcionaveis: {
          ...state.avisosAcionaveis,
          avisos: avisos.map((a) => {
            if (a.estado !== 'pendente' || !a.mutacaoProposta || a.mutacaoProposta.verbo !== 'remover') {
              return a
            }
            const algumAlvoAusente = a.mutacaoProposta.alvo.some((id: number) => !idsAtuais.has(id))
            return algumAlvoAusente ? { ...a, estado: 'obsoleto' as const } : a
          }),
        },
      } as Partial<TStore>)
    },

    limparAvisos: () => {
      set({
        avisosAcionaveis: estadoInicialAvisos,
      } as Partial<TStore>)
    },
  }
}

/**
 * Retorna `null` quando `id` é o aviso atualmente em inspeção (encerrando-a),
 * ou o valor atual de `avisoEmInspecao` sem alteração caso contrário — usado
 * por `aplicar`/`dispensar`/`desfazer` para encerrar a inspeção só quando a
 * ação afeta o aviso ativo (D5/D14 do ADR `inspecao-proposta-conciliacao`).
 */
function encerrarInspecaoSeForAviso(estado: EstadoAvisosSlice, id: string): string | null {
  return estado.avisoEmInspecao === id ? null : estado.avisoEmInspecao
}

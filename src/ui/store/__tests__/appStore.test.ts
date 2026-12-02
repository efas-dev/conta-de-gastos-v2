// ADR: see Docs/specs/grid-revisao.adr.md

import { beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from '../appStore'
import type { CampoEditavel } from '../appStore'
import type { Lancamento, DicEntry } from '../../../types'
import { validarLinha } from '../../../dominio/validacao'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function lancamento(parcial: Partial<Lancamento> = {}): Lancamento {
  return {
    fonte: 'Nubank',
    data: '2025-03-15',
    transcricao: 'Mercado',
    valor: -150,
    iniciais: 'ES',
    natureza: 'Alimentação',
    descricao: 'Supermercado',
    transferenciaInterna: false,
    investimento: null,
    ...parcial,
  }
}

function dicEntry(parcial: Partial<DicEntry> = {}): DicEntry {
  return {
    chave: 'mercado',
    fonte: 'Nubank',
    natureza: 'Alimentação',
    descricao: 'Supermercado',
    iniciais: 'ES',
    vezes: 1,
    ambiguo: false,
    ...parcial,
  }
}

// ---------------------------------------------------------------------------
// Utilitário de reset — isola cada teste
// ---------------------------------------------------------------------------

function resetarStore(): void {
  useAppStore.setState({
    lancamentos: [],
    iniciais: '',
    nomeUsuario: '',
    naturezasValidas: [],
    naturezasRicas: [],
    dicEntries: [],
    avisos: [],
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
    saldoAnterior: null,
  })
}

// ---------------------------------------------------------------------------
// 1–7. Setters simples
// ---------------------------------------------------------------------------

describe('setLancamentos', () => {
  beforeEach(resetarStore)

  it('substitui o array de lancamentos no estado', () => {
    const lista = [lancamento(), lancamento({ valor: -200 })]
    useAppStore.getState().setLancamentos(lista)
    expect(useAppStore.getState().lancamentos).toEqual(lista)
  })

  it('aceita array vazio para limpar lancamentos', () => {
    useAppStore.getState().setLancamentos([lancamento()])
    useAppStore.getState().setLancamentos([])
    expect(useAppStore.getState().lancamentos).toHaveLength(0)
  })
})

describe('setIniciais', () => {
  beforeEach(resetarStore)

  it('persiste iniciais no estado', () => {
    useAppStore.getState().setIniciais('JF')
    expect(useAppStore.getState().iniciais).toBe('JF')
  })
})

describe('setSaldoAnterior', () => {
  beforeEach(resetarStore)

  it('inicia como null antes de qualquer setSaldoAnterior', () => {
    expect(useAppStore.getState().saldoAnterior).toBeNull()
  })

  it('persiste o número no estado', () => {
    useAppStore.getState().setSaldoAnterior(1500)
    expect(useAppStore.getState().saldoAnterior).toBe(1500)
  })

  it('restaura para null', () => {
    useAppStore.getState().setSaldoAnterior(1500)
    useAppStore.getState().setSaldoAnterior(null)
    expect(useAppStore.getState().saldoAnterior).toBeNull()
  })

  it('não empilha entrada em historico/futuro (sem rastreamento de undo)', () => {
    useAppStore.getState().setSaldoAnterior(1500)
    expect(useAppStore.getState().historico).toHaveLength(0)
    expect(useAppStore.getState().futuro).toHaveLength(0)
  })

  it('passa incólume por undo de uma mutação rastreada', () => {
    useAppStore.getState().setLancamentos([lancamento()])
    useAppStore.getState().setSaldoAnterior(1500)
    useAppStore.getState().editarCelula(0, 'valor', -200)
    useAppStore.getState().undo()
    expect(useAppStore.getState().saldoAnterior).toBe(1500)
  })
})

describe('setNomeUsuario', () => {
  beforeEach(resetarStore)

  it('persiste nomeUsuario no estado', () => {
    useAppStore.getState().setNomeUsuario('João Ferreira')
    expect(useAppStore.getState().nomeUsuario).toBe('João Ferreira')
  })
})

describe('setCSV', () => {
  beforeEach(resetarStore)

  it('persiste arquivo CSV no estado', () => {
    const file = new File(['Data,Valor\n'], 'extrato.csv', { type: 'text/csv' })
    useAppStore.getState().setCSV(file)
    expect(useAppStore.getState().csvArquivo).toBe(file)
  })

  it('aceita null para limpar o arquivo', () => {
    const file = new File([''], 'extrato.csv')
    useAppStore.getState().setCSV(file)
    useAppStore.getState().setCSV(null)
    expect(useAppStore.getState().csvArquivo).toBeNull()
  })
})

describe('setDic', () => {
  beforeEach(resetarStore)

  it('substitui as entradas do dicionário no estado', () => {
    const entries = [dicEntry(), dicEntry({ chave: 'farmacia' })]
    useAppStore.getState().setDic(entries)
    expect(useAppStore.getState().dicEntries).toEqual(entries)
  })
})

describe('addAviso', () => {
  beforeEach(resetarStore)

  it('adiciona aviso ao fim do array', () => {
    useAppStore.getState().addAviso('Aviso 1')
    useAppStore.getState().addAviso('Aviso 2')
    expect(useAppStore.getState().avisos).toEqual(['Aviso 1', 'Aviso 2'])
  })
})

describe('clearAvisos', () => {
  beforeEach(resetarStore)

  it('esvazia o array de avisos', () => {
    useAppStore.getState().addAviso('aviso qualquer')
    useAppStore.getState().clearAvisos()
    expect(useAppStore.getState().avisos).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// 8–12. editarCelula
// ---------------------------------------------------------------------------

describe('editarCelula', () => {
  beforeEach(() => {
    resetarStore()
    useAppStore.getState().setLancamentos([lancamento()])
  })

  it('persiste iniciais editadas', () => {
    useAppStore.getState().editarCelula(0, 'iniciais', 'JF')
    expect(useAppStore.getState().lancamentos[0].iniciais).toBe('JF')
  })

  it('persiste natureza editada — sempre em caixa alta (item 28)', () => {
    useAppStore.getState().editarCelula(0, 'natureza', 'Moradia')
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('MORADIA')
  })

  it('TL28-1: natureza digitada em minúsculas vira caixa alta ("al" → "AL")', () => {
    useAppStore.getState().editarCelula(0, 'natureza', 'al')
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('AL')
  })

  it('TLNAT-1: editarCelula corrige sigla com espaço acidental usando naturezasValidas ("A L" → "AL")', () => {
    useAppStore.setState({ naturezasValidas: ['AL', 'RR'] })
    useAppStore.getState().editarCelula(0, 'natureza', 'A L')
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('AL')
  })

  it('TLNAT-2: preencherIntervalo também corrige a sigla com caractere acidental', () => {
    useAppStore.setState({ naturezasValidas: ['AL', 'RR'] })
    useAppStore.getState().preencherIntervalo(0, 0, 'natureza', 'a l ')
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('AL')
  })

  it('TL28-2: caixa alta NÃO se aplica às demais colunas de texto', () => {
    useAppStore.getState().editarCelula(0, 'descricao', 'aluguel do mês')
    useAppStore.getState().editarCelula(0, 'iniciais', 'jf')
    expect(useAppStore.getState().lancamentos[0].descricao).toBe('aluguel do mês')
    expect(useAppStore.getState().lancamentos[0].iniciais).toBe('jf')
  })

  it('persiste descricao editada', () => {
    useAppStore.getState().editarCelula(0, 'descricao', 'Aluguel')
    expect(useAppStore.getState().lancamentos[0].descricao).toBe('Aluguel')
  })

  it('persiste valor numérico finito', () => {
    useAppStore.getState().editarCelula(0, 'valor', -200)
    expect(useAppStore.getState().lancamentos[0].valor).toBe(-200)
  })

  it('persiste valor passado como string numérica', () => {
    useAppStore.getState().editarCelula(0, 'valor', '-300')
    expect(useAppStore.getState().lancamentos[0].valor).toBe(-300)
  })

  it('rejeita NaN no campo valor — estado inalterado', () => {
    const valorOriginal = useAppStore.getState().lancamentos[0].valor
    useAppStore.getState().editarCelula(0, 'valor', NaN)
    expect(useAppStore.getState().lancamentos[0].valor).toBe(valorOriginal)
  })

  it('rejeita Infinity no campo valor — estado inalterado', () => {
    const valorOriginal = useAppStore.getState().lancamentos[0].valor
    useAppStore.getState().editarCelula(0, 'valor', Infinity)
    expect(useAppStore.getState().lancamentos[0].valor).toBe(valorOriginal)
  })

  it('rejeita string não-numérica no campo valor — estado inalterado', () => {
    const valorOriginal = useAppStore.getState().lancamentos[0].valor
    useAppStore.getState().editarCelula(0, 'valor', 'nao-e-numero')
    expect(useAppStore.getState().lancamentos[0].valor).toBe(valorOriginal)
  })
})

/**
 * Item 40 do TODO — colar na coluna Valor. O clipboard traz o texto RENDERIZADO (`-R$ 1.083,06`,
 * seja da própria grid, seja do Excel/Sheets); `Number()` devolvia `NaN` e a guarda de finitude
 * descartava a edição **em silêncio** — a célula simplesmente não mudava e nada explicava por quê.
 */
describe('editarCelula — valor em formato pt-BR (item 40)', () => {
  beforeEach(() => {
    resetarStore()
    useAppStore.getState().setLancamentos([lancamento()])
  })

  it('TL-40-4: aceita o texto contábil desenhado pela própria grid', () => {
    useAppStore.getState().editarCelula(0, 'valor', '-R$ 1.083,06')
    expect(useAppStore.getState().lancamentos[0].valor).toBe(-1083.06)
  })

  it('TL-40-5: aceita moeda pt-BR positiva vinda de fora (Excel/Sheets)', () => {
    useAppStore.getState().editarCelula(0, 'valor', 'R$ 1.234,50')
    expect(useAppStore.getState().lancamentos[0].valor).toBe(1234.5)
  })

  it('TL-40-6: aceita negativo entre parênteses (convenção contábil do Excel)', () => {
    useAppStore.getState().editarCelula(0, 'valor', '(1.234,50)')
    expect(useAppStore.getState().lancamentos[0].valor).toBe(-1234.5)
  })

  it('TL-40-7 (regressão): número sem separador de milhar segue como antes', () => {
    useAppStore.getState().editarCelula(0, 'valor', '-300')
    expect(useAppStore.getState().lancamentos[0].valor).toBe(-300)
  })

  it('TL-40-8 (regressão): texto sem nenhum dígito continua sendo rejeitado', () => {
    const original = useAppStore.getState().lancamentos[0].valor
    useAppStore.getState().editarCelula(0, 'valor', 'R$ ')
    expect(useAppStore.getState().lancamentos[0].valor).toBe(original)
  })
})

/**
 * Item 40 do TODO — "a colagem deve ser 1 mutação única". Aplicando as edições uma a uma via
 * `editarCelula`, colar um bloco de 2×3 empilhava 6 entradas no histórico e desfazer exigia 6
 * Ctrl+Z. `aplicarColagem` fecha o lote inteiro num único passo de undo.
 */
describe('aplicarColagem (item 40)', () => {
  beforeEach(() => {
    resetarStore()
    useAppStore.getState().setLancamentos([lancamento(), lancamento()])
  })

  it('TL-40-9: aplica todas as edições do lote', () => {
    useAppStore.getState().aplicarColagem([
      { indice: 0, campo: 'natureza', valor: 'AL' },
      { indice: 0, campo: 'descricao', valor: 'Almoço' },
      { indice: 1, campo: 'natureza', valor: 'MO' },
    ])
    const [l0, l1] = useAppStore.getState().lancamentos
    expect(l0.natureza).toBe('AL')
    expect(l0.descricao).toBe('Almoço')
    expect(l1.natureza).toBe('MO')
  })

  it('TL-40-10: um único undo reverte o lote inteiro', () => {
    const antes = useAppStore.getState().lancamentos.map((l) => ({ ...l }))
    useAppStore.getState().aplicarColagem([
      { indice: 0, campo: 'natureza', valor: 'AL' },
      { indice: 0, campo: 'descricao', valor: 'Almoço' },
      { indice: 1, campo: 'natureza', valor: 'MO' },
    ])
    useAppStore.getState().undo()
    expect(useAppStore.getState().lancamentos).toEqual(antes)
  })

  it('TL-40-11: lote vazio não mexe no histórico', () => {
    useAppStore.getState().aplicarColagem([])
    expect(useAppStore.getState().historico).toHaveLength(0)
  })

  it('TL-40-12: a normalização de cada campo continua valendo (natureza em caixa alta)', () => {
    useAppStore.getState().aplicarColagem([{ indice: 0, campo: 'natureza', valor: 'al' }])
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('AL')
  })
})

// ---------------------------------------------------------------------------
// 13. excluirLinha
// ---------------------------------------------------------------------------

describe('excluirLinha', () => {
  beforeEach(() => {
    resetarStore()
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A' }),
      lancamento({ transcricao: 'B' }),
      lancamento({ transcricao: 'C' }),
    ])
  })

  it('remove a linha na posição informada', () => {
    useAppStore.getState().excluirLinha(1)
    const lancamentos = useAppStore.getState().lancamentos
    expect(lancamentos).toHaveLength(2)
    expect(lancamentos[0].transcricao).toBe('A')
    expect(lancamentos[1].transcricao).toBe('C')
  })

  it('remove a primeira linha corretamente', () => {
    useAppStore.getState().excluirLinha(0)
    expect(useAppStore.getState().lancamentos[0].transcricao).toBe('B')
  })

  it('remove a última linha corretamente', () => {
    useAppStore.getState().excluirLinha(2)
    expect(useAppStore.getState().lancamentos).toHaveLength(2)
    expect(useAppStore.getState().lancamentos[1].transcricao).toBe('B')
  })
})

// ---------------------------------------------------------------------------
// 13-bis. excluirLinha aciona reconciliarObsoletos (Task T12, ADR
// fundacao-operacoes, emenda de escopo 2026-08-04): o gatilho real da
// transição 'pendente' → 'obsoleto' (T08 só materializou a ação) mora aqui.
// ---------------------------------------------------------------------------

describe('excluirLinha aciona reconciliarObsoletos (Task T12)', () => {
  beforeEach(() => {
    resetarStore()
  })

  it('transiciona para obsoleto um aviso pendente cujo único alvo por id é removido via excluirLinha', () => {
    const l0 = lancamento({ transcricao: 'A', id: 1 })
    const l1 = lancamento({ transcricao: 'B', id: 2 })
    useAppStore.getState().setLancamentos([l0, l1])
    useAppStore.setState((s) => ({
      avisosAcionaveis: {
        ...s.avisosAcionaveis,
        avisos: [
          {
            id: 'a1',
            tipo: 'proposta',
            origem: 'conciliacao',
            mensagem: 'Proposta de teste',
            alvo: [],
            permanece: [],
            estado: 'pendente',
            mutacaoProposta: { verbo: 'remover', alvo: [l0.id] },
          },
        ],
      },
    }))

    // l0 está na posição 0 — excluirLinha(0) remove exatamente o alvo de a1.
    useAppStore.getState().excluirLinha(0)

    expect(
      useAppStore.getState().avisosAcionaveis.avisos.find((a) => a.id === 'a1')?.estado,
    ).toBe('obsoleto')
  })

  it('mantém pendente um aviso cujo alvo por id continua presente após excluirLinha remover outra linha', () => {
    const l0 = lancamento({ transcricao: 'A', id: 1 })
    const l1 = lancamento({ transcricao: 'B', id: 2 })
    useAppStore.getState().setLancamentos([l0, l1])
    useAppStore.setState((s) => ({
      avisosAcionaveis: {
        ...s.avisosAcionaveis,
        avisos: [
          {
            id: 'a1',
            tipo: 'proposta',
            origem: 'conciliacao',
            mensagem: 'Proposta de teste',
            alvo: [],
            permanece: [],
            estado: 'pendente',
            mutacaoProposta: { verbo: 'remover', alvo: [l0.id] },
          },
        ],
      },
    }))

    // l1 (posição 1) é removida — l0 (o alvo real de a1) continua presente.
    useAppStore.getState().excluirLinha(1)

    expect(
      useAppStore.getState().avisosAcionaveis.avisos.find((a) => a.id === 'a1')?.estado,
    ).toBe('pendente')
  })
})

// ---------------------------------------------------------------------------
// 14–17. moverLinha
// ---------------------------------------------------------------------------

describe('moverLinha', () => {
  beforeEach(() => {
    resetarStore()
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A' }),
      lancamento({ transcricao: 'B' }),
      lancamento({ transcricao: 'C' }),
    ])
  })

  it("'cima' troca a linha com a anterior", () => {
    useAppStore.getState().moverLinha(1, 'cima')
    const lancamentos = useAppStore.getState().lancamentos
    expect(lancamentos[0].transcricao).toBe('B')
    expect(lancamentos[1].transcricao).toBe('A')
    expect(lancamentos[2].transcricao).toBe('C')
  })

  it("'baixo' troca a linha com a seguinte", () => {
    useAppStore.getState().moverLinha(1, 'baixo')
    const lancamentos = useAppStore.getState().lancamentos
    expect(lancamentos[0].transcricao).toBe('A')
    expect(lancamentos[1].transcricao).toBe('C')
    expect(lancamentos[2].transcricao).toBe('B')
  })

  it("'cima' no índice 0 não altera o estado", () => {
    const antes = useAppStore.getState().lancamentos.map((l) => l.transcricao)
    useAppStore.getState().moverLinha(0, 'cima')
    const depois = useAppStore.getState().lancamentos.map((l) => l.transcricao)
    expect(depois).toEqual(antes)
  })

  it("'baixo' no último índice não altera o estado", () => {
    const antes = useAppStore.getState().lancamentos.map((l) => l.transcricao)
    useAppStore.getState().moverLinha(2, 'baixo')
    const depois = useAppStore.getState().lancamentos.map((l) => l.transcricao)
    expect(depois).toEqual(antes)
  })
})

// ---------------------------------------------------------------------------
// 18. aplicarSplit
// ---------------------------------------------------------------------------

describe('aplicarSplit', () => {
  beforeEach(() => {
    resetarStore()
    useAppStore.getState().setLancamentos([
      lancamento({ valor: -100 }),
      lancamento({ transcricao: 'Outro', valor: -50 }),
    ])
  })

  it('substitui a linha pela lista resultante de ratearSplit (N=2)', () => {
    useAppStore.getState().aplicarSplit(0, [{ iniciais: 'ES' }, { iniciais: 'JF' }])
    const lancamentos = useAppStore.getState().lancamentos
    // A linha 0 expandiu para 2 + linha original 1 → total 3
    expect(lancamentos).toHaveLength(3)
    expect(lancamentos[0].iniciais).toBe('ES')
    expect(lancamentos[1].iniciais).toBe('JF')
    expect(lancamentos[2].transcricao).toBe('Outro')
  })

  it('soma dos valores das linhas resultantes é igual ao valor original', () => {
    useAppStore.getState().aplicarSplit(0, [{ iniciais: 'ES' }, { iniciais: 'JF' }, { iniciais: 'MR' }])
    const lancamentos = useAppStore.getState().lancamentos
    const soma = lancamentos.slice(0, 3).reduce((acc, l) => acc + l.valor, 0)
    // Valor original era -100; as 3 primeiras linhas são o split, a 4ª é 'Outro'
    expect(soma).toBe(-100)
  })

  it('N=1 alvo substitui a linha por lista unitária com valor idêntico', () => {
    useAppStore.getState().aplicarSplit(0, [{ iniciais: 'ES' }])
    const lancamentos = useAppStore.getState().lancamentos
    expect(lancamentos).toHaveLength(2)
    expect(lancamentos[0].valor).toBe(-100)
  })

  it('só a primeira parte conserva o id da linha original', () => {
    useAppStore.setState({
      lancamentos: [
        lancamento({ id: 50, valor: -100, transcricao: 'Uber NuPay' }),
        lancamento({ id: 80, transcricao: 'BRUNO', valor: -230 }),
      ],
    })
    useAppStore.getState().aplicarSplit(0, [{ iniciais: 'ES' }, { iniciais: 'JF' }])
    const lancamentos = useAppStore.getState().lancamentos
    expect(lancamentos[0].id).toBe(50)
    expect(lancamentos[1].id).not.toBe(50)
    expect(lancamentos[1].id).not.toBe(80)
    expect(new Set(lancamentos.map((l) => l.id)).size).toBe(lancamentos.length)
  })
})

// ---------------------------------------------------------------------------
// 18-bis. inserirLinha (item 38) — linha em branco criada pela grid
// ---------------------------------------------------------------------------

describe('inserirLinha (item 38)', () => {
  beforeEach(() => {
    resetarStore()
    useAppStore.getState().setIniciais('ES')
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A', id: 1 }),
      lancamento({ transcricao: 'B', id: 2 }),
      lancamento({ transcricao: 'C', id: 3 }),
    ])
  })

  it('TL-38-16: insere ABAIXO da linha informada — a lista cresce em 1 e a nova linha fica em indice+1', () => {
    useAppStore.getState().inserirLinha(1, 'abaixo', '2026-08')
    const lancamentos = useAppStore.getState().lancamentos
    expect(lancamentos).toHaveLength(4)
    expect(lancamentos.map((l) => l.transcricao)).toEqual(['A', 'B', '', 'C'])
  })

  it('TL-38-17: insere ACIMA quando pedido — a nova linha fica exatamente no índice informado', () => {
    useAppStore.getState().inserirLinha(1, 'acima', '2026-08')
    expect(useAppStore.getState().lancamentos.map((l) => l.transcricao)).toEqual(['A', '', 'B', 'C'])
  })

  it('TL-38-18: inserir ACIMA da primeira linha põe a nova no topo — o único jeito de criar uma linha antes de todas', () => {
    useAppStore.getState().inserirLinha(0, 'acima', '2026-08')
    expect(useAppStore.getState().lancamentos[0].transcricao).toBe('')
    expect(useAppStore.getState().lancamentos[1].transcricao).toBe('A')
  })

  it('TL-38-19: insere na lista vazia sem depender de índice válido', () => {
    useAppStore.getState().setLancamentos([])
    useAppStore.getState().inserirLinha(0, 'abaixo', '2026-08')
    expect(useAppStore.getState().lancamentos).toHaveLength(1)
  })

  it('TL-38-20: defaults da linha em branco — fonte "manual", valor 0, transcrição/natureza/descrição vazias', () => {
    useAppStore.getState().inserirLinha(0, 'abaixo', '2026-08')
    const nova = useAppStore.getState().lancamentos[1]
    expect(nova.fonte).toBe('manual')
    expect(nova.valor).toBe(0)
    expect(nova.transcricao).toBe('')
    expect(nova.natureza).toBe('')
    expect(nova.descricao).toBe('')
  })

  it('TL-38-21: as iniciais da nova linha são as da sessão, como nos forms de VR/rendimentos', () => {
    useAppStore.getState().setIniciais('JF')
    useAppStore.getState().inserirLinha(0, 'abaixo', '2026-08')
    expect(useAppStore.getState().lancamentos[1].iniciais).toBe('JF')
  })

  it('TL-38-22: a data é o primeiro dia do mês de referência — ISO válida, dentro do mês que está sendo fechado', () => {
    useAppStore.getState().inserirLinha(0, 'abaixo', '2026-08')
    expect(useAppStore.getState().lancamentos[1].data).toBe('2026-08-01')
  })

  it('TL-38-23: sem mesRef (ou com mesRef malformado) a data cai no default do app, nunca em string vazia', () => {
    useAppStore.getState().inserirLinha(0, 'abaixo', undefined)
    useAppStore.getState().inserirLinha(0, 'abaixo', 'lixo')
    const manuais = useAppStore.getState().lancamentos.filter((l) => l.fonte === 'manual')
    expect(manuais).toHaveLength(2)
    for (const l of manuais) {
      expect(l.data).toMatch(/^\d{4}-\d{2}-01$/)
    }
  })

  it('TL-38-24: a nova linha ganha id serial próprio, distinto de todos os já existentes', () => {
    useAppStore.getState().inserirLinha(0, 'abaixo', '2026-08')
    const lancamentos = useAppStore.getState().lancamentos
    const ids = lancamentos.map((l) => l.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(typeof lancamentos[1].id).toBe('number')
  })

  it('TL-38-25: marca o estado como sujo', () => {
    useAppStore.setState({ sujo: false })
    expect(useAppStore.getState().sujo).toBe(false)
    useAppStore.getState().inserirLinha(0, 'abaixo', '2026-08')
    expect(useAppStore.getState().sujo).toBe(true)
  })

  it('TL-38-26: é UMA mutação única no histórico — um Ctrl+Z remove a linha inteira', () => {
    const antes = useAppStore.getState().historico.length
    useAppStore.getState().inserirLinha(1, 'abaixo', '2026-08')
    expect(useAppStore.getState().historico.length).toBe(antes + 1)

    useAppStore.getState().undo()
    expect(useAppStore.getState().lancamentos).toHaveLength(3)
    expect(useAppStore.getState().lancamentos.map((l) => l.transcricao)).toEqual(['A', 'B', 'C'])
  })

  it('TL-38-27: redo reinsere a linha na mesma posição', () => {
    useAppStore.getState().inserirLinha(1, 'abaixo', '2026-08')
    useAppStore.getState().undo()
    useAppStore.getState().redo()
    expect(useAppStore.getState().lancamentos.map((l) => l.transcricao)).toEqual(['A', 'B', '', 'C'])
  })

  it('TL-38-28: a visão derivada que a grid desenha acompanha a inserção', () => {
    useAppStore.getState().inserirLinha(1, 'abaixo', '2026-08')
    expect(useAppStore.getState().lancamentosVisiveis).toHaveLength(4)
    expect(useAppStore.getState().mapaIndiceVisualReal).toHaveLength(4)
  })

  it('TL-38-29: a linha em branco nasce sem natureza e aparece no filtro "só incompletos" — não é escondida do usuário', () => {
    // Mesmo critério de `calcularVisao` (`appStore.ts`), que alimenta o filtro da barra da grid.
    const contar = () =>
      useAppStore.getState().lancamentos.filter((l) => !l.natureza || !l.iniciais).length
    const antes = contar()
    useAppStore.getState().inserirLinha(0, 'abaixo', '2026-08')
    expect(contar()).toBe(antes + 1)
  })

  it('TL-38-66: no contador "X de Y classificados" (e no aviso do modal de exportação) a linha recém-inserida NÃO conta como pendente enquanto estiver totalmente vazia — `validarLinha` só cobra natureza de linha com dados', () => {
    // Verificado no app em 2026-09-09: inserir uma linha leva o contador de "0 de 2" para "1 de 3".
    // Não é bug: `validarLinha` (`src/dominio/validacao.ts`) considera "precisa de atenção" apenas
    // a linha que TEM dados (transcrição ou valor) e não tem natureza. Uma linha ainda intocada não
    // é dívida de classificação — ela vira pendente no instante em que o usuário digita um valor.
    useAppStore.setState({ naturezasValidas: ['Alimentação'] })
    useAppStore.getState().inserirLinha(0, 'abaixo', '2026-08')
    const nova = useAppStore.getState().lancamentos[1]
    expect(validarLinha(nova, ['Alimentação'])).toBe(false)

    useAppStore.getState().editarCelula(1, 'valor', -30)
    expect(validarLinha(useAppStore.getState().lancamentos[1], ['Alimentação'])).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// 19–23. undo
// ---------------------------------------------------------------------------

describe('undo', () => {
  beforeEach(() => {
    resetarStore()
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A', valor: -100 }),
      lancamento({ transcricao: 'B', valor: -200 }),
    ])
  })

  it('reverte editarCelula — estado volta ao anterior', () => {
    useAppStore.getState().editarCelula(0, 'natureza', 'Moradia')
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('MORADIA')
    useAppStore.getState().undo()
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('Alimentação')
  })

  it('reverte excluirLinha — linha reintegrada no mesmo índice', () => {
    useAppStore.getState().excluirLinha(0)
    expect(useAppStore.getState().lancamentos).toHaveLength(1)
    useAppStore.getState().undo()
    expect(useAppStore.getState().lancamentos).toHaveLength(2)
    expect(useAppStore.getState().lancamentos[0].transcricao).toBe('A')
  })

  it('reverte moverLinha — posições restauradas', () => {
    useAppStore.getState().moverLinha(0, 'baixo')
    expect(useAppStore.getState().lancamentos[0].transcricao).toBe('B')
    useAppStore.getState().undo()
    expect(useAppStore.getState().lancamentos[0].transcricao).toBe('A')
    expect(useAppStore.getState().lancamentos[1].transcricao).toBe('B')
  })

  it('reverte aplicarSplit — linha original restaurada', () => {
    useAppStore.getState().aplicarSplit(0, [{ iniciais: 'ES' }, { iniciais: 'JF' }])
    expect(useAppStore.getState().lancamentos).toHaveLength(3)
    useAppStore.getState().undo()
    expect(useAppStore.getState().lancamentos).toHaveLength(2)
    expect(useAppStore.getState().lancamentos[0].valor).toBe(-100)
  })

  it('undo consecutivo reverte múltiplas operações em ordem inversa', () => {
    useAppStore.getState().editarCelula(0, 'natureza', 'Moradia')
    useAppStore.getState().editarCelula(0, 'natureza', 'Saúde')
    useAppStore.getState().undo()
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('MORADIA')
    useAppStore.getState().undo()
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('Alimentação')
  })

  it('sem efeito quando histórico está vazio', () => {
    expect(useAppStore.getState().historico).toHaveLength(0)
    const antes = useAppStore.getState().lancamentos.map((l) => l.transcricao)
    useAppStore.getState().undo()
    const depois = useAppStore.getState().lancamentos.map((l) => l.transcricao)
    expect(depois).toEqual(antes)
  })
})

describe('redo', () => {
  beforeEach(() => {
    resetarStore()
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A', valor: -100 }),
      lancamento({ transcricao: 'B', valor: -200 }),
    ])
  })

  it('refaz editarCelula após undo — valor reaplicado', () => {
    useAppStore.getState().editarCelula(0, 'natureza', 'Moradia')
    useAppStore.getState().undo()
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('Alimentação')
    useAppStore.getState().redo()
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('MORADIA')
  })

  it('refaz excluirLinha após undo — linha removida de novo', () => {
    useAppStore.getState().excluirLinha(0)
    useAppStore.getState().undo()
    expect(useAppStore.getState().lancamentos).toHaveLength(2)
    useAppStore.getState().redo()
    expect(useAppStore.getState().lancamentos).toHaveLength(1)
    expect(useAppStore.getState().lancamentos[0].transcricao).toBe('B')
  })

  it('nova mutação invalida o redo (futuro é zerado)', () => {
    useAppStore.getState().editarCelula(0, 'natureza', 'Moradia')
    useAppStore.getState().undo()
    expect(useAppStore.getState().futuro).toHaveLength(1)
    useAppStore.getState().editarCelula(1, 'natureza', 'Saúde')
    expect(useAppStore.getState().futuro).toHaveLength(0)
    // redo agora é no-op — a natureza do índice 0 permanece revertida
    useAppStore.getState().redo()
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('Alimentação')
  })

  it('sem efeito quando futuro está vazio', () => {
    const antes = useAppStore.getState().lancamentos.map((l) => l.natureza)
    useAppStore.getState().redo()
    const depois = useAppStore.getState().lancamentos.map((l) => l.natureza)
    expect(depois).toEqual(antes)
  })
})

// ---------------------------------------------------------------------------
// Flag `sujo` — Task 3 da spec grid-autocomplete-aviso-saida
// ---------------------------------------------------------------------------

describe('flag sujo', () => {
  beforeEach(() => {
    resetarStore()
    useAppStore.getState().setLancamentos([lancamento()])
    // Após setLancamentos com não-vazio, sujo fica true.
    // Resetar manualmente para testar a partir de estado limpo nos casos que precisam.
    useAppStore.setState({ sujo: false })
  })

  it('sujo liga após editarCelula', () => {
    expect(useAppStore.getState().sujo).toBe(false)
    useAppStore.getState().editarCelula(0, 'natureza', 'Moradia')
    expect(useAppStore.getState().sujo).toBe(true)
  })

  it('sujo liga após setLancamentos com array não-vazio', () => {
    expect(useAppStore.getState().sujo).toBe(false)
    useAppStore.getState().setLancamentos([lancamento()])
    expect(useAppStore.getState().sujo).toBe(true)
  })

  it('sujo desliga após marcarLimpo()', () => {
    useAppStore.getState().editarCelula(0, 'natureza', 'Moradia')
    expect(useAppStore.getState().sujo).toBe(true)
    useAppStore.getState().marcarLimpo()
    expect(useAppStore.getState().sujo).toBe(false)
  })

  // TL-T5-01: undo não limpa o flag sujo (D6 do ADR — sujo fora de EstadoMutavel)
  it('undo após editarCelula mantém sujo: true — undo NÃO limpa o flag', () => {
    expect(useAppStore.getState().sujo).toBe(false)
    useAppStore.getState().editarCelula(0, 'natureza', 'Moradia')
    expect(useAppStore.getState().sujo).toBe(true)
    useAppStore.getState().undo()
    // Undo restaura o valor de natureza, mas sujo permanece true (D6)
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('Alimentação')
    expect(useAppStore.getState().sujo).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// lancamentosVisiveis — TL-T1-06 a TL-T1-11
// ---------------------------------------------------------------------------

describe('lancamentosVisiveis', () => {
  beforeEach(resetarStore)

  // TL-T1-06: sem filtro retorna todos os lançamentos
  it('sem filtro retorna todos os lançamentos na ordem original', () => {
    const lista = [
      lancamento({ transcricao: 'A' }),
      lancamento({ transcricao: 'B' }),
      lancamento({ transcricao: 'C' }),
    ]
    useAppStore.getState().setLancamentos(lista)
    const visiveis = useAppStore.getState().lancamentosVisiveis
    expect(visiveis).toHaveLength(3)
    expect(visiveis[0].transcricao).toBe('A')
    expect(visiveis[2].transcricao).toBe('C')
  })

  // TL-T1-07: filtro por fonte reduz a lista
  it('filtro por fonte retorna apenas lançamentos da fonte selecionada', () => {
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A', fonte: 'Nubank' }),
      lancamento({ transcricao: 'B', fonte: 'Itaú' }),
      lancamento({ transcricao: 'C', fonte: 'Nubank' }),
    ])
    useAppStore.getState().setFiltroFontes(['Nubank'])
    const visiveis = useAppStore.getState().lancamentosVisiveis
    expect(visiveis).toHaveLength(2)
    expect(visiveis.every((l) => l.fonte === 'Nubank')).toBe(true)
  })

  // TL-T1-08: filtro por natureza reduz a lista
  it('filtro por natureza retorna apenas lançamentos da natureza selecionada', () => {
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A', natureza: 'Alimentação' }),
      lancamento({ transcricao: 'B', natureza: 'Moradia' }),
      lancamento({ transcricao: 'C', natureza: 'Alimentação' }),
    ])
    useAppStore.getState().setFiltroNaturezas(['Moradia'])
    const visiveis = useAppStore.getState().lancamentosVisiveis
    expect(visiveis).toHaveLength(1)
    expect(visiveis[0].transcricao).toBe('B')
  })

  // TL-T1-09: filtroSoIncompletos usa o MESMO critério do contador da toolbar
  // (`validarLinha`). O critério anterior (`!natureza || !iniciais`) era próprio deste
  // filtro e divergia do número que o usuário lê na tela — ver TL-INC-1..4 abaixo.
  it('filtroSoIncompletos mostra apenas lançamentos que `validarLinha` considera pendentes', () => {
    useAppStore.setState({ naturezasValidas: ['AL', 'MO'] })
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A', natureza: 'AL', iniciais: 'ES' }),
      lancamento({ transcricao: 'B', natureza: '', iniciais: 'ES' }),
      lancamento({ transcricao: 'C', natureza: 'MO', iniciais: '' }),
    ])
    useAppStore.getState().setFiltroSoIncompletos(true)
    const visiveis = useAppStore.getState().lancamentosVisiveis
    expect(visiveis).toHaveLength(1)
    expect(visiveis.map((l) => l.transcricao)).toEqual(['B'])
  })

  // -------------------------------------------------------------------------
  // TL-INC-1..4 — item 39.2 do TODO: o filtro "só incompletos" é o localizador
  // do contador "X de Y classificados". Os dois PRECISAM responder à mesma
  // pergunta, senão o filtro entrega uma lista que não bate com o número.
  // -------------------------------------------------------------------------

  // TL-INC-1: iniciais vazias NÃO são incompletude — VR e rendimentos nascem com
  // `iniciais: ''` de propósito (`src/dominio/vr.ts`, `src/dominio/rendimentos.ts`),
  // e o contador nunca as cobrou.
  it('TL-INC-1: linha classificada com iniciais vazias não conta como incompleta', () => {
    useAppStore.setState({ naturezasValidas: ['AL'] })
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'VR do mês', natureza: 'AL', iniciais: '' }),
    ])
    useAppStore.getState().setFiltroSoIncompletos(true)
    expect(useAppStore.getState().lancamentosVisiveis).toHaveLength(0)
  })

  // TL-INC-2: natureza fora de `naturezasValidas` É incompletude — o contador a
  // cobra (`validarLinha`) e o filtro antigo a deixava escondida.
  it('TL-INC-2: linha com natureza fora da lista válida aparece no filtro', () => {
    useAppStore.setState({ naturezasValidas: ['AL', 'MO'] })
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A', natureza: 'AL', iniciais: 'ES' }),
      lancamento({ transcricao: 'B', natureza: 'XYZ', iniciais: 'ES' }),
    ])
    useAppStore.getState().setFiltroSoIncompletos(true)
    const visiveis = useAppStore.getState().lancamentosVisiveis
    expect(visiveis.map((l) => l.transcricao)).toEqual(['B'])
  })

  // TL-INC-3: a linha em branco inserida à mão (item 38) não tem transcrição nem
  // valor — `validarLinha` não a cobra, e agora o filtro também não a mostra.
  it('TL-INC-3: linha totalmente em branco não aparece no filtro', () => {
    useAppStore.setState({ naturezasValidas: ['AL'] })
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: '', valor: 0, natureza: '', iniciais: '' }),
    ])
    useAppStore.getState().setFiltroSoIncompletos(true)
    expect(useAppStore.getState().lancamentosVisiveis).toHaveLength(0)
  })

  // TL-INC-4: o invariante que amarra os dois — sobre um conjunto misto, o número
  // de linhas visíveis com o filtro ligado é exatamente o número de pendentes que
  // a toolbar anuncia.
  it('TL-INC-4: visíveis sob o filtro == pendentes contados por validarLinha', () => {
    const naturezasValidas = ['AL', 'MO']
    useAppStore.setState({ naturezasValidas })
    const lista = [
      lancamento({ transcricao: 'ok', natureza: 'AL', iniciais: 'ES' }),
      lancamento({ transcricao: 'sem natureza', natureza: '', iniciais: 'ES' }),
      lancamento({ transcricao: 'natureza inválida', natureza: 'ZZ', iniciais: 'ES' }),
      lancamento({ transcricao: 'sem iniciais', natureza: 'MO', iniciais: '' }),
      lancamento({ transcricao: '', valor: 0, natureza: '', iniciais: '' }),
    ]
    useAppStore.getState().setLancamentos(lista)
    useAppStore.getState().setFiltroSoIncompletos(true)

    const pendentes = lista.filter((l) => validarLinha(l, naturezasValidas)).length
    expect(useAppStore.getState().lancamentosVisiveis).toHaveLength(pendentes)
  })

  // TL-T1-10: ordenação asc/desc por coluna
  it('ordenação por valor asc ordena do menor para o maior', () => {
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A', valor: -300 }),
      lancamento({ transcricao: 'B', valor: -100 }),
      lancamento({ transcricao: 'C', valor: -200 }),
    ])
    useAppStore.getState().setOrdenacao('valor', 'asc')
    const visiveis = useAppStore.getState().lancamentosVisiveis
    expect(visiveis[0].valor).toBe(-300)
    expect(visiveis[1].valor).toBe(-200)
    expect(visiveis[2].valor).toBe(-100)
  })

  it('ordenação por valor desc ordena do maior para o menor', () => {
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A', valor: -300 }),
      lancamento({ transcricao: 'B', valor: -100 }),
      lancamento({ transcricao: 'C', valor: -200 }),
    ])
    useAppStore.getState().setOrdenacao('valor', 'desc')
    const visiveis = useAppStore.getState().lancamentosVisiveis
    expect(visiveis[0].valor).toBe(-100)
    expect(visiveis[1].valor).toBe(-200)
    expect(visiveis[2].valor).toBe(-300)
  })

  // TL-T1-11: múltiplos filtros combinados (fonte + natureza)
  it('múltiplos filtros combinados restringem a lista cumulativamente', () => {
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A', fonte: 'Nubank', natureza: 'Alimentação' }),
      lancamento({ transcricao: 'B', fonte: 'Itaú', natureza: 'Alimentação' }),
      lancamento({ transcricao: 'C', fonte: 'Nubank', natureza: 'Moradia' }),
    ])
    useAppStore.getState().setFiltroFontes(['Nubank'])
    useAppStore.getState().setFiltroNaturezas(['Alimentação'])
    const visiveis = useAppStore.getState().lancamentosVisiveis
    expect(visiveis).toHaveLength(1)
    expect(visiveis[0].transcricao).toBe('A')
  })

  // TL-T1-17: lancamentos permanece inalterado por filtro/ordenação
  it('o array lancamentos permanece inalterado quando filtros estão ativos', () => {
    const lista = [
      lancamento({ transcricao: 'A', fonte: 'Nubank' }),
      lancamento({ transcricao: 'B', fonte: 'Itaú' }),
      lancamento({ transcricao: 'C', fonte: 'Nubank' }),
    ]
    useAppStore.getState().setLancamentos(lista)
    useAppStore.getState().setFiltroFontes(['Nubank'])
    expect(useAppStore.getState().lancamentos).toHaveLength(3)
    expect(useAppStore.getState().lancamentosVisiveis).toHaveLength(2)
  })
})

// ---------------------------------------------------------------------------
// Filtros fora do histórico — TL-T1-16
// ---------------------------------------------------------------------------

describe('filtros fora do histórico de undo/redo', () => {
  beforeEach(() => {
    resetarStore()
    useAppStore.getState().setLancamentos([
      lancamento({ fonte: 'Nubank' }),
      lancamento({ fonte: 'Itaú' }),
    ])
    useAppStore.setState({ historico: [], futuro: [] })
  })

  // TL-T1-16: mudanças nos campos de filtro NÃO geram entradas no historico
  it('setFiltroFontes não gera entrada no histórico', () => {
    useAppStore.getState().setFiltroFontes(['Nubank'])
    expect(useAppStore.getState().historico).toHaveLength(0)
  })

  it('setFiltroNaturezas não gera entrada no histórico', () => {
    useAppStore.getState().setFiltroNaturezas(['Alimentação'])
    expect(useAppStore.getState().historico).toHaveLength(0)
  })

  it('setFiltroSoIncompletos não gera entrada no histórico', () => {
    useAppStore.getState().setFiltroSoIncompletos(true)
    expect(useAppStore.getState().historico).toHaveLength(0)
  })

  it('setOrdenacao não gera entrada no histórico', () => {
    useAppStore.getState().setOrdenacao('valor', 'desc')
    expect(useAppStore.getState().historico).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// preencherIntervalo — TL-T1-01 a TL-T1-05, TL-T1-18
// ---------------------------------------------------------------------------

describe('preencherIntervalo', () => {
  beforeEach(resetarStore)

  // TL-T1-01: aplica valor em campo editável em intervalo completo sem filtro
  it('sem filtro preenche campo editável em todas as linhas do intervalo', () => {
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A', natureza: 'Alimentação' }),
      lancamento({ transcricao: 'B', natureza: 'Alimentação' }),
      lancamento({ transcricao: 'C', natureza: 'Alimentação' }),
    ])
    useAppStore.getState().preencherIntervalo(0, 2, 'natureza', 'Moradia')
    const lancamentos = useAppStore.getState().lancamentos
    expect(lancamentos[0].natureza).toBe('MORADIA')
    expect(lancamentos[1].natureza).toBe('MORADIA')
    expect(lancamentos[2].natureza).toBe('MORADIA')
  })

  // Item 28: fill handle também normaliza para caixa alta
  it('TL28-3: preencherIntervalo com natureza minúscula grava em caixa alta', () => {
    useAppStore.getState().setLancamentos([lancamento(), lancamento()])
    useAppStore.getState().preencherIntervalo(0, 1, 'natureza', 'al')
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('AL')
    expect(useAppStore.getState().lancamentos[1].natureza).toBe('AL')
  })

  // TL-T1-02: ignora colunas somente leitura
  it('ignora coluna "fonte" (somente leitura) e não altera nada', () => {
    useAppStore.getState().setLancamentos([
      lancamento({ fonte: 'Nubank' }),
      lancamento({ fonte: 'Nubank' }),
    ])
    useAppStore.getState().preencherIntervalo(0, 1, 'fonte' as CampoEditavel, 'Itaú')
    expect(useAppStore.getState().lancamentos[0].fonte).toBe('Nubank')
    expect(useAppStore.getState().lancamentos[1].fonte).toBe('Nubank')
  })

  it('ignora coluna "data" (somente leitura) e não altera nada', () => {
    useAppStore.getState().setLancamentos([lancamento({ data: '2025-01-01' })])
    useAppStore.getState().preencherIntervalo(0, 0, 'data' as CampoEditavel, '2030-01-01')
    expect(useAppStore.getState().lancamentos[0].data).toBe('2025-01-01')
  })

  it('ignora coluna "transcricao" (somente leitura) e não altera nada', () => {
    useAppStore.getState().setLancamentos([lancamento({ transcricao: 'Original' })])
    useAppStore.getState().preencherIntervalo(0, 0, 'transcricao' as CampoEditavel, 'Novo')
    expect(useAppStore.getState().lancamentos[0].transcricao).toBe('Original')
  })

  // TL-T1-03: com filtro ativo aplica apenas nas linhas visíveis
  it('com filtro ativo preenche apenas as linhas visíveis no intervalo', () => {
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A', fonte: 'Nubank', natureza: 'Alimentação' }),
      lancamento({ transcricao: 'B', fonte: 'Itaú', natureza: 'Alimentação' }),
      lancamento({ transcricao: 'C', fonte: 'Nubank', natureza: 'Alimentação' }),
    ])
    // Visíveis: A (visual 0, real 0), C (visual 1, real 2)
    useAppStore.getState().setFiltroFontes(['Nubank'])
    // Preenche todo o intervalo visual [0, 1]
    useAppStore.getState().preencherIntervalo(0, 1, 'natureza', 'Moradia')
    const lancamentos = useAppStore.getState().lancamentos
    expect(lancamentos[0].natureza).toBe('MORADIA') // A — visível — atualizado
    expect(lancamentos[1].natureza).toBe('Alimentação') // B — oculto — intocado
    expect(lancamentos[2].natureza).toBe('MORADIA') // C — visível — atualizado
  })

  // TL-T1-04: ignora linhas fora do intervalo
  it('não preenche linhas fora do intervalo [startRow, endRow]', () => {
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A', natureza: 'Alimentação' }),
      lancamento({ transcricao: 'B', natureza: 'Alimentação' }),
      lancamento({ transcricao: 'C', natureza: 'Alimentação' }),
    ])
    useAppStore.getState().preencherIntervalo(1, 1, 'natureza', 'Moradia')
    const lancamentos = useAppStore.getState().lancamentos
    expect(lancamentos[0].natureza).toBe('Alimentação') // fora — intocado
    expect(lancamentos[1].natureza).toBe('MORADIA')     // dentro — atualizado
    expect(lancamentos[2].natureza).toBe('Alimentação') // fora — intocado
  })

  // TL-T1-05: sem efeito quando intervalo não cobre nenhuma linha visível
  it('sem efeito quando nenhuma linha visível está no intervalo informado', () => {
    useAppStore.getState().setLancamentos([
      lancamento({ transcricao: 'A', fonte: 'Nubank', natureza: 'Alimentação' }),
      lancamento({ transcricao: 'B', fonte: 'Itaú', natureza: 'Alimentação' }),
    ])
    // Visíveis: apenas B (visual 0, real 1)
    useAppStore.getState().setFiltroFontes(['Itaú'])
    const historicoAntes = useAppStore.getState().historico.length
    // startRow=5 endRow=10 — sem linhas visíveis neste intervalo
    useAppStore.getState().preencherIntervalo(5, 10, 'natureza', 'Moradia')
    expect(useAppStore.getState().historico).toHaveLength(historicoAntes)
    expect(useAppStore.getState().lancamentos[0].natureza).toBe('Alimentação')
    expect(useAppStore.getState().lancamentos[1].natureza).toBe('Alimentação')
  })

  // TL-T1-18: empilha entrada de undo
  it('preencherIntervalo empilha pelo menos uma entrada no histórico de undo', () => {
    useAppStore.getState().setLancamentos([
      lancamento({ natureza: 'Alimentação' }),
      lancamento({ natureza: 'Alimentação' }),
    ])
    useAppStore.setState({ historico: [] })
    useAppStore.getState().preencherIntervalo(0, 1, 'natureza', 'Moradia')
    expect(useAppStore.getState().historico.length).toBeGreaterThan(0)
    // Undo reverte as mudanças
    const historicoLen = useAppStore.getState().historico.length
    for (let i = 0; i < historicoLen; i++) {
      useAppStore.getState().undo()
    }
    const lancamentos = useAppStore.getState().lancamentos
    expect(lancamentos[0].natureza).toBe('Alimentação')
    expect(lancamentos[1].natureza).toBe('Alimentação')
  })
})

// ---------------------------------------------------------------------------
// ciclarOrdenacao — ordenação por clique no cabeçalho (decisão humana 2026-07-15)
// ---------------------------------------------------------------------------

describe('ciclarOrdenacao', () => {
  beforeEach(resetarStore)

  it('primeiro clique numa coluna ativa asc', () => {
    useAppStore.getState().ciclarOrdenacao('valor')
    expect(useAppStore.getState().ordenacaoColuna).toBe('valor')
    expect(useAppStore.getState().ordenacaoDirecao).toBe('asc')
  })

  it('segundo clique na mesma coluna vira desc', () => {
    useAppStore.getState().ciclarOrdenacao('valor')
    useAppStore.getState().ciclarOrdenacao('valor')
    expect(useAppStore.getState().ordenacaoColuna).toBe('valor')
    expect(useAppStore.getState().ordenacaoDirecao).toBe('desc')
  })

  it('terceiro clique na mesma coluna remove a ordenação', () => {
    useAppStore.getState().ciclarOrdenacao('valor')
    useAppStore.getState().ciclarOrdenacao('valor')
    useAppStore.getState().ciclarOrdenacao('valor')
    expect(useAppStore.getState().ordenacaoColuna).toBeNull()
  })

  it('clicar em outra coluna reinicia o ciclo em asc', () => {
    useAppStore.getState().ciclarOrdenacao('valor')
    useAppStore.getState().ciclarOrdenacao('valor') // valor desc
    useAppStore.getState().ciclarOrdenacao('data')
    expect(useAppStore.getState().ordenacaoColuna).toBe('data')
    expect(useAppStore.getState().ordenacaoDirecao).toBe('asc')
  })

  it('re-deriva a visão: asc por valor reordena lancamentosVisiveis', () => {
    useAppStore.getState().setLancamentos([
      lancamento({ valor: -300 }),
      lancamento({ valor: -100 }),
      lancamento({ valor: -200 }),
    ])
    useAppStore.getState().ciclarOrdenacao('valor')
    const valores = useAppStore.getState().lancamentosVisiveis.map((l) => l.valor)
    expect(valores).toEqual([-300, -200, -100])
  })

  it('não gera entrada no histórico de undo', () => {
    useAppStore.getState().setLancamentos([lancamento()])
    const antes = useAppStore.getState().historico.length
    useAppStore.getState().ciclarOrdenacao('valor')
    expect(useAppStore.getState().historico.length).toBe(antes)
  })
})

// ---------------------------------------------------------------------------
// naturezasRicas — campo rico do store (spec-20260718-colinha-naturezas T2)
// ---------------------------------------------------------------------------

describe('naturezasRicas — estado inicial', () => {
  beforeEach(resetarStore)

  it('estado inicial é array vazio', () => {
    expect(useAppStore.getState().naturezasRicas).toEqual([])
  })
})

describe('setNaturezasRicas', () => {
  beforeEach(resetarStore)

  it('persiste lista de naturezas ricas no estado', () => {
    const lista = [
      { sigla: 'ALM', nome: 'Alimentação', descricao: 'Gastos com alimentação' },
      { sigla: 'TRN', nome: 'Transporte', descricao: '' },
    ]
    useAppStore.getState().setNaturezasRicas(lista)
    expect(useAppStore.getState().naturezasRicas).toEqual(lista)
  })

  it('aceita array vazio para limpar a lista', () => {
    useAppStore.getState().setNaturezasRicas([
      { sigla: 'ALM', nome: 'Alimentação', descricao: 'Gastos com alimentação' },
    ])
    useAppStore.getState().setNaturezasRicas([])
    expect(useAppStore.getState().naturezasRicas).toEqual([])
  })

  it('não altera naturezasValidas ao setar naturezasRicas', () => {
    useAppStore.setState({ naturezasValidas: ['ALM', 'TRN'] })
    useAppStore.getState().setNaturezasRicas([
      { sigla: 'EDU', nome: 'Educação', descricao: 'Cursos e livros' },
    ])
    expect(useAppStore.getState().naturezasValidas).toEqual(['ALM', 'TRN'])
  })
})

// ---------------------------------------------------------------------------
// Regressão: aplicar/desfazer de proposta propagam para a visão derivada
// (lancamentosVisiveis) — a grid renderiza da visão, não de `lancamentos`.
// Bug: aprovar uma proposta removia de `lancamentos` mas a linha continuava na
// grid porque `lancamentosVisiveis`/`mapaIndiceVisualReal` não eram recomputados.
// ---------------------------------------------------------------------------

describe('aplicar/desfazer propagam para a visão derivada (lancamentosVisiveis)', () => {
  beforeEach(() => {
    resetarStore()
    useAppStore.setState({
      avisosAcionaveis: { avisos: [], removidos: {}, avisoEmInspecao: null },
    } as Partial<ReturnType<typeof useAppStore.getState>>)
  })

  it('aprovar (aplicar) remove a linha alvo também de lancamentosVisiveis', () => {
    const lista = [lancamento({ id: '0' }), lancamento({ id: '1' }), lancamento({ id: '2' })]
    useAppStore.getState().setLancamentos(lista)
    expect(useAppStore.getState().lancamentosVisiveis).toHaveLength(3)

    useAppStore.getState().adicionarAvisos([
      {
        id: 'vp-1',
        tipo: 'proposta',
        origem: 'valor-pendente',
        mensagem: 'Valor pendente do mês anterior',
        alvo: ['1'],
        permanece: [],
        estado: 'pendente',
      },
    ])
    useAppStore.getState().aplicar('vp-1')

    // Antes do fix: lancamentos ia para 2 mas lancamentosVisiveis continuava 3.
    expect(useAppStore.getState().lancamentos).toHaveLength(2)
    expect(useAppStore.getState().lancamentosVisiveis).toHaveLength(2)
  })

  it('desfazer reinsere a linha também em lancamentosVisiveis', () => {
    const lista = [lancamento({ id: '0' }), lancamento({ id: '1' })]
    useAppStore.getState().setLancamentos(lista)
    useAppStore.getState().adicionarAvisos([
      {
        id: 'vp-2',
        tipo: 'proposta',
        origem: 'valor-pendente',
        mensagem: 'x',
        alvo: ['0'],
        permanece: [],
        estado: 'pendente',
      },
    ])
    useAppStore.getState().aplicar('vp-2')
    expect(useAppStore.getState().lancamentosVisiveis).toHaveLength(1)

    useAppStore.getState().desfazer('vp-2')
    expect(useAppStore.getState().lancamentos).toHaveLength(2)
    expect(useAppStore.getState().lancamentosVisiveis).toHaveLength(2)
  })
})

// ---------------------------------------------------------------------------
// Item 36 — sugestão de replicar classificação para transcrições idênticas
// ---------------------------------------------------------------------------

describe('sugestão de replicação (item 36)', () => {
  beforeEach(resetarStore)

  function semearTres(): void {
    // natureza/descrição vazias — o factory `lancamento()` as preenche por padrão.
    useAppStore.setState({
      lancamentos: [
        lancamento({ transcricao: 'RAIA DROGASIL SA', natureza: '', descricao: '' }),
        lancamento({ transcricao: 'RAIA DROGASIL SA', natureza: '', descricao: '' }),
        lancamento({ transcricao: 'MERCADO', natureza: '', descricao: '' }),
      ],
    })
  }

  it('TLREP-INT-1: classificar uma linha gera sugestão com os alvos idênticos', () => {
    semearTres()
    useAppStore.getState().editarCelula(0, 'natureza', 'SA')
    useAppStore.getState().editarCelula(0, 'descricao', 'Farmácia')
    const s = useAppStore.getState().sugestaoReplicacao
    expect(s).not.toBeNull()
    expect(s!.alvos).toEqual([1]) // a linha 2 (MERCADO) é diferente
    expect(s!.natureza).toBe('SA')
    expect(s!.descricao).toBe('Farmácia')
  })

  it('TLREP-INT-2: aplicarReplicacao preenche os alvos e um Ctrl+Z desfaz tudo', () => {
    semearTres()
    useAppStore.getState().editarCelula(0, 'natureza', 'SA')
    useAppStore.getState().editarCelula(0, 'descricao', 'Farmácia')
    useAppStore.getState().aplicarReplicacao()

    const l1 = useAppStore.getState().lancamentos[1]
    expect(l1.natureza).toBe('SA')
    expect(l1.descricao).toBe('Farmácia')
    expect(useAppStore.getState().sugestaoReplicacao).toBeNull()

    // Um único undo reverte o preenchimento em massa
    useAppStore.getState().undo()
    const l1apos = useAppStore.getState().lancamentos[1]
    expect(l1apos.natureza).toBe('')
    expect(l1apos.descricao).toBe('')
  })

  it('TLREP-INT-3: dispensarReplicacao limpa a sugestão sem tocar nas linhas', () => {
    semearTres()
    useAppStore.getState().editarCelula(0, 'natureza', 'SA')
    useAppStore.getState().editarCelula(0, 'descricao', 'Farmácia')
    expect(useAppStore.getState().sugestaoReplicacao).not.toBeNull()
    useAppStore.getState().dispensarReplicacao()
    expect(useAppStore.getState().sugestaoReplicacao).toBeNull()
    expect(useAppStore.getState().lancamentos[1].natureza).toBe('')
  })

  it('TLREP-INT-4: preencher só a Natureza não gera sugestão — ela surge ao completar a Descrição', () => {
    semearTres()
    useAppStore.getState().editarCelula(0, 'natureza', 'SA')
    expect(useAppStore.getState().sugestaoReplicacao).toBeNull()

    useAppStore.getState().editarCelula(0, 'descricao', 'Farmácia')
    expect(useAppStore.getState().sugestaoReplicacao).not.toBeNull()
  })

  it('TLREP-INT-5: preencher só a Descrição não gera sugestão — ela surge ao completar a Natureza', () => {
    semearTres()
    useAppStore.getState().editarCelula(0, 'descricao', 'Farmácia')
    expect(useAppStore.getState().sugestaoReplicacao).toBeNull()

    useAppStore.getState().editarCelula(0, 'natureza', 'SA')
    expect(useAppStore.getState().sugestaoReplicacao).not.toBeNull()
  })
})

// Aceitar um aviso que remove uma linha não pode deslocar o alvo dos avisos
// que ainda estão pendentes. O índice gravado na detecção apodrece; o id não.

import { beforeEach, describe, expect, it } from 'vitest'
import { detectores, orquestrarDeteccao } from '../../../dominio/registry'
import type { Lancamento } from '../../../types'
import { useAppStore } from '../appStore'
import { estadoInicialAvisos } from '../avisosSlice'

function linha(parcial: Partial<Lancamento> & Pick<Lancamento, 'id' | 'transcricao'>): Lancamento {
  return {
    fonte: 'fatura_nubank_cc',
    data: '2026-06-02',
    valor: -10,
    iniciais: '',
    natureza: '',
    descricao: '',
    ...parcial,
  }
}

/**
 * Grade em que cada alvo removível fica ABAIXO de outro. Aceitar de cima para
 * baixo é o caso que um índice posicional erra: a linha de baixo escorrega
 * para o índice que o aviso ainda guarda.
 *
 *   0 valor pendente          (sai)
 *   1 aluguel no extrato      (fica)
 *   2 pagamento da fatura     (sai — conciliação)
 *   3 mercado na fatura       (fica — casa com o pagamento)
 *   4 pagamento recebido      (sai)
 */
function grade(): Lancamento[] {
  return [
    linha({
      id: 1,
      transcricao: 'Valor pendente do mês anterior',
      valor: -5,
      origemEspecial: 'valor-pendente',
    }),
    linha({
      id: 2,
      fonte: 'extrato_itau',
      data: '2026-07-01',
      transcricao: 'Aluguel',
      valor: -999,
    }),
    linha({
      id: 5,
      fonte: 'extrato_itau',
      data: '2026-07-02',
      transcricao: 'Pagamento de fatura',
      valor: -100,
    }),
    linha({
      id: 3,
      transcricao: 'Mercado',
      valor: -100,
    }),
    linha({
      id: 6,
      data: '2026-06-04',
      transcricao: 'Pagamento recebido',
      valor: 5,
      origemEspecial: 'pagamento-recebido',
    }),
  ]
}

const DETECTORES = detectores.filter((d) =>
  ['valor-pendente', 'pagamento-recebido', 'conciliacao'].includes(d.origem),
)

function preparar(): void {
  const lancamentos = grade()
  const avisos = orquestrarDeteccao(lancamentos, DETECTORES, undefined, '2026-07')
  useAppStore.setState({
    lancamentos,
    avisosAcionaveis: { ...estadoInicialAvisos, avisos },
  })
}

function aplicarOrigem(origem: string): void {
  const aviso = useAppStore.getState().avisosAcionaveis.avisos.find((a) => a.origem === origem)
  expect(aviso?.mutacaoProposta).toMatchObject({ verbo: 'remover' })
  useAppStore.getState().aplicar(aviso!.id)
}

describe('aceitar avisos de remoção em qualquer ordem, depois de remoções anteriores', () => {
  beforeEach(preparar)

  it.each([
    ['de cima para baixo', ['valor-pendente', 'conciliacao', 'pagamento-recebido']],
    ['de baixo para cima', ['pagamento-recebido', 'conciliacao', 'valor-pendente']],
    ['o do meio primeiro', ['conciliacao', 'valor-pendente', 'pagamento-recebido']],
  ])('%s sempre tira a linha certa e preserva as que ficam', (_rotulo, ordem) => {
    for (const origem of ordem) aplicarOrigem(origem)

    expect(useAppStore.getState().lancamentos.map((l) => l.transcricao)).toEqual([
      'Aluguel',
      'Mercado',
    ])
  })

  it('o realce da inspeção acompanha o id depois que a linha de cima saiu', () => {
    aplicarOrigem('valor-pendente')

    const aviso = useAppStore
      .getState()
      .avisosAcionaveis.avisos.find((a) => a.origem === 'conciliacao')
    const lancamentos = useAppStore.getState().lancamentos
    const pagamento = lancamentos.find((l) => l.transcricao === 'Pagamento de fatura')
    const mercado = lancamentos.find((l) => l.transcricao === 'Mercado')

    expect(aviso?.alvo).toEqual([String(pagamento?.id)])
    expect(aviso?.permanece).toEqual([String(mercado?.id)])
    // O índice antigo do pagamento era 2. Depois da remoção, a posição 2 é o Mercado.
    expect(lancamentos[2]?.transcricao).toBe('Mercado')
    expect(lancamentos.find((l) => String(l.id) === aviso?.alvo[0])?.transcricao).toBe(
      'Pagamento de fatura',
    )
  })
})

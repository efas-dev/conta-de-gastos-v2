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

/**
 * Reembolso já nasce com `Lancamento.id` no alvo. O buraco da suíte anterior era
 * outro: ela nunca aceitava vários reembolsos em sequência, e nunca colocava
 * uma linha inocente (o aluguel do BRUNO) com o mesmo id de uma perna que o
 * cartão nomeia com outra transcrição. `aplicar` removia toda linha com aquele
 * id — o cartão dizia Uber e a linha do BRUNO, mais abaixo, saía junto.
 */
function gradeReembolso(): Lancamento[] {
  return [
    linha({ id: 1, data: '2026-10-01', valor: 300, transcricao: 'Crédito 300' }),
    linha({ id: 2, data: '2026-10-01', valor: -300, transcricao: 'Pix Leonardo Sugai' }),
    linha({ id: 3, data: '2026-10-02', valor: 4.5, transcricao: 'Estorno IOF Github' }),
    linha({ id: 4, data: '2026-10-02', valor: -4.5, transcricao: 'IOF Github' }),
    linha({
      id: 11,
      data: '2026-10-15',
      valor: 223.98,
      transcricao: 'Resgate 223,98',
    }),
    linha({ id: 12, data: '2026-10-15', valor: -80, transcricao: 'Cesar de Assis' }),
    linha({ id: 5, data: '2026-10-14', valor: 27.9, transcricao: 'Uber NuPay crédito' }),
    linha({ id: 6, data: '2026-10-15', valor: -27.9, transcricao: 'Uber NuPay' }),
    linha({ id: 7, data: '2026-10-09', valor: 20, transcricao: 'Matheus 20' }),
    linha({ id: 8, data: '2026-10-09', valor: -20, transcricao: 'Paróquia 20' }),
  ]
}

function avisosReembolso(lancamentos: Lancamento[]) {
  return orquestrarDeteccao(lancamentos, detectores, undefined, '2026-10').filter(
    (a) => a.origem === 'reembolso' && a.tipo === 'proposta',
  )
}

function transcricoes(): string[] {
  return useAppStore.getState().lancamentos.map((l) => l.transcricao)
}

describe('aceitar vários reembolsos em sequência, com o alvo seguinte abaixo de uma linha já removida', () => {
  it('na ordem da lista, cada aviso tira o próprio par e preserva quem fica no meio', () => {
    const lancamentos = gradeReembolso()
    const avisos = avisosReembolso(lancamentos)
    expect(avisos.map((a) => a.mensagem)).toEqual([
      expect.stringContaining('Crédito 300'),
      expect.stringContaining('IOF Github'),
      expect.stringContaining('Matheus 20'),
      expect.stringContaining('Uber NuPay'),
    ])
    // O Uber está abaixo dos dois primeiros pares. Aceitar de cima para baixo
    // é o caso em que um índice gravado na detecção passaria a apontar para
    // Resgate / Cesar / o par de baixo.
    expect(avisos[3]?.mensagem).not.toContain('Resgate')
    expect(avisos[3]?.mensagem).not.toContain('Cesar de Assis')

    useAppStore.setState({
      lancamentos,
      avisosAcionaveis: { ...estadoInicialAvisos, avisos },
    })

    for (const aviso of avisos) useAppStore.getState().aplicar(aviso.id)

    expect(transcricoes()).toEqual(['Resgate 223,98', 'Cesar de Assis'])
  })

  it('na ordem inversa também só saem as pernas nomeadas em cada cartão', () => {
    const lancamentos = gradeReembolso()
    const avisos = avisosReembolso(lancamentos)
    useAppStore.setState({
      lancamentos,
      avisosAcionaveis: { ...estadoInicialAvisos, avisos },
    })

    for (const aviso of [...avisos].reverse()) useAppStore.getState().aplicar(aviso.id)

    expect(transcricoes()).toEqual(['Resgate 223,98', 'Cesar de Assis'])
  })

  it('o cartão do Uber não apaga o BRUNO que só herdou o id da perna, mesmo depois que os pares de cima já saíram', () => {
    const lancamentos = gradeReembolso()
    const avisos = avisosReembolso(lancamentos)
    const uber = lancamentos.find((l) => l.transcricao === 'Uber NuPay')
    const avisoUber = avisos.find((a) => a.mensagem.includes('Uber NuPay'))
    expect(uber).toBeDefined()
    expect(avisoUber?.mensagem).not.toContain('BRUNO')
    expect(avisoUber?.mutacaoProposta).toMatchObject({ verbo: 'remover' })

    // Linha inocente no meio da grade, abaixo dos pares que serão aceitos
    // primeiro e acima do Uber. O id é o da perna que o cartão nomeia como
    // Uber — o mesmo efeito de um rateio, que copia o id da linha original.
    const bruno = linha({
      id: uber!.id,
      data: '2026-10-15',
      valor: -230,
      transcricao: 'BRUNO',
      descricao: 'Aluguel garagem',
    })
    const comBruno = [...lancamentos.slice(0, 4), bruno, ...lancamentos.slice(4)]

    useAppStore.setState({
      lancamentos: comBruno,
      avisosAcionaveis: { ...estadoInicialAvisos, avisos },
    })

    for (const aviso of avisos) {
      if (aviso === avisoUber) {
        expect(transcricoes()).toContain('BRUNO')
      }
      useAppStore.getState().aplicar(aviso.id)
    }

    const restantes = transcricoes()
    expect(restantes).toContain('BRUNO')
    expect(restantes).toContain('Resgate 223,98')
    expect(restantes).toContain('Cesar de Assis')
    expect(restantes).not.toContain('Uber NuPay')
    expect(restantes).not.toContain('Pix Leonardo Sugai')
    expect(restantes.filter((t) => t === 'BRUNO')).toHaveLength(1)

    useAppStore.getState().desfazer(avisoUber!.id)
    expect(transcricoes().filter((t) => t === 'BRUNO')).toHaveLength(1)
    expect(transcricoes()).toContain('Uber NuPay')
  })

  it('se a perna foi substituída por uma cópia (edição), o aviso ainda tira essa cópia e não o BRUNO que está na frente com o mesmo id', () => {
    const lancamentos = gradeReembolso()
    const avisos = avisosReembolso(lancamentos)
    const avisoUber = avisos.find((a) => a.mensagem.includes('Uber NuPay'))
    const indiceUber = lancamentos.findIndex((l) => l.transcricao === 'Uber NuPay')
    const uber = lancamentos[indiceUber]
    // Immer troca o objeto ao editar a célula. A cópia conserva id, texto e valor.
    const copia = { ...uber, descricao: 'editada' }
    const bruno = linha({
      id: uber.id,
      data: '2026-10-15',
      valor: -230,
      transcricao: 'BRUNO',
      descricao: 'Aluguel garagem',
    })
    const comCopia = [
      ...lancamentos.slice(0, 4),
      bruno,
      ...lancamentos.slice(4, indiceUber),
      copia,
      ...lancamentos.slice(indiceUber + 1),
    ]

    useAppStore.setState({
      lancamentos: comCopia,
      avisosAcionaveis: { ...estadoInicialAvisos, avisos },
    })

    for (const aviso of avisos) useAppStore.getState().aplicar(aviso.id)

    const restantes = transcricoes()
    expect(restantes).toContain('BRUNO')
    expect(restantes).not.toContain('Uber NuPay')
    expect(restantes).toContain('Resgate 223,98')
    expect(restantes).toContain('Cesar de Assis')
  })
})

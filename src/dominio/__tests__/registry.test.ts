// ADR: see Docs/specs/fundacao-operacoes.adr.md
// ADR: see Docs/specs/motor-de-pares.adr.md

import { describe, it, expect } from 'vitest'
import type { Detector, ContextoDeteccao } from '../registry'
import { detectores, orquestrarDeteccao } from '../registry'
import { detectarValorPendente, detectarPagamentoRecebido, detectarConciliacao } from '../deteccoes'
import { detectarInvestimentoAvisos } from '../investimento'
import { detectarTransferenciaInternaAvisos } from '../transferencia'
import { detectarReembolsoAvisos } from '../pares'
import { classificarFonte } from '../mes'
import type { Aviso, Lancamento } from '../../types'

function lancamento(overrides: Partial<Lancamento> = {}): Lancamento {
  return {
    id: 1,
    fonte: 'Nubank',
    data: '2026-08-01',
    transcricao: 'Compra teste',
    valor: -10,
    iniciais: 'AB',
    natureza: '',
    descricao: '',
    ...overrides,
  }
}

describe('Detector — contrato', () => {
  it('aceita um detector com escopo "por-fonte"', () => {
    const fake: Detector = {
      origem: 'fake-por-fonte',
      escopo: 'por-fonte',
      detectar: (lancamentos, contexto) => {
        expect(Array.isArray(lancamentos)).toBe(true)
        expect(Array.isArray(contexto.todosLancamentos)).toBe(true)
        return []
      },
    }
    expect(fake.escopo).toBe('por-fonte')
    expect(fake.detectar([], { todosLancamentos: [] })).toEqual([])
  })

  it('aceita um detector com escopo "global"', () => {
    const fake: Detector = {
      origem: 'fake-global',
      escopo: 'global',
      detectar: () => [],
    }
    expect(fake.escopo).toBe('global')
  })

  it('dois detectores fake (por-fonte e global) compõem um array Detector[] junto com o registry', () => {
    const fakePorFonte: Detector = { origem: 'a', escopo: 'por-fonte', detectar: () => [] }
    const fakeGlobal: Detector = { origem: 'b', escopo: 'global', detectar: () => [] }
    const lista: Detector[] = [...detectores, fakePorFonte, fakeGlobal]
    expect(lista).toHaveLength(detectores.length + 2)
  })

  it('a função de detecção devolve Aviso[] e recebe lancamentos + contexto sem mutar a entrada', () => {
    const alvo = lancamento({ id: 7, transcricao: 'Pix recebido' })
    const entrada: Lancamento[] = [alvo]
    const copiaAntes = [...entrada]

    const fake: Detector = {
      origem: 'fake-puro',
      escopo: 'global',
      detectar: (lancamentos): Aviso[] =>
        lancamentos
          .filter((l) => l.transcricao.includes('Pix'))
          .map((l) => ({
            id: `fake-${l.id}`,
            tipo: 'informativo',
            origem: 'fake-puro',
            mensagem: `achou ${l.transcricao}`,
            alvo: [],
            permanece: [],
            estado: 'pendente',
          })),
    }

    const avisos = fake.detectar(entrada, { todosLancamentos: entrada })

    expect(avisos).toHaveLength(1)
    expect(avisos[0].id).toBe('fake-7')
    expect(entrada).toEqual(copiaAntes)
  })

  it('contexto.nomeUsuario é opcional — detector fake funciona sem ele', () => {
    const fake: Detector = {
      origem: 'fake-sem-nome',
      escopo: 'por-fonte',
      detectar: (_lancamentos, contexto: ContextoDeteccao) => {
        expect(contexto.nomeUsuario).toBeUndefined()
        return []
      },
    }
    expect(fake.detectar([], { todosLancamentos: [] })).toEqual([])
  })
})

describe('registry — lista de detectores', () => {
  it('exporta detectores como array', () => {
    expect(Array.isArray(detectores)).toBe(true)
  })

  it('T06/T07/T07-bis/T4(vr-despesas)/T9(rendimentos)/T4(motor-de-pares)/T11(dicionario-chave-canonica) migram/acrescentam 9 detectores', () => {
    // 9 desde a spec `dicionario-chave-canonica` (Decisão 19), que inseriu
    // `classificacao-similaridade` entre `reembolso` e `vr`.
    expect(detectores).toHaveLength(9)
    expect(detectores.map((d) => d.origem)).toContain('classificacao-similaridade')
    expect(detectores.map((d) => d.origem)).toContain('investimento')
    expect(detectores.map((d) => d.origem)).toContain('transferencia-interna')
    expect(detectores.map((d) => d.origem)).toContain('reembolso')
    expect(detectores.map((d) => d.origem)).toContain('vr')
    expect(detectores.map((d) => d.origem)).toContain('rendimentos')
  })
})

describe('orquestrarDeteccao — detector "global"', () => {
  it('chama detectar exatamente 1 vez para lista vazia', () => {
    let chamadas = 0
    const fakeGlobal: Detector = {
      origem: 'fake-global',
      escopo: 'global',
      detectar: () => {
        chamadas++
        return []
      },
    }
    orquestrarDeteccao([], [fakeGlobal])
    expect(chamadas).toBe(1)
  })

  it('chama detectar exatamente 1 vez para lançamentos de múltiplas fontes, recebendo o array total', () => {
    let chamadas = 0
    let recebido: Lancamento[] = []
    const fakeGlobal: Detector = {
      origem: 'fake-global',
      escopo: 'global',
      detectar: (lancamentos) => {
        chamadas++
        recebido = lancamentos
        return []
      },
    }
    const l1 = lancamento({ id: 1, fonte: 'Nubank' })
    const l2 = lancamento({ id: 2, fonte: 'Itaú' })
    orquestrarDeteccao([l1, l2], [fakeGlobal])
    expect(chamadas).toBe(1)
    expect(recebido).toEqual([l1, l2])
  })
})

describe('orquestrarDeteccao — detector "por-fonte"', () => {
  it('chama detectar 2 vezes para lançamentos de 2 fontes distintas, uma vez por fatia', () => {
    const chamadasPorFonte: Lancamento[][] = []
    const fakePorFonte: Detector = {
      origem: 'fake-por-fonte',
      escopo: 'por-fonte',
      detectar: (lancamentos) => {
        chamadasPorFonte.push(lancamentos)
        return []
      },
    }
    const l1 = lancamento({ id: 1, fonte: 'Nubank' })
    const l2 = lancamento({ id: 2, fonte: 'Itaú' })
    const l3 = lancamento({ id: 3, fonte: 'Nubank' })
    orquestrarDeteccao([l1, l2, l3], [fakePorFonte])
    expect(chamadasPorFonte).toHaveLength(2)
    expect(chamadasPorFonte[0]).toEqual([l1, l3])
    expect(chamadasPorFonte[1]).toEqual([l2])
  })

  it('chama detectar 1 vez para lançamentos de uma única fonte', () => {
    let chamadas = 0
    const fakePorFonte: Detector = {
      origem: 'fake-por-fonte',
      escopo: 'por-fonte',
      detectar: () => {
        chamadas++
        return []
      },
    }
    orquestrarDeteccao([lancamento({ fonte: 'Nubank' })], [fakePorFonte])
    expect(chamadas).toBe(1)
  })

  it('não chama detectar para lista de lançamentos vazia (zero fontes = zero fatias)', () => {
    let chamadas = 0
    const fakePorFonte: Detector = {
      origem: 'fake-por-fonte',
      escopo: 'por-fonte',
      detectar: () => {
        chamadas++
        return []
      },
    }
    orquestrarDeteccao([], [fakePorFonte])
    expect(chamadas).toBe(0)
  })
})

describe('orquestrarDeteccao — detectores mistos e agregação', () => {
  it('chama o detector por-fonte N vezes (uma por fonte) e o global 1 vez', () => {
    let chamadasPorFonte = 0
    let chamadasGlobal = 0
    const fakePorFonte: Detector = {
      origem: 'fake-por-fonte',
      escopo: 'por-fonte',
      detectar: () => {
        chamadasPorFonte++
        return []
      },
    }
    const fakeGlobal: Detector = {
      origem: 'fake-global',
      escopo: 'global',
      detectar: () => {
        chamadasGlobal++
        return []
      },
    }
    const lancamentos = [
      lancamento({ id: 1, fonte: 'Nubank' }),
      lancamento({ id: 2, fonte: 'Itaú' }),
      lancamento({ id: 3, fonte: 'Inter' }),
    ]
    orquestrarDeteccao(lancamentos, [fakePorFonte, fakeGlobal])
    expect(chamadasPorFonte).toBe(3)
    expect(chamadasGlobal).toBe(1)
  })

  it('contexto.todosLancamentos é sempre o array total, não a fatia da chamada (por-fonte e global)', () => {
    const contextosVistos: Lancamento[][] = []
    const fakePorFonte: Detector = {
      origem: 'fake-por-fonte',
      escopo: 'por-fonte',
      detectar: (_lancamentos, contexto) => {
        contextosVistos.push(contexto.todosLancamentos)
        return []
      },
    }
    const fakeGlobal: Detector = {
      origem: 'fake-global',
      escopo: 'global',
      detectar: (_lancamentos, contexto) => {
        contextosVistos.push(contexto.todosLancamentos)
        return []
      },
    }
    const l1 = lancamento({ id: 1, fonte: 'Nubank' })
    const l2 = lancamento({ id: 2, fonte: 'Itaú' })
    orquestrarDeteccao([l1, l2], [fakePorFonte, fakeGlobal])
    expect(contextosVistos).toHaveLength(3) // 2 fatias por-fonte + 1 global
    for (const contexto of contextosVistos) {
      expect(contexto).toEqual([l1, l2])
    }
  })

  it('agrega (concatena, preservando ordem) os Aviso[] retornados por todas as chamadas', () => {
    const avisoDe = (origem: string, id: string): Aviso => ({
      id,
      tipo: 'informativo',
      origem,
      mensagem: `msg-${id}`,
      alvo: [],
      permanece: [],
      estado: 'pendente',
    })
    const fakePorFonte: Detector = {
      origem: 'fake-por-fonte',
      escopo: 'por-fonte',
      detectar: (lancamentos) => [avisoDe('fake-por-fonte', `pf-${lancamentos[0].fonte}`)],
    }
    const fakeGlobal: Detector = {
      origem: 'fake-global',
      escopo: 'global',
      detectar: () => [avisoDe('fake-global', 'g-1')],
    }
    const l1 = lancamento({ id: 1, fonte: 'Nubank' })
    const l2 = lancamento({ id: 2, fonte: 'Itaú' })
    const avisos = orquestrarDeteccao([l1, l2], [fakePorFonte, fakeGlobal])
    expect(avisos.map((a) => a.id)).toEqual(['pf-Nubank', 'pf-Itaú', 'g-1'])
  })

  it('repassa nomeUsuario, quando fornecido, a toda chamada de detectar (por-fonte e global)', () => {
    const nomesVistos: (string | undefined)[] = []
    const fakePorFonte: Detector = {
      origem: 'fake-por-fonte',
      escopo: 'por-fonte',
      detectar: (_lancamentos, contexto) => {
        nomesVistos.push(contexto.nomeUsuario)
        return []
      },
    }
    const fakeGlobal: Detector = {
      origem: 'fake-global',
      escopo: 'global',
      detectar: (_lancamentos, contexto) => {
        nomesVistos.push(contexto.nomeUsuario)
        return []
      },
    }
    orquestrarDeteccao([lancamento({ fonte: 'Nubank' })], [fakePorFonte, fakeGlobal], 'Fulano')
    expect(nomesVistos).toEqual(['Fulano', 'Fulano'])
  })
})

// ---------------------------------------------------------------------------
// Task 4 (spec motor-de-pares, ADR Decisão 3) — dedup pós-concatenação por
// precedência de `mutacaoProposta.alvo` na ordem do array `detectores`.
// ---------------------------------------------------------------------------

/** Aviso fake com mutacaoProposta 'remover' mirando `ids` — reivindica alvo. */
function avisoComAlvo(origem: string, id: string, ids: number[]): Aviso {
  return {
    id,
    tipo: 'proposta',
    origem,
    mensagem: `msg-${id}`,
    alvo: ids.map(String),
    permanece: [],
    estado: 'pendente',
    mutacaoProposta: { verbo: 'remover', alvo: ids },
  }
}

/** Aviso fake informativo (sem mutacaoProposta) — nunca reivindica nada. */
function avisoInformativo(origem: string, id: string, alvoTextual: string[] = []): Aviso {
  return {
    id,
    tipo: 'informativo',
    origem,
    mensagem: `msg-${id}`,
    alvo: alvoTextual,
    permanece: [],
    estado: 'pendente',
  }
}

describe('orquestrarDeteccao — dedup por precedência de alvo (Task 4)', () => {
  it('TL4-1: dois avisos com mutacaoProposta.alvo disjuntos sobrevivem os dois, na ordem de emissão', () => {
    const fake1: Detector = {
      origem: 'fake-1',
      escopo: 'global',
      detectar: () => [avisoComAlvo('fake-1', 'a1', [10])],
    }
    const fake2: Detector = {
      origem: 'fake-2',
      escopo: 'global',
      detectar: () => [avisoComAlvo('fake-2', 'a2', [20])],
    }
    const avisos = orquestrarDeteccao([], [fake1, fake2])
    expect(avisos.map((a) => a.id)).toEqual(['a1', 'a2'])
  })

  it('TL4-2: segundo aviso com mutacaoProposta.alvo idêntico ao do primeiro é descartado', () => {
    const fake1: Detector = {
      origem: 'fake-1',
      escopo: 'global',
      detectar: () => [avisoComAlvo('fake-1', 'a1', [10])],
    }
    const fake2: Detector = {
      origem: 'fake-2',
      escopo: 'global',
      detectar: () => [avisoComAlvo('fake-2', 'a2', [10])],
    }
    const avisos = orquestrarDeteccao([], [fake1, fake2])
    expect(avisos.map((a) => a.id)).toEqual(['a1'])
  })

  it('TL4-3: interseção parcial (1 de 2 ids em comum) descarta o segundo aviso POR INTEIRO', () => {
    const fake1: Detector = {
      origem: 'fake-1',
      escopo: 'global',
      detectar: () => [avisoComAlvo('fake-1', 'a1', [10])],
    }
    const fake2: Detector = {
      origem: 'fake-2',
      escopo: 'global',
      // 20 é livre, mas 10 já foi reivindicado por fake1 — o aviso inteiro cai, não só o id 10.
      detectar: () => [avisoComAlvo('fake-2', 'a2', [10, 20])],
    }
    const avisos = orquestrarDeteccao([], [fake1, fake2])
    expect(avisos.map((a) => a.id)).toEqual(['a1'])
    // id 20 não aparece em nenhum alvo sobrevivente — não foi "salvo" parcialmente.
    expect(avisos.flatMap((a) => a.mutacaoProposta?.alvo ?? [])).toEqual([10])
  })

  it('TL4-4: informativo (sem mutacaoProposta) emitido antes NÃO bloqueia proposta posterior mirando o mesmo id', () => {
    const fakeInformativo: Detector = {
      origem: 'fake-informativo',
      escopo: 'global',
      detectar: () => [avisoInformativo('fake-informativo', 'i1', ['10'])],
    }
    const fakeProposta: Detector = {
      origem: 'fake-proposta',
      escopo: 'global',
      detectar: () => [avisoComAlvo('fake-proposta', 'a1', [10])],
    }
    const avisos = orquestrarDeteccao([], [fakeInformativo, fakeProposta])
    expect(avisos.map((a) => a.id)).toEqual(['i1', 'a1'])
  })

  it('TL4-5: informativo (sem mutacaoProposta) emitido depois de uma proposta que reivindicou o mesmo id NÃO é descartado', () => {
    const fakeProposta: Detector = {
      origem: 'fake-proposta',
      escopo: 'global',
      detectar: () => [avisoComAlvo('fake-proposta', 'a1', [10])],
    }
    const fakeInformativo: Detector = {
      origem: 'fake-informativo',
      escopo: 'global',
      detectar: () => [avisoInformativo('fake-informativo', 'i1', ['10'])],
    }
    const avisos = orquestrarDeteccao([], [fakeProposta, fakeInformativo])
    expect(avisos.map((a) => a.id)).toEqual(['a1', 'i1'])
  })

  it('TL4-6: precedência é transitiva com 3+ detectores — terceiro cai se colidir com o primeiro OU com o segundo sobrevivente', () => {
    const fake1: Detector = {
      origem: 'fake-1',
      escopo: 'global',
      detectar: () => [avisoComAlvo('fake-1', 'a1', [10])],
    }
    const fake2: Detector = {
      origem: 'fake-2',
      escopo: 'global',
      detectar: () => [avisoComAlvo('fake-2', 'a2', [20])],
    }
    const fake3ColideCom1: Detector = {
      origem: 'fake-3a',
      escopo: 'global',
      detectar: () => [avisoComAlvo('fake-3a', 'a3a', [10])],
    }
    const fake4ColideCom2: Detector = {
      origem: 'fake-4',
      escopo: 'global',
      detectar: () => [avisoComAlvo('fake-4', 'a4', [20])],
    }
    const fake5Livre: Detector = {
      origem: 'fake-5',
      escopo: 'global',
      detectar: () => [avisoComAlvo('fake-5', 'a5', [30])],
    }
    const avisos = orquestrarDeteccao(
      [],
      [fake1, fake2, fake3ColideCom1, fake4ColideCom2, fake5Livre],
    )
    expect(avisos.map((a) => a.id)).toEqual(['a1', 'a2', 'a5'])
  })

  it('TL4-7: mutacaoProposta com verbo "adicionar" (sem alvo, união discriminada) nunca reivindica nem é bloqueado por dedup', () => {
    const novoLancamento: Lancamento = lancamento({ id: 999 })
    const fakeAdicionar: Detector = {
      origem: 'fake-adicionar',
      escopo: 'global',
      detectar: () => [
        {
          id: 'add1',
          tipo: 'proposta',
          origem: 'fake-adicionar',
          mensagem: 'msg-add1',
          alvo: [],
          permanece: [],
          estado: 'pendente',
          mutacaoProposta: { verbo: 'adicionar', lancamentos: [novoLancamento] },
        },
      ],
    }
    const fakeRemover: Detector = {
      origem: 'fake-remover',
      escopo: 'global',
      detectar: () => [avisoComAlvo('fake-remover', 'a1', [10])],
    }
    const avisos = orquestrarDeteccao([], [fakeAdicionar, fakeRemover])
    expect(avisos.map((a) => a.id)).toEqual(['add1', 'a1'])
  })
})

// ---------------------------------------------------------------------------
// T06 — migração de detectarValorPendente/detectarPagamentoRecebido/detectarConciliacao
// ---------------------------------------------------------------------------

describe('detectores — T06 (migração dos 3 detectores legados)', () => {
  it('contém a ordem completa de precedência, com classificacao-similaridade entre reembolso e vr (D19 de dicionario-chave-canonica)', () => {
    expect(detectores.map((d) => d.origem)).toEqual([
      'valor-pendente',
      'pagamento-recebido',
      'conciliacao',
      'investimento',
      'transferencia-interna',
      'reembolso',
      'classificacao-similaridade',
      'vr',
      'rendimentos',
    ])
  })

  it('reembolso fica posicionado imediatamente após transferencia-interna (ADR motor-de-pares, Decisão 16 — TL4-8)', () => {
    const origens = detectores.map((d) => d.origem)
    const indiceTransferencia = origens.indexOf('transferencia-interna')
    const indiceReembolso = origens.indexOf('reembolso')
    expect(indiceReembolso).toBe(indiceTransferencia + 1)
  })

  it('vr vem depois de reembolso e continua penúltimo (ADR motor-de-pares D16; adjacência revista pela D19 de dicionario-chave-canonica)', () => {
    // A D16 de `motor-de-pares` pedia que `reembolso` viesse ANTES de `vr` — a adjacência literal
    // era consequência de não haver nada entre os dois, não a intenção da decisão. A D19 de
    // `dicionario-chave-canonica` inseriu `classificacao-similaridade` nesse intervalo, o que
    // preserva a precedência que a D16 protegia e mantém `vr` penúltimo.
    const origens = detectores.map((d) => d.origem)
    const indiceReembolso = origens.indexOf('reembolso')
    const indiceVR = origens.indexOf('vr')
    expect(indiceVR).toBeGreaterThan(indiceReembolso)
    expect(indiceVR).toBe(origens.length - 2)
  })

  it('rendimentos fica posicionado imediatamente após vr — último do array (T9-RD-03)', () => {
    const origens = detectores.map((d) => d.origem)
    const indiceVR = origens.indexOf('vr')
    const indiceRendimentos = origens.indexOf('rendimentos')
    expect(indiceRendimentos).toBe(indiceVR + 1)
    expect(indiceRendimentos).toBe(origens.length - 1)
  })

  it('valor-pendente e pagamento-recebido têm escopo "global" (não "por-fonte")', () => {
    const valorPendente = detectores.find((d) => d.origem === 'valor-pendente')
    const pagamentoRecebido = detectores.find((d) => d.origem === 'pagamento-recebido')
    expect(valorPendente?.escopo).toBe('global')
    expect(pagamentoRecebido?.escopo).toBe('global')
  })

  it('conciliacao tem escopo "global"', () => {
    const conciliacao = detectores.find((d) => d.origem === 'conciliacao')
    expect(conciliacao?.escopo).toBe('global')
  })

  it('valor-pendente: alvo aponta o índice GLOBAL correto mesmo quando a fatura não é a primeira fonte do array total', () => {
    const extrato1 = lancamento({ id: 1, fonte: 'Itaú', transcricao: 'Débito extrato' })
    const extrato2 = lancamento({ id: 2, fonte: 'Itaú', transcricao: 'Outro débito extrato' })
    const faturaComum = lancamento({ id: 3, fonte: 'Nubank', transcricao: 'Compra qualquer' })
    const faturaValorPendente = lancamento({
      id: 4,
      fonte: 'Nubank',
      transcricao: 'Valor pendente do mês anterior',
      valor: -80,
      origemEspecial: 'valor-pendente',
    })
    const todosLancamentos = [extrato1, extrato2, faturaComum, faturaValorPendente]

    const avisos = orquestrarDeteccao(todosLancamentos, detectores)
    const avisoValorPendente = avisos.find((a) => a.origem === 'valor-pendente')

    expect(avisoValorPendente).toBeDefined()
    // id 4 de faturaValorPendente — não o índice 3, que apodrece quando uma linha acima sai.
    expect(avisoValorPendente?.alvo).toEqual(['4'])
    expect(avisoValorPendente?.mutacaoProposta).toEqual({ verbo: 'remover', alvo: [4] })
  })

  it('pagamento-recebido: alvo aponta o índice GLOBAL correto mesmo quando a fatura não é a primeira fonte do array total', () => {
    const extrato1 = lancamento({ id: 1, fonte: 'Itaú', transcricao: 'Débito extrato' })
    const faturaComum = lancamento({ id: 2, fonte: 'Nubank', transcricao: 'Compra qualquer' })
    const faturaPagamentoRecebido = lancamento({
      id: 3,
      fonte: 'Nubank',
      transcricao: 'Pagamento recebido',
      valor: 300,
      origemEspecial: 'pagamento-recebido',
    })
    const todosLancamentos = [extrato1, faturaComum, faturaPagamentoRecebido]

    const avisos = orquestrarDeteccao(todosLancamentos, detectores)
    const avisoPagamentoRecebido = avisos.find((a) => a.origem === 'pagamento-recebido')

    expect(avisoPagamentoRecebido).toBeDefined()
    expect(avisoPagamentoRecebido?.alvo).toEqual(['3'])
    expect(avisoPagamentoRecebido?.mutacaoProposta).toEqual({ verbo: 'remover', alvo: [3] })
  })

  it('conciliacao: com mesRef fornecido, alvo/permanece remapeados para índices globais idênticos ao call-site legado', () => {
    // Mesmo padrão de App.tsx: extrato antes, fatura depois no array total.
    const extratoOutro = lancamento({ id: 1, fonte: 'extrato_itau', data: '2026-07-05', transcricao: 'Débito qualquer', valor: -999 })
    const extratoPagamento = lancamento({ id: 2, fonte: 'extrato_itau', data: '2026-07-10', transcricao: 'Pagamento de fatura', valor: -150.32 })
    const faturaA = lancamento({ id: 3, fonte: 'fatura_nubank_cc', data: '2026-06-05', transcricao: 'Item A', valor: -100 })
    const faturaB = lancamento({ id: 4, fonte: 'fatura_nubank_cc', data: '2026-06-10', transcricao: 'Item B', valor: -50.3 })
    const todosLancamentos = [extratoOutro, extratoPagamento, faturaA, faturaB]
    const mesRef = '2026-07' // Nubank (datas de junho) < mesRef → fatura; Itaú (datas de julho) === mesRef → extrato

    const avisos = orquestrarDeteccao(todosLancamentos, detectores, undefined, mesRef)
    const avisoConciliacao = avisos.find((a) => a.origem === 'conciliacao' && a.tipo === 'proposta')

    expect(avisoConciliacao).toBeDefined()
    // alvo: id de extratoPagamento (2); permanece: ids de faturaA/faturaB (3, 4).
    expect(avisoConciliacao?.alvo).toEqual(['2'])
    expect(avisoConciliacao?.permanece).toEqual(['3', '4'])
    expect(avisoConciliacao?.mutacaoProposta).toEqual({ verbo: 'remover', alvo: [2] })
  })

  it('conciliacao: sem mesRef no contexto, não produz aviso (degradação sem quebrar)', () => {
    const extrato = lancamento({ id: 1, fonte: 'Itaú', data: '2026-07-10', transcricao: 'Pagamento de fatura', valor: -150.32 })
    const fatura = lancamento({ id: 2, fonte: 'Nubank', data: '2026-06-05', transcricao: 'Item A', valor: -150.3 })
    const avisos = orquestrarDeteccao([extrato, fatura], detectores)
    expect(avisos.some((a) => a.origem === 'conciliacao')).toBe(false)
  })

  it('conciliacao: só há fonte fatura (sem extrato) — não produz aviso, mesmo guard de App.tsx', () => {
    const faturaA = lancamento({ id: 1, fonte: 'fatura_nubank_cc', data: '2026-06-05', transcricao: 'Item A', valor: -100 })
    const avisos = orquestrarDeteccao([faturaA], detectores, undefined, '2026-07')
    expect(avisos.some((a) => a.origem === 'conciliacao')).toBe(false)
  })

  it('PARIDADE: fixture combinado (valor-pendente + pagamento-recebido + conciliação) produz avisos idênticos ao call-site legado reproduzido passo a passo', () => {
    const extratoDebito = lancamento({ id: 1, fonte: 'extrato_itau', data: '2026-07-03', transcricao: 'Débito qualquer', valor: -999 })
    const extratoPagamento = lancamento({ id: 2, fonte: 'extrato_itau', data: '2026-07-10', transcricao: 'Pagamento de fatura', valor: -150.32 })
    const faturaComum = lancamento({ id: 3, fonte: 'fatura_nubank_cc', data: '2026-06-05', transcricao: 'Compra qualquer', valor: -20 })
    const faturaA = lancamento({ id: 4, fonte: 'fatura_nubank_cc', data: '2026-06-06', transcricao: 'Item A', valor: -100 })
    const faturaB = lancamento({ id: 5, fonte: 'fatura_nubank_cc', data: '2026-06-07', transcricao: 'Item B', valor: -50.3 })
    const faturaValorPendente = lancamento({
      id: 6,
      fonte: 'fatura_nubank_cc',
      data: '2026-06-08',
      transcricao: 'Valor pendente do mês anterior',
      valor: -40,
      origemEspecial: 'valor-pendente',
    })
    const faturaPagamentoRecebido = lancamento({
      id: 7,
      fonte: 'fatura_nubank_cc',
      data: '2026-06-09',
      transcricao: 'Pagamento recebido',
      valor: 300,
      origemEspecial: 'pagamento-recebido',
    })
    const todosLancamentos = [
      extratoDebito,
      extratoPagamento,
      faturaComum,
      faturaA,
      faturaB,
      faturaValorPendente,
      faturaPagamentoRecebido,
    ]
    const mesRef = '2026-07'

    // Reproduz passo a passo o call-site legado (App.tsx:524-590).
    const avisosLegado: Aviso[] = []
    avisosLegado.push(...detectarValorPendente(todosLancamentos))
    avisosLegado.push(...detectarPagamentoRecebido(todosLancamentos))
    const fontesProduzidas = Array.from(new Set(todosLancamentos.map((l) => l.fonte)))
    const fontesFatura = fontesProduzidas.filter(
      (f) => classificarFonte(f, todosLancamentos, mesRef) === 'fatura',
    )
    const fontesExtrato = fontesProduzidas.filter(
      (f) => classificarFonte(f, todosLancamentos, mesRef) === 'extrato',
    )
    if (fontesFatura.length > 0 && fontesExtrato.length > 0) {
      const lancamentosExtratoTotal = todosLancamentos.filter((l) => fontesExtrato.includes(l.fonte))
      const indicesExtratoNoTotal = todosLancamentos
        .map((l, indice) => ({ l, indice }))
        .filter(({ l }) => fontesExtrato.includes(l.fonte))
        .map(({ indice }) => indice)
      for (const fonteFatura of fontesFatura) {
        const lancamentosDestaFatura = todosLancamentos.filter((l) => l.fonte === fonteFatura)
        const indicesFaturaNoTotal = todosLancamentos
          .map((l, indice) => ({ l, indice }))
          .filter(({ l }) => l.fonte === fonteFatura)
          .map(({ indice }) => indice)
        const avisosConciliacao = detectarConciliacao(lancamentosDestaFatura, lancamentosExtratoTotal)
        const avisosRemapeados = avisosConciliacao.map((aviso) => ({
          ...aviso,
          alvo: aviso.alvo.map((indiceStr) => String(indicesExtratoNoTotal[Number(indiceStr)])),
          permanece: aviso.permanece.map((indiceStr) => String(indicesFaturaNoTotal[Number(indiceStr)])),
        }))
        avisosLegado.push(...avisosRemapeados)
      }
    }

    // Filtra às 3 origens desta paridade — o fixture usa "Pagamento de fatura" (extratoPagamento).
    // Até a Task T14, esse texto também casava com `detectarTransferenciaInterna` (padrão genérico
    // `PADROES_INTERNOS`), gerando um aviso extra de `transferencia-interna` sobre a mesma linha.
    // T14 removeu `/Pagamento de fatura/i` de `PADROES_INTERNOS` (decisão de domínio: conciliação,
    // item 26, já é dona dessa linha) — o filtro abaixo é mantido por robustez/clareza de intenção,
    // mas o aviso extra não ocorre mais para este fixture.
    const origensDestaParidade = ['valor-pendente', 'pagamento-recebido', 'conciliacao']
    const avisosNovo = orquestrarDeteccao(todosLancamentos, detectores, undefined, mesRef).filter(
      (a) => origensDestaParidade.includes(a.origem),
    )

    // O call-site legado ainda fala índice. O orquestrador entrega o mesmo aviso,
    // com alvo/permanece trocados pelo id da linha que aquele índice nomeava.
    const semAncora = (aviso: Aviso) => ({
      ...aviso,
      alvo: [],
      permanece: [],
      mutacaoProposta: undefined,
    })
    expect(avisosNovo.map(semAncora)).toEqual(avisosLegado.map(semAncora))
    for (const aviso of avisosNovo) {
      const legado = avisosLegado.find((a) => a.id === aviso.id)
      expect(legado).toBeDefined()
      const idsDoIndice = (indices: string[]) =>
        indices.map((indice) => String(todosLancamentos[Number(indice)].id))
      expect(aviso.alvo).toEqual(idsDoIndice(legado!.alvo))
      expect(aviso.permanece).toEqual(idsDoIndice(legado!.permanece))
      if (aviso.tipo === 'proposta' && aviso.alvo.length > 0) {
        expect(aviso.mutacaoProposta).toEqual({
          verbo: 'remover',
          alvo: aviso.alvo.map(Number),
        })
      }
    }
  })
})

// ---------------------------------------------------------------------------
// Task 6 (ADR conciliacao-robusta, Decisão 1) — detectarConciliacaoRegistry usa
// classificarFontePorPrefixo (T1) em vez de classificarFonte (heurística por data) para
// decidir fontesFatura/fontesExtrato. Bug motivador: mês-ref desalinhado fazia a heurística
// classificar uma fonte fatura_* como 'extrato', silenciando a conciliação por completo.
// ---------------------------------------------------------------------------

describe('detectores — Task 6 (classificação de conciliação por prefixo, não mais por data)', () => {
  it('TL-D: mês-ref desalinhado com o mês da própria fatura (não anterior) — fatura_* ainda é reconhecida como fatura via prefixo e concilia normalmente (total bate exatamente)', () => {
    // Todas as datas da fonte fatura_nubank_cc caem no PRÓPRIO mesRef (não antes dele) —
    // sob classificarFonte (heurística por data) isso classificaria a fonte como 'extrato'
    // (nenhuma data < mesRef), e a conciliação silenciaria por falta de fontesFatura.
    const faturaA = lancamento({ id: 1, fonte: 'fatura_nubank_cc', data: '2026-06-05', transcricao: 'Item A', valor: -100 })
    const faturaB = lancamento({ id: 2, fonte: 'fatura_nubank_cc', data: '2026-06-10', transcricao: 'Item B', valor: -50.3 })
    const extratoPagamento = lancamento({ id: 3, fonte: 'extrato_itau', data: '2026-06-15', transcricao: 'Pagamento de fatura', valor: -150.3 })
    const mesRef = '2026-06' // igual ao mês da fatura, não anterior — cenário desalinhado (F1)
    const todosLancamentos = [faturaA, faturaB, extratoPagamento]

    // Confirma a premissa do bug: a heurística antiga classificaria fatura_nubank_cc como 'extrato' neste cenário.
    expect(classificarFonte('fatura_nubank_cc', todosLancamentos, mesRef)).toBe('extrato')

    const avisos = orquestrarDeteccao(todosLancamentos, detectores, undefined, mesRef)
    const avisoConciliacao = avisos.find((a) => a.origem === 'conciliacao' && a.tipo === 'proposta')

    expect(avisoConciliacao).toBeDefined()
    expect(avisoConciliacao?.alvo).toEqual(['3']) // id de extratoPagamento
    expect(avisoConciliacao?.permanece).toEqual(['1', '2']) // ids de faturaA/faturaB
  })

  it('TL-E: mês-ref desalinhado sem casamento exato de total — informativo com candidatos próximos, não silêncio', () => {
    const faturaA = lancamento({ id: 1, fonte: 'fatura_nubank_cc', data: '2026-06-05', transcricao: 'Item A', valor: -100 })
    const faturaB = lancamento({ id: 2, fonte: 'fatura_nubank_cc', data: '2026-06-10', transcricao: 'Item B', valor: -50 })
    // Total da fatura: R$ 150,00. Candidato do extrato a R$ 155,00 — fora da tolerância exata
    // (R$ 0,05), dentro da faixa de proximidade de 10% (R$ 15,00 de margem).
    const extratoProximo = lancamento({ id: 3, fonte: 'extrato_itau', data: '2026-06-15', transcricao: 'Pagamento aproximado', valor: -155 })
    const mesRef = '2026-06' // desalinhado, mesmo cenário de TL-D
    const todosLancamentos = [faturaA, faturaB, extratoProximo]

    const avisos = orquestrarDeteccao(todosLancamentos, detectores, undefined, mesRef)
    const avisoConciliacao = avisos.find((a) => a.origem === 'conciliacao')

    expect(avisoConciliacao).toBeDefined()
    expect(avisoConciliacao?.tipo).toBe('informativo')
    expect(avisoConciliacao?.mutacaoProposta).toBeUndefined()
    expect(avisoConciliacao?.candidatos).toHaveLength(1)
    expect(avisoConciliacao?.candidatos?.[0]?.alvo).toBe('3') // id do lançamento candidato
  })

  // TL-F (revisto — achado lateral do item 47 do TODO). A Task 6 da spec `conciliacao-robusta`
  // fixou aqui que o Error de `classificarFontePorPrefixo` sobe "sem mascarar". A intenção era
  // não engolir erro de contrato, e ela continua valendo — mas o efeito real era outro:
  // `orquestrarDeteccao` roda ANTES de `setLancamentos` (`handlersPipeline.ts`), então a exceção
  // matava a importação inteira e o usuário não via erro nenhum, só uma tela que não reagia.
  // O ruído virava silêncio no lugar que importa. Agora a falha é DECLARADA: não sobe, mas vira
  // um aviso informativo que carrega o motivo original — este teste continua sendo o alarme
  // contra engolir o erro, só mudou onde ele espera encontrá-lo.
  it('TL-F: fonte com prefixo desconhecido vira aviso declarado, sem derrubar a detecção inteira', () => {
    const lancamentoInvalido = lancamento({ id: 1, fonte: 'xyz_desconhecido', data: '2026-06-05', valor: -100 })

    let avisos: Aviso[] = []
    expect(() => {
      avisos = orquestrarDeteccao([lancamentoInvalido], detectores, undefined, '2026-06')
    }).not.toThrow()

    const falha = avisos.find((a) => a.origem === 'deteccao-falhou')
    expect(falha).toBeDefined()
    expect(falha?.mensagem).toMatch(/prefixo de fonte desconhecido/)
  })
})

// ---------------------------------------------------------------------------
// Task 2 (spec vr-despesas, ADR Decisão 3) — detectarConciliacaoRegistry exclui fontes `form_vr`
// naturalmente: não são fatura, não são extrato, não entram em nenhum dos dois filtros.
// ---------------------------------------------------------------------------

describe('detectores — Task 2 (spec vr-despesas): conciliação exclui fonte form_vr', () => {
  it('TL-29: lançamentos form_vr presentes ao lado de fatura/extrato reais não entram em fontesFatura/fontesExtrato e a conciliação real não estoura', () => {
    const faturaA = lancamento({ id: 1, fonte: 'fatura_nubank_cc', data: '2026-06-05', transcricao: 'Item A', valor: -100 })
    const extratoPagamento = lancamento({ id: 2, fonte: 'extrato_itau', data: '2026-06-15', transcricao: 'Pagamento de fatura', valor: -100 })
    const vrSaida = lancamento({ id: 3, fonte: 'form_vr', data: '2026-06-30', transcricao: 'Supermercado', valor: -50, natureza: 'Alimentação' })
    const vrEntrada = lancamento({ id: 4, fonte: 'form_vr', data: '2026-06-30', transcricao: 'VR utilizado para despesas familiares', valor: 50, natureza: 'RR' })
    const todosLancamentos = [faturaA, extratoPagamento, vrSaida, vrEntrada]
    const mesRef = '2026-07'

    const avisos = orquestrarDeteccao(todosLancamentos, detectores, undefined, mesRef)
    const avisoConciliacao = avisos.find((a) => a.origem === 'conciliacao' && a.tipo === 'proposta')

    expect(avisoConciliacao).toBeDefined()
    // form_vr não entra nos alvos — só faturaA (id 1) e extratoPagamento (id 2).
    expect(avisoConciliacao?.alvo).toEqual(['2'])
    expect(avisoConciliacao?.permanece).toEqual(['1'])
  })

  it('TL-30: lançamentos SOMENTE form_vr (sem fatura/extrato real) não produzem aviso de conciliação e não lançam', () => {
    const vrSaida = lancamento({ id: 1, fonte: 'form_vr', data: '2026-06-30', transcricao: 'Farmácia', valor: -30, natureza: 'Saúde' })
    const vrEntrada = lancamento({ id: 2, fonte: 'form_vr', data: '2026-06-30', transcricao: 'VR utilizado para despesas familiares', valor: 30, natureza: 'RR' })

    expect(() =>
      orquestrarDeteccao([vrSaida, vrEntrada], detectores, undefined, '2026-06'),
    ).not.toThrow()

    const avisos = orquestrarDeteccao([vrSaida, vrEntrada], detectores, undefined, '2026-06')
    expect(avisos.some((a) => a.origem === 'conciliacao')).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Item 38 — a linha inserida manualmente na grid (`fonte: 'manual'`) fica FORA de todos os
// detectores, exatamente como `form_vr`/`form_rendimentos` já ficam: não é fatura, não é extrato
// (filtros estritos de `detectarConciliacaoRegistry`), e o motor de pares a exclui por
// `FONTES_MANUAIS` (`src/dominio/pares.ts`), o que cobre `reembolso` e `transferencia-interna`.
// ---------------------------------------------------------------------------

describe('detectores — item 38: a fonte "manual" fica fora de todos os detectores', () => {
  it('TL-38-11: uma linha manual ao lado de fatura/extrato reais não entra na conciliação e não faz o registry estourar', () => {
    const faturaA = lancamento({ id: 1, fonte: 'fatura_nubank_cc', data: '2026-06-05', transcricao: 'Item A', valor: -100 })
    const extratoPagamento = lancamento({ id: 2, fonte: 'extrato_itau', data: '2026-06-15', transcricao: 'Pagamento de fatura', valor: -100 })
    const linhaManual = lancamento({ id: 3, fonte: 'manual', data: '2026-07-01', transcricao: '', valor: 0 })
    const todosLancamentos = [faturaA, extratoPagamento, linhaManual]

    const avisos = orquestrarDeteccao(todosLancamentos, detectores, undefined, '2026-07')
    const avisoConciliacao = avisos.find((a) => a.origem === 'conciliacao' && a.tipo === 'proposta')

    expect(avisoConciliacao).toBeDefined()
    expect(avisoConciliacao?.alvo).toEqual(['2'])
    expect(avisoConciliacao?.permanece).toEqual(['1'])
  })

  it('TL-38-12: o registry inteiro roda sobre uma grid que só tem linhas manuais em branco, sem lançar', () => {
    const manualA = lancamento({ id: 1, fonte: 'manual', data: '2026-07-01', transcricao: '', valor: 0 })
    const manualB = lancamento({ id: 2, fonte: 'manual', data: '2026-07-01', transcricao: '', valor: 0 })

    expect(() => orquestrarDeteccao([manualA, manualB], detectores, undefined, '2026-07')).not.toThrow()
    expect(orquestrarDeteccao([manualA, manualB], detectores, undefined, '2026-07').some((a) => a.origem === 'conciliacao')).toBe(false)
  })

  it('TL-38-13: nenhum aviso com proposta de remoção reivindica o id de uma linha manual', () => {
    // Valores opostos e datas próximas: o cenário que faria o motor de pares casar as duas pernas
    // se a fonte `manual` não estivesse em FONTES_MANUAIS.
    const manualSaida = lancamento({ id: 1, fonte: 'manual', data: '2026-07-05', transcricao: 'Ajuste', valor: -200 })
    const manualEntrada = lancamento({ id: 2, fonte: 'manual', data: '2026-07-06', transcricao: 'Ajuste', valor: 200 })

    const avisos = orquestrarDeteccao([manualSaida, manualEntrada], detectores, undefined, '2026-07')
    const idsReivindicados = avisos.flatMap((a) =>
      a.mutacaoProposta?.verbo === 'remover' ? a.mutacaoProposta.alvo : [],
    )

    expect(idsReivindicados).not.toContain(1)
    expect(idsReivindicados).not.toContain(2)
  })
})

// ---------------------------------------------------------------------------
// T07 — migração de investimento (proposta de remoção completa via mutacaoProposta)
// ---------------------------------------------------------------------------

describe('detectores — T07 (investimento)', () => {
  it('investimento tem escopo "global"', () => {
    const investimento = detectores.find((d) => d.origem === 'investimento')
    expect(investimento?.escopo).toBe('global')
  })

  it('orquestrarDeteccao com o registry real produz o mesmo aviso de investimento que a chamada direta a detectarInvestimentoAvisos (paridade wrapper/orquestrador)', () => {
    const comum = lancamento({ id: 1, fonte: 'Nubank', transcricao: 'Compra qualquer' })
    const aplicacao = lancamento({
      id: 2,
      fonte: 'Nubank',
      transcricao: 'APLICACAO RDB AUTOMATICO',
      valor: -500,
    })
    const todosLancamentos = [comum, aplicacao]

    const avisosDireto = detectarInvestimentoAvisos(todosLancamentos)
    const avisosOrquestrados = orquestrarDeteccao(todosLancamentos, detectores).filter(
      (a) => a.origem === 'investimento',
    )

    expect(avisosOrquestrados).toEqual(avisosDireto)
  })

  it('PARIDADE: aviso de investimento aponta o mesmo id do lançamento independentemente de qual fonte aparece primeiro no array total', () => {
    const extrato = lancamento({ id: 1, fonte: 'Itaú', transcricao: 'Débito extrato' })
    const faturaComum = lancamento({ id: 2, fonte: 'Nubank', transcricao: 'Compra qualquer' })
    const faturaResgate = lancamento({
      id: 3,
      fonte: 'Nubank',
      transcricao: 'RESGATE RDB AUTOMATICO',
      valor: 300,
    })
    const todosLancamentos = [extrato, faturaComum, faturaResgate]

    const avisos = orquestrarDeteccao(todosLancamentos, detectores)
    const avisoInvestimento = avisos.find((a) => a.origem === 'investimento')

    expect(avisoInvestimento?.mutacaoProposta).toEqual({ verbo: 'remover', alvo: [3] })
  })
})

// ---------------------------------------------------------------------------
// T07-bis — migração de transferência interna (proposta de remoção completa via mutacaoProposta)
// ---------------------------------------------------------------------------

describe('detectores — T07-bis (transferência interna)', () => {
  it('transferencia-interna tem escopo "global"', () => {
    const transferenciaInterna = detectores.find((d) => d.origem === 'transferencia-interna')
    expect(transferenciaInterna?.escopo).toBe('global')
  })

  it('orquestrarDeteccao com o registry real produz o mesmo aviso de transferência interna que a chamada direta a detectarTransferenciaInternaAvisos (paridade wrapper/orquestrador)', () => {
    const comum = lancamento({ id: 1, fonte: 'Nubank', transcricao: 'Compra qualquer' })
    const transferencia = lancamento({
      id: 2,
      fonte: 'Nubank',
      transcricao: 'ITAU BLACK pagamento fatura',
      valor: -500,
    })
    const todosLancamentos = [comum, transferencia]

    const avisosDireto = detectarTransferenciaInternaAvisos(todosLancamentos)
    const avisosOrquestrados = orquestrarDeteccao(todosLancamentos, detectores).filter(
      (a) => a.origem === 'transferencia-interna',
    )

    expect(avisosOrquestrados).toEqual(avisosDireto)
  })

  it('orquestrarDeteccao repassa nomeUsuario ao detector de transferência interna via contexto (Pix nominal)', () => {
    const pixNominal = lancamento({
      id: 1,
      fonte: 'Nubank',
      transcricao: 'Transferência enviada pelo Pix - Eduardo Santos',
      valor: -200,
    })

    const avisosSemNome = orquestrarDeteccao([pixNominal], detectores).filter(
      (a) => a.origem === 'transferencia-interna',
    )
    const avisosComNome = orquestrarDeteccao([pixNominal], detectores, 'Eduardo Santos').filter(
      (a) => a.origem === 'transferencia-interna',
    )

    expect(avisosSemNome).toEqual([])
    expect(avisosComNome).toHaveLength(1)
    expect(avisosComNome[0]?.mutacaoProposta).toEqual({ verbo: 'remover', alvo: [1] })
  })

  it('PARIDADE: aviso de transferência interna aponta o mesmo id do lançamento independentemente de qual fonte aparece primeiro no array total', () => {
    // Fixture trocada de "Pagamento de fatura Nubank" p/ "ITAU BLACK pagamento fatura"
    // (Task T14, decisão de domínio 2026-08-04): "Pagamento de fatura" deixou de
    // casar com `detectarTransferenciaInterna` — conciliação (item 26) é dona
    // dessa linha, `/Pagamento de fatura/i` foi removido de `PADROES_INTERNOS`
    // (`../transferencia.ts`) para eliminar a colisão de duas propostas
    // concorrentes sobre o mesmo lançamento. O padrão genérico de fatura sem
    // correlação de conciliação ("ITAU BLACK") continua ativo e serve igualmente
    // ao propósito original deste teste (paridade de id independente de ordem).
    const extrato = lancamento({ id: 1, fonte: 'Itaú', transcricao: 'Débito extrato' })
    const faturaComum = lancamento({ id: 2, fonte: 'Nubank', transcricao: 'Compra qualquer' })
    const faturaTransferencia = lancamento({
      id: 3,
      fonte: 'Nubank',
      transcricao: 'ITAU BLACK pagamento fatura',
      valor: -300,
    })
    const todosLancamentos = [extrato, faturaComum, faturaTransferencia]

    const avisos = orquestrarDeteccao(todosLancamentos, detectores)
    const avisoTransferencia = avisos.find((a) => a.origem === 'transferencia-interna')

    expect(avisoTransferencia?.mutacaoProposta).toEqual({ verbo: 'remover', alvo: [3] })
  })
})

// ---------------------------------------------------------------------------
// Task 4 (spec vr-despesas) — detector 'vr' via orquestrarDeteccao
//
// TL-54 isolado (ver iteração-log, achado da iteração 4 REJEITADO): a agregação de
// orquestrarDeteccao é exercida aqui com um array LOCAL MÍNIMO contendo só a entrada 'vr'
// (extraída de `detectores`, o registry real, apenas para obter o `Detector` já registrado por
// TL-53/T4 — nenhuma chamada abaixo passa `detectores` inteiro, os 6 detectores reais, à
// orquestração). Isso mantém a boundary sob teste restrita a `detectarVR`+`orquestrarDeteccao`,
// sem depender do comportamento combinado dos outros 5 detectores — unit genuíno, não
// integração. A cobertura do registry real com os 6 detectores operando juntos (incluindo 'vr')
// já existe em TL-55 (ordem/posição, sem chamar orquestrarDeteccao) acima, e será revisitada em
// integração/e2e por T8/T9.
// ---------------------------------------------------------------------------

describe('detectores — vr (Task 4, spec vr-despesas)', () => {
  const detectorVR = detectores.find((d) => d.origem === 'vr')!
  const arrayLocalMinimo: Detector[] = [detectorVR]

  it('orquestrarDeteccao, com array local mínimo contendo só o detector vr, inclui exatamente 1 aviso origem "vr" para lancamentos: [] (TL-54)', () => {
    const avisos = orquestrarDeteccao([], arrayLocalMinimo)
    const avisosVR = avisos.filter((a) => a.origem === 'vr')
    expect(avisosVR).toHaveLength(1)
  })

  it('orquestrarDeteccao, mesmo array local mínimo, com lancamentos não vazios, também inclui exatamente 1 aviso origem "vr" (TL-54)', () => {
    const avisos = orquestrarDeteccao(
      [lancamento({ id: 1 }), lancamento({ id: 2, fonte: 'Itaú' })],
      arrayLocalMinimo,
    )
    const avisosVR = avisos.filter((a) => a.origem === 'vr')
    expect(avisosVR).toHaveLength(1)
    expect(avisosVR[0]).toMatchObject({
      origem: 'vr',
      tipo: 'proposta',
      estado: 'pendente',
    })
    expect(avisosVR[0].mutacaoProposta).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// Task 4 (spec motor-de-pares) — detector 'reembolso' via orquestrarDeteccao
//
// Mesma disciplina de TL-54/T9-RD-04 (arrays LOCAIS mínimos, um detector só extraído do
// registry real) — unit genuíno, não integração. A interação cruzada reembolso × investimento
// sobre 'Resgate RDB' (ponto d da Task 5) NÃO é provada aqui — é integração, task seguinte.
// ---------------------------------------------------------------------------

describe('detectores — reembolso (Task 4, spec motor-de-pares)', () => {
  it('TL4-9a: reembolso tem escopo "global"', () => {
    const reembolso = detectores.find((d) => d.origem === 'reembolso')
    expect(reembolso?.escopo).toBe('global')
  })

  it('TL4-9b: orquestrarDeteccao, com array local mínimo contendo só o detector reembolso, produz o mesmo resultado que a chamada direta a detectarReembolsoAvisos (paridade wrapper/orquestrador)', () => {
    const detectorReembolso = detectores.find((d) => d.origem === 'reembolso')!
    const positivo = lancamento({ id: 1, data: '2026-06-01', transcricao: 'Recebido de Fulano', valor: 100 })
    const negativo = lancamento({ id: 2, data: '2026-06-02', transcricao: 'Pago para Fulano', valor: -100 })
    const todosLancamentos = [positivo, negativo]

    const avisosDireto = detectarReembolsoAvisos(todosLancamentos, {})
    const avisosOrquestrados = orquestrarDeteccao(todosLancamentos, [detectorReembolso]).filter(
      (a) => a.origem === 'reembolso',
    )

    expect(avisosOrquestrados).toEqual(avisosDireto)
    expect(avisosDireto).toHaveLength(1)
    expect(avisosDireto[0]?.mutacaoProposta).toEqual({ verbo: 'remover', alvo: [1, 2] })
  })
})

// ---------------------------------------------------------------------------
// Task 5 (spec motor-de-pares) — integração: precedência do registry com
// DETECTORES E FUNÇÕES REAIS (não fakes), diferente da Task 4 acima, que provou
// a regra de dedup em isolamento com detectores fake e arrays locais de um só
// detector. Aqui os 4 pontos do Definition of done (a-d) são exercitados
// montando lançamentos que disparam as interações verdadeiras entre
// `detectarInvestimentoAvisos`, `detectarTransferenciaInternaAvisos` e
// `detectarReembolsoAvisos` via o array `detectores` de produção e
// `orquestrarDeteccao` — nenhum detector fake nesta seção.
//
// Nota deliberada: nenhum destes fixtures usa o cenário de empate exato de
// distância (`GrupoAmbiguo`) descrito no payload como defeito conhecido e
// ainda não corrigido (interação T2×T3 onde uma perna de transferência some
// silenciosamente em caso de ambiguidade) — os 4 pontos (a-d) não dependem de
// ambiguidade, e nenhuma asserção abaixo cristaliza `[]` como comportamento
// correto para esse caso.
// ---------------------------------------------------------------------------

describe('orquestrarDeteccao — Task 5: precedência do registry com detectores reais', () => {
  it('TL5-1: claim concorrente entre detectores REAIS de ordens diferentes — só o de ordem anterior sobrevive (ponto a)', () => {
    // "APLICACAO" (palavra-chave de `detectarInvestimento`) e "ITAU BLACK" (padrão genérico de
    // `detectarTransferenciaInterna`) no MESMO lançamento — cenário real em que as duas políticas,
    // cada uma por um caminho de detecção totalmente distinto, reivindicariam o mesmo id.
    const alvoDisputado = lancamento({
      id: 42,
      transcricao: 'APLICACAO ITAU BLACK conta corrente',
      valor: -700,
    })

    // Confirma a premissa com as funções REAIS de produção, chamadas isoladamente: cada uma,
    // por si só, reivindicaria o id 42.
    const avisoInvestimentoIsolado = detectarInvestimentoAvisos([alvoDisputado])
    const avisoTransferenciaIsolado = detectarTransferenciaInternaAvisos([alvoDisputado])
    expect(avisoInvestimentoIsolado[0]?.mutacaoProposta).toEqual({ verbo: 'remover', alvo: [42] })
    expect(avisoTransferenciaIsolado[0]?.mutacaoProposta).toEqual({ verbo: 'remover', alvo: [42] })

    // Registry real (array `detectores` de produção, ordem D16): investimento vem ANTES de
    // transferencia-interna — só o aviso de investimento sobrevive à deduplicação.
    const avisos = orquestrarDeteccao([alvoDisputado], detectores)
    const avisoInvestimento = avisos.find((a) => a.origem === 'investimento')

    expect(avisoInvestimento?.mutacaoProposta).toEqual({ verbo: 'remover', alvo: [42] })
    expect(avisos.some((a) => a.origem === 'transferencia-interna')).toBe(false)
  })

  it('TL5-2: reembolso e transferencia-interna com alvos disjuntos coexistem sem interferência (ponto b)', () => {
    // Par de transferência própria (padrão "Open Banking") e par de reembolso (sem nenhum sinal
    // de transferência), com valores absolutos DISTINTOS (300 vs 80) — nenhuma chance dos dois
    // grupos se cruzarem dentro do motor de casamento, que só casa pernas de mesmo valor absoluto.
    const transferenciaPositiva = lancamento({
      id: 20,
      transcricao: 'Open Banking transferencia conta X',
      valor: 300,
      data: '2026-02-01',
    })
    const transferenciaNegativa = lancamento({
      id: 21,
      transcricao: 'Open Banking transferencia conta Y',
      valor: -300,
      data: '2026-02-03',
    })
    const reembolsoPositivo = lancamento({
      id: 30,
      transcricao: 'Recebido de Fulano - reembolso almoço',
      valor: 80,
      data: '2026-02-01',
    })
    const reembolsoNegativo = lancamento({
      id: 31,
      transcricao: 'Pago para Fulano - almoço compartilhado',
      valor: -80,
      data: '2026-02-02',
    })
    const todosLancamentos = [
      transferenciaPositiva,
      transferenciaNegativa,
      reembolsoPositivo,
      reembolsoNegativo,
    ]

    const avisos = orquestrarDeteccao(todosLancamentos, detectores)

    const avisoTransferencia = avisos.find((a) => a.origem === 'transferencia-interna')
    const avisoReembolso = avisos.find((a) => a.origem === 'reembolso' && a.tipo === 'proposta')

    expect(avisoTransferencia?.mutacaoProposta).toEqual({ verbo: 'remover', alvo: [20, 21] })
    expect(avisoReembolso?.mutacaoProposta).toEqual({ verbo: 'remover', alvo: [30, 31] })
  })

  it('TL5-3: ordem final do array detectores bate com a precedência declarada em D16 (ponto c)', () => {
    expect(detectores.map((d) => d.origem)).toEqual([
      'valor-pendente',
      'pagamento-recebido',
      'conciliacao',
      'investimento',
      'transferencia-interna',
      'reembolso',
      // Inserido pela D19 de `dicionario-chave-canonica`, preservando a precedência que a D16
      // protegia (reembolso antes de vr) e mantendo vr penúltimo, rendimentos último.
      'classificacao-similaridade',
      'vr',
      'rendimentos',
    ])
  })

  it('TL5-4: investimento reivindica um resgate ANTES de reembolso poder reivindicá-lo — prova direta do motivo de D16 (ponto d)', () => {
    // Transcrição contém a palavra explícita "RESGATE" (classificada por `detectarInvestimento`),
    // mas propositalmente NÃO bate em nenhum padrão de `PADROES_EXCLUSAO_REEMBOLSO`
    // ('BB Rende Fácil'/'RDB'/'CDB', `src/dominio/pares.ts`) — isola a proteção que vem
    // EXCLUSIVAMENTE da ordem do array `detectores` (D16), sem a rede de segurança redundante da
    // exclusão por padrão de transcrição. É o cenário que o JSDoc de `detectores` em
    // `registry.ts` descreve como "quando o motor de pares... não bastar sozinho".
    const resgate = lancamento({
      id: 50,
      transcricao: 'Resgate de aplicação financeira automática',
      valor: 500,
      data: '2026-06-05',
    })
    const despesaReal = lancamento({
      id: 51,
      transcricao: 'Compra qualquer no mês',
      valor: -500,
      data: '2026-06-06',
    })
    const todosLancamentos = [resgate, despesaReal]

    // Confirma a premissa: reembolso, SOZINHO (sem a precedência de ordem do registry),
    // reivindicaria o par [50, 51] — a exclusão por padrão de transcrição não protege este caso.
    const avisoReembolsoIsolado = detectarReembolsoAvisos(todosLancamentos, {})
    expect(avisoReembolsoIsolado[0]?.mutacaoProposta).toEqual({ verbo: 'remover', alvo: [50, 51] })

    // Registry real: investimento (ordem 4) reivindica o id 50 antes de reembolso (ordem 6)
    // chegar a rodar — a proposta inteira de reembolso, incluindo a despesa real (id 51), cai.
    const avisos = orquestrarDeteccao(todosLancamentos, detectores)
    const avisoInvestimento = avisos.find((a) => a.origem === 'investimento')

    expect(avisoInvestimento?.mutacaoProposta).toEqual({ verbo: 'remover', alvo: [50] })
    expect(avisos.some((a) => a.origem === 'reembolso' && a.tipo === 'proposta')).toBe(false)
    // A despesa real (id 51) não é alvo de remoção de nenhum aviso sobrevivente.
    expect(avisos.flatMap((a) => a.mutacaoProposta?.alvo ?? [])).not.toContain(51)
  })
})

// ---------------------------------------------------------------------------
// Task 9 (spec rendimentos) — detector 'rendimentos' via orquestrarDeteccao
//
// Mesma disciplina de TL-54 (Task 4, spec vr-despesas, acima): a agregação de
// orquestrarDeteccao é exercida aqui com um array LOCAL MÍNIMO contendo só a entrada
// 'rendimentos' (extraída de `detectores`, o registry real, apenas para obter o `Detector` já
// registrado por T9-RD-03) — nenhuma chamada abaixo passa `detectores` inteiro, os 7 detectores
// reais, à orquestração. Isso mantém a boundary sob teste restrita a
// `detectarRendimentos`+`orquestrarDeteccao`, sem depender do comportamento combinado dos outros 6
// detectores — unit genuíno, não integração.
// ---------------------------------------------------------------------------

describe('detectores — rendimentos (Task 9, spec rendimentos)', () => {
  const detectorRendimentos = detectores.find((d) => d.origem === 'rendimentos')!
  const arrayLocalMinimo: Detector[] = [detectorRendimentos]

  it('orquestrarDeteccao, com array local mínimo contendo só o detector rendimentos, inclui exatamente 1 aviso origem "rendimentos" para lancamentos: [] (T9-RD-04)', () => {
    const avisos = orquestrarDeteccao([], arrayLocalMinimo)
    const avisosRendimentos = avisos.filter((a) => a.origem === 'rendimentos')
    expect(avisosRendimentos).toHaveLength(1)
  })

  it('orquestrarDeteccao, mesmo array local mínimo, com lancamentos não vazios, também inclui exatamente 1 aviso origem "rendimentos" (T9-RD-05)', () => {
    const avisos = orquestrarDeteccao(
      [lancamento({ id: 1 }), lancamento({ id: 2, fonte: 'Itaú' })],
      arrayLocalMinimo,
    )
    const avisosRendimentos = avisos.filter((a) => a.origem === 'rendimentos')
    expect(avisosRendimentos).toHaveLength(1)
    expect(avisosRendimentos[0]).toMatchObject({
      origem: 'rendimentos',
      tipo: 'proposta',
      estado: 'pendente',
    })
    expect(avisosRendimentos[0].mutacaoProposta).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// TL-ROB-1..4 — robustez do contrato de extensão (achado lateral do item 47)
//
// Parsers são o único ponto de extensão do projeto, e a convenção de prefixo de
// `fonte` (`fatura_*`/`extrato_*`) é contrato: `classificarFontePorPrefixo` lança
// para quem a viola. Como `orquestrarDeteccao` roda ANTES de `setLancamentos`
// (`handlersPipeline.ts`), uma exceção aqui derrubava a importação inteira —
// nenhum lançamento chegava à grid, por causa de UM detector.
// ---------------------------------------------------------------------------

describe('orquestrarDeteccao — um detector que falha não derruba os outros', () => {
  const explosivo: Detector = {
    origem: 'explosivo',
    escopo: 'global',
    detectar: () => {
      throw new Error('fonte fora da convenção: nubank_extrato')
    },
  }

  const pacifico: Detector = {
    origem: 'pacifico',
    escopo: 'global',
    detectar: () => [
      {
        id: 'ok-1',
        tipo: 'informativo' as const,
        origem: 'pacifico',
        mensagem: 'Detectei alguma coisa.',
        alvo: [],
        permanece: [],
        estado: 'pendente' as const,
      },
    ],
  }

  it('TL-ROB-1: não propaga a exceção e preserva os avisos dos demais detectores', () => {
    const lancamentos = [lancamento()]
    let avisos: Aviso[] = []

    expect(() => {
      avisos = orquestrarDeteccao(lancamentos, [explosivo, pacifico])
    }).not.toThrow()

    expect(avisos.some((a) => a.id === 'ok-1')).toBe(true)
  })

  it('TL-ROB-2: declara a falha em vez de engolir — aviso informativo nomeando a origem', () => {
    const avisos = orquestrarDeteccao([lancamento()], [explosivo])

    const falha = avisos.find((a) => a.origem === 'deteccao-falhou')
    expect(falha).toBeDefined()
    expect(falha?.tipo).toBe('informativo')
    expect(falha?.mensagem).toContain('explosivo')
    // Nunca propõe mutação: uma detecção que não rodou não pode sugerir nada.
    expect(falha?.mutacaoProposta).toBeUndefined()
  })

  it('TL-ROB-3: o id do aviso de falha é determinístico (a reprodução não duplica cards)', () => {
    const a = orquestrarDeteccao([lancamento()], [explosivo]).find((x) => x.origem === 'deteccao-falhou')
    const b = orquestrarDeteccao([lancamento()], [explosivo]).find((x) => x.origem === 'deteccao-falhou')
    expect(a?.id).toBe(b?.id)
  })

  it('TL-ROB-4: detector por-fonte que falha numa fonte segue rodando nas demais', () => {
    const porFonte: Detector = {
      origem: 'por-fonte-parcial',
      escopo: 'por-fonte',
      detectar: (fatia) => {
        if (fatia[0]?.fonte === 'fonte_ruim') throw new Error('boom')
        return [
          {
            id: `ok-${fatia[0]?.fonte}`,
            tipo: 'informativo' as const,
            origem: 'por-fonte-parcial',
            mensagem: 'ok',
            alvo: [],
            permanece: [],
            estado: 'pendente' as const,
          },
        ]
      },
    }

    const avisos = orquestrarDeteccao(
      [lancamento({ fonte: 'fonte_ruim' }), lancamento({ fonte: 'extrato_nubank' })],
      [porFonte],
    )

    expect(avisos.some((a) => a.id === 'ok-extrato_nubank')).toBe(true)
    expect(avisos.some((a) => a.origem === 'deteccao-falhou')).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// T11 (spec dicionario-chave-canonica, D19/D20)
// ---------------------------------------------------------------------------

describe('registry — detector de classificação por similaridade (T11)', () => {
  it('RG-01: D19 — entra após `reembolso` e antes de `vr`', () => {
    const ordem = detectores.map((d) => d.origem)
    const iReembolso = ordem.indexOf('reembolso')
    const iNovo = ordem.indexOf('classificacao-similaridade')
    const iVr = ordem.indexOf('vr')

    expect(iNovo).toBeGreaterThan(iReembolso)
    expect(iNovo).toBeLessThan(iVr)
  })

  it('RG-02: D19 — a invariante das specs anteriores é preservada: vr penúltimo, rendimentos último', () => {
    const ordem = detectores.map((d) => d.origem)
    expect(ordem[ordem.length - 1]).toBe('rendimentos')
    expect(ordem[ordem.length - 2]).toBe('vr')
  })
})

describe('deduplicarPorPrecedenciaDeAlvo — verbo `classificar` (T11, D20)', () => {
  const lancamento = {
    id: 1,
    fonte: 'extrato_itau',
    data: '2026-06-10',
    transcricao: 'X',
    valor: -10,
    natureza: '',
    descricao: '',
    iniciais: 'ES',
  }

  const avisoRemover = {
    id: 'a-remover',
    tipo: 'proposta' as const,
    origem: 'investimento',
    mensagem: 'remove',
    alvo: ['1'],
    permanece: [],
    estado: 'pendente' as const,
    mutacaoProposta: { verbo: 'remover' as const, alvo: [1] },
  }

  const avisoClassificar = {
    id: 'a-classificar',
    tipo: 'proposta' as const,
    origem: 'classificacao-similaridade',
    mensagem: 'classifica',
    alvo: ['1'],
    permanece: [],
    estado: 'pendente' as const,
    mutacaoProposta: {
      verbo: 'classificar' as const,
      alvo: [1],
      natureza: 'GO',
      descricao: 'Spotify',
      iniciais: 'ES',
    },
  }

  it('RG-03: linha já reivindicada para remoção não recebe proposta de classificação', () => {
    // Aplicar as duas seria incoerente: a linha some e ao mesmo tempo é classificada.
    const detectoresFake = [
      { origem: 'investimento', escopo: 'global' as const, detectar: () => [avisoRemover] },
      {
        origem: 'classificacao-similaridade',
        escopo: 'global' as const,
        detectar: () => [avisoClassificar],
      },
    ]
    const avisos = orquestrarDeteccao([lancamento], detectoresFake)
    expect(avisos.map((a) => a.id)).toEqual(['a-remover'])
  })

  it('RG-04: a recíproca vale — classificar reivindica e quem vem depois cede', () => {
    const detectoresFake = [
      {
        origem: 'classificacao-similaridade',
        escopo: 'global' as const,
        detectar: () => [avisoClassificar],
      },
      { origem: 'investimento', escopo: 'global' as const, detectar: () => [avisoRemover] },
    ]
    const avisos = orquestrarDeteccao([lancamento], detectoresFake)
    expect(avisos.map((a) => a.id)).toEqual(['a-classificar'])
  })

  it('RG-05: alvos disjuntos coexistem', () => {
    const outroAlvo = { ...avisoClassificar, id: 'outro', mutacaoProposta: { ...avisoClassificar.mutacaoProposta, alvo: [2] } }
    const detectoresFake = [
      { origem: 'investimento', escopo: 'global' as const, detectar: () => [avisoRemover] },
      { origem: 'classificacao-similaridade', escopo: 'global' as const, detectar: () => [outroAlvo] },
    ]
    const avisos = orquestrarDeteccao([lancamento], detectoresFake)
    expect(avisos).toHaveLength(2)
  })

  it('RG-06: o dicionário do contexto chega ao detector', () => {
    let recebido: unknown = 'nao-chamou'
    const espiao = {
      origem: 'espiao',
      escopo: 'global' as const,
      detectar: (_l: unknown, ctx: { dicEntries?: unknown }) => {
        recebido = ctx.dicEntries
        return []
      },
    }
    const dic = [
      { chave: 'X', fonte: 'extrato_itau', natureza: 'GO', descricao: 'y', iniciais: 'ES', vezes: 1, ambiguo: false },
    ]
    orquestrarDeteccao([lancamento], [espiao], undefined, undefined, dic)
    expect(recebido).toEqual(dic)
  })
})

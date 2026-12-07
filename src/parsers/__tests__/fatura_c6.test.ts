import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect, beforeEach } from 'vitest'
import { faturaC6 } from '../fatura_c6'
import { extratoC6 } from '../extrato_c6'
import { extratoItau } from '../extrato_itau'
import { faturaNumbank } from '../fatura_nubank'
import { detectar } from '../index'
import { reiniciarContadorIds } from '../idSerial'

const FIXTURES = join(__dirname, 'fixtures')

function lerFixture(nome: string): string {
  return readFileSync(join(FIXTURES, nome), 'utf-8')
}

const csv = lerFixture('fatura_c6.csv')
const NOME = 'Fatura_2026-12-10.csv'

describe('faturaC6.aceita', () => {
  it('reconhece o cabeçalho da fatura C6', () => {
    expect(faturaC6.aceita(csv)).toBe(true)
  })

  it('rejeita extrato C6 e fatura Nubank', () => {
    expect(faturaC6.aceita(lerFixture('extrato_c6.csv'))).toBe(false)
    expect(faturaC6.aceita('date,title,amount\n')).toBe(false)
  })
})

describe('faturaC6.parsear — amostra fictícia', () => {
  beforeEach(() => {
    reiniciarContadorIds()
  })

  it('inverte o sinal: compra negativa, pagamento e estorno positivos', () => {
    const { lancamentos } = faturaC6.parsear(csv, { nomeArquivo: NOME })
    expect(lancamentos.map((l) => l.valor)).toEqual([
      -300, -800, -700, -650, -40, -30, 4000, -15, -25, -50, 50, -50.1,
    ])
  })

  it('parcela antiga recebe o vencimento do nome do arquivo; compra do ciclo fica com a data da compra', () => {
    const { lancamentos } = faturaC6.parsear(csv, { nomeArquivo: NOME })
    expect(lancamentos[0].data).toBe('2026-12-10')
    expect(lancamentos[0].transcricao).toBe('Parcelamento de Fatura Protegi - Parcela 6/10')
    expect(lancamentos[2].transcricao).toBe('ASAAS *EXEMPLO - Parcela 5/6')
    expect(lancamentos[4].data).toBe('2026-11-02')
    expect(lancamentos[4].transcricao).toBe('SERVICO STREAMING')
    expect(lancamentos[9].transcricao).toBe('Anuidade Diferenciada - Parcela 2/12')
    expect(lancamentos[11].transcricao).toBe('SOFTWARE* ASSINATURA SA')
  })

  it('sem vencimento no nome, parcela antiga cai no dia 1 do mês de referência', () => {
    const { lancamentos } = faturaC6.parsear(csv, { mesReferencia: '2026-12' })
    expect(lancamentos[0].data).toBe('2026-12-01')
    expect(lancamentos[4].data).toBe('2026-11-02')
  })

  it('sem nome e sem mês de referência, preserva a data da compra', () => {
    const { lancamentos } = faturaC6.parsear(csv)
    expect(lancamentos[0].data).toBe('2026-06-10')
  })

  it('pagamento da fatura entra marcado e o estorno não', () => {
    const { lancamentos, excluidosPendentes, linhasIgnoradas } = faturaC6.parsear(csv, { nomeArquivo: NOME })
    const pagamento = lancamentos.find((l) => l.transcricao === 'Inclusao de Pagamento')
    const estorno = lancamentos.find((l) => l.transcricao === 'Estorno Tarifa')
    expect(pagamento).toMatchObject({ valor: 4000, origemEspecial: 'pagamento-recebido', data: '2026-11-10' })
    expect(estorno).toMatchObject({ valor: 50, data: '2026-11-29' })
    expect(estorno?.origemEspecial).toBeUndefined()
    expect(excluidosPendentes).toEqual([])
    expect(linhasIgnoradas).toBe(0)
    expect(lancamentos).toHaveLength(12)
  })

  it('não leva nome nem final de cartão para o lançamento, e não classifica pela categoria do banco', () => {
    const { lancamentos } = faturaC6.parsear(csv, { nomeArquivo: NOME })
    const texto = JSON.stringify(lancamentos)
    expect(texto).not.toContain('1111')
    expect(texto).not.toContain('2222')
    expect(texto).not.toContain('FULANO')
    for (const l of lancamentos) {
      expect(l.fonte).toBe('fatura_c6_cc')
      expect(l.natureza).toBe('')
      expect(l.descricao).toBe('')
    }
  })
})

describe('detectar — fatura C6', () => {
  it('roteia a amostra para faturaC6 e não colide com a fatura Nubank nem com o extrato Itaú', () => {
    expect(detectar(csv)).toBe(faturaC6)
    expect(faturaNumbank.aceita(csv)).toBe(false)
    expect(extratoItau.aceita(csv)).toBe(false)
    expect(extratoC6.aceita(csv)).toBe(false)
  })
})

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect, beforeEach } from 'vitest'
import { extratoC6 } from '../extrato_c6'
import { extratoNubank } from '../extrato_nubank'
import { extratoItau } from '../extrato_itau'
import { extratoInter } from '../extrato_inter'
import { extratoBb } from '../extrato_bb'
import { faturaNumbank } from '../fatura_nubank'
import { detectar } from '../index'
import { reiniciarContadorIds } from '../idSerial'

const FIXTURES = join(__dirname, 'fixtures')

function lerFixture(nome: string): string {
  return readFileSync(join(FIXTURES, nome), 'utf-8')
}

const csv = lerFixture('extrato_c6.csv')

describe('extratoC6.aceita', () => {
  it('reconhece o extrato C6 pelo cabeçalho, mesmo com BOM e preâmbulo', () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(extratoC6.aceita(csv)).toBe(true)
  })

  it('reconhece um arquivo que já começa no cabeçalho', () => {
    expect(
      extratoC6.aceita(
        'Data Lançamento,Data Contábil,Título,Descrição,Entrada(R$),Saída(R$),Saldo do Dia(R$)\n',
      ),
    ).toBe(true)
  })

  it('rejeita os outros formatos já suportados', () => {
    expect(extratoC6.aceita('Data,Valor,Identificador,Descrição\n')).toBe(false)
    expect(extratoC6.aceita('date,title,amount\n')).toBe(false)
    expect(extratoC6.aceita(lerFixture('extrato_inter_normal.csv'))).toBe(false)
    expect(extratoC6.aceita(lerFixture('extrato_bb_conta_corrente.csv'))).toBe(false)
  })
})

describe('extratoC6.parsear — amostra fictícia', () => {
  beforeEach(() => {
    reiniciarContadorIds()
  })

  function parsear() {
    return extratoC6.parsear(csv)
  }

  it('não conta o preâmbulo nem o cabeçalho como linha ignorada', () => {
    const { lancamentos, linhasIgnoradas, excluidosPendentes } = parsear()
    expect(linhasIgnoradas).toBe(0)
    expect(excluidosPendentes).toEqual([])
    expect(lancamentos).toHaveLength(13)
  })

  it('usa a data contábil, não a data de lançamento', () => {
    const { lancamentos } = parsear()
    // 02/11 lançado, 03/11 contábil; 04/11 lançado, 03/11 contábil; 28/11 lançado, 30/11 contábil
    expect(lancamentos[0].data).toBe('2026-11-03')
    expect(lancamentos[3].data).toBe('2026-11-03')
    expect(lancamentos[11].data).toBe('2026-11-30')
    expect(lancamentos[9].data).toBe('2026-11-19')
  })

  it('calcula o valor como entrada menos saída e ignora o saldo do dia', () => {
    const { lancamentos } = parsear()
    expect(lancamentos.map((l) => l.valor)).toEqual([
      200, 300, -4, -26, -80, -30, -500, 4000, -4000, 20, -20, 100, -40,
    ])
    // O saldo do último dia na amostra é -250 e não é a soma das linhas.
    const soma = lancamentos.reduce((total, l) => total + l.valor, 0)
    expect(soma).not.toBe(-250)
    expect(lancamentos.some((l) => l.valor === -250)).toBe(false)
  })

  it('monta a transcrição sem repetir título igual à descrição e sem espaços de preenchimento', () => {
    const { lancamentos } = parsear()
    expect(lancamentos[0].transcricao).toBe('Pix recebido de Empresa Exemplo Ltda')
    expect(lancamentos[1].transcricao).toBe('Pix recebido de Fulano de Tal - terapeuta')
    expect(lancamentos[2].transcricao).toBe('IOF CHEQUE ESPECIAL')
    expect(lancamentos[5].transcricao).toBe(
      'Débito de Cartão - ESTACIONAMENTO EXEMPLO SAO PAULO BRA. Cartão 2222',
    )
    expect(lancamentos[6].transcricao).toBe(
      'PAGAMENTO DE EMPRESTIMO 6 DE 18 - CO000000001 Pagto Emprestimo 6 de 18',
    )
  })

  it('marca a fonte extrato_c6 e deixa classificação em branco', () => {
    const { lancamentos } = parsear()
    for (const l of lancamentos) {
      expect(l.fonte).toBe('extrato_c6')
      expect(l.iniciais).toBe('')
      expect(l.natureza).toBe('')
      expect(l.descricao).toBe('')
    }
  })

  it('atribui id serial', () => {
    const { lancamentos } = parsear()
    expect(lancamentos.map((l) => l.id)).toEqual(lancamentos.map((_, i) => i + 1))
  })
})

describe('detectar — extrato C6', () => {
  it('roteia a amostra para extratoC6 e os outros parsers não a aceitam', () => {
    expect(detectar(csv)).toBe(extratoC6)
    expect(extratoNubank.aceita(csv)).toBe(false)
    expect(faturaNumbank.aceita(csv)).toBe(false)
    expect(extratoInter.aceita(csv)).toBe(false)
    expect(extratoBb.aceita(csv)).toBe(false)
    expect(extratoItau.aceita(csv)).toBe(false)
  })
})

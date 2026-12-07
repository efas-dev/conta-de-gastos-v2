import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect, beforeAll } from 'vitest'
import { unzipSync } from 'fflate'
import { gerarXlsx } from '../gerador'
import { produzirLancamentos } from '../../../ui/PipelineState'

const MODELO = resolve(__dirname, 'fixtures/Modelo.xlsx')
const FIXTURES = resolve(__dirname, '../../../parsers/__tests__/fixtures')

function celula(xml: string, ref: string): string {
  const achado = xml.match(new RegExp(`<c r="${ref}"(?:[^>]*?/>|[^>]*?>[\\s\\S]*?</c>)`))
  if (!achado) throw new Error(`Célula ${ref} não encontrada`)
  return achado[0]
}

function texto(xml: string, ref: string): string {
  return celula(xml, ref).match(/<t>([\s\S]*?)<\/t>/)?.[1] ?? ''
}

function numero(xml: string, ref: string): string {
  return celula(xml, ref).match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? ''
}

describe('mapeamento C6 na aba Extrato', () => {
  let modelo: Uint8Array

  beforeAll(() => {
    modelo = new Uint8Array(readFileSync(MODELO))
  })

  it('grava Fonte, Data, Transcrição, Ref., Mês, Descrição, Valor, Natureza e Iniciais', () => {
    const extrato = produzirLancamentos(
      readFileSync(resolve(FIXTURES, 'extrato_c6.csv'), 'utf-8'),
      [],
      'ES',
      [],
      () => {},
      '2026-12',
      'extrato-exemplo.csv',
    ).lancamentos
    const fatura = produzirLancamentos(
      readFileSync(resolve(FIXTURES, 'fatura_c6.csv'), 'utf-8'),
      [],
      'ES',
      [],
      () => {},
      '2026-12',
      'Fatura_2026-12-10.csv',
    ).lancamentos

    const xml = new TextDecoder().decode(
      unzipSync(gerarXlsx(modelo, 'ES', [...extrato, ...fatura], [], '2026-12'))['xl/worksheets/sheet1.xml'],
    )

    expect(texto(xml, 'A9')).toBe('extrato_c6')
    expect(texto(xml, 'B9')).toBe('2026-11-03')
    expect(texto(xml, 'C9')).toBe('Pix recebido de Empresa Exemplo Ltda')
    expect(texto(xml, 'D9')).toBe('2026-12')
    expect(numero(xml, 'E9')).toBe('12')
    expect(texto(xml, 'F9')).toBe('')
    expect(numero(xml, 'G9')).toBe('200')
    expect(texto(xml, 'H9')).toBe('')
    expect(texto(xml, 'I9')).toBe('ES')

    const linhaFatura = 9 + extrato.length
    expect(texto(xml, `A${linhaFatura}`)).toBe('fatura_c6_cc')
    expect(texto(xml, `B${linhaFatura}`)).toBe('2026-12-10')
    expect(texto(xml, `C${linhaFatura}`)).toBe('Parcelamento de Fatura Protegi - Parcela 6/10')
    expect(texto(xml, `D${linhaFatura}`)).toBe('2026-12')
    expect(numero(xml, `G${linhaFatura}`)).toBe('-300')

    const pagamento = fatura.findIndex((l) => l.origemEspecial === 'pagamento-recebido')
    const linhaPagamento = 9 + extrato.length + pagamento
    expect(texto(xml, `C${linhaPagamento}`)).toBe('Inclusao de Pagamento')
    expect(numero(xml, `G${linhaPagamento}`)).toBe('4000')
  })
})
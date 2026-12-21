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

describe('mapeamento Bradesco na aba Extrato', () => {
  let modelo: Uint8Array

  beforeAll(() => {
    modelo = new Uint8Array(readFileSync(MODELO))
  })

  it('grava Fonte, Data, Transcrição, Valor e Iniciais do extrato Bradesco', () => {
    const extrato = produzirLancamentos(
      readFileSync(resolve(FIXTURES, 'extrato_bradesco.csv'), 'utf-8'),
      [],
      'ES',
      [],
      () => {},
      '2026-12',
      'extrato-bradesco.csv',
    ).lancamentos

    const xml = new TextDecoder().decode(
      unzipSync(gerarXlsx(modelo, 'ES', extrato, [], '2026-12'))['xl/worksheets/sheet1.xml'],
    )

    expect(texto(xml, 'A9')).toBe('extrato_bradesco')
    expect(texto(xml, 'B9')).toBe('2026-11-05')
    expect(texto(xml, 'C9')).toBe('PIX RECEBIDO')
    expect(texto(xml, 'D9')).toBe('2026-12')
    expect(numero(xml, 'E9')).toBe('12')
    expect(numero(xml, 'G9')).toBe('150.55')
    expect(texto(xml, 'I9')).toBe('ES')
    expect(numero(xml, 'G10')).toBe('-60')
  })
})

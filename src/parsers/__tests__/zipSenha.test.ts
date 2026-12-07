import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { faturaC6 } from '../fatura_c6'
import { extratoC6 } from '../extrato_c6'
import { ErroSenhaZip, ErroZipSemCsv, extrairCsvDoZip, zipExigeSenha } from '../zipSenha'

const FIXTURES = join(__dirname, 'fixtures')

function lerBytes(nome: string): Uint8Array {
  return new Uint8Array(readFileSync(join(FIXTURES, nome)))
}

/** Senha da amostra fictícia anexada ao pedido. Não é senha de arquivo real. */
const SENHA_AMOSTRA = 'teste123'

function semId<T extends { id: number }>(linhas: T[]): Omit<T, 'id'>[] {
  return linhas.map(({ id: _id, ...resto }) => resto)
}

describe('ZIP C6 com senha', () => {
  it('exige senha nos ZIPs da amostra e recusa senha errada sem ecoar a senha', async () => {
    const fatura = lerBytes('fatura_c6.zip')
    const extrato = lerBytes('extrato_c6.zip')
    expect(await zipExigeSenha(fatura)).toBe(true)
    expect(await zipExigeSenha(extrato)).toBe(true)

    await expect(extrairCsvDoZip(fatura, 'senha-errada')).rejects.toBeInstanceOf(ErroSenhaZip)
    try {
      await extrairCsvDoZip(extrato, 'senha-errada')
    } catch (erro) {
      expect(erro).toBeInstanceOf(ErroSenhaZip)
      expect(String(erro)).not.toContain('senha-errada')
      expect(String(erro)).not.toContain(SENHA_AMOSTRA)
    }
  })

  it('abre a fatura e o extrato fictícios e o texto casa com o CSV solto', async () => {
    const faturaZip = await extrairCsvDoZip(lerBytes('fatura_c6.zip'), SENHA_AMOSTRA)
    const extratoZip = await extrairCsvDoZip(lerBytes('extrato_c6.zip'), SENHA_AMOSTRA)
    expect(faturaZip.nomeArquivo).toBe('Fatura_2026-12-10.csv')
    expect(extratoZip.nomeArquivo).toBe('extrato-exemplo.csv')

    const faturaCsv = readFileSync(join(FIXTURES, 'fatura_c6.csv'), 'utf-8')
    const extratoCsv = readFileSync(join(FIXTURES, 'extrato_c6.csv'), 'utf-8')
    expect(semId(faturaC6.parsear(faturaZip.texto, { nomeArquivo: faturaZip.nomeArquivo }).lancamentos)).toEqual(
      semId(faturaC6.parsear(faturaCsv, { nomeArquivo: 'Fatura_2026-12-10.csv' }).lancamentos),
    )
    expect(semId(extratoC6.parsear(extratoZip.texto).lancamentos)).toEqual(
      semId(extratoC6.parsear(extratoCsv).lancamentos),
    )
  })

  it('abre ZIP sem senha direto e recusa ZIP sem CSV', async () => {
    const livre = zipSync({ 'extrato.csv': strToU8('coluna\n') })
    expect(await zipExigeSenha(livre)).toBe(false)
    const extraido = await extrairCsvDoZip(livre)
    expect(extraido).toEqual({ nomeArquivo: 'extrato.csv', texto: 'coluna\n' })

    const semCsv = zipSync({ 'leia-me.txt.bak': strToU8('nada') })
    await expect(extrairCsvDoZip(semCsv)).rejects.toBeInstanceOf(ErroZipSemCsv)
  })
})

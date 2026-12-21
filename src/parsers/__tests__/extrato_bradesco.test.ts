/**
 * Testes do parser de extrato de conta corrente do Bradesco (CSV `;`,
 * exportado pelo Bradesco Celular). Fixture 100% fictícia, com o mesmo
 * layout do export real: metadados, header acentuado, crédito/débito em
 * colunas separadas, disclaimer e seção `Lançamentos periódicos`.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect, beforeEach } from 'vitest'
import { extratoBradesco } from '../extrato_bradesco'
import { extratoNubank } from '../extrato_nubank'
import { extratoItau } from '../extrato_itau'
import { extratoInter } from '../extrato_inter'
import { extratoBb } from '../extrato_bb'
import { extratoC6 } from '../extrato_c6'
import { faturaNumbank } from '../fatura_nubank'
import { faturaC6 } from '../fatura_c6'
import { detectar } from '../index'
import { decodificarCsv } from '../decodificar'
import { reiniciarContadorIds } from '../idSerial'
import { detectarInvestimento } from '../../dominio/investimento'
import { detectarReembolsoAvisos } from '../../dominio/pares'
import { classificarFontePorPrefixo } from '../../dominio/mes'
import { enriquecerLancamento } from '../../dominio/dicionario'

const FIXTURES = join(__dirname, 'fixtures')

function lerFixture(nome: string): string {
  return readFileSync(join(FIXTURES, nome), 'utf-8')
}

/** Bytes Windows-1252 / ISO-8859-1: code points U+0000–U+00FF viram o próprio byte. */
function paraWindows1252(texto: string): Uint8Array {
  const bytes = new Uint8Array(texto.length)
  for (let i = 0; i < texto.length; i++) {
    const code = texto.charCodeAt(i)
    if (code > 255) {
      throw new Error(`caractere fora de Windows-1252: U+${code.toString(16)}`)
    }
    bytes[i] = code
  }
  return bytes
}

const csv = lerFixture('extrato_bradesco.csv')

const CABECALHO =
  'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)'

describe('extratoBradesco.aceita', () => {
  it('reconhece o extrato pelo cabeçalho distintivo, sem a palavra Bradesco', () => {
    expect(csv.toLowerCase()).not.toContain('bradesco')
    expect(extratoBradesco.aceita(csv)).toBe(true)
  })

  it('reconhece um arquivo que já começa no cabeçalho', () => {
    expect(extratoBradesco.aceita(`${CABECALHO}\n`)).toBe(true)
  })

  it('reconhece metadados com Agência: e espaçamento irregular', () => {
    const variante =
      'Extrato de:  Agência:  0001  |  Conta:  123456-7;;;;;\n' +
      `${CABECALHO}\n` +
      '05/11/2026;PIX RECEBIDO;1000001;150,55; ;200,55\n'
    expect(extratoBradesco.aceita(variante)).toBe(true)
  })

  it('reconhece CRLF e BOM UTF-8', () => {
    expect(extratoBradesco.aceita(`\uFEFF${csv.replace(/\n/g, '\r\n')}`)).toBe(true)
  })

  it('rejeita os outros formatos já suportados', () => {
    expect(extratoBradesco.aceita('Data,Valor,Identificador,Descrição\n')).toBe(false)
    expect(extratoBradesco.aceita('date,title,amount\n')).toBe(false)
    expect(extratoBradesco.aceita(lerFixture('extrato_inter_normal.csv'))).toBe(false)
    expect(extratoBradesco.aceita(lerFixture('extrato_bb_conta_corrente.csv'))).toBe(false)
    expect(extratoBradesco.aceita(lerFixture('extrato_c6.csv'))).toBe(false)
    expect(extratoBradesco.aceita(lerFixture('extrato_itau_minus_inline.txt'))).toBe(false)
    expect(extratoBradesco.aceita(lerFixture('fatura_nubank_normal.csv'))).toBe(false)
    expect(extratoBradesco.aceita(lerFixture('fatura_c6.csv'))).toBe(false)
  })
})

describe('extratoBradesco.parsear — amostra fictícia', () => {
  beforeEach(() => {
    reiniciarContadorIds()
  })

  function parsear() {
    return extratoBradesco.parsear(csv)
  }

  it('materializa os 13 movimentos e ignora metadados, header, vazios e rodapé', () => {
    const { lancamentos, linhasIgnoradas, excluidosPendentes } = parsear()
    expect(lancamentos).toHaveLength(13)
    expect(excluidosPendentes).toEqual([])
    // metadados + header + duas linhas `;;;;;` antes do disclaimer
    expect(linhasIgnoradas).toBe(4)
  })

  it('converte data DD/MM/YYYY para ISO e crédito/débito para sinal de caixa', () => {
    const { lancamentos } = parsear()
    expect(lancamentos[0]).toMatchObject({
      data: '2026-11-05',
      transcricao: 'PIX RECEBIDO',
      valor: 150.55,
    })
    expect(lancamentos[1]).toMatchObject({
      data: '2026-11-05',
      transcricao: 'PIX ENVIADO',
      valor: -60,
    })
    expect(lancamentos[2].valor).toBe(2500)
    expect(lancamentos[5].valor).toBe(0.01)
  })

  it('preserva duas linhas iguais no mesmo dia quando o Docto. difere', () => {
    const { lancamentos } = parsear()
    const pixIguais = lancamentos.filter(
      (l) => l.data === '2026-11-19' && l.transcricao === 'PIX ENVIADO' && l.valor === -25,
    )
    expect(pixIguais).toHaveLength(2)
    expect(pixIguais[0].id).not.toBe(pixIguais[1].id)
  })

  it('não importa o disclaimer nem a seção Lançamentos periódicos', () => {
    const { lancamentos } = parsear()
    expect(lancamentos.some((l) => /lançamentos periódicos|não há lançamentos|total/i.test(l.transcricao))).toBe(
      false,
    )
    expect(lancamentos[lancamentos.length - 1]?.transcricao).toBe('COMPRA DEBITO APP ELO')
  })

  it('marca a fonte extrato_bradesco e deixa classificação em branco', () => {
    const { lancamentos } = parsear()
    for (const l of lancamentos) {
      expect(l.fonte).toBe('extrato_bradesco')
      expect(l.iniciais).toBe('')
      expect(l.natureza).toBe('')
      expect(l.descricao).toBe('')
    }
    expect(classificarFontePorPrefixo('extrato_bradesco')).toBe('extrato')
  })

  it('atribui id serial', () => {
    const { lancamentos } = parsear()
    expect(lancamentos.map((l) => l.id)).toEqual(lancamentos.map((_, i) => i + 1))
  })

  it('aceita débito com minus e crédito/débito com célula vazia', () => {
    const variante =
      `Extrato de: Ag: 0001 | Conta: 123456-7;;;;;\n${CABECALHO}\n` +
      '05/11/2026;PIX RECEBIDO;1;10,00;;10,00\n' +
      '05/11/2026;PIX ENVIADO;2;;-4,50;5,50\n'
    const { lancamentos } = extratoBradesco.parsear(variante)
    expect(lancamentos.map((l) => l.valor)).toEqual([10, -4.5])
  })

  it('ignora Saldo Anterior, Total e data inválida', () => {
    const variante =
      `${CABECALHO}\n` +
      '00/00/0000;Saldo Anterior;;;100,00;100,00\n' +
      '05/11/2026;PIX RECEBIDO;1;10,00; ;10,00\n' +
      ';;Total;10,00;0,00;10,00;\n'
    const { lancamentos, linhasIgnoradas } = extratoBradesco.parsear(variante)
    expect(lancamentos).toHaveLength(1)
    expect(lancamentos[0].transcricao).toBe('PIX RECEBIDO')
    expect(linhasIgnoradas).toBe(3) // header + saldo anterior + total
  })

  it('parseia o mesmo conteúdo depois de ida e volta UTF-8 e Windows-1252', () => {
    const utf8 = decodificarCsv(new TextEncoder().encode(csv))
    const latin1 = decodificarCsv(paraWindows1252(csv))
    expect(utf8).toBe(csv)
    expect(latin1).toBe(csv)
    expect(extratoBradesco.aceita(latin1)).toBe(true)

    reiniciarContadorIds()
    const deUtf8 = extratoBradesco.parsear(utf8).lancamentos
    reiniciarContadorIds()
    const deLatin1 = extratoBradesco.parsear(latin1).lancamentos
    expect(deLatin1.map((l) => ({ ...l, id: 0 }))).toEqual(deUtf8.map((l) => ({ ...l, id: 0 })))
    expect(deLatin1[0].transcricao).toBe('PIX RECEBIDO')
  })
})

describe('detectar — extrato Bradesco', () => {
  it('roteia a amostra para extratoBradesco; os outros parsers de header não a aceitam', () => {
    expect(detectar(csv)).toBe(extratoBradesco)
    expect(extratoNubank.aceita(csv)).toBe(false)
    expect(faturaNumbank.aceita(csv)).toBe(false)
    expect(extratoInter.aceita(csv)).toBe(false)
    expect(extratoBb.aceita(csv)).toBe(false)
    expect(extratoC6.aceita(csv)).toBe(false)
    expect(faturaC6.aceita(csv)).toBe(false)
  })

  it('guarda de não-colisão: linhas de dados casam o regex do Itaú; a ordem do registro defende', () => {
    // A 3ª linha não-vazia (`dd/mm/yyyy;…;saldo`) casa o padrão estrutural do Itaú.
    // Sem o Bradesco ANTES do Itaú em parsers[], detectar() classificaria o arquivo
    // como extrato_itau e leria o saldo como valor.
    expect(extratoItau.aceita(csv)).toBe(true)
    expect(detectar(csv)).toBe(extratoBradesco)
  })

  it('não rouba o extrato Itaú nem o Inter', () => {
    expect(detectar(lerFixture('extrato_itau_minus_inline.txt'))).toBe(extratoItau)
    expect(detectar(lerFixture('extrato_inter_normal.csv'))).toBe(extratoInter)
    expect(extratoBradesco.aceita(lerFixture('extrato_itau_minus_inline.txt'))).toBe(false)
  })
})

describe('heurísticas existentes sobre a fonte extrato_bradesco', () => {
  beforeEach(() => {
    reiniciarContadorIds()
  })

  it('RENTAB.INVEST FACILCRED* entra como crédito comum — não é aplicação/resgate', () => {
    const { lancamentos } = extratoBradesco.parsear(csv)
    const rendimento = lancamentos.find((l) => l.transcricao === 'RENTAB.INVEST FACILCRED*')
    expect(rendimento?.valor).toBe(0.01)
    expect(detectarInvestimento(rendimento!)).toBeNull()
  })

  it('DEVOLUCAO PIX × dois PIX ENVIADO de mesmo valor no mesmo dia vira aviso ambíguo, sem colapsar linhas', () => {
    const { lancamentos } = extratoBradesco.parsear(csv)
    const avisos = detectarReembolsoAvisos(lancamentos, {})
    const ambiguo = avisos.find((a) => a.tipo === 'informativo' && a.origem === 'reembolso')
    expect(ambiguo).toBeDefined()
    expect(lancamentos.filter((l) => l.transcricao === 'DEVOLUCAO PIX')).toHaveLength(1)
  })

  it('dicionário casa (chave, fonte) de extrato_bradesco sem vazar para outra fonte', () => {
    const { lancamentos } = extratoBradesco.parsear(csv)
    const pix = lancamentos.find((l) => l.transcricao === 'PIX ENVIADO')!
    const enriquecido = enriquecerLancamento(
      pix,
      [
        {
          chave: 'PIX ENVIADO',
          fonte: 'extrato_bradesco',
          natureza: 'TR',
          descricao: 'Pix enviado',
          iniciais: 'ES',
          vezes: 1,
          ambiguo: false,
        },
        {
          chave: 'PIX ENVIADO',
          fonte: 'extrato_nubank',
          natureza: 'OT',
          descricao: 'Outro banco',
          iniciais: 'XX',
          vezes: 1,
          ambiguo: false,
        },
      ],
      'ES',
    )
    expect(enriquecido.natureza).toBe('TR')
    expect(enriquecido.descricao).toBe('Pix enviado')
  })
})

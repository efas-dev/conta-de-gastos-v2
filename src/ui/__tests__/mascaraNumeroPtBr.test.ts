import { describe, expect, it } from 'vitest'
import {
  ajustarEdicaoSeparador,
  contarSignificativosAntes,
  cursorAposSignificativos,
  mascararNumeroPtBr,
  mascararSomaInlinePtBr,
} from '../mascaraNumeroPtBr'

describe('mascararNumeroPtBr', () => {
  it('insere ponto de milhar enquanto o usuário digita a parte inteira', () => {
    expect(mascararNumeroPtBr('1')).toBe('1')
    expect(mascararNumeroPtBr('12')).toBe('12')
    expect(mascararNumeroPtBr('123')).toBe('123')
    expect(mascararNumeroPtBr('1234')).toBe('1.234')
    expect(mascararNumeroPtBr('1234567')).toBe('1.234.567')
  })

  it('mantém a vírgula decimal e limita a duas casas', () => {
    expect(mascararNumeroPtBr('1234,')).toBe('1.234,')
    expect(mascararNumeroPtBr('1234,5')).toBe('1.234,5')
    expect(mascararNumeroPtBr('1234,56')).toBe('1.234,56')
    expect(mascararNumeroPtBr('1234,567')).toBe('1.234,56')
  })

  it('aceita colagem já formatada em pt-BR', () => {
    expect(mascararNumeroPtBr('1.234,56')).toBe('1.234,56')
    expect(mascararNumeroPtBr('R$ 1.234,56')).toBe('1.234,56')
  })

  it('converte ponto decimal de colagem (1234.56) para vírgula pt-BR', () => {
    expect(mascararNumeroPtBr('1234.56')).toBe('1.234,56')
  })

  it('permite negativo só quando pedido (conta corrente)', () => {
    expect(mascararNumeroPtBr('-1234,56', { permitirNegativo: true })).toBe('-1.234,56')
    expect(mascararNumeroPtBr('-', { permitirNegativo: true })).toBe('-')
    expect(mascararNumeroPtBr('-1234,56')).toBe('1.234,56')
  })

  it('texto vazio ou sem dígito devolve vazio', () => {
    expect(mascararNumeroPtBr('')).toBe('')
    expect(mascararNumeroPtBr('abc')).toBe('')
  })
})

describe('mascararSomaInlinePtBr', () => {
  it('mascara cada termo da soma inline e preserva o "+"', () => {
    expect(mascararSomaInlinePtBr('1000+500')).toBe('1.000+500')
    expect(mascararSomaInlinePtBr('1000+500,5')).toBe('1.000+500,5')
    expect(mascararSomaInlinePtBr('1000+')).toBe('1.000+')
  })

  it('aceita colagem com milhar em cada termo', () => {
    expect(mascararSomaInlinePtBr('1.234,56+500')).toBe('1.234,56+500')
  })
})

describe('ajustarEdicaoSeparador — backspace no ponto de milhar', () => {
  it('quando só o ponto some, apaga também o dígito à esquerda para o backspace não travar', () => {
    // "1.234" com cursor depois do ponto; backspace remove o "." → "1234"
    expect(ajustarEdicaoSeparador('1.234', '1234')).toBe('234')
  })

  it('não mexe quando o usuário apagou um dígito de verdade', () => {
    expect(ajustarEdicaoSeparador('1.234', '1.23')).toBe('1.23')
  })
})

describe('cursor da máscara', () => {
  it('reposiciona o cursor depois dos mesmos dígitos significativos', () => {
    expect(contarSignificativosAntes('1234', 4)).toBe(4)
    expect(cursorAposSignificativos('1.234', 4)).toBe(5)
    // 6 significativos em "1.234,56" = 1,2,3,4,vírgula,5 → cursor depois do "5" (índice 7)
    expect(cursorAposSignificativos('1.234,56', 6)).toBe(7)
    expect(cursorAposSignificativos('1.234,56', 7)).toBe(8)
  })
})

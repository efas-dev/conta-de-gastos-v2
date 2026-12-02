// ADR: see Docs/specs/fundacao-operacoes.adr.md

import type { Aviso, Lancamento } from '../types'

/**
 * Linhas exatas que um aviso de remoção capturou na detecção.
 *
 * `Lancamento.id` sozinho não identifica a linha. O rateio copia o id da linha
 * original para cada parte, e `aplicar` que filtra "todo mundo com esse id"
 * apaga também uma linha que o cartão não nomeou — o cartão diz Uber e some o
 * aluguel do BRUNO, que só herdou o número. O aviso guarda os objetos; a
 * aplicação remove esses objetos.
 *
 * A chave é a `mutacaoProposta`, não o `Aviso`: ao marcar o aviso como
 * aplicado o slice copia o aviso (`{ ...aviso, estado }`) e preserva a mesma
 * mutação. Um mapa preso ao aviso perderia o registro nessa cópia.
 */
const linhasPorMutacao = new WeakMap<object, readonly Lancamento[]>()

export function registrarLinhasDoAviso(aviso: Aviso, linhas: readonly Lancamento[]): void {
  if (!aviso.mutacaoProposta || linhas.length === 0) return
  linhasPorMutacao.set(aviso.mutacaoProposta, linhas)
}

export function linhasDoAviso(aviso: Aviso): readonly Lancamento[] | undefined {
  if (!aviso.mutacaoProposta) return undefined
  return linhasPorMutacao.get(aviso.mutacaoProposta)
}

import { useEffect, useRef, useState } from 'react'

interface ModalSenhaZipProps {
  /** Nomes dos ZIPs que ainda precisam de senha. */
  nomes: string[]
  /** Mensagem de senha recusada, ou null enquanto não houve tentativa. */
  erro: string | null
  /** Desabilita os botões enquanto a abertura está em andamento. */
  ocupado: boolean
  /** Recebe a senha digitada. Quem chama abre o ZIP e descarta a senha em seguida. */
  onConfirmar: (senha: string) => void
  onCancelar: () => void
}

/**
 * Pede a senha de um ZIP criptografado.
 *
 * A senha fica só no estado deste formulário até o clique em Abrir. Não é
 * gravada, não vai para o store e não sai do navegador — a abertura do ZIP
 * acontece na aba.
 */
export function ModalSenhaZip({ nomes, erro, ocupado, onConfirmar, onCancelar }: ModalSenhaZipProps) {
  const [senha, setSenha] = useState('')
  const campoRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    campoRef.current?.focus()
  }, [])

  useEffect(() => {
    function aoTeclar(evento: KeyboardEvent) {
      if (evento.key === 'Escape') onCancelar()
    }
    document.addEventListener('keydown', aoTeclar)
    return () => document.removeEventListener('keydown', aoTeclar)
  }, [onCancelar])

  function enviar(evento: React.FormEvent) {
    evento.preventDefault()
    if (ocupado || senha.length === 0) return
    onConfirmar(senha)
  }

  return (
    <div className="overlay" onClick={onCancelar}>
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-senha-zip"
        data-testid="modal-senha-zip"
        onClick={(evento) => evento.stopPropagation()}
        onSubmit={enviar}
      >
        <h2 id="titulo-senha-zip" className="modal-titulo">
          ZIP protegido por senha
        </h2>
        <p className="subtitulo" style={{ marginTop: 8, textAlign: 'left' }}>
          {nomes.length > 1
            ? 'Estes arquivos chegaram criptografados. A senha abre o CSV aqui no navegador e não é enviada a lugar nenhum.'
            : 'Este arquivo chegou criptografado. A senha abre o CSV aqui no navegador e não é enviada a lugar nenhum.'}
        </p>
        <ul style={{ margin: '12px 0 0', paddingLeft: 18, fontWeight: 700, fontSize: 14 }}>
          {nomes.map((nome) => (
            <li key={nome}>{nome}</li>
          ))}
        </ul>
        <label className="campo" htmlFor="senha-zip" style={{ marginTop: 16 }}>
          <span className="rotulo">Senha</span>
          <input
            ref={campoRef}
            id="senha-zip"
            className="input"
            type="password"
            autoComplete="off"
            value={senha}
            aria-invalid={erro ? true : undefined}
            onChange={(evento) => setSenha(evento.target.value)}
          />
        </label>
        {erro && (
          <p className="alerta-export" role="alert" data-testid="erro-senha-zip">
            {erro}
          </p>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
          <button type="button" className="btn sec" onClick={onCancelar} disabled={ocupado}>
            Cancelar
          </button>
          <button type="submit" className="btn pri" disabled={ocupado || senha.length === 0}>
            Abrir
          </button>
        </div>
      </form>
    </div>
  )
}

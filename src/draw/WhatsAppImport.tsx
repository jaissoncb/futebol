import { ConfirmationSuspended } from '../useConfirmation'
import { useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import type { Player } from '../groups/group-service'
import { matchWhatsAppName, normalizeName, parseWhatsAppCaptures } from './whatsapp-list'

type Row = { name: string; query: string; choice?: string; attention?: boolean; expanded?: boolean }

function reviewRows(rows: Row[], players: Player[]) {
  const names = new Set<string>()
  const ids = new Set<string>()
  return rows.map((row, index) => {
    const match = matchWhatsAppName(row.name, players)
    const choice = row.choice ?? match.safeId
    const chosen = players.find(player => player.id === choice)
    const id = chosen?.id ?? ''
    const name = normalizeName(row.name)
    const duplicate = Boolean(name && names.has(name) || id && ids.has(id))
    if (name) names.add(name)
    if (id) ids.add(id)
    return { row, index, match, chosen, id, duplicate, pending: !id && row.choice !== '' }
  })
}

function label(player: Player) {
  return player.nickname ? `${player.name} (${player.nickname})` : player.name
}

function vacancyOrigin(hasText: boolean, imageCount: number) {
  if (!imageCount) return 'na lista colada'
  if (hasText) return 'na fonte com mais vagas (texto ou imagem)'
  return imageCount === 1 ? 'na imagem' : 'na imagem com mais vagas'
}

type ImportProps = {
  players: Player[]
  selected: string[]
  onApply: (ids: string[]) => void
}

export function WhatsAppImportControl(props: ImportProps & { busy: boolean }) {
  const suspended = useContext(ConfirmationSuspended)
  // A modal dialog escapes an inert ancestor. Unmount it when access is suspended.
  return suspended ? null : <ImportLauncher {...props} />
}

function ImportLauncher({ busy, players, selected, onApply }: ImportProps & { busy: boolean }) {
  const [open, setOpen] = useState(false)
  return <>
    <button className="quiet-action" type="button" disabled={busy} onClick={() => setOpen(true)}>Ler lista do WhatsApp</button>
    {open && <WhatsAppImport players={players} selected={selected} onClose={() => setOpen(false)}
      onApply={(ids) => { setOpen(false); onApply(ids) }} />}
  </>
}

function WhatsAppImport({ players, selected, onApply, onClose }: {
  players: Player[]
  selected: string[]
  onApply: (ids: string[]) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const reviewHeading = useRef<HTMLHeadingElement>(null)
  const source = useRef<HTMLTextAreaElement>(null)
  const rowPrefix = useId()
  const processing = useRef<AbortController | null>(null)
  const [text, setText] = useState('')
  const [captures, setCaptures] = useState<string[]>([])
  const [rows, setRows] = useState<Row[] | null>(null)
  const [emptySlots, setEmptySlots] = useState(0)
  const [reading, setReading] = useState(false)
  const [notice, setNotice] = useState('')
  const activePlayers = players.filter(player => player.active)
  const reviewing = rows !== null
  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    const opener = document.activeElement
    element.showModal()
    return () => {
      processing.current?.abort()
      if (element.open) element.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  useLayoutEffect(() => {
    if (reviewing) reviewHeading.current?.focus()
    else source.current?.focus()
  }, [reviewing])

  async function read(files: File[]) {
    if (!files.length) return
    processing.current?.abort()
    const controller = new AbortController()
    processing.current = controller
    setReading(true)
    setNotice('')
    try {
      const { readWhatsAppImages } = await import('./whatsapp-ocr')
      const recognized = await readWhatsAppImages(files, controller.signal)
      if (controller.signal.aborted) return
      setCaptures(recognized)
      setNotice(`${files.length} imagem(ns) processada(s). Confira os nomes na revisão.`)
    } catch {
      if (!controller.signal.aborted) {
        setNotice('Não foi possível ler as imagens. Confira os arquivos, tente novamente ou cole o texto da lista.')
      }
    } finally {
      if (!controller.signal.aborted) setReading(false)
    }
  }

  function review() {
    const list = parseWhatsAppCaptures([text, ...captures], activePlayers)
    if (!list.names.length) {
      setNotice('Nenhum nome encontrado. Use uma lista numerada, como “1 - Ana”.')
      return
    }
    setRows(reviewRows(list.names.map(name => ({ name, query: '' })), activePlayers)
      .map(({ row, pending, duplicate }) => ({ ...row, attention: pending || duplicate })))
    setEmptySlots(list.emptySlots)
    setNotice('')
  }

  function edit(index: number, value: Partial<Row>) {
    setRows((previous) => previous?.map((row, i) => i === index ? { ...row, ...value } : row) ?? null)
  }

  const reviewed = reviewRows(rows ?? [], activePlayers)
  const ids = [...new Set(reviewed.map(({ id }) => id).filter(Boolean))]
  const newIds = ids.filter(id => !selected.includes(id))
  const absent = activePlayers.filter(player => selected.includes(player.id) && !ids.includes(player.id))
  const pending = reviewed.filter(item => item.pending).length
  const duplicates = reviewed.filter(item => item.duplicate).length

  return <dialog ref={dialog} className={reviewing ? 'whatsapp-import whatsapp-review' : 'whatsapp-import'} aria-labelledby="whatsapp-title"
    onCancel={(event) => { event.preventDefault(); onClose() }}>
    <h3 id="whatsapp-title">Ler lista do WhatsApp</h3>
    {rows === null ? <div className="data-form">
      <label>Cole a lista numerada<textarea ref={source} value={text} onChange={(event) => setText(event.target.value)} rows={6} /></label>
      <p>As capturas são lidas neste dispositivo. Inclua o cabeçalho “Espera” se a captura contiver essa seção.</p>
      <label>Ou selecione capturas da lista<input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={(event) => {
        void read(Array.from(event.target.files ?? []))
        event.target.value = ''
      }} /></label>
      {captures.length ? <button type="button" className="quiet-action" disabled={reading} onClick={() => {
        setCaptures([])
        setNotice('')
      }}>Descartar texto das imagens</button> : null}
      {reading ? <p role="status">Lendo as imagens neste dispositivo…</p> : null}
      <button type="button" className="solid-action" disabled={reading || (!text.trim() && !captures.length)} onClick={review}>Revisar lista</button>
    </div> : <>
      <div className="whatsapp-review-body">
        <h4 ref={reviewHeading} tabIndex={-1}>Revisar participantes</h4>
        <p role="status">{ids.length} {ids.length === 1 ? 'jogador identificado' : 'jogadores identificados'} · {pending} {pending === 1 ? 'pendência' : 'pendências'} · {duplicates} {duplicates === 1 ? 'linha repetida' : 'linhas repetidas'}</p>
        <p>{rows.length} {rows.length === 1 ? 'nome' : 'nomes'} · {emptySlots} {emptySlots === 1 ? 'vaga' : 'vagas'} em aberto {vacancyOrigin(Boolean(text.trim()), captures.length)}</p>
        {pending > 0 && <p>Para incluir um convidado, cadastre-o no elenco ativo ou corrija a correspondência.</p>}
        {[true, false].map(attention => {
          // Keep the row in its original section while it is edited so focus stays in place.
          const section = reviewed.filter(({ row }) => row.attention === attention)
          return section.length ? <section key={String(attention)}>
            <h4>{attention ? 'Linhas para revisar' : 'Correspondências iniciais'}</h4>
            <ol className="whatsapp-rows">{section.map(({ row, index, match, chosen, id, duplicate, pending }) => {
              const expanded = attention || duplicate || pending || Boolean(row.expanded)
              const status = row.choice === '' ? 'Ignorado' : id
                ? (selected.includes(id) ? 'Já selecionado' : 'Entrada') + (row.choice ? ' · Escolha manual' : ' · Correspondência segura')
                : match.possible.length ? 'Correspondência possível' : 'Jogador não encontrado'
              const editorId = `${rowPrefix}-${index}`
              const options = expanded ? (row.query.trim()
                ? activePlayers.filter(player => normalizeName(label(player)).includes(normalizeName(row.query)))
                : [...match.possible, ...activePlayers.filter(player => !match.possible.includes(player))]) : []
              return <li key={index} className="whatsapp-row">
                <div className="whatsapp-row-summary">
                  <div><strong>{chosen ? label(chosen) : row.name || 'Nome em branco'}</strong>
                    <p>{status}{duplicate ? ' · Duplicidade na lista' : ''}</p></div>
                  {!attention && !pending && !duplicate && <button type="button" className="quiet-action"
                    aria-label={`${expanded ? 'Recolher' : 'Editar'} ${row.name || 'nome'}`} aria-expanded={expanded} aria-controls={editorId}
                    onClick={() => edit(index, { expanded: !expanded })}>{expanded ? 'Recolher' : 'Editar'}</button>}
                </div>
                <div id={editorId} className="data-form" hidden={!expanded}>
                  {expanded && <>
                    <label>Nome {index + 1}<input value={row.name} onChange={event => edit(index, { name: event.target.value, query: '', choice: undefined })} /></label>
                    <label>Buscar no elenco<input type="search" value={row.query} onChange={event => edit(index, { query: event.target.value })} /></label>
                    <label>Jogador para o nome {index + 1}<select value={row.choice === '' ? 'ignore' : id} onChange={event => edit(index, { choice: event.target.value === 'ignore' ? '' : event.target.value || undefined })}>
                      <option value="">Usar correspondência segura</option>
                      <option value="ignore">Ignorar linha</option>
                      {chosen && !options.includes(chosen) ? <option value={id}>{label(chosen)}</option> : null}
                      {options.map(player => <option key={player.id} value={player.id}>{label(player)}</option>)}
                    </select></label>
                  </>}
                </div>
              </li>
            })}</ol>
          </section> : null
        })}
        {absent.length ? <p>Ausentes na nova lista e mantidos na partida: {absent.map(label).join(', ')}.</p> : null}
      </div>
      <div className="whatsapp-review-actions">
        {pending > 0 && <p>Somente jogadores identificados entram na partida.</p>}
        <div className="draw-actions">
          <button type="button" className="solid-action" onClick={() => onApply(newIds)}>
            {newIds.length ? `Confirmar ${newIds.length} entrada(s)` : 'Concluir revisão'}
          </button>
          <button type="button" className="quiet-action" onClick={() => { setRows(null); setNotice('') }}>Voltar à lista</button>
          <button type="button" className="quiet-action" onClick={onClose}>Cancelar importação</button>
        </div>
      </div>
    </>}
    {notice ? <p role="status">{notice}</p> : null}
    {!reviewing && <button type="button" className="quiet-action" onClick={onClose}>Cancelar importação</button>}
  </dialog>
}

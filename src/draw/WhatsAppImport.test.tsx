import { ConfirmationSuspended } from '../useConfirmation'
// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { group, players } from '../matches/test-fixtures'
import { GameFlow } from './GameFlow'
import { WhatsAppImportControl } from './WhatsAppImport'
import { readWhatsAppImages } from './whatsapp-ocr'

vi.mock('./whatsapp-ocr', () => ({ readWhatsAppImages: vi.fn() }))

const roster = [
  { ...players[0]!, name: 'Ana', nickname: null },
  { ...players[1]!, name: 'Bento' },
  { ...players[2]!, name: 'Cecília', group_id: 'other-group' },
]

function openImport(text: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Ler lista do WhatsApp' }))
  fireEvent.change(screen.getByLabelText('Cole a lista numerada'), { target: { value: text } })
  return within(screen.getByRole('dialog'))
}

function openReview(text: string) {
  const review = openImport(text)
  fireEvent.click(review.getByRole('button', { name: 'Revisar lista' }))
  return review
}

async function loadImages(review: ReturnType<typeof openImport>, captures: string[]) {
  vi.mocked(readWhatsAppImages).mockResolvedValueOnce(captures)
  fireEvent.change(review.getByLabelText('Ou selecione capturas da lista'), {
    target: { files: captures.map((_, i) => new File(['fixture'], `lista-${i}.png`, { type: 'image/png' })) },
  })
  await review.findByText(/imagem\(ns\) processada/)
}

describe('WhatsApp roster review', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', '') } })
    Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open') } })
  })

  it('adds a repeated player once, keeps an absent selection and excludes other groups', async () => {
    render(<GameFlow group={group} players={roster} />)
    await userEvent.click(screen.getByRole('button', { name: 'Selecionar participantes' }))
    await userEvent.click(screen.getByRole('checkbox', { name: /Bento/ }))
    const review = openReview('1 - Ana\n1 - Ana\n3 - Cecília')
    expect(review.getByText(/Duplicidade/)).toBeInTheDocument()
    expect(review.getByText(/Ausentes.*Bento/)).toBeInTheDocument()
    expect(review.getByText('Jogador não encontrado')).toBeInTheDocument()
    expect(review.queryByRole('option', { name: 'Cecília' })).not.toBeInTheDocument()
    await userEvent.click(review.getByRole('button', { name: 'Confirmar 1 entrada(s)' }))
    expect(screen.getByRole('checkbox', { name: /Ana/ })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /Bento/ })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Selecionar participantes' }))
    expect(screen.getByRole('checkbox', { name: /Ana/ })).toBeChecked()
  })

  it('drops unconfirmed review state on cancel and unmount', async () => {
    const view = render(<GameFlow group={group} players={roster} />)
    await userEvent.click(screen.getByRole('button', { name: 'Selecionar participantes' }))
    fireEvent.click(openReview('1 - Ana').getByRole('button', { name: 'Cancelar importação' }))
    expect(screen.getByRole('checkbox', { name: /Ana/ })).not.toBeChecked()
    openReview('1 - Ana')
    view.unmount()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it.each([13, 22])('shows exceptions before compact matches and retains the edited row for %i players', count => {
    const active = Array.from({ length: count }, (_, i) => ({ ...roster[0]!, id: 'id-' + i, name: 'Atleta ' + (i + 1), nickname: null }))
    const onApply = vi.fn()
    render(<WhatsAppImportControl players={active} selected={[]} busy={false} onApply={onApply} />)

    const review = openReview(active.map((player, i) => `${i + 1}. ${player.name}`)
      .concat([`${count + 1}. Pessoa não identificada`, `${count + 2}. Atleta 1`]).join('\n'))
    expect(review.getByRole('heading', { name: 'Revisar participantes' })).toHaveFocus()
    expect(review.getByText(count + ' jogadores identificados · 1 pendência · 1 linha repetida')).toBeVisible()
    expect(review.getAllByRole('combobox')).toHaveLength(2)
    expect(review.getAllByRole('heading', { level: 4 }).map(heading => heading.textContent)).toEqual([
      'Revisar participantes', 'Linhas para revisar', 'Correspondências iniciais',
    ])
    fireEvent.click(review.getByRole('button', { name: 'Editar Atleta 2' }))
    const editor = review.getByRole('textbox', { name: 'Nome 2' })
    editor.focus()
    fireEvent.change(editor, { target: { value: 'Nome em análise' } })
    expect(editor).toHaveFocus()
    expect(review.getByText((count - 1) + ' jogadores identificados · 2 pendências · 1 linha repetida')).toBeVisible()
    fireEvent.change(editor, { target: { value: 'Atleta 2' } })
    fireEvent.click(review.getByRole('button', { name: `Confirmar ${count} entrada(s)` }))
    expect(onApply).toHaveBeenCalledExactlyOnceWith(active.map(player => player.id))
  })

  it('combines pasted and OCR matches, accepts an explicit correction and never adds inactive or unknown IDs', async () => {
    const active = [
      { ...roster[0]!, name: 'Ação & Cia' },
      { ...roster[1]!, name: 'João 7', nickname: null },
      { ...roster[2]!, name: 'D’Ávila-Filho', nickname: null },
    ]
    const inactive = { ...active[0]!, id: 'inactive', name: 'Lu & Cia', active: false }
    const onApply = vi.fn()
    render(<WhatsAppImportControl players={[...active, inactive]} selected={[]} busy={false} onApply={onApply} />)

    const review = openImport('1 - Ação & Cia\n2 - Lu & Cia\n3 - Bia / Cris')
    await loadImages(review, ['O1 - Ação & Cia\n2 - João 7\n3 - Outro nome'])
    fireEvent.click(review.getByRole('button', { name: 'Revisar lista' }))
    expect(review.getByRole('textbox', { name: 'Nome 2' })).toHaveValue('Lu & Cia')
    expect(review.queryByRole('option', { name: 'Lu & Cia' })).not.toBeInTheDocument()
    fireEvent.change(review.getByLabelText('Jogador para o nome 2'), { target: { value: 'ignore' } })
    expect(review.getByText('Ignorado')).toBeInTheDocument()
    fireEvent.change(review.getByRole('textbox', { name: 'Nome 3' }), { target: { value: 'D’Ávila-Filho' } })
    fireEvent.click(review.getByRole('button', { name: 'Confirmar 3 entrada(s)' }))
    expect(onApply).toHaveBeenCalledExactlyOnceWith([active[0]!.id, active[2]!.id, active[1]!.id])
  })

  it.each([
    ['texto singular', '1 - Ana\n2 -', [], '1 vaga em aberto na lista colada'],
    ['texto plural', '1 - Ana\n2 -\n3 -', [], '2 vagas em aberto na lista colada'],
    ['imagem singular', '', ['1 - Ana\n2 -'], '1 vaga em aberto na imagem'],
    ['imagem plural', '', ['1 - Ana\n2 -\n3 -'], '2 vagas em aberto na imagem'],
    ['imagens sobrepostas', '', ['1 - Ana\n2 -', '1 - Ana\n2 -\n3 -'], '2 vagas em aberto na imagem com mais vagas'],
    ['texto e imagens', '1 - Ana\n2 -\n3 -', ['1 - Ana\n2 -'], '2 vagas em aberto na fonte com mais vagas (texto ou imagem)'],
  ] as const)('names the vacancy source for %s and keeps the existing maximum', async (_, text, captures, expected) => {
    render(<WhatsAppImportControl players={roster} selected={[]} busy={false} onApply={vi.fn()} />)
    const review = openImport(text)
    if (captures.length) await loadImages(review, [...captures])
    fireEvent.click(review.getByRole('button', { name: 'Revisar lista' }))
    expect(review.getByText(expected, { exact: false })).toBeVisible()
  })

  it('closes a pending review on suspension and resumes the existing selection', async () => {
    const flow = (suspended: boolean) => <ConfirmationSuspended.Provider value={suspended}>
      <GameFlow group={group} players={roster} />
    </ConfirmationSuspended.Provider>
    const view = render(flow(false))
    await userEvent.click(screen.getByRole('button', { name: 'Selecionar participantes' }))
    await userEvent.click(screen.getByRole('checkbox', { name: /Bento/ }))
    openReview('1 - Ana')
    view.rerender(flow(true))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    view.rerender(flow(false))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Bento/ })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /Ana/ })).not.toBeChecked()
  })
})

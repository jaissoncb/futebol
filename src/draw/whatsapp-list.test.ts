import { describe, expect, it } from 'vitest'
import { players } from '../matches/test-fixtures'
import { matchWhatsAppName, parseWhatsAppCaptures } from './whatsapp-list'

describe('WhatsApp list', () => {
  it('reads 13 numbered names, two empty slots and excludes the waiting section', () => {
    const text = `Futebol de quinta
Quinta 12.11
20:00h - 21:00h
Min 10 jogadores, Max 15

1 - Ana
2 - Mário
3 - Bento
4 - Cecília
5 - Dora
6 - Ester
7 - folha seca
8 - Fábio
9 - Gilda
10 - Hugo
11 - Iara
12 - Joana
13 - Kellyvn
14 -
15 -

*Lista de espera*
16 - Milena
17 -`
    expect(parseWhatsAppCaptures([text])).toEqual({
      names: ['Ana', 'Mário', 'Bento', 'Cecília', 'Dora', 'Ester', 'folha seca', 'Fábio', 'Gilda', 'Hugo', 'Iara', 'Joana', 'Kellyvn'],
      emptySlots: 2,
    })
  })

  it('handles OCR numbering errors and skips numbered metadata', () => {
    expect(parseWhatsAppCaptures(['l. Ana\nO2 – Mário\n3 - Rua das Flores\n4 - 12.11\n5 - https://example.test\n6 - 5 €\n7 - 00000\n8 - Espera\n9 - Dora']).names).toEqual(['Ana', 'Mário'])
    expect(parseWhatsAppCaptures(['Continuação\n10 - Dora']).names).toEqual(['Dora'])
  })

  it('excludes a waiting-list continuation across overlapping captures', () => {
    expect(parseWhatsAppCaptures(['14 - Ana\n15 -\nEspera\n16 - Bento', '16 - Bento\n17 - Carla'])).toEqual({
      names: ['Ana'], emptySlots: 1,
    })
  })

  it.each([13, 22])('keeps the exact roster IDs in a list of %i players with special names', (count) => {
    const names = [
      'Ação & Cia', 'João 7', 'Ana L. Souza', 'Bia (Goleira)', 'D’Ávila-Filho',
      'Duda / Jr.', 'Beto [A]', '#10', 'Éder de Sá', 'Lucas Müller', 'Iara de Souza',
      'Caio Alves', 'Joana Diniz', 'Rui Dias', 'Gil Tavares', 'Davi Lima',
      'José da Luz', 'Lara Melo', 'Bruno Silva', 'Noé Santos', 'Eva Sá', 'Cris Nunes',
    ].slice(0, count)
    const roster = names.map((name, i) => ({ ...players[0]!, id: String(i), name, nickname: null, active: true }))
    const numbered = names.map((name, i) => `${i + 1} - ${i === 0 ? name.normalize('NFD') : name}`)
    const pasted = [
      'Futebol de quinta', 'Horário 20:00', ...numbered, `${count + 1} -`,
      `${count + 2} - Rua das Flores`, `${count + 3} - Encontro 14:30`,
      `${count + 4} - https://example.test/contato`, `${count + 5} - contato@example.test`,
      'Espera', `${count + 6} - Fora da lista`,
    ].join('\n')
    const imageText = ['O1. Ação & Cia', ...numbered.slice(1, 4), `${count + 6} - Fora da lista`].join('\n')
    const parsed = parseWhatsAppCaptures([pasted, imageText], roster)
    expect(parsed.names).toEqual([names[0]!.normalize('NFD'), ...names.slice(1), ...names.slice(0, 4)])
    expect(parsed.emptySlots).toBe(1)
    expect([...new Set(parsed.names.map(name => matchWhatsAppName(name, roster).safeId))]).toEqual(roster.map(player => player.id))
  })

  it('keeps plausible unknown and ambiguous names for review and excludes inactive exact matches', () => {
    const roster = [
      { ...players[0]!, name: 'Rafa', nickname: null, active: true },
      { ...players[1]!, name: 'Rafa', nickname: null, active: true },
      { ...players[2]!, name: 'Nina & Cia', nickname: null, active: false },
    ]
    const parsed = parseWhatsAppCaptures(['1 - Rafa\n2 - Nina & Cia\n3 - Bia / Cris\n4 - Rua das Flores\n5 - Tarifa R$ 30\n6 - +55 123456789\n7 - Vagas 20:00'], roster)
    expect(parsed.names).toEqual(['Rafa', 'Nina & Cia', 'Bia / Cris'])
    expect(matchWhatsAppName('Rafa', roster)).toEqual({ safeId: '', possible: roster.slice(0, 2) })
    expect(matchWhatsAppName('Nina & Cia', roster)).toEqual({ safeId: '', possible: [] })
    expect(matchWhatsAppName('Bia / Cris', roster).safeId).toBe('')
  })

  it('uses registered nicknames and leaves spelling variants and ties for review', () => {
    const roster = [
      { ...players[0]!, name: 'Fabiano', nickname: 'Folha Seca' },
      { ...players[1]!, name: 'Kellyvin' },
      { ...players[2]!, name: 'Mário' },
      { ...players[3]!, name: 'Mario' },
    ]
    expect(matchWhatsAppName('  FOLHA seca ', roster).safeId).toBe(roster[0]?.id)
    expect(matchWhatsAppName('Kellyvn', roster)).toEqual({ safeId: '', possible: [roster[1]] })
    expect(matchWhatsAppName('Mario', roster)).toEqual({ safeId: '', possible: roster.slice(2) })
    expect(matchWhatsAppName('Pessoa ausente', roster)).toEqual({ safeId: '', possible: [] })
  })
})

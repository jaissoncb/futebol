import type { Player } from '../groups/group-service'

export function normalizeName(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ')
}

const waitingHeading = /^(?:(?:lista|fila)\s+de\s+)?espera\b/i

const numberedLine = /^([0-9IlO]{1,3})\s*[-–—.):]\s*(.*)$/u
const metadataLabel = /^(?:rua|avenida|alameda|estrada|endereço|min|max|local|data|horário|valor|preço)\b/iu
const contact = /https?:\/\/|www\.|\S+@\S+\.\S+|(?:\d[(). +/-]*){7,}/iu
const dateTimeOrPrice = /\b(?:\d{1,2}:\d{2}|\d{1,2}[./-]\d{1,2})\b|[€$£]/u
const reviewableName = /^\p{L}[\p{L}\p{M}\p{N} .,'’&/+()[\]?–—-]*$/u

const withoutFormatting = (value: string) => value.trim().replace(/^[*_~\s]+|[*_~\s]+$/g, '')
const nameKeys = (player: Player) => [normalizeName(player.name), normalizeName(player.nickname ?? '')]

function parseWhatsAppList(text: string, knownNames: ReadonlySet<string>) {
  const entries: { number: number; name: string }[] = []
  let waitingAfter: number | null = null
  let lastNumber = 0
  let emptySlots = 0
  for (const raw of text.split(/\r?\n/)) {
    const line = withoutFormatting(raw)
    if (waitingHeading.test(line)) { waitingAfter = lastNumber || null; break }
    const numbered = numberedLine.exec(raw.trim()) ?? numberedLine.exec(line)
    if (!numbered) continue
    const number = Number(numbered[1]?.replace(/[Il]/g, '1').replace(/O/g, '0'))
    const label = (numbered[2] ?? '').trim()
    const unformatted = withoutFormatting(label)
    const name = knownNames.has(normalizeName(label)) ? label : unformatted
    if (waitingHeading.test(unformatted)) { waitingAfter = lastNumber || null; break }
    lastNumber = Math.max(lastNumber, number)
    if (!name) { emptySlots++; continue }
    if (name.length > 100 || metadataLabel.test(unformatted) || contact.test(name)) continue
    // The roster can confirm a registered name with unusual punctuation. Other
    // plausible numbered labels reach review without getting a selected ID.
    if (!knownNames.has(normalizeName(name)) && (!reviewableName.test(name) || dateTimeOrPrice.test(name))) continue
    entries.push({ number, name })
  }
  return { entries, emptySlots, waitingAfter }
}

export function parseWhatsAppCaptures(sources: string[], players: Player[] = []) {
  const knownNames = new Set(players.filter(player => player.active).flatMap(nameKeys).filter(Boolean))
  const lists = sources.map(source => parseWhatsAppList(source, knownNames))
  const lastRegularNumber = Math.min(...lists.flatMap(({ waitingAfter }) => waitingAfter === null ? [] : [waitingAfter]))
  const names = lists.flatMap(({ entries }) => entries
    .filter(({ number }) => number <= lastRegularNumber)
    .map(({ name }) => name))
  return { names, emptySlots: Math.max(0, ...lists.map((list) => list.emptySlots)) }
}

function oneEditApart(a: string, b: string) {
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a]
  let index = 0
  while (index < shorter.length && shorter[index] === longer[index]) index++
  return shorter.slice(index + (a.length === b.length ? 1 : 0)) === longer.slice(index + 1)
}

export function matchWhatsAppName(name: string, players: Player[]) {
  const normalized = normalizeName(name)
  if (!normalized) return { safeId: '', possible: [] }
  const active = players.filter(player => player.active)
  const exact = active.filter(player => nameKeys(player).includes(normalized))
  if (exact.length === 1 && exact[0]) return { safeId: exact[0].id, possible: [] }
  const possible = exact.length > 1 ? exact : active.filter(player =>
    nameKeys(player).some(key => key.split(' ').includes(normalized) || oneEditApart(key, normalized)))
  return { safeId: '', possible }
}

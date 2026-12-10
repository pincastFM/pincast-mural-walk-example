import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ttFromAppSet } from '@pincast/placecard-kit/registry'
import { APP, CARD_PREFIX, FACES, RARITIES, SET_ID } from '../shared/app.js'

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'data')
const readData = file => JSON.parse(readFileSync(join(dataDir, file), 'utf8'))

// The API doesn't return a set's cards, so the app keeps the set it sent to PUT /v1/sets/:set.
export const set = { id: SET_ID, app: APP.id, ...readData('set.json') }

// A saved answer of GET /v1/sets/:set/collects, so the app runs with no key.
export const sampleCollects = { ...readData('sample-collects.json'), app: APP.id, set: SET_ID }

// The murals in walking order, by their id in /found/<mural>. Titles only: the plaque codes stay in server/plaques.js.
export const murals = set.cards
  .filter(c => c.key.startsWith(CARD_PREFIX))
  .map(c => ({ id: c.key.slice(CARD_PREFIX.length), card: c.key, title: c.title, number: c.data?.number ?? 0 }))
  .sort((a, b) => a.number - b.number)

export const muralById = id => murals.find(m => m.id === id) ?? null

// One person's collects (or null when there are none to read) as the collection the table draws.
export const toCollection = collects => ttFromAppSet(set, collects, {
  apps: [APP],
  faces: FACES,
  rarities: { [APP.id]: RARITIES },
  // The open card's button. Unset, it reads "Open in Mural Walk", which a phone cuts off in a wide font.
  rules: { [APP.id]: { set: () => ({ action: 'Open' }) } },
})

// The picker's list for the page: each mural's id and title, and whether this person holds its card.
export const muralList = collects => {
  const held = new Set((collects?.cards ?? []).map(c => c.key))
  return murals.map(m => ({ id: m.id, title: m.title, held: held.has(m.card) }))
}

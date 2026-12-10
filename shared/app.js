// Who this app is. To go live, change `id` to the app id in your key. npm run setup does it for a new test app.
export const APP = { id: 'test-yyf3i5whvk', name: 'Mural Walk', color: '#C8553D' }

// The set this app shows, as it's named in /v1/sets/:set.
export const SET_ID = 'alder-street-murals'

// The app's own face: the kit's destination face draws it, under the id `mural`.
export const FACES = { mural: { base: 'destination' } }

// The rarity words on this set's cards, low to high: on the street, round a corner, hard to find.
export const RARITIES = ['Street', 'Alley', 'Hidden']

// A card's key is `mural:` and the mural's id, the same id as in /found/<mural>.
export const CARD_PREFIX = 'mural:'

// The presence check: the short code on the plaque beside each mural. The page never sees these codes,
// and they never go to Pincast. Anyone who reads this repository can read them too, so change them before
// you put up plaques, and keep a real app's codes out of the repository (in its environment or database).
import { createHash, timingSafeEqual } from 'node:crypto'

// By the mural's id, the one in /found/<mural>. Letters and digits that are hard to misread: no I, L, O, 0 or 1.
export const PLAQUE_CODES = new Map([
  ['heron-at-dawn', 'S2JWSU'],
  ['the-long-table', 'ZYTGPX'],
  ['paper-boats', 'ZY466J'],
  ['the-last-tram', 'Z3TQ96'],
  ['bee-alphabet', 'TK2NFS'],
  ['nine-windows', '6VW37R'],
  ['the-mapmaker', 'KGMWAK'],
  ['small-moon', '69BJ3K'],
])

const MAX_CODE = 64

// What a person typed, as the plaque prints it: capitals, with no spaces or dashes.
export const normalCode = given => String(given ?? '').slice(0, MAX_CODE).toUpperCase().replace(/[\s-]+/g, '')

// Both sides are hashed first, so the compare takes the same time whatever was typed and however long it is.
const digest = text => createHash('sha256').update(text, 'utf8').digest()

/** True when `given` is the code on this mural's plaque. False for a mural with no plaque. */
export function codeMatches(muralId, given) {
  const kept = PLAQUE_CODES.get(muralId)
  if (!kept) return false
  const typed = normalCode(given)
  return timingSafeEqual(digest(typed), digest(kept)) && typed.length > 0
}

import { ref } from 'vue'
import { APP, FACES, SET_ID } from '../shared/app.js'

// Where the cards came from: 'sample' or 'live'. The page prints it.
export const source = ref(null)
// The picker's murals: { id, title, held }, in walking order. No plaque code ever comes to the page.
export const murals = ref([])

// The person is this device's guest, in a cookie the server sets on the first answer. The page never sends an id.
let firstAnswer
const guestReady = new Promise((resolve) => { firstAnswer = resolve })

export async function loadCollection() {
  try {
    const res = await fetch('/api/collection')
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body.error || "Couldn't load the cards.")
    source.value = body.source
    murals.value = Array.isArray(body.murals) ? body.murals : []
    return body.collection
  } finally {
    firstAnswer()
  }
}

/** Sends the plaque's code for one mural. Answers { ok, recorded, text }. */
export async function sendFound(mural, code) {
  // A QR link opens the page and sends its code at once. Waiting for the table's first answer means the
  // guest cookie is set first, so the collect and the table are for the same guest.
  await Promise.race([guestReady, new Promise(resolve => setTimeout(resolve, 5000))])
  let res
  try {
    res = await fetch('/api/found', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mural, code }),
    })
  } catch {
    return { ok: false, recorded: false, text: "Couldn't reach this app's server. Check your connection and try again." }
  }
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const wait = res.status === 429 && res.headers.get('retry-after')
    const text = body.error || "Couldn't check that code."
    return { ok: false, recorded: false, text: wait ? `${text} (about ${wait} s)` : text }
  }
  return { ok: true, recorded: body.recorded === true, text: body.message }
}

export const config = {
  contract: 1,
  app: APP.id,
  source: { load: loadCollection },
  faces: FACES,
  theme: { class: 'mural-theme', fonts: [] },
  hand: { key: 'mural_walk_hand', scope: SET_ID },
  modes: { collection: true },
  // The kit always draws this link at the top left, so it points somewhere useful.
  links: { back: { label: 'The kit', href: 'https://github.com/pincastFM/placecard-kit-public' } },
}

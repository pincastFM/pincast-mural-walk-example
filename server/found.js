import { SET_ID } from '../shared/app.js'
import { muralById } from './collection.js'
import { actorId, guestFor } from './guest.js'
import { guarded, readJson, sendJson } from './http.js'
import { keyFrom, keyRefusal, logLine, pincastFor, refusal } from './pincast.js'
import { codeMatches, normalCode } from './plaques.js'

const MURAL_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

/**
 * The presence check: the code on the plaque beside the mural. { ok: true, mural } or { ok: false, status, body }.
 * The body is the form's { mural, code }. Anything else in it, a person's id included, is ignored.
 */
export function checkPlaque(form) {
  const id = typeof form?.mural === 'string' ? form.mural.trim() : ''
  if (!id) return { ok: false, status: 400, body: { error: 'Pick the mural you are standing at.' } }
  const mural = MURAL_ID_RE.test(id) ? muralById(id) : null
  if (!mural) return { ok: false, status: 404, body: { error: "There's no mural by that name on Alder Street." } }
  if (typeof form.code !== 'string' || !normalCode(form.code)) {
    return { ok: false, status: 400, body: { error: `Type the code from the plaque beside ${mural.title}.` } }
  }
  if (!codeMatches(mural.id, form.code)) {
    return { ok: false, status: 403, body: { error: `That isn't the code on the plaque beside ${mural.title}. Check it and try again.` } }
  }
  return { ok: true, mural }
}

/**
 * What POST /api/found answers: { status, body, retryAfter? }. The plaque check runs first, with or without
 * a key. With no key, it says what it would record and makes no network call.
 */
export async function recordFound(env = process.env, guest, form, fetchImpl = fetch, { appId, log = console, now = () => new Date() } = {}) {
  const checked = checkPlaque(form)
  if (!checked.ok) return { status: checked.status, body: checked.body }
  const { mural } = checked

  const key = keyFrom(env)
  if (!key) {
    return {
      status: 200,
      body: {
        recorded: false,
        mural: mural.id,
        title: mural.title,
        message: `That's the code for ${mural.title}. With a key, this would record its card for this phone's guest.`,
      },
    }
  }
  const refused = keyRefusal(key, appId)
  if (refused) return refused

  const actor = { id: actorId(guest.token, key), source: 'anonymous' }
  let answer
  try {
    answer = await pincastFor(key, env, fetchImpl).postCollect(SET_ID, { card: mural.card, actor, at: now().toISOString() })
  } catch (error) {
    log.error(logLine('postCollect', error))
    return refusal(error)
  }
  const message = answer.first
    ? `Found: ${mural.title}. Its card is on your table.`
    : `Found: ${mural.title} again. You hold its card already, and this visit counts too.`
  return { status: 200, body: { recorded: true, mural: mural.id, title: mural.title, first: Boolean(answer.first), count: answer.count, message } }
}

/** The route as Node middleware: Vite mounts it in dev, server/index.js in production. */
export function foundRoute(env = process.env, fetchImpl = fetch, options = {}) {
  return guarded(async (req, res) => {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      sendJson(res, { status: 405, body: { error: 'Use POST.' } })
      return
    }
    const form = await readJson(req)
    if (!form.ok) {
      sendJson(res, { status: form.status, body: { error: form.error } })
      return
    }
    const guest = guestFor(req, res)
    sendJson(res, await recordFound(env, guest, form.value, fetchImpl, options))
  })
}

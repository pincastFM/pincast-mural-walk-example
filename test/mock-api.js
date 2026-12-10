// A local stand-in for the two calls the routes make, following the API reference: the key first
// (401 with none, 403 for a wrong one), then the limit (429), then the set id, the actor and the set.
// It keeps the collects it gets, so a test can find a mural and then see its card held.
// For checks against the API file itself, test/found.test.js also runs @pincast/api/mock.
import { createServer } from 'node:http'
import { isTestKey } from '@pincast/api'
import { APP, SET_ID } from '../shared/app.js'

export const MOCK_KEY = `pck_${APP.id}_mock0secret0mock0secret`
export const WRONG_KEY = `pck_${APP.id}_wrong0secret0wrong0secret`
const SET_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/

const fail = (res, url, statusCode, code, message, headers = {}) => {
  res.writeHead(statusCode, { 'Content-Type': 'application/json', ...headers })
  res.end(JSON.stringify({ url, statusCode, statusMessage: '', message, data: code ? { code, fix: message } : undefined }))
}

export const heldCard = (key, collectedAt = '2026-11-01T12:00:00.000Z') => ({
  key, type: 'mural', parent: null, via: null, collectedAt, lastCollectedAt: collectedAt, count: 1, source: 'anonymous',
})

export async function startMockApi({ holdings = {}, sets = [SET_ID], app = APP.id, key = MOCK_KEY, limited = false } = {}) {
  const calls = []
  const held = structuredClone(holdings)
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://mock')
    const chunks = []
    for await (const c of req) chunks.push(c)
    const text = Buffer.concat(chunks).toString('utf8')
    const body = text ? JSON.parse(text) : undefined
    calls.push({ method: req.method, path: url.pathname, actors: url.searchParams.getAll('actor'), key: req.headers['x-pincast-key'], body })
    const m = /^\/v1\/sets\/([^/]+)\/collects$/.exec(url.pathname)
    if (!m || (req.method !== 'GET' && req.method !== 'POST')) return fail(res, url.pathname, 404, null, 'Not found')
    const given = req.headers['x-pincast-key']
    if (!given) return fail(res, url.pathname, 401, 'key_missing', 'X-Pincast-Key required')
    if (given !== key) return fail(res, url.pathname, 403, 'key_invalid', 'Invalid key')
    if (limited) return fail(res, url.pathname, 429, 'rate_limited', 'Too many requests', { 'Retry-After': '7' })
    const set = decodeURIComponent(m[1])
    if (!SET_RE.test(set)) return fail(res, url.pathname, 400, 'set_id_invalid', 'Invalid set id')

    if (req.method === 'POST') {
      const id = body?.actor?.id
      if (isTestKey(key) && !String(id).startsWith('test_')) return fail(res, url.pathname, 403, 'test_person_required', 'A test key writes only for test people')
      if (!sets.includes(set)) return fail(res, url.pathname, 404, 'set_not_registered', `Set ${set} is not registered`)
      const mine = (held[id] ||= [])
      const had = mine.find(c => c.key === body.card)
      if (had) {
        had.count += 1
        had.lastCollectedAt = body.at
      } else {
        mine.push(heldCard(body.card, body.at))
      }
      const now = mine.find(c => c.key === body.card)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ collected: true, first: !had, count: now.count, collectedAt: now.collectedAt, card: { key: body.card, type: 'mural' }, parent: null }))
      return
    }

    const actors = url.searchParams.getAll('actor')
    if (!actors.length) return fail(res, url.pathname, 400, 'field_required', 'actor required')
    if (actors.length > 3 || actors.some(a => a.length > 255)) return fail(res, url.pathname, 400, 'too_many_actors', 'At most three actor ids')
    if (!sets.includes(set)) return fail(res, url.pathname, 404, 'set_not_registered', `Set ${set} is not registered`)
    const cards = actors.flatMap(a => held[a] || [])
    const counts = {}
    for (const c of cards) counts[c.type] = (counts[c.type] || 0) + 1
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ app, set, held: counts, cards }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}/v1`,
    calls,
    held,
    close: () => new Promise(resolve => { server.closeAllConnections?.(); server.close(resolve) }),
  }
}

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer } from 'node:http'
import { startMock } from '@pincast/api/mock'
import { checkPlaque, foundRoute, recordFound } from '../server/found.js'
import { GUEST_COOKIE } from '../server/guest.js'
import { PLAQUE_CODES } from '../server/plaques.js'
import { readCollection } from '../server/route.js'
import { MOCK_KEY, WRONG_KEY, startMockApi } from './mock-api.js'

let mock
afterEach(async () => {
  vi.restoreAllMocks()
  if (mock) await mock.close()
  mock = null
})

const TOKEN = 'fedcba9876543210fedcba9876543210'
const guest = { token: TOKEN, fresh: false }
const quiet = { log: { error: () => {} } }
const HERON = PLAQUE_CODES.get('heron-at-dawn')
const live = (extra = {}) => ({ PINCAST_KEY: MOCK_KEY, PINCAST_API: mock.url, ...extra })
const noCall = () => { throw new Error('no call should be made') }
const posts = () => mock.calls.filter(c => c.method === 'POST')

describe('the plaque check', () => {
  it('takes the right code for the mural', () => {
    expect(checkPlaque({ mural: 'heron-at-dawn', code: HERON })).toMatchObject({ ok: true, mural: { id: 'heron-at-dawn', card: 'mural:heron-at-dawn' } })
  })

  it('takes it as people type it: small letters, spaces and a dash', () => {
    const typed = ` ${HERON.slice(0, 3).toLowerCase()}-${HERON.slice(3)} `
    expect(checkPlaque({ mural: 'heron-at-dawn', code: typed }).ok).toBe(true)
  })

  it('refuses a wrong code with a sentence that names the mural', () => {
    const r = checkPlaque({ mural: 'heron-at-dawn', code: 'AAAAAA' })
    expect(r).toMatchObject({ ok: false, status: 403 })
    expect(r.body.error).toContain('Heron at Dawn')
  })

  it("refuses another mural's code", () => {
    expect(checkPlaque({ mural: 'heron-at-dawn', code: PLAQUE_CODES.get('small-moon') })).toMatchObject({ ok: false, status: 403 })
  })

  it('refuses a missing or blank code, and asks for it', () => {
    for (const code of [undefined, '', '  ', ' - ', 123456, null]) {
      const r = checkPlaque({ mural: 'heron-at-dawn', code })
      expect(r).toMatchObject({ ok: false, status: 400 })
      expect(r.body.error).toContain('Type the code')
    }
  })

  it('refuses a code of another length, or a very long one, without a crash', () => {
    expect(checkPlaque({ mural: 'heron-at-dawn', code: `${HERON}X` }).ok).toBe(false)
    expect(checkPlaque({ mural: 'heron-at-dawn', code: HERON.slice(0, 5) }).ok).toBe(false)
    expect(checkPlaque({ mural: 'heron-at-dawn', code: 'Z'.repeat(5000) }).ok).toBe(false)
  })

  it('refuses no mural, an unknown one, and the names every object has', () => {
    expect(checkPlaque({ code: HERON })).toMatchObject({ ok: false, status: 400 })
    for (const mural of ['nowhere', '__proto__', 'constructor', 'toString', '../heron-at-dawn', 'HERON-AT-DAWN']) {
      expect(checkPlaque({ mural, code: HERON })).toMatchObject({ ok: false, status: 404 })
    }
  })
})

describe('with no key', () => {
  it('runs the check, says what it would record, and makes no network call', async () => {
    const { status, body } = await recordFound({}, guest, { mural: 'heron-at-dawn', code: HERON }, noCall)
    expect(status).toBe(200)
    expect(body).toMatchObject({ recorded: false, mural: 'heron-at-dawn', title: 'Heron at Dawn' })
    expect(body.message).toContain('With a key, this would record')
  })

  it('still refuses a wrong code', async () => {
    const { status } = await recordFound({}, guest, { mural: 'heron-at-dawn', code: 'AAAAAA' }, noCall)
    expect(status).toBe(403)
  })
})

describe('with a key', () => {
  it("records the mural's card for test_ and the guest token, as anonymous, with the time", async () => {
    mock = await startMockApi()
    const before = Date.now()
    const { status, body } = await recordFound(live(), guest, { mural: 'heron-at-dawn', code: HERON })
    expect(status).toBe(200)
    expect(body).toMatchObject({ recorded: true, mural: 'heron-at-dawn', first: true, count: 1 })
    expect(body.message).toContain('Found: Heron at Dawn')
    const [call] = posts()
    expect(call.path).toBe('/v1/sets/alder-street-murals/collects')
    expect(call.key).toBe(MOCK_KEY)
    expect(call.body.card).toBe('mural:heron-at-dawn')
    expect(call.body.actor).toEqual({ id: `test_${TOKEN}`, source: 'anonymous' })
    expect(Date.parse(call.body.at)).toBeGreaterThanOrEqual(before - 1000)
    expect(Date.parse(call.body.at)).toBeLessThanOrEqual(Date.now())
    expect(call.body.at).toBe(new Date(call.body.at).toISOString())
  })

  it('makes no call when the check fails', async () => {
    mock = await startMockApi()
    expect((await recordFound(live(), guest, { mural: 'heron-at-dawn', code: 'AAAAAA' })).status).toBe(403)
    expect((await recordFound(live(), guest, { mural: 'heron-at-dawn' })).status).toBe(400)
    expect((await recordFound(live(), guest, { mural: 'nowhere', code: HERON })).status).toBe(404)
    expect(mock.calls).toHaveLength(0)
  })

  it('closes the loop: the card a guest found is held on their table, and a second visit counts', async () => {
    mock = await startMockApi()
    await recordFound(live(), guest, { mural: 'small-moon', code: PLAQUE_CODES.get('small-moon') })
    const read = await readCollection(live(), guest)
    expect(read.body.collection.cards.filter(c => c.held).map(c => c.title)).toEqual(['Small Moon'])
    const again = await recordFound(live(), guest, { mural: 'small-moon', code: PLAQUE_CODES.get('small-moon') })
    expect(again.body).toMatchObject({ recorded: true, first: false, count: 2 })
  })

  it('under a live key, the actor id is the guest token itself', async () => {
    const liveKey = 'pck_alder-murals_sk_mock0secret0mock0secret'
    mock = await startMockApi({ key: liveKey, app: 'alder-murals' })
    const { status } = await recordFound(live({ PINCAST_KEY: liveKey }), guest, { mural: 'heron-at-dawn', code: HERON }, fetch, { appId: 'alder-murals' })
    expect(status).toBe(200)
    expect(posts()[0].body.actor).toEqual({ id: TOKEN, source: 'anonymous' })
  })

  it("ignores any person the browser names in the form", async () => {
    mock = await startMockApi()
    const form = { mural: 'heron-at-dawn', code: HERON, actor: { id: 'test_someone-else', source: 'anonymous' }, person: 'test_someone-else', id: 'test_someone-else' }
    await recordFound(live(), guest, form)
    expect(posts()[0].body.actor.id).toBe(`test_${TOKEN}`)
    expect(Object.keys(posts()[0].body).sort()).toEqual(['actor', 'at', 'card'])
  })

  it('refuses a key for another app before calling the API', async () => {
    mock = await startMockApi()
    const { status, body } = await recordFound(live({ PINCAST_KEY: 'pck_other-app_mock0secret0mock0secret' }), guest, { mural: 'heron-at-dawn', code: HERON })
    expect(status).toBe(500)
    expect(body.error).toContain('other-app')
    expect(mock.calls).toHaveLength(0)
  })

  it('429: passes Retry-After on, and calls once', async () => {
    mock = await startMockApi({ limited: true })
    const r = await recordFound(live(), guest, { mural: 'heron-at-dawn', code: HERON }, fetch, quiet)
    expect(r.status).toBe(429)
    expect(r.retryAfter).toBe('7')
    expect(mock.calls).toHaveLength(1)
  })

  it('404 set_not_registered: says to run npm run setup', async () => {
    mock = await startMockApi({ sets: [] })
    const r = await recordFound(live(), guest, { mural: 'heron-at-dawn', code: HERON }, fetch, quiet)
    expect(r.status).toBe(502)
    expect(r.body.error).toContain('npm run setup')
  })

  it('never puts the key in an answer or a log line', async () => {
    const lines = []
    for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
      vi.spyOn(console, level).mockImplementation((...args) => { lines.push(args.map(String).join(' ')) })
    }
    const answers = []
    mock = await startMockApi()
    answers.push(await recordFound(live(), guest, { mural: 'heron-at-dawn', code: HERON }))
    answers.push(await recordFound(live({ PINCAST_KEY: WRONG_KEY }), guest, { mural: 'heron-at-dawn', code: HERON }))
    answers.push(await recordFound(live({ PINCAST_KEY: 'pck_other-app_mock0secret0mock0secret' }), guest, { mural: 'heron-at-dawn', code: HERON }))
    answers.push(await recordFound({ PINCAST_KEY: MOCK_KEY, PINCAST_API: 'http://127.0.0.1:9/v1' }, guest, { mural: 'heron-at-dawn', code: HERON }))
    answers.push(await readCollection(live(), guest))
    answers.push(await readCollection({ PINCAST_KEY: MOCK_KEY, PINCAST_API: 'http://127.0.0.1:9/v1' }, guest))
    expect(lines.length).toBeGreaterThan(0)
    const seen = JSON.stringify(answers) + lines.join('\n')
    for (const secret of ['mock0secret0mock0secret', 'wrong0secret0wrong0secret']) expect(seen).not.toContain(secret)
  })
})

describe('against @pincast/api/mock, built from the API file', () => {
  it('sends a collect that fits the API file, with an Idempotency-Key', async () => {
    const api = await startMock({ key: MOCK_KEY })
    try {
      const { status } = await recordFound({ PINCAST_KEY: MOCK_KEY, PINCAST_API: api.url }, guest, { mural: 'paper-boats', code: PLAQUE_CODES.get('paper-boats') })
      expect(status).toBe(200)
      const [req] = api.requests
      expect(req.operationId).toBe('postCollect')
      expect(req.path).toBe('/sets/alder-street-murals/collects')
      expect(req.body).toMatchObject({ card: 'mural:paper-boats', actor: { id: `test_${TOKEN}`, source: 'anonymous' } })
      expect(typeof req.body.at).toBe('string')
      expect(req.headers['idempotency-key']).toBeTruthy()
    } finally {
      await api.close()
    }
  })

  it('maps a refusal by its code: quota_exceeded is a 429 with Retry-After', async () => {
    const api = await startMock({ key: MOCK_KEY })
    try {
      api.answerNext({ status: 429, code: 'quota_exceeded', fix: 'Wait.', headers: { 'Retry-After': '30' } })
      const r = await recordFound({ PINCAST_KEY: MOCK_KEY, PINCAST_API: api.url }, guest, { mural: 'paper-boats', code: PLAQUE_CODES.get('paper-boats') }, fetch, quiet)
      expect(r).toMatchObject({ status: 429, retryAfter: '30' })
      expect(api.requests).toHaveLength(1)
    } finally {
      await api.close()
    }
  })
})

describe('the route over HTTP', () => {
  const serve = async (handler) => {
    const server = createServer(handler)
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise(resolve => server.close(resolve)) }
  }
  const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })

  it("records for the cookie's guest, never for an id in the form", async () => {
    mock = await startMockApi()
    const s = await serve(foundRoute(live()))
    const res = await post(s.url, { mural: 'heron-at-dawn', code: HERON, actor: { id: 'test_someone-else' } }, { cookie: `${GUEST_COOKIE}=${TOKEN}` })
    expect(res.status).toBe(200)
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(posts()[0].body.actor.id).toBe(`test_${TOKEN}`)
    await s.close()
  })

  it('gives a device with no cookie a guest, and records for it', async () => {
    mock = await startMockApi()
    const s = await serve(foundRoute(live()))
    const res = await post(s.url, { mural: 'heron-at-dawn', code: HERON })
    const token = /^pincast_guest=([a-f0-9]{32});/.exec(res.headers.get('set-cookie'))[1]
    expect(posts()[0].body.actor.id).toBe(`test_${token}`)
    await s.close()
  })

  it('shows a refused check as a 4xx with a sentence, and makes no call', async () => {
    mock = await startMockApi()
    const s = await serve(foundRoute(live()))
    const res = await post(s.url, { mural: 'heron-at-dawn', code: 'AAAAAA' })
    expect(res.status).toBe(403)
    expect((await res.json()).error).toMatch(/^That isn't the code/)
    expect(mock.calls).toHaveLength(0)
    await s.close()
  })

  it('takes only JSON, only POST, and only a small body', async () => {
    const s = await serve(foundRoute({}))
    expect((await fetch(s.url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `mural=heron-at-dawn&code=${HERON}` })).status).toBe(415)
    const get = await fetch(s.url)
    expect(get.status).toBe(405)
    expect(get.headers.get('allow')).toBe('POST')
    expect((await post(s.url, { mural: 'heron-at-dawn', code: 'X'.repeat(4000) })).status).toBe(413)
    expect((await post(s.url, '[1,2]')).status).toBe(400)
    expect((await post(s.url, '{not json')).status).toBe(400)
    await s.close()
  })
})

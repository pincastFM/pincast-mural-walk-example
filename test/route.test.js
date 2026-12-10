import { afterEach, describe, expect, it } from 'vitest'
import { createServer } from 'node:http'
import { GUEST_COOKIE } from '../server/guest.js'
import { collectionRoute, readCollection } from '../server/route.js'
import { MOCK_KEY, WRONG_KEY, heldCard, startMockApi } from './mock-api.js'

let mock
afterEach(async () => { if (mock) await mock.close(); mock = null })

const TOKEN = '0123456789abcdef0123456789abcdef'
const guest = { token: TOKEN, fresh: false }
const quiet = { log: { error: () => {} } }
const live = (extra = {}) => ({ PINCAST_KEY: MOCK_KEY, PINCAST_API: mock.url, ...extra })
const heldTitles = body => body.collection.cards.filter(c => c.held).map(c => c.title)
const noCall = () => { throw new Error('no call should be made') }

describe('with no key', () => {
  it('answers from the sample and makes no network call', async () => {
    const { status, body } = await readCollection({}, guest, noCall)
    expect(status).toBe(200)
    expect(body.source).toBe('sample')
    expect(body.collection.cards).toHaveLength(8)
    expect(heldTitles(body)).toEqual(['Heron at Dawn', 'Paper Boats', 'Bee Alphabet', 'The Mapmaker'])
  })

  it('lists the murals for the picker, with no plaque code', async () => {
    const { body } = await readCollection({}, guest, noCall)
    expect(body.murals).toHaveLength(8)
    expect(body.murals[0]).toEqual({ id: 'heron-at-dawn', title: 'Heron at Dawn', held: true })
    expect(Object.keys(body.murals[1])).toEqual(['id', 'title', 'held'])
  })

  it('treats a blank key as no key', async () => {
    const { body } = await readCollection({ PINCAST_KEY: '   ' }, guest, noCall)
    expect(body.source).toBe('sample')
  })
})

describe('with a key', () => {
  it("reads this guest's collects with the key in the header, as test_ and the token under a test key", async () => {
    mock = await startMockApi({ holdings: { [`test_${TOKEN}`]: [heldCard('mural:small-moon')] } })
    const { status, body } = await readCollection(live(), guest)
    expect(status).toBe(200)
    expect(body.source).toBe('live')
    expect(heldTitles(body)).toEqual(['Small Moon'])
    expect(body.murals.find(m => m.id === 'small-moon').held).toBe(true)
    expect(mock.calls).toEqual([{ method: 'GET', path: '/v1/sets/alder-street-murals/collects', actors: [`test_${TOKEN}`], key: MOCK_KEY, body: undefined }])
  })

  it('makes no call for a new guest, who holds nothing yet', async () => {
    mock = await startMockApi()
    const { status, body } = await readCollection(live(), { token: TOKEN, fresh: true })
    expect(status).toBe(200)
    expect(body.source).toBe('live')
    expect(heldTitles(body)).toEqual([])
    expect(mock.calls).toHaveLength(0)
  })

  it('never sends the key to the browser, on success or on a refusal', async () => {
    mock = await startMockApi({ holdings: { [`test_${TOKEN}`]: [heldCard('mural:paper-boats')] } })
    expect(JSON.stringify((await readCollection(live(), guest)).body)).not.toContain(MOCK_KEY)
    expect(JSON.stringify((await readCollection(live({ PINCAST_KEY: WRONG_KEY }), guest, fetch, quiet)).body)).not.toContain(WRONG_KEY)
  })

  it('refuses a key for another app before calling the API', async () => {
    mock = await startMockApi()
    const other = 'pck_other-app_mock0secret0mock0secret'
    const { status, body } = await readCollection(live({ PINCAST_KEY: other }), guest)
    expect(status).toBe(500)
    expect(body.error).toContain('other-app')
    expect(body.error).not.toContain('mock0secret')
    expect(mock.calls).toHaveLength(0)
  })

  it('refuses a key with the wrong shape without repeating it', async () => {
    mock = await startMockApi()
    const { status, body } = await readCollection(live({ PINCAST_KEY: 'not-a-key-at-all' }), guest)
    expect(status).toBe(500)
    expect(body.error).not.toContain('not-a-key-at-all')
    expect(mock.calls).toHaveLength(0)
  })
})

describe('when the API refuses', () => {
  it('403: says the key was refused', async () => {
    mock = await startMockApi()
    const { status, body } = await readCollection(live({ PINCAST_KEY: WRONG_KEY }), guest, fetch, quiet)
    expect(status).toBe(502)
    expect(body.error).toContain('refused')
  })

  it('404: says to send the set with npm run setup', async () => {
    mock = await startMockApi({ sets: [] })
    const { status, body } = await readCollection(live(), guest, fetch, quiet)
    expect(status).toBe(502)
    expect(body.error).toContain('npm run setup')
  })

  it('429: passes Retry-After on, and calls once', async () => {
    mock = await startMockApi({ limited: true })
    const { status, retryAfter } = await readCollection(live(), guest, fetch, quiet)
    expect(status).toBe(429)
    expect(retryAfter).toBe('7')
    expect(mock.calls).toHaveLength(1)
  })

  it('an answer for another app is an error, not a crash', async () => {
    mock = await startMockApi({ app: 'other-app' })
    const { status, body } = await readCollection(live(), guest)
    expect(status).toBe(502)
    expect(body.error).toBeTruthy()
  })

  it('an API it cannot reach is a 502', async () => {
    const { status, body } = await readCollection({ PINCAST_KEY: MOCK_KEY, PINCAST_API: 'http://127.0.0.1:9/v1' }, guest, fetch, quiet)
    expect(status).toBe(502)
    expect(body.error).toContain('reach')
  })
})

describe('the route over HTTP', () => {
  const serve = async (handler) => {
    const server = createServer(handler)
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise(resolve => server.close(resolve)) }
  }
  const cookie = token => ({ cookie: `${GUEST_COOKIE}=${token}` })

  it('answers GET with JSON that is not cached', async () => {
    const s = await serve(collectionRoute({}))
    const res = await fetch(s.url)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect((await res.json()).source).toBe('sample')
    await s.close()
  })

  it('gives a new device a guest cookie: random, httpOnly, SameSite=Lax, and Secure only over https', async () => {
    const s = await serve(collectionRoute({}))
    const first = (await fetch(s.url)).headers.get('set-cookie')
    const second = (await fetch(s.url)).headers.get('set-cookie')
    expect(first).toMatch(new RegExp(`^${GUEST_COOKIE}=[a-f0-9]{32}; Path=/; Max-Age=\\d+; HttpOnly; SameSite=Lax$`))
    expect(first.split(';')[0]).not.toBe(second.split(';')[0])
    const proxied = (await fetch(s.url, { headers: { 'x-forwarded-proto': 'https' } })).headers.get('set-cookie')
    expect(proxied).toMatch(/; HttpOnly; SameSite=Lax; Secure$/)
    expect((await fetch(s.url, { headers: cookie(TOKEN) })).headers.get('set-cookie')).toBeNull()
    await s.close()
  })

  it('takes no actor from the browser: the person is the guest in the cookie', async () => {
    mock = await startMockApi({ holdings: { [`test_${TOKEN}`]: [heldCard('mural:paper-boats')], 'test_someone-else': [heldCard('mural:small-moon')] } })
    const s = await serve(collectionRoute(live()))
    const res = await fetch(`${s.url}?actor=test_someone-else`, { headers: { ...cookie(TOKEN), 'x-pincast-actor': 'test_someone-else' } })
    expect(heldTitles(await res.json())).toEqual(['Paper Boats'])
    expect(mock.calls.map(c => c.actors)).toEqual([[`test_${TOKEN}`]])
    await s.close()
  })

  it("replaces a cookie this server didn't make, and reads nobody for it", async () => {
    mock = await startMockApi({ holdings: { 'test_someone-else': [heldCard('mural:small-moon')] } })
    const s = await serve(collectionRoute(live()))
    const res = await fetch(s.url, { headers: cookie('someone-else') })
    expect(res.headers.get('set-cookie')).toMatch(new RegExp(`^${GUEST_COOKIE}=[a-f0-9]{32};`))
    expect(heldTitles(await res.json())).toEqual([])
    expect(mock.calls).toHaveLength(0)
    await s.close()
  })

  it('refuses anything but GET and HEAD', async () => {
    const s = await serve(collectionRoute({}))
    const res = await fetch(s.url, { method: 'POST' })
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe('GET, HEAD')
    await s.close()
  })
})

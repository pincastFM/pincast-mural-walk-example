// npm run setup, run only against @pincast/api/mock in a copy of this app. It never reaches Pincast:
// every call goes through a fetch that refuses any address but the local mock.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { keyInfo } from '@pincast/api'
import { startMock } from '@pincast/api/mock'
import { readAppId, runSetup } from '../scripts/setup.js'

const here = dirname(fileURLToPath(import.meta.url))
const app = resolve(here, '..')
const MADE_APP = 'test-k3f7x2m4qa' // the test app in the API file's example answer, which the mock gives

let root
let api
let printed
const localOnly = (url, init) => {
  if (!String(url).startsWith('http://127.0.0.1:')) throw new Error(`setup tests call the local mock only, not ${url}`)
  return fetch(url, init)
}
const run = () => runSetup({ root, env: { PINCAST_API: api.url }, fetchImpl: localOnly, out: t => { printed.out += t }, err: t => { printed.err += t } })
const envFile = () => parseEnv(readFileSync(join(root, '.env'), 'utf8'))

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'mural-setup-'))
  for (const dir of ['shared', 'data', 'test/goldens']) cpSync(join(app, dir), join(root, dir), { recursive: true })
  api = await startMock()
  printed = { out: '', err: '' }
})
afterEach(async () => {
  await api.close()
  rmSync(root, { recursive: true, force: true })
})

describe('npm run setup with no key', () => {
  it('makes one test app, saves its key with mode 600 without printing it, then registers the set', async () => {
    const before = readAppId(root)
    expect(await run()).toBe(0)
    expect(api.requests.map(r => r.operationId)).toEqual(['postTestApp', 'putSet'])

    const env = envFile()
    expect(keyInfo(env.PINCAST_KEY)).toMatchObject({ app: MADE_APP, test: true })
    expect(env.PINCAST_CLAIM_URL).toMatch(/^https:\/\/pincast\.fm\/developers\/claim#code=pcc_/)
    expect(statSync(join(root, '.env')).mode & 0o777).toBe(0o600)

    expect(printed.out + printed.err).not.toContain(env.PINCAST_KEY)
    expect(printed.out).toContain(env.PINCAST_CLAIM_URL)
    expect(printed.out).toContain('2026-11-29')

    expect(readAppId(root)).toBe(MADE_APP)
    const golden = readFileSync(join(root, 'test/goldens/mural-walk.table-phone.html'), 'utf8')
    expect(golden).toContain(`data-id="${MADE_APP}:alder-street-murals:`)
    expect(golden).not.toContain(`data-id="${before}:`)

    const put = api.requests[1]
    expect(put.path).toBe('/sets/alder-street-murals')
    expect(put.headers['x-pincast-key']).toBe(env.PINCAST_KEY)
    expect(put.body).toEqual(JSON.parse(readFileSync(join(app, 'data/set.json'), 'utf8')))
  })

  it('never asks for a second test app: the next run only sends the set again', async () => {
    expect(await run()).toBe(0)
    api.reset()
    expect(await run()).toBe(0)
    expect(api.requests.map(r => r.operationId)).toEqual(['putSet'])
  })

  it('keeps the other lines of an .env copied from .env.example', async () => {
    writeFileSync(join(root, '.env'), readFileSync(join(app, '.env.example'), 'utf8'), { mode: 0o644 })
    expect(await run()).toBe(0)
    const text = readFileSync(join(root, '.env'), 'utf8')
    expect(text.match(/^PINCAST_KEY=/gm)).toHaveLength(1)
    expect(text).toContain('# Leave PINCAST_KEY empty')
    expect(statSync(join(root, '.env')).mode & 0o777).toBe(0o600)
  })

  it('says what to do when Pincast makes no test app, sends it once, and writes nothing', async () => {
    api.answerNext({ status: 429, code: 'test_apps_limit', fix: 'Wait.', headers: { 'Retry-After': '3600' } })
    expect(await run()).toBe(1)
    expect(api.requests).toHaveLength(1)
    expect(printed.err).toContain('3600 seconds')
    expect(existsSync(join(root, '.env'))).toBe(false)
  })
})

describe('npm run setup with a key', () => {
  const key = id => `pck_${id}_rk_mock0secret0mock0secret0mock`

  it('registers the set with the key in .env, and makes no test app', async () => {
    writeFileSync(join(root, '.env'), `PINCAST_KEY=${key(readAppId(root))}\n`, { mode: 0o600 })
    expect(await run()).toBe(0)
    expect(api.requests.map(r => r.operationId)).toEqual(['putSet'])
    expect(printed.out).toContain('Pincast has the set alder-street-murals')
    expect(printed.out + printed.err).not.toContain('mock0secret')
  })

  it('refuses a key for another app with a sentence, before any call', async () => {
    writeFileSync(join(root, '.env'), `PINCAST_KEY=${key('another-app')}\n`, { mode: 0o600 })
    expect(await run()).toBe(1)
    expect(api.requests).toHaveLength(0)
    expect(printed.err).toContain('for the app another-app')
    expect(printed.err).not.toContain('mock0secret')
  })

  it('says why when Pincast refuses the set', async () => {
    writeFileSync(join(root, '.env'), `PINCAST_KEY=${key(readAppId(root))}\n`, { mode: 0o600 })
    api.answerNext({ status: 403, code: 'key_invalid', fix: 'Send a key your app holds.' })
    expect(await run()).toBe(1)
    expect(printed.err).toContain('key_invalid')
  })
})

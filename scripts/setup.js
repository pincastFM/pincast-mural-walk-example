// npm run setup: one command to record real collects.
//
// With no PINCAST_KEY in .env, it asks Pincast for a test app once (no key or account needed), saves the
// key in .env readable only by your account, never prints it, sets APP.id in shared/app.js and the goldens
// to the new app's id, and prints the claim link and the date the test app ends. Each POST /test-apps makes
// a new app, so a run that finds a key never makes another.
//
// Then, with the key, it registers the set: PUT /v1/sets/alder-street-murals with data/set.json.
// A key for another app than APP.id is refused, as the routes refuse it: the starter's rule.
import { existsSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseEnv } from 'node:util'
import { randomBytes } from 'node:crypto'
import { DEFAULT_BASE_URL, Pincast, PincastError, keyInfo } from '@pincast/api'
import { SET_ID } from '../shared/app.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const APP_ID_RE = /export const APP = \{ id: '([a-z0-9-]{1,64})',/
const TEST_APP_NAME = 'Mural Walk'

/** The app id that shared/app.js names. */
export function readAppId(root) {
  const m = APP_ID_RE.exec(readFileSync(join(root, 'shared', 'app.js'), 'utf8'))
  if (!m) throw new Error('APP.id not found in shared/app.js')
  return m[1]
}

/** Puts the new app's id in shared/app.js and in the goldens, which draw it into every card's data-id. */
export function setAppId(root, from, to) {
  const appFile = join(root, 'shared', 'app.js')
  const source = readFileSync(appFile, 'utf8')
  writeFileSync(appFile, source.replace(APP_ID_RE, `export const APP = { id: '${to}',`))
  const goldens = join(root, 'test', 'goldens')
  if (!existsSync(goldens)) return
  for (const file of readdirSync(goldens).filter(f => f.endsWith('.html'))) {
    const path = join(goldens, file)
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll(`data-id="${from}:`, `data-id="${to}:`))
  }
}

/**
 * Writes the key and the claim link into .env, keeping its other lines. The new file is made with mode 600
 * and then moved over .env, so the key is never in a file anyone else can read.
 */
export function saveKey(envPath, { key, claimUrl }) {
  const lines = existsSync(envPath) ? readFileSync(envPath, 'utf8').split('\n') : ['# Made by npm run setup. This file holds your test key, so keep it private.']
  const put = (name, value) => {
    const at = lines.findIndex(l => l.startsWith(`${name}=`))
    if (at >= 0) lines[at] = `${name}=${value}`
    else lines.splice(lines.length && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length, 0, `${name}=${value}`)
  }
  put('PINCAST_KEY', key)
  put('PINCAST_CLAIM_URL', `"${claimUrl}"`)
  let text = lines.join('\n')
  if (!text.endsWith('\n')) text += '\n'
  const temp = `${envPath}.new-${randomBytes(6).toString('hex')}`
  try {
    writeFileSync(temp, text, { flag: 'wx', mode: 0o600 })
    renameSync(temp, envPath)
  } finally {
    rmSync(temp, { force: true })
  }
}

const said = e => (e instanceof PincastError ? `${e.status ?? 'no answer'}${e.code ? ` ${e.code}` : ''}` : 'failed')
const wait = e => (e instanceof PincastError && e.retryAfter != null ? `${e.retryAfter} seconds` : 'a while')

function testAppRefusal(e) {
  if (e instanceof PincastError && e.status === 429) return `Pincast has made all the test apps it makes for now. Wait ${wait(e)}, then run npm run setup again.`
  if (e instanceof PincastError && e.status == null) return "Couldn't reach the Pincast API, so no test app was made. Check your connection, then run npm run setup again."
  return `Pincast didn't make a test app (${said(e)}). See https://docs.pincast.fm for what to do.`
}

function putSetRefusal(e) {
  const code = e instanceof PincastError ? e.code : null
  if (e instanceof PincastError && e.status === 429) return `Too many calls to the Pincast API. Wait ${wait(e)}, then run npm run setup again.`
  if (e instanceof PincastError && e.status == null) return "Couldn't reach the Pincast API. Check your connection, then run npm run setup again."
  if (code?.startsWith('key_')) return `Pincast refused the key in .env (${code}). Check PINCAST_KEY.`
  if (code === 'test_limit_reached') return 'This test app is full. Claim it to raise its limits, then run npm run setup again.'
  const fix = e instanceof PincastError && e.fix ? ` ${e.fix}` : ''
  return `Pincast didn't take the set in data/set.json (${said(e)}).${fix}`
}

/**
 * The whole command. Answers its exit code. It prints nothing that holds the key, and in tests it runs
 * against a local mock: pass env.PINCAST_API and fetchImpl.
 */
export async function runSetup({
  root = ROOT,
  env = process.env,
  fetchImpl = fetch,
  out = text => process.stdout.write(text),
  err = text => process.stderr.write(text),
} = {}) {
  const envPath = join(root, '.env')
  const fileEnv = existsSync(envPath) ? parseEnv(readFileSync(envPath, 'utf8')) : {}
  const baseUrl = (env.PINCAST_API || fileEnv.PINCAST_API || DEFAULT_BASE_URL).trim()
  let key = (fileEnv.PINCAST_KEY || '').trim()
  let appId = readAppId(root)

  if (!key) {
    let made
    try {
      // retries: 0, so this call goes out once, whatever answers.
      made = await new Pincast({ key: null, baseUrl, fetch: fetchImpl, retries: 0 }).postTestApp({ name: TEST_APP_NAME })
    } catch (e) {
      err(`${testAppRefusal(e)}\n`)
      return 1
    }
    try {
      saveKey(envPath, { key: made.key, claimUrl: made.claim.url })
    } catch (e) {
      err(`Pincast made the test app ${made.app.id}, but its key couldn't be saved in .env (${e?.code ?? 'write failed'}). Nobody holds that key now, so that app ends on its own. Fix the folder, then run npm run setup again.\n`)
      return 1
    }
    key = made.key
    try {
      setAppId(root, appId, made.app.id)
    } catch (e) {
      err(`The key is saved in .env, but the app's id couldn't be written (${e?.code ?? 'write failed'}). Set APP.id in shared/app.js to ${made.app.id}, run UPDATE_GOLDENS=1 npm test, then npm run setup again.\n`)
      return 1
    }
    appId = made.app.id
    const endsOn = String(made.app.expiresAt).slice(0, 10)
    out(`Pincast made the test app ${appId}. Its key is saved in .env, which only your account can read and git ignores.\n\n`)
    out(`To keep this app past ${endsOn}, open this link while signed in to Pincast:\n\n  ${made.claim.url}\n\nClaiming the app accepts the Pincast developer terms: https://pincast.fm/developers/terms\n\n`)
  } else {
    const info = keyInfo(key)
    if (!info) {
      err("PINCAST_KEY in .env doesn't have the shape pck_<app id>_<secret>. Check it, or empty it and run npm run setup to make a test app.\n")
      return 1
    }
    if (info.app !== appId) {
      err(`The key in .env is for the app ${info.app}, and shared/app.js names ${appId}. Set APP.id in shared/app.js to ${info.app}, run UPDATE_GOLDENS=1 npm test, then npm run setup again.\n`)
      return 1
    }
  }

  const set = JSON.parse(readFileSync(join(root, 'data', 'set.json'), 'utf8'))
  try {
    const answer = await new Pincast({ key, baseUrl, fetch: fetchImpl, retries: 0 }).putSet(SET_ID, set)
    const c = answer.cards
    out(`Pincast has the set ${SET_ID} for ${appId}: ${c.created} cards new, ${c.updated} changed, ${c.unchanged} as they were.\n`)
  } catch (e) {
    err(`${putSetRefusal(e)}\n`)
    return 1
  }
  out('Next: npm run dev, then open http://localhost:5173.\n')
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await runSetup()
}

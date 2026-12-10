// npm run plaques: what to print on each mural's plaque. For each mural, its code and the link its QR code
// opens, /found/<mural>?code=<code>, on the address you give (the default is the dev server).
//
//   node scripts/plaques.js https://murals.example.org
//
// Put each link in any QR code maker, and print the code and the QR code on the plaque.
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { murals } from '../server/collection.js'
import { PLAQUE_CODES } from '../server/plaques.js'

const DEFAULT_BASE = 'http://localhost:5173'

/** Each plaque: { number, id, title, code, link }. Throws on an address that isn't http or https. */
export function plaqueLinks(base = DEFAULT_BASE) {
  let url
  try {
    url = new URL(base)
  } catch {
    throw new Error(`"${base}" isn't an address. Give one such as https://murals.example.org`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Give an http or https address.')
  const root = `${url.origin}${url.pathname.replace(/\/+$/, '')}`
  return murals.map(m => {
    const code = PLAQUE_CODES.get(m.id)
    return { number: m.number, id: m.id, title: m.title, code, link: `${root}/found/${encodeURIComponent(m.id)}?code=${encodeURIComponent(code)}` }
  })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const lines = plaqueLinks(process.argv[2] || DEFAULT_BASE).map(p => `${p.number}. ${p.title}\n   code: ${p.code}\n   link: ${p.link}\n`)
    process.stdout.write(`${lines.join('\n')}`)
  } catch (e) {
    process.stderr.write(`${e.message}\n`)
    process.exitCode = 1
  }
}

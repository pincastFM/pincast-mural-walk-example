// The plaque codes: one for each mural, kept on the server, and never in the page, the set or Pincast.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { murals, set } from '../server/collection.js'
import { PLAQUE_CODES, codeMatches } from '../server/plaques.js'
import { plaqueLinks } from '../scripts/plaques.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const filesIn = dir => readdirSync(join(root, dir)).flatMap((f) => {
  const path = join(dir, f)
  return statSync(join(root, path)).isDirectory() ? filesIn(path) : [path]
})

describe('the plaque codes', () => {
  it('give each mural in the set one code, and no code to anything else', () => {
    expect([...PLAQUE_CODES.keys()].sort()).toEqual(murals.map(m => m.id).sort())
    expect(new Set(PLAQUE_CODES.values()).size).toBe(PLAQUE_CODES.size)
    expect(set.cards).toHaveLength(8)
  })

  it('use only letters and digits that are hard to misread', () => {
    for (const code of PLAQUE_CODES.values()) expect(code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/)
  })

  it('never appear in the page, the shared files or the set sent to Pincast', () => {
    const browserSide = ['index.html', ...filesIn('src'), ...filesIn('shared'), ...filesIn('data')]
    for (const file of browserSide) {
      const text = readFileSync(join(root, file), 'utf8')
      for (const code of PLAQUE_CODES.values()) expect(text, `${file} holds a plaque code`).not.toContain(code)
    }
  })

  it('come only from server files the page never imports', () => {
    for (const file of filesIn('src')) expect(readFileSync(join(root, file), 'utf8')).not.toMatch(/server\//)
  })
})

describe('the page', () => {
  it("never asks for the person's location", () => {
    for (const file of ['index.html', ...filesIn('src'), ...filesIn('shared')]) {
      expect(readFileSync(join(root, file), 'utf8')).not.toMatch(/geolocation|getCurrentPosition|watchPosition/)
    }
  })
})

describe('npm run plaques', () => {
  it("prints each plaque's code and the link its QR code opens, on the address given", () => {
    const links = plaqueLinks('https://murals.example.org/')
    expect(links).toHaveLength(8)
    expect(links[0]).toEqual({
      number: 1,
      id: 'heron-at-dawn',
      title: 'Heron at Dawn',
      code: PLAQUE_CODES.get('heron-at-dawn'),
      link: `https://murals.example.org/found/heron-at-dawn?code=${PLAQUE_CODES.get('heron-at-dawn')}`,
    })
    for (const p of links) expect(codeMatches(p.id, new URL(p.link).searchParams.get('code'))).toBe(true)
  })

  it('keeps a path in the address, and refuses one that is not http or https', () => {
    expect(plaqueLinks('https://example.org/walk')[0].link).toMatch(/^https:\/\/example\.org\/walk\/found\/heron-at-dawn\?code=/)
    expect(() => plaqueLinks('ftp://example.org')).toThrow()
    expect(() => plaqueLinks('not an address')).toThrow()
  })
})

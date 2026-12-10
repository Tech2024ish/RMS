/*
 * Translation safety net (no browser, no backend):
 *   - every language has exactly the English keys, placeholders and markup tags;
 *   - every key the code asks for exists in English;
 *   - the translator handles plurals, placeholders and fallbacks.
 *
 *   npm run test:unit
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createTranslator, isPlural, leafKeys, lookup, placeholders } from '../../src/i18n/core.js'
import { LANGUAGES } from '../../src/i18n/languages.js'
import en from '../../src/i18n/locales/en/index.js'
import fr from '../../src/i18n/locales/fr/index.js'
import rw from '../../src/i18n/locales/rw/index.js'

const MESSAGES = { en, fr, rw }
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src')
const tags = (value) => {
  const found = new Set()
  const visit = (v) => {
    if (typeof v === 'string') for (const m of v.matchAll(/<(\w+)>/g)) found.add(m[1])
    else if (v && typeof v === 'object') Object.values(v).forEach(visit)
  }
  visit(value)
  return [...found].sort()
}

describe('locale files', () => {
  const english = new Set(leafKeys(en))

  test('every shipped language has a message file', () => {
    assert.deepEqual(Object.keys(MESSAGES).sort(), LANGUAGES.map((l) => l.code).sort())
  })

  for (const [code, messages] of Object.entries(MESSAGES)) {
    if (code === 'en') continue

    test(`${code} has every English key and no extra ones`, () => {
      const keys = new Set(leafKeys(messages))
      const missing = [...english].filter((k) => !keys.has(k))
      const extra = [...keys].filter((k) => !english.has(k))
      assert.deepEqual({ missing, extra }, { missing: [], extra: [] })
    })

    test(`${code} keeps every {placeholder} and <tag>`, () => {
      const wrong = [...english].filter((key) => {
        const a = lookup(en, key)
        const b = lookup(messages, key)
        return b !== undefined && (placeholders(a).join() !== placeholders(b).join() || tags(a).join() !== tags(b).join())
      })
      assert.deepEqual(wrong, [])
    })

    test(`${code} has no empty messages`, () => {
      const empty = leafKeys(messages).filter((key) => {
        const v = lookup(messages, key)
        return typeof v === 'string' ? !v.trim() : isPlural(v) && Object.values(v).some((x) => !String(x).trim())
      })
      assert.deepEqual(empty, [])
    })
  }

  test('plural messages always have an "other" form', () => {
    for (const [code, messages] of Object.entries(MESSAGES)) {
      const bad = leafKeys(messages).filter((k) => {
        const v = lookup(messages, k)
        return v && typeof v === 'object' && !Array.isArray(v) && !isPlural(v)
      })
      assert.deepEqual(bad, [], code)
    }
  })
})

describe('keys used in the code', () => {
  // Literal keys only: t('a.b'), translate('a.b'). Template keys (t(`status.${s}`)) are checked at runtime.
  const files = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== 'locales' && entry.name !== 'design-system') walk(full)
      } else if (/\.(jsx?|mjs)$/.test(entry.name)) files.push(full)
    }
  }
  walk(SRC)

  test('every literal key exists in English', () => {
    const missing = []
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8')
      for (const m of source.matchAll(/\b(?:t|translate)\(\s*'([a-zA-Z][\w-]*(?:\.[\w-]+)+)'/g)) {
        if (lookup(en, m[1]) === undefined) missing.push(`${path.relative(SRC, file)}: ${m[1]}`)
      }
      // k('key') shortcuts: useT('prefix') or `t(\`prefix.${key}\`)` defines the prefix for the file.
      const prefixes = new Set([...source.matchAll(/useT\(\s*'([\w.]+)'\s*\)/g), ...source.matchAll(/\bt\(`([\w.]+)\.\$\{key\}`/g)].map((m) => m[1]))
      if (prefixes.size === 1) {
        const [prefix] = prefixes
        for (const m of source.matchAll(/\bk\(\s*'([\w-]+(?:\.[\w-]+)*)'/g)) {
          if (lookup(en, `${prefix}.${m[1]}`) === undefined) missing.push(`${path.relative(SRC, file)}: ${prefix}.${m[1]}`)
        }
      } else if (prefixes.size > 1) missing.push(`${path.relative(SRC, file)}: one k() prefix per file, found ${[...prefixes].join(', ')}`)
    }
    assert.deepEqual(missing, [])
  })
})

describe('translator', () => {
  const t = createTranslator({
    messages: { a: { hello: 'Bonjour {name}', items: { one: '{count} article', other: '{count} articles' } } },
    fallback: { a: { onlyEnglish: 'Only in English' } },
    locale: 'fr-FR',
  })

  test('fills placeholders and leaves unknown ones visible', () => {
    assert.equal(t('a.hello', { name: 'Aline' }), 'Bonjour Aline')
    assert.equal(t('a.hello'), 'Bonjour {name}')
  })

  test('picks the plural form for the language', () => {
    assert.equal(t('a.items', { count: 1 }), '1 article')
    assert.equal(t('a.items', { count: 0 }), '0 article') // French treats 0 as singular
    assert.equal(t('a.items', { count: 5 }), '5 articles')
  })

  test('falls back to English, then to the key', () => {
    assert.equal(t('a.onlyEnglish'), 'Only in English')
    const seen = []
    const strict = createTranslator({ messages: {}, fallback: {}, locale: 'en', onMissing: (k) => seen.push(k) })
    assert.equal(strict('x.y'), 'x.y')
    assert.deepEqual(seen, ['x.y'])
  })

  test('every language formats plurals with its own rules', () => {
    for (const { code, locale } of LANGUAGES) {
      const tr = createTranslator({ messages: MESSAGES[code], fallback: en, locale })
      assert.match(tr('ui.dateRange.days', { count: 7 }), /7/)
    }
  })
})

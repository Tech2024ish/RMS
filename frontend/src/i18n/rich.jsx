/*
 * Translations with markup. A message marks spans with tags, and the caller says
 * what each tag renders, so word order stays the translator's choice:
 *
 *   'New to RMS? <link>Create an account</link> to open a restaurant.'
 *   rich(t('auth.signIn.business.footer'), { link: (text) => <Link to="/register">{text}</Link> })
 *
 * Tags are plain names (<link>, <b>), cannot nest, and unknown tags render as text.
 */
import { Fragment } from 'react'

const TAG = /<(\w+)>(.*?)<\/\1>/g

export function rich(message, renderers = {}) {
  if (typeof message !== 'string') return message
  const parts = []
  let last = 0
  for (const match of message.matchAll(TAG)) {
    const [whole, name, text] = match
    if (match.index > last) parts.push(message.slice(last, match.index))
    const render = renderers[name]
    parts.push(render ? <Fragment key={match.index}>{render(text)}</Fragment> : text)
    last = match.index + whole.length
  }
  if (last < message.length) parts.push(message.slice(last))
  return parts
}

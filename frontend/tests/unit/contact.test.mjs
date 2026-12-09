/*
 * Unit tests for the landing-page contact form logic (no backend needed).
 *
 *   npm run test:unit
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  CONTACT_DETAILS,
  CONTACT_LIMITS,
  ContactError,
  contactMailto,
  createContactController,
  sendContact,
  validateContact,
} from '../../src/features/marketing/contact.js'

const valid = { name: 'Aline Uwase', email: 'aline@example.com', phone: '', topic: 'suggestion', subject: '', message: 'Add a vegetarian filter.', language: 'en' }

/** A promise the test resolves or rejects by hand, to observe in-flight states. */
function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('validateContact', () => {
  test('accepts a complete message; phone and subject are optional', () => {
    assert.deepEqual(validateContact(valid), {})
    assert.deepEqual(validateContact({ ...valid, phone: '+250 788 123 456', subject: 'Filters' }), {})
  })

  test('requires a name, an email and a message', () => {
    assert.deepEqual(validateContact({ ...valid, name: '  ', email: '', message: ' \n\t ' }), { name: 'required', email: 'required', message: 'required' })
  })

  test('rejects a malformed email or phone number', () => {
    assert.deepEqual(validateContact({ ...valid, email: 'aline@example' }), { email: 'invalid' })
    assert.deepEqual(validateContact({ ...valid, phone: 'call me' }), { phone: 'invalid' })
    assert.deepEqual(validateContact({ ...valid, phone: '12' }), { phone: 'invalid' })
  })

  test('rejects fields over their length limit', () => {
    assert.deepEqual(validateContact({ ...valid, message: 'x'.repeat(CONTACT_LIMITS.message + 1) }), { message: 'tooLong' })
    assert.deepEqual(validateContact({ ...valid, message: 'x'.repeat(CONTACT_LIMITS.message) }), {})
    assert.deepEqual(validateContact({ ...valid, name: 'x'.repeat(CONTACT_LIMITS.name + 1) }), { name: 'tooLong' })
    assert.deepEqual(validateContact({ ...valid, subject: 'x'.repeat(CONTACT_LIMITS.subject + 1) }), { subject: 'tooLong' })
  })

  test('rejects an unknown topic', () => {
    assert.deepEqual(validateContact({ ...valid, topic: 'spam' }), { topic: 'invalid' })
  })
})

describe('sendContact', () => {
  test('fails as unavailable, without a request, when no endpoint is configured', async () => {
    let called = false
    const fetchImpl = async () => {
      called = true
      return { ok: true, status: 200 }
    }
    await assert.rejects(sendContact(valid, { endpoint: '', fetchImpl }), (e) => e instanceof ContactError && e.reason === 'unavailable')
    assert.equal(called, false)
  })

  test('POSTs the payload as JSON and resolves on 2xx', async () => {
    let seen
    const fetchImpl = async (url, init) => {
      seen = { url, init }
      return { ok: true, status: 201 }
    }
    await sendContact(valid, { endpoint: 'https://contact.example/submit', fetchImpl })
    assert.equal(seen.url, 'https://contact.example/submit')
    assert.equal(seen.init.method, 'POST')
    assert.equal(seen.init.headers['Content-Type'], 'application/json')
    assert.deepEqual(JSON.parse(seen.init.body), valid)
  })

  test('maps network failures, 4xx and 5xx responses to distinct reasons', async () => {
    const endpoint = 'https://contact.example/submit'
    const offline = async () => {
      throw new TypeError('Failed to fetch')
    }
    await assert.rejects(sendContact(valid, { endpoint, fetchImpl: offline }), { reason: 'network' })
    await assert.rejects(sendContact(valid, { endpoint, fetchImpl: async () => ({ ok: false, status: 400 }) }), { reason: 'rejected', status: 400 })
    await assert.rejects(sendContact(valid, { endpoint, fetchImpl: async () => ({ ok: false, status: 503 }) }), { reason: 'server', status: 503 })
  })
})

describe('createContactController', () => {
  test('does not send an invalid message and reports the field errors', async () => {
    let sends = 0
    const controller = createContactController({ send: async () => sends++ })
    assert.equal(await controller.submit({ ...valid, email: 'nope', message: '  ' }), false)
    assert.equal(sends, 0)
    assert.equal(controller.state.status, 'invalid')
    assert.deepEqual(controller.state.errors, { email: 'invalid', message: 'required' })
  })

  test('goes idle → submitting → success and sends trimmed fields', async () => {
    const pending = deferred()
    let payload
    const states = []
    const controller = createContactController({
      send: (p) => {
        payload = p
        return pending.promise
      },
      onChange: (s) => states.push(s.status),
    })
    const result = controller.submit({ ...valid, name: ' Aline Uwase ', email: ' aline@example.com', message: '  Great site!  ' })
    assert.equal(controller.state.status, 'submitting')
    pending.resolve()
    assert.equal(await result, true)
    assert.deepEqual(states, ['submitting', 'success'])
    assert.deepEqual(payload, { name: 'Aline Uwase', email: 'aline@example.com', phone: '', topic: 'suggestion', subject: '', message: 'Great site!', language: 'en' })
  })

  test('ignores repeated submits while one is in flight', async () => {
    const pending = deferred()
    let sends = 0
    const controller = createContactController({
      send: () => {
        sends++
        return pending.promise
      },
    })
    const first = controller.submit(valid)
    assert.equal(await controller.submit(valid), false)
    assert.equal(await controller.submit(valid), false)
    pending.resolve()
    assert.equal(await first, true)
    assert.equal(sends, 1)
  })

  test('reports failures as errors, never as success', async () => {
    for (const reason of ['unavailable', 'network', 'rejected', 'server']) {
      const controller = createContactController({
        send: async () => {
          throw new ContactError(reason)
        },
      })
      assert.equal(await controller.submit(valid), false)
      assert.deepEqual(controller.state, { status: 'error', errors: {}, reason })
    }
  })

  test('treats unexpected exceptions as network errors', async () => {
    const controller = createContactController({
      send: async () => {
        throw new Error('boom')
      },
    })
    await controller.submit(valid)
    assert.equal(controller.state.reason, 'network')
  })

  test('a per-submit deliver function overrides the default sender', async () => {
    let usedDefault = false
    let delivered
    const controller = createContactController({ send: async () => (usedDefault = true) })
    assert.equal(await controller.submit(valid, async (p) => (delivered = p)), true)
    assert.equal(usedDefault, false)
    assert.equal(delivered.message, valid.message)
  })

  test('can retry after an error', async () => {
    let attempt = 0
    const controller = createContactController({
      send: async () => {
        if (++attempt === 1) throw new ContactError('server', 500)
      },
    })
    assert.equal(await controller.submit(valid), false)
    assert.equal(await controller.submit(valid), true)
    assert.equal(controller.state.status, 'success')
  })

  test('editing clears a previous result and re-validates an invalid form', async () => {
    const controller = createContactController({ send: async () => {} })
    await controller.submit(valid)
    controller.edited(valid)
    assert.equal(controller.state.status, 'idle')

    await controller.submit({ ...valid, message: '' })
    controller.edited({ ...valid, message: 'Now filled in' })
    assert.deepEqual(controller.state, { status: 'invalid', errors: {}, reason: null })
  })
})

describe('contactMailto', () => {
  test('carries the topic, sender and message to the public contact address', () => {
    const href = contactMailto({ ...valid, topic: 'website_issue', phone: '+250 788 123 456', message: ' Menu page is slow & blank ' }, 'Website contact')
    assert.ok(href.startsWith(`mailto:${CONTACT_DETAILS.email}?`))
    const params = new URLSearchParams(href.split('?')[1])
    assert.equal(params.get('subject'), 'Website contact')
    assert.equal(params.get('body'), '[website_issue]\nFrom: Aline Uwase <aline@example.com> · +250 788 123 456\n\nMenu page is slow & blank')
  })

  test('uses the subject the person wrote when there is one', () => {
    const params = new URLSearchParams(contactMailto({ ...valid, subject: 'Vegetarian filter' }, 'Fallback').split('?')[1])
    assert.equal(params.get('subject'), 'Vegetarian filter')
  })
})

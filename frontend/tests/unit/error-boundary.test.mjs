/*
 * Unit tests for the app's ErrorBoundary and the date guard the Team page uses.
 * The browser path (a page throwing while it renders) is checked against the
 * production build; here we cover the boundary's own logic.
 *
 *   npm run test:unit
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { ErrorBoundary, logRenderError } from '../../src/components/ErrorBoundary.js'
import { formatDate, isValidDate } from '../../src/utils/format.js'

/** A boundary instance whose setState applies immediately, as React would after a commit. */
function boundary(props = {}) {
  const b = new ErrorBoundary({ fallback: ({ error }) => `fallback: ${error.message}`, resetKey: '/app/team', ...props })
  b.setState = (next) => Object.assign(b.state, next)
  return b
}

describe('ErrorBoundary', () => {
  test('renders its children when nothing has failed', () => {
    const html = renderToString(createElement(ErrorBoundary, { fallback: () => 'fallback', resetKey: '/' }, createElement('p', null, 'Team')))
    assert.equal(html, '<p>Team</p>')
  })

  test('a render error swaps the screen for the fallback, which gets the error and a reset', () => {
    const b = boundary()
    const error = new RangeError('Invalid time value')
    Object.assign(b.state, ErrorBoundary.getDerivedStateFromError(error))
    let received
    b.props.fallback = (args) => {
      received = args
      return 'fallback'
    }
    assert.equal(b.render(), 'fallback')
    assert.equal(received.error, error)
    received.reset()
    assert.equal(b.state.error, null)
  })

  test('errors are reported, not swallowed: onError when given, the console otherwise', (t) => {
    const error = new Error('boom')
    const info = { componentStack: '\n    at Team' }
    const reports = []
    boundary({ onError: (...args) => reports.push(args) }).componentDidCatch(error, info)
    assert.deepEqual(reports, [[error, info]])

    const logged = t.mock.method(console, 'error', () => {})
    boundary().componentDidCatch(error, info)
    assert.equal(logged.mock.callCount(), 1)
    assert.deepEqual(logged.mock.calls[0].arguments.slice(1), [error, info.componentStack])
  })

  test('logRenderError copes with a missing component stack', (t) => {
    const logged = t.mock.method(console, 'error', () => {})
    logRenderError(new Error('boom'))
    assert.equal(logged.mock.calls[0].arguments[2], '')
  })

  test('navigating to another route clears the error; staying on it does not', () => {
    const b = boundary()
    b.state.error = new Error('boom')
    b.componentDidUpdate({ resetKey: '/app/team' })
    assert.ok(b.state.error, 'same route keeps the fallback')
    b.props = { ...b.props, resetKey: '/app/menu' }
    b.componentDidUpdate({ resetKey: '/app/team' })
    assert.equal(b.state.error, null)
  })
})

describe('isValidDate', () => {
  test('accepts the dates the API sends', () => {
    assert.ok(isValidDate('2026-12-22T17:56:49.377172Z'))
    assert.ok(isValidDate('2026-12-08'))
    assert.ok(isValidDate(new Date()))
  })

  test('rejects missing and unreadable dates, which formatDate cannot show', () => {
    for (const value of [undefined, null, '', 'not a date', new Date('nope')]) {
      assert.equal(isValidDate(value), false, String(value))
    }
    assert.throws(() => formatDate(undefined), RangeError)
  })
})

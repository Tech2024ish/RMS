import assert from 'node:assert/strict'
import test from 'node:test'
import { formatMoney } from '../../src/utils/format.js'

const plain = (text) => text.replace(/[\u00a0\u202f]/g, ' ')

test('Rwandan francs show as whole "Frw" amounts, and are the default', () => {
  assert.equal(plain(formatMoney('4500.00')), '4,500 Frw')
  assert.equal(plain(formatMoney(2000, { currency: 'RWF' })), '2,000 Frw')
  assert.equal(plain(formatMoney(1200000, { compact: true })), '1.2M Frw')
})

test('other currencies keep their own format', () => {
  assert.equal(formatMoney('4.5', { currency: 'USD' }), '$4.50')
})

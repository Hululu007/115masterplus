import { expect, it } from 'vitest'
import { canonicalizeAvNumber, normalizeAvNumber } from '../avNumber'

it('canon', () => {
  expect(canonicalizeAvNumber('heyzo-hd-2556')).toBe('HEYZO-2556')
  expect(canonicalizeAvNumber('ABP-123')).toBe('ABP-123')
  expect(normalizeAvNumber('HEYZO-HD-2556')).toBe(normalizeAvNumber('HEYZO-2556'))
})

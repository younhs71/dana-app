import { describe, expect, it } from 'vitest'
import { occurrenceId } from './uuid5'

describe('UT-COM-14 uuid5', () => {
  it('서버·폰과 같은 회차 id', () => {
    expect(occurrenceId('11111111-2222-4333-8444-555555555555', '2026-12-05')).toBe(
      'cf413f0c-2155-5a77-bf89-d067c356d88e',
    )
  })
})

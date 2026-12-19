import { describe, expect, it } from 'vitest'
import { bundleLabels } from '../screens/Pause'

describe('R-657-01 M10 어떤 약 칩 글자', () => {
  const b = (id: string, name: string) => ({ id, name })
  const m = (id: string, bundle_id: string, name: string, deleted_at: string | null = null) => ({
    id,
    bundle_id,
    name,
    deleted_at,
  })

  it('같은 이름 묶음은 첫 약 이름을 붙이고, 안 겹치면 그대로', () => {
    const labels = bundleLabels(
      [b('1', '12/19 받은 약'), b('2', '12/19 받은 약'), b('3', '12/18 [진료과]')],
      [
        m('a', '1', 'A약'),
        m('b', '1', 'B약'),
        m('c', '2', 'C약'),
        m('x', '2', 'D약', '2026-12-19'),
        m('d', '3', 'E약'),
      ],
    )
    expect(labels.get('1')).toBe('12/19 받은 약 · A약 외 1')
    expect(labels.get('2')).toBe('12/19 받은 약 · C약')
    expect(labels.get('3')).toBe('12/18 [진료과]')
  })
})

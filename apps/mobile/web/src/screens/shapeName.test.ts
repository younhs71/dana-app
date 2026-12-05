import { describe, expect, it } from 'vitest'
import { pillQueryString } from '../data/drugs'
import { shapeName } from './DrugFind'

describe('모양으로 찾기(MD1b)', () => {
  it('식약처 값 → 화면 말 이름', () => {
    expect(shapeName('하양', '원형', '')).toBe('하얀 둥근 약')
    expect(shapeName('노랑', '장방형', ' AB ')).toBe('노란 길쭉한 약(AB)')
    expect(shapeName('분홍', '캡슐', '')).toBe('분홍 캡슐')
    expect(shapeName('검정', '기타', '')).toBe('검은 그 밖 약')
  })
  it('찾기 주소: 아는 것만, 색은 여럿', () => {
    expect(pillQueryString({ mark: ' A12 ', colors: ['하양', '노랑'], line: '-' })).toBe(
      'mark=A12&color=%ED%95%98%EC%96%91&color=%EB%85%B8%EB%9E%91&line=-',
    )
    expect(pillQueryString({})).toBe('')
  })
})

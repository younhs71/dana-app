import { describe, expect, it } from 'vitest'
import glyphs from '../assets/fonts/kid-glyphs.txt?raw'
import kid from '../screens/Kid.tsx?raw'
import kidSettings from '../screens/KidSettings.tsx?raw'

// 아이 화면 글자가 주아 글꼴(줄인 판)에 다 들어 있는지. 실패하면 scripts/subset_kid_font.sh
describe('아이 폰 글꼴', () => {
  it('아이 화면 글자를 모두 담는다', () => {
    const have = new Set(glyphs)
    const missing = [...new Set(kid + kidSettings)].filter((c) => c >= '가' && c <= '힣' && !have.has(c))
    expect(missing).toEqual([])
  })
})

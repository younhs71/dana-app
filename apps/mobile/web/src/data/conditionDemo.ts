import type { Band, ConditionList, CondGroup, CondItem } from './conditionList'

/** 캡처(?demo)와 시험에 쓰는 병 목록. 진짜 병 이름 대신 [병 이름 n]을 쓴다(와이어프레임 B4 v4.110과 같은 묶음 · 수) */
const GROUPS: Record<Band, [string, number][]> = {
  adult: [
    ['암 · 혈액', 12],
    ['이식 · 투석', 6],
    ['희귀 · 유전', 14],
    ['면역 · 관절 · 장', 9],
    ['뇌 · 신경 · 근육', 8],
    ['심장 · 콩팥 · 폐', 9],
    ['호르몬 · 당뇨', 6],
    ['마음 · 잠', 5],
    ['여러 병을 함께', 4],
  ],
  kid: [
    ['소아암 · 혈액', 11],
    ['희귀 · 유전', 14],
    ['뇌 · 신경 · 발달', 9],
    ['심장 · 콩팥 · 이식', 8],
    ['호르몬 · 성장', 6],
    ['알레르기 · 호흡', 5],
    ['마음 · 주의', 4],
    ['여러 병을 함께', 4],
  ],
  elder: [
    ['여러 병을 함께', 4],
    ['심장 · 혈압 · 당뇨', 9],
    ['뇌 · 기억', 5],
    ['암 · 혈액', 12],
    ['콩팥 · 투석', 5],
    ['뼈 · 관절', 6],
    ['숨 · 폐', 5],
    ['마음 · 잠', 4],
  ],
}

export function conditionDemo(): ConditionList {
  const conditions: CondItem[] = []
  const groups = (Object.keys(GROUPS) as Band[]).flatMap((band) =>
    GROUPS[band].map(([name, count], g): CondGroup => {
      const ids = Array.from({ length: count }, (_, i) => {
        // 와이어프레임처럼 첫 묶음은 [병 이름 11]부터
        const n = conditions.length + 11
        // 첫 묶음 앞의 넷 가운데 셋에 다른 이름을 단다
        const alias = i < 2 ? i + 1 : i === 3 ? 3 : 0
        conditions.push({
          id: `demo-${n}`,
          name: `[병 이름 ${n}]`,
          aliases: alias && g === 0 && band === 'adult' ? [`[찾는 말 ${alias}]`] : [],
          broad: i < 4 && g === 0 && band === 'adult' ? ['[찾는 말]'] : [],
        })
        return `demo-${n}`
      })
      return { id: `${band}-${g}`, band, name, ask: g === 0 ? 'care' : 'none', conditions: ids }
    }),
  )
  return { version: 'demo', ages: { adult: 20, elder: 65 }, groups, conditions, merged: {} }
}

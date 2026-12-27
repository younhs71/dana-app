import { josa } from './josa'

/** '아프다'와 어울리는 곳. 나머지(어지러움 · 열 · 직접 더한 말)는 '불편하세요'로 여쭤본다 */
const BODY = new Set(
  '머리 배 목 팔·다리 가슴 허리 무릎 어깨 등 눈 귀 이 발 손 다리 팔 손목 발목 속 엉덩이 옆구리 관절'.split(' '),
)

/** E4 '머리가 얼마나 아프세요?' · '어지러움이 얼마나 심하세요?' */
export function howMuch(place: string): string {
  if (place === '그 밖') return '얼마나 불편하세요?'
  if (BODY.has(place)) return `${josa(place, '가')} 얼마나 아프세요?`
  return `${josa(place, '가')} 얼마나 심하세요?`
}

/** S5e '어머니가 머리가 아프대요' · '어머니가 어지러움이 심하대요' */
export function saysPain(who: string, place: string): string {
  if (!place || place === '그 밖') return `${josa(who, '가')} 몸이 불편하대요`
  return `${josa(who, '가')} ${josa(place, '가')} ${BODY.has(place) ? '아프대요' : '심하대요'}`
}

/** E2r 다시 여쭤보기 '아까 머리가 아프셨죠.' */
export function wasHurt(place: string): string {
  if (!place || place === '그 밖') return '아까 몸이 불편하셨죠.'
  return `아까 ${josa(place, '가')} ${BODY.has(place) ? '아프셨죠' : '심하셨죠'}.`
}

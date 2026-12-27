import { josa } from './josa'

/** '아프다'와 어울리는 곳. 나머지(어지러움 · 열 · 직접 더한 말)는 '불편하세요'로 여쭤본다 */
const BODY = new Set(
  '머리 배 목 팔·다리 가슴 허리 무릎 어깨 등 눈 귀 이 발 손 다리 팔 손목 발목 속 엉덩이 옆구리 관절 근육 피부 입안'.split(
    ' ',
  ),
)

/** 아프다 · 심하다로 말이 안 되는 말: [물음, 가족에게 전할 말, 다시 여쭐 말] */
const SAY: Record<string, [string, string, string]> = {
  잠: ['잠을 얼마나 못 주무셨어요?', '잠을 못 주무신대요', '잠을 못 주무셨죠'],
  '입맛 없음': ['입맛이 얼마나 없으세요?', '입맛이 없으시대요', '입맛이 없으셨죠'],
  '맛이 다름': ['맛이 얼마나 다르세요?', '음식 맛이 다르대요', '음식 맛이 다르셨죠'],
  토함: ['얼마나 토하셨어요?', '토하셨대요', '토하셨죠'],
  '기분이 가라앉음': ['기분이 얼마나 가라앉으세요?', '기분이 가라앉는대요', '기분이 가라앉으셨죠'],
  불안함: ['얼마나 불안하세요?', '불안하시대요', '불안하셨죠'],
  숨참: ['숨이 얼마나 차세요?', '숨이 차시대요', '숨이 차셨죠'],
}

/** 아이 글에서 '○○가 아파요'가 어색한 말(이름만 적는다) */
const NOT_SORE = new Set([
  ...Object.keys(SAY),
  ...'메스꺼움,설사,변비,속쓰림,입 마름,졸림,손 떨림,손 저림,다리 저림,가려움,부기,두근거림,땀,가슴 아픔,경련'.split(
    ',',
  ),
])
export const sore = (place: string) => !NOT_SORE.has(place)

/** E4 '머리가 얼마나 아프세요?' · '어지러움이 얼마나 심하세요?' */
export function howMuch(place: string): string {
  if (place === '그 밖') return '얼마나 불편하세요?'
  if (SAY[place]) return SAY[place][0]
  if (BODY.has(place)) return `${josa(place, '가')} 얼마나 아프세요?`
  return `${josa(place, '가')} 얼마나 심하세요?`
}

/** S5e '어머니가 머리가 아프대요' · '어머니가 어지러움이 심하대요' */
export function saysPain(who: string, place: string): string {
  if (!place || place === '그 밖') return `${josa(who, '가')} 몸이 불편하대요`
  if (SAY[place]) return `${josa(who, '가')} ${SAY[place][1]}`
  return `${josa(who, '가')} ${josa(place, '가')} ${BODY.has(place) ? '아프대요' : '심하대요'}`
}

/** E2r 다시 여쭤보기 '아까 머리가 아프셨죠.' */
export function wasHurt(place: string): string {
  if (!place || place === '그 밖') return '아까 몸이 불편하셨죠.'
  if (SAY[place]) return `아까 ${SAY[place][2]}.`
  return `아까 ${josa(place, '가')} ${BODY.has(place) ? '아프셨죠' : '심하셨죠'}.`
}

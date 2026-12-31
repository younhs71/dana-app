/** 원격 스위치(서버 /v1/app/version의 switches). 받은 값을 폰에 두고 다음 실행까지 쓴다 */
const KEY = 'dana.switches'

export function noteSwitches(sw: Record<string, boolean> | undefined): void {
  if (!sw) return
  try {
    localStorage.setItem(KEY, JSON.stringify(sw))
  } catch {
    /* 자리가 없으면 다음에 다시 받아요 */
  }
}

function read(name: string): boolean | undefined {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, boolean>)[name]
  } catch {
    return undefined
  }
}

/** 여남이 말풍선에도 보낸 시각을 보일지(12/20 희성님: 당분간 켬). 받은 적이 없으면 켬 */
export const botTimeOn = (): boolean => read('bot_time') !== false

/** 어르신 화면(MVP2)을 쓸지. 두 폰 시험이 끝나기 전에는 끔이라 받은 적이 없으면 끔 */
export const elderUiOn = (): boolean => read('elder_ui') === true

/** 아픈 곳 고르기(명세 v4.110)를 쓸지. 희성님이 켜기 전에는 끔이라 받은 적이 없으면 끔 */
export const placePickOn = (): boolean => read('place_pick') === true

/** 새 병 고르기(OP7 · X7h, 명세 v4.109)를 쓸지. 화면 확인 전에는 끔 */
export const conditionPickOn = (): boolean => read('cond_pick') === true

/** 같은 병 모임이 이 폰에 열렸는지. 끔이면 모임이라는 말이 어디에도 안 보인다 */
export const communityOn = (): boolean => read('community') === true

/** 대화 목록의 '오류 접수' 방(명세 v4.122)을 쓸지. 시험 가구에서 확인하기 전에는 끔. 도움 · 문의가 꺼지면 같이 닫힌다 */
export const reportRoomOn = (): boolean => read('report_room') === true && read('support') !== false

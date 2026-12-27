/**
 * F-02 시나리오 버튼 동작 이름(데이터 사전 v4.3 '동작 이름', 서버 마이그레이션 0022).
 * 서버 scenario_def.buttons = [{ label, action, arg? }]. 앱은 글자가 아니라 action으로만 움직인다
 * → 관리자가 버튼 문구를 바꿔도 같은 곳으로 간다.
 * 옛 서버(0022 전)는 글자 배열 ["지금 적기", ...]를 준다 → 아래 OLD 표로 같은 action을 붙인다.
 */

export type ScenarioAction =
  | 'close_no_record'
  | 'open_symptom'
  | 'prn_recheck'
  | 'proxy_record'
  | 'change_time'
  | 'pick_start_date'
  | 'add_to_sheet'
  | 'open_night_close'
  | 'pause_alarm'
  | 'add_med'
  | 'stop_med'
  | 'open_sheet'
  | 'open_records'
  | 'reply'
  | 'open_phone_settings'
  | 'resend_invite'
  | 'open_visit'
  | 'register_places'
  | 'pick_places'
  | 'later'
  | 'add_places'
  | 'hide_places'

export interface ScenarioButton {
  label: string
  action: ScenarioAction
  arg?: string
}

const C: ScenarioAction = 'close_no_record'

/** 0022 전 서버의 글자 → 동작(0022의 표와 같음). 모르는 글자는 닫기 */
const OLD: Record<string, [ScenarioAction, string?]> = {
  불편해요: ['open_symptom'],
  '더 아파요': ['open_symptom'],
  나아졌어요: ['prn_recheck', 'better'],
  '시간 바꾸기': ['change_time'],
  '대신 적기': ['proxy_record'],
  '오늘 저녁부터': ['pick_start_date', 'tonight'],
  '내일 아침부터': ['pick_start_date', 'tomorrow'],
  '날짜 고르기': ['pick_start_date'],
  '넣어 둘게요': ['add_to_sheet'],
  '진료 한 장에 넣기': ['add_to_sheet'],
  '지난 기록': ['open_records'],
  '지금 적기': ['open_night_close'],
  '당분간 알림 쉬기': ['pause_alarm'],
  바뀌었어요: ['add_med'],
  '새 약 넣기': ['add_med'],
  '그만 먹어요': ['stop_med'],
  '한 장 보기': ['open_sheet'],
  고치기: ['open_phone_settings'],
  '다시 보내기': ['resend_invite'],
  '코드 보기': ['resend_invite', 'code'],
  볼게요: ['open_visit'],
}

/** SC02 '그대로예요'만 코드에 따라 뜻이 다르다(SC08은 닫기) */
function oldAction(code: string, label: string): [ScenarioAction, string?] {
  if (code === 'SC02' && label === '그대로예요') return ['prn_recheck', 'same']
  return OLD[label] ?? [C]
}

/** scenario_def.buttons(폰 DB는 JSON 글, 서버에서 온 것은 배열) → 버튼 목록. 버튼이 없으면 '알았어요'(닫기) 하나 */
export function scenarioButtons(code: string, raw: unknown): ScenarioButton[] {
  let items: unknown = raw
  if (typeof raw === 'string') {
    try {
      items = JSON.parse(raw)
    } catch {
      items = []
    }
  }
  const list = (Array.isArray(items) ? items : [])
    .map((b): ScenarioButton | null => {
      if (typeof b === 'string') {
        const [action, arg] = oldAction(code, b)
        return { label: b, action, ...(arg ? { arg } : {}) }
      }
      if (b && typeof b === 'object' && 'label' in b) {
        const o = b as { label: unknown; action?: unknown; arg?: unknown }
        const action = (typeof o.action === 'string' ? o.action : C) as ScenarioAction
        return { label: String(o.label), action, ...(o.arg ? { arg: String(o.arg) } : {}) }
      }
      return null
    })
    .filter((b): b is ScenarioButton => b !== null)
  return list.length ? list : [{ label: '알았어요', action: C }]
}

import { useApp } from '../app/context'
import { Screen, Tabs, useTestId, type Tab } from '../ui/kit'

/**
 * G5e 챙기던 가족이 없어진 보호자 폰(명세 v4.81). 대화 목록에는 누가 지웠는지 한 줄(news)도 보이고,
 * 홈 · 약 · 기록처럼 환자 기록이 있어야 하는 자리에는 카드만 보인다(희성님 12/26 22:55).
 */
export function NoPatient(props: { register: () => void; news?: boolean }) {
  const app = useApp()
  const id = useTestId('register')
  const name = app.left?.name
  return (
    <div className="no-patient">
      {props.news && name && (
        <p className="notice-box" role="status">
          {name} 님이 기록을 모두 지웠어요
        </p>
      )}
      <div className="card">
        <strong>연결된 환자가 없어요</strong>
        <p>환자를 새로 등록하거나 초대를 기다려 주세요</p>
        <button className="btn primary" data-testid={id} onClick={props.register}>
          환자 등록하기
        </button>
      </div>
    </div>
  )
}

const TABS: Partial<Record<Tab, string>> = { H1: '홈', M6: '약' }
/** 환자가 있어야 하는 화면 → [화면 ID, 제목]. 여기 없는 화면(더보기 · 프로필 · 도움 …)은 그대로 쓴다 */
const PAGES: Record<string, [string, string]> = {
  ...Object.fromEntries(
    ['records', 'week', 'trend', 'pains', 'calendar', 'night', 'timer'].map((n) => [n, ['R1', '지난 기록']]),
  ),
  ...Object.fromEntries(['visit', 'visitEdit', 'visitSheet'].map((n) => [n, ['X2', '진료']])),
  ...Object.fromEntries(['alarm', 'personAlarm'].map((n) => [n, ['X5', '알림']])),
  ...Object.fromEntries(['add', 'bundle', 'timeEdit', 'medHistory', 'prn'].map((n) => [n, ['M6', '약']])),
  ...Object.fromEntries(
    ['room', 'family', 'people', 'kidSettings', 'phrases', 'familyMove'].map((n) => [n, ['C7', '대화']]),
  ),
  life: ['X1L', '약 먹는 시간'],
  places: ['S0', '아픈 곳 목록 설정'],
}

/** 이 자리가 환자 기록이 있어야 하는 화면이면 카드 화면을, 아니면 null */
export function noPatientPage(
  route: { tab: Tab } | { name: string },
  o: { tab: (t: Tab) => void; back: () => void; register: () => void },
) {
  if ('tab' in route) {
    const title = TABS[route.tab]
    if (!title) return null
    return (
      <Screen id={route.tab} title={title} tabs>
        {/* 첫 화면이 홈(12/27) — 누가 지웠는지 안내는 홈에도 */}
        <NoPatient news={route.tab === 'H1'} register={o.register} />
        <Tabs on={route.tab} go={o.tab} />
      </Screen>
    )
  }
  const page = PAGES[route.name]
  if (!page) return null
  return (
    <Screen id={page[0]} title={page[1]} onBack={o.back}>
      <NoPatient register={o.register} />
    </Screen>
  )
}

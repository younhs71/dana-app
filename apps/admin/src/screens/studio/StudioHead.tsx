import type { ReactNode } from 'react'
import type { Grade } from '../../api/studio'
import { wordOf } from '../../data/format'
import { Link } from '../../shell/Link'

export type StudioTab = 'map' | 'builder' | 'campaign' | 'sim'

/** 대화 스튜디오 탭(와이어프레임 v4.2 S1 머리). 문구·변주 · 성과는 P1, 노출·알림 정책은 나중(AQ-09) — 글자만 흐리게 */
const TABS: { key: StudioTab | null; label: string; path?: string; tier?: string }[] = [
  { key: 'map', label: '대화 지도', path: '/studio' },
  { key: 'builder', label: '시나리오 빌더', path: '/studio/scenarios' },
  { key: null, label: '문구·변주', tier: 'P1' },
  { key: null, label: '노출·알림 정책', tier: '나중' },
  { key: 'campaign', label: '캠페인', path: '/studio/campaigns' },
  { key: 'sim', label: '시뮬레이터', path: '/studio/sim' },
  { key: null, label: '성과', tier: 'P1' },
]

export function StudioTabs({ on, go }: { on: StudioTab; go: (to: string) => void }) {
  return (
    <div className="a-tabs" role="tablist">
      {TABS.map((t) =>
        t.path ? (
          <a
            key={t.label}
            role="tab"
            aria-selected={t.key === on}
            className="a-tab"
            href={t.path}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
              e.preventDefault()
              go(t.path!)
            }}
          >
            {t.label}
          </a>
        ) : (
          <span key={t.label} className="s-tab-off" aria-disabled="true">
            {t.label} <span className="s-tier">{t.tier}</span>
          </span>
        ),
      )}
    </div>
  )
}

/** 화면 머리: (‹ 돌아가기) · 제목 · 보조 줄 · 오른쪽 버튼 */
export function StudioHead({
  back,
  title,
  sub,
  right,
  go,
}: {
  back?: { label: string; path: string }
  title: ReactNode
  sub?: string
  right?: ReactNode
  go: (to: string) => void
}) {
  return (
    <header className="a-head">
      <div className="a-head-text">
        {back && (
          <Link className="a-back" to={back.path} go={go}>
            ‹ {back.label}
          </Link>
        )}
        <h1 className="a-h1">{title}</h1>
        {sub && <span className="a-sub">{sub}</span>}
      </div>
      {right}
    </header>
  )
}

export const GRADES: { g: Grade; word: string }[] = [
  { g: 'A', word: '안전' },
  { g: 'B', word: '복약' },
  { g: 'C', word: '확인' },
  { g: 'D', word: '안내' },
  { g: 'E', word: '돌아보기' },
  { g: 'F', word: '소식' },
  { g: 'G', word: '광고' },
]

export const gradeWord = (g: Grade) => GRADES.find((x) => x.g === g)?.word ?? '등급 모름'

/** 등급 이름표: 글자 하나(A~G)만 보이지 않게 한글 이름을 같이 */
export function G({ g }: { g: Grade }) {
  return (
    <span className={`s-g s-g-${g}`}>
      {g} {gradeWord(g)}
    </span>
  )
}

const STATE_WORD: Record<string, string> = {
  open: '답 기다림',
  answered: '답함',
  closed_silent: '대신 적어서 닫힘',
  expired: '만료',
  shown: '보임',
  closed: '닫힘',
  waiting: '아직',
  taken: '먹었어요',
  not_taken: '안 먹었어요',
  postponed: '조금 뒤에',
  no_record: '기록 없음',
}

/** 말풍선 · 약 물음 상태 → 한글. '… · 대신' = 보호자가 대신 적음 */
export function stateWord(state: string): string {
  const [code, by] = state.split(' · ')
  if (!by) return wordOf(STATE_WORD, code)
  return `${code === 'taken' ? '먹였어요' : wordOf(STATE_WORD, code)}(대신)`
}

export const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

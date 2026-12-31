import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react'
import { LineIcon, type LineIconName } from './icons'
import { useBack } from './back'
import { Face } from './yeonami'
import { enterScreen } from '../data/changeLog'
import { ChatBadge } from '../screens/ChatBadge'

/**
 * I-003 자동 시험 이름표: 화면 ID(시나리오와 같은 이름, 예 OP7) 아래에서 공통 부품이
 * data-testid를 '화면ID-역할'로 단다(예 OP7-next, OGC-code, tab-C7). 문구를 고쳐도 시험이 깨지지 않게.
 */
const ScreenId = createContext('')
export function TestScope(props: { id: string; children: ReactNode }) {
  return <ScreenId.Provider value={props.id}>{props.children}</ScreenId.Provider>
}
export function useTestId(role: string): string {
  const scope = useContext(ScreenId)
  return scope ? `${scope}-${role}` : role
}

/** 인트로 진행 막대 칸 아래 단계 이름(화면명세 v4.4 · 와이어프레임 B4 v4.2) */
const STEP_NAMES = ['내정보', '가족 초대', '병과 약', '알림설정']

/** 화면 틀(B5 2.1): 위 제목줄 · 본문 · 아래 '다음' */
export function Screen(props: {
  /** 화면 ID(시나리오와 같게). 없으면 감싼 TestScope를 따른다 */
  id?: string
  title?: ReactNode
  /** 머리 줄(.top)에 더할 이름(대화방 'room' — ‹ + 얼굴 + 두 줄 제목 + 오른쪽 버튼) */
  topClass?: string
  lead?: ReactNode
  onBack?: () => void
  right?: ReactNode
  tabs?: boolean
  /** [몇 번째, 모두] 또는 [몇 번째, 모두, 그 안의 몇 번째](I-012: 2-1/4 · 2-2/4) */
  progress?: [number, number] | [number, number, number]
  /** 지금 칸을 얼마나 채우나(%) — 단계 안 진행만큼 부분 채움(B4 v4.9 OP1 33 · OP2 66 …, D-B2-06). 없으면 다 채움 */
  fill?: number
  /** 진행 막대 칸 아래 이름(없으면 인트로 4칸만 이름). 보호자 연결은 ['연결', '알림'] */
  steps?: string[]
  /** 이름 없이도 '1/5' 숫자를 보인다(약 등록 MN 진행 막대) */
  count?: boolean
  /** 화면 틀에 더할 이름(예 'intro' — 인트로 머리 바탕 · 큰 이유 글) */
  className?: string
  children: ReactNode
  footer?: ReactNode
  /** 본문 밖 맨 아래에 그대로 두는 줄(대화방 .room-foot — 답 줄 · 입력 줄) */
  bottom?: ReactNode
  /** 머리 줄(.top) 대신 쓰는 화면 맨 위 한 줄(O01 · O02 점 단계 64px — 와이어프레임처럼 본문 밖) */
  head?: ReactNode
}) {
  // 폰 뒤로 버튼 = 위의 '‹'
  useBack(
    props.onBack
      ? () => {
          props.onBack!()
          return true
        }
      : undefined,
  )
  const outer = useContext(ScreenId)
  const scope = props.id ?? outer
  return (
    <ScreenId.Provider value={scope}>
      <ScreenBody {...props} scope={scope} />
    </ScreenId.Provider>
  )
}

function ScreenBody(props: Parameters<typeof Screen>[0] & { scope: string }) {
  const back = useTestId('back')
  // 진단 기록(R-1220-04): 약 일정 · 시각을 바꾼 화면 이름
  useEffect(() => enterScreen(props.scope), [props.scope])
  const body = useRef<HTMLElement>(null)
  const foot = useRef<HTMLDivElement>(null)
  const hasFoot = Boolean(props.footer)
  // D-048: 아래 고정 버튼 줄이 있는 화면에서 새로 생긴 안내(.notice)가 버튼 뒤에 가리지 않게 — 버튼 줄 높이만큼 띄워 보이게
  useEffect(() => {
    const main = body.current
    if (!main || !hasFoot || typeof MutationObserver === 'undefined') return
    const seen = new WeakSet<Element>()
    const show = () => {
      const fresh = [...main.querySelectorAll('.notice')].filter((n) => !seen.has(n))
      fresh.forEach((n) => seen.add(n))
      const last = fresh[fresh.length - 1] as HTMLElement | undefined
      if (!last) return
      last.style.scrollMarginBottom = `${(foot.current?.offsetHeight ?? 0) + 12}px`
      last.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
    }
    main.querySelectorAll('.notice').forEach((n) => seen.add(n)) // 처음부터 있던 안내는 그대로
    const mo = new MutationObserver(show)
    mo.observe(main, { childList: true, subtree: true })
    return () => mo.disconnect()
  }, [hasFoot])
  const names = props.steps ?? (props.progress?.[1] === STEP_NAMES.length ? STEP_NAMES : undefined)
  const progressBar = props.progress && (
    <div
      className="progress"
      role="progressbar"
      aria-label={`${props.progress[1]}단계 중 ${props.progress[0]}단계${props.progress[2] ? `의 ${props.progress[2]}` : ''}`}
      aria-valuemin={1}
      aria-valuemax={props.progress[1]}
      aria-valuenow={props.progress[0]}
    >
      {/* 칸마다 .seg(6px 막대 + 아래 단계 이름). 인트로 4칸만 이름이 있다(G-C1 되돌림) */}
      {Array.from({ length: props.progress[1] }, (_, i) => (
        <div key={i} className={i + 1 === props.progress![0] ? 'seg now' : 'seg'}>
          <i>
            {i + 1 < props.progress![0] && <b />}
            {i + 1 === props.progress![0] &&
              (props.fill === undefined ? (
                <b />
              ) : props.fill > 0 ? (
                <b style={{ width: `${props.fill}%` }} /> // design-ok: 진행 %
              ) : null)}
          </i>
          {names && <span>{names[i]}</span>}
        </div>
      ))}
      {(names || props.count) && (
        <span className="progress-count">
          {props.progress[0]}/{props.progress[1]}
        </span>
      )}
    </div>
  )
  return (
    <div
      className={
        (props.tabs ? 'screen' : 'screen no-tabs') +
        (props.progress ? ' stepped' : '') +
        (props.className ? ` ${props.className}` : '')
      }
      data-testid={props.scope ? `screen-${props.scope}` : undefined}
    >
      {(props.title !== undefined || props.onBack) && (
        <header className={props.topClass ? `top ${props.topClass}` : 'top'}>
          {props.onBack && (
            <button className="back" aria-label="뒤로" data-testid={back} onClick={props.onBack}>
              ‹
            </button>
          )}
          <h1>
            {props.lead}
            {props.title}
          </h1>
          {props.progress && progressBar}
          {props.right}
        </header>
      )}
      {props.head}
      <main className="body" ref={body}>
        {props.progress && props.title && (
          // 인트로 공통 머리: 여남이 엠블럼. 여남이 옆 단계 꼬리표는 지움(디자인 가이드 v1.3 5장 정리 6, B0).
          // 단계 이름은 진행 막대 칸 아래로 옮긴다(B1). 큰 질문(27)은 아래 Question
          <div className="step-head" aria-hidden>
            <Face />
          </div>
        )}
        {props.children}
      </main>
      {props.bottom}
      {props.footer && (
        <div className="next" ref={foot}>
          {props.footer}
        </div>
      )}
    </div>
  )
}

/** 물음 하나에 화면 하나: 질문 27 · 이유 17 */
export function Question(props: { q: string; why?: string }) {
  return (
    <>
      <p className="q">{props.q}</p>
      {props.why && <p className="why">{props.why}</p>}
    </>
  )
}

/**
 * 진행 버튼(다음 · 확인 · 저장).
 * - 화면명세 v4.20 2.6 입력 오류: 꺼졌을 때 why(꺼진 이유 한 줄)를 버튼 바로 위에 늘 보이고, 꺼진 버튼을 눌러도
 *   ① 이유 글을 한 번 강조 ② focus(칸 id)로 스크롤 ③ 그 칸에 포커스. why · focus가 없으면 지금처럼 그냥 꺼짐(아이 폰 등).
 * - 2.7 누름 즉시 표시: 누른 즉시 눌린 모양(:active), onClick이 약속(Promise)이면 처리하는 동안 다시 눌리지 않고
 *   0.3초를 넘으면 '잠깐만요…' + 작은 돌기(새 색 없음).
 */
const FOCUSABLE = 'input, textarea, select, button'

/**
 * 2.6 꺼진 버튼 안내(Next와 버튼 두 개 줄이 함께 씀): 꺼진 이유 한 줄(note)과, 꺼진 버튼을 눌렀을 때
 * 이유 강조 · 칸으로 스크롤 · 포커스(blocked). why가 없으면 안내 없이 그냥 꺼짐.
 */
export function useGuide(disabled: boolean | undefined, why?: string, focus?: string, ask?: boolean) {
  const whyId = useId()
  const [flash, setFlash] = useState(0)
  const guided = Boolean(disabled && why)
  const note =
    disabled && why && (!ask || flash) ? (
      <p key={flash} id={whyId} className={flash ? 'foot-note next-why flash' : 'foot-note next-why'} role="status">
        {why}
      </p>
    ) : null
  /** 꺼져 있으면 안내하고 true(누름을 막음) */
  const blocked = () => {
    if (!disabled) return false
    if (!guided) return true
    setFlash((n) => n + 1)
    const box = focus ? document.getElementById(focus) : null
    // 칸이 묶음(칩 줄 등)이면 그 안 첫 입력 · 버튼에 포커스
    const el = box?.matches(FOCUSABLE) ? box : (box?.querySelector<HTMLElement>(FOCUSABLE) ?? box)
    if (el) {
      el.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
      el.focus?.({ preventScroll: true })
    }
    return true
  }
  const button = {
    disabled: disabled && !guided,
    'aria-disabled': (guided && !ask) || undefined,
    // 켜 보이지만 눌러도 안 넘어가는 상태(ask) — 시험에서 구분
    'data-off': (guided && ask) || undefined,
    'aria-describedby': note ? whyId : undefined,
  }
  return { note, blocked, button }
}

export function Next(props: {
  label?: string
  disabled?: boolean
  onClick: () => void | Promise<unknown>
  testid?: string
  /** 화면 범위 없이 그대로 쓰는 data-testid(시트 안 버튼 등) */
  rawTestid?: string
  /** 2.6 꺼진 이유 한 줄(예: '이름을 적어 주세요') */
  why?: string
  /** 2.6 꺼진 버튼을 누르면 보이게 하고 포커스할 칸의 id */
  focus?: string
  /** 꺼진 모양 없이 켜 두고, 눌렀을 때에야 이유 글을 보인다(희성님 12/27 — OP2 성별) */
  ask?: boolean
  /** 먹색 대신 쓰는 모양(예: 'btn google') · 글 앞 그림 */
  className?: string
  icon?: ReactNode
  /** 버튼 여러 개가 꺼진 이유 한 줄을 함께 쓸 때(부르는 쪽이 note를 한 번만 그린다) */
  guide?: ReturnType<typeof useGuide>
}) {
  const scoped = useTestId(props.testid ?? 'next')
  const id = props.rawTestid ?? scoped
  const own = useGuide(props.disabled, props.why, props.focus, props.ask)
  const guide = props.guide ? { ...props.guide, note: null } : own
  const [busy, setBusy] = useState<'no' | 'now' | 'slow'>('no')
  const live = useRef(true)
  useEffect(
    () => () => {
      live.current = false
    },
    [],
  )
  const click = () => {
    if (busy !== 'no') return
    if (guide.blocked()) return
    const r = props.onClick()
    if (!(r instanceof Promise)) return
    setBusy('now')
    const slow = setTimeout(() => live.current && setBusy((b) => (b === 'now' ? 'slow' : b)), 300)
    void r
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(slow)
        if (live.current) setBusy('no')
      })
  }
  return (
    <>
      {guide.note}
      <button
        className={`${props.className ?? 'btn primary'}${busy === 'slow' ? ' is-busy' : ''}`}
        data-testid={id}
        {...guide.button}
        aria-busy={busy !== 'no' || undefined}
        onClick={click}
      >
        {busy === 'slow' ? (
          <>
            <span className="spin" aria-hidden />
            잠깐만요…
          </>
        ) : (
          <>
            {props.icon}
            {props.label ?? '다음'}
          </>
        )}
      </button>
    </>
  )
}

/** 동그라미 안 선 아이콘(24 격자 path) */
export function Badge(props: { d: string; small?: boolean }) {
  return (
    <span className={props.small ? 'family-face badge small' : 'family-face badge'} aria-hidden>
      <svg
        width="26"
        height="26"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={props.d} />
      </svg>
    </span>
  )
}

/** 자주 쓰는 아이콘 path */
export const ICONS = {
  /** O03b 새로 가입하기 */
  plus: 'M12 5v14M5 12h14',
  /** H1 두 칸 · 맨 끝 줄(B4 v4.82) */
  trend: 'M4 17l5-6 4 3 7-8M9 11h.01M13 14h.01',
  clipboard: 'M7 4H5v17h14V4h-2M9 3h6v3H9zM12 10v6M9 13h6',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  gear: 'M18.7 10.5l2.2.1v2.8l-2.2.1-.9 2.2 1.5 1.6-2 2-1.6-1.5-2.2.9-.1 2.2h-2.8l-.1-2.2-2.2-.9-1.6 1.5-2-2 1.5-1.6-.9-2.2-2.2-.1v-2.8l2.2-.1.9-2.2-1.5-1.6 2-2 1.6 1.5 2.2-.9.1-2.2h2.8l.1 2.2 2.2.9 1.6-1.5 2 2-1.5 1.6zM12 9.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6z',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
  pill: 'M9.5 4.5a5 5 0 0 1 7 7l-5 5a5 5 0 0 1-7-7zM7 9.5l7 7',
  pen: 'M5 19l1-4L16 5l3 3L9 18zM14 7l3 3',
  drop: 'M12 4c3 4 6 7 6 10a6 6 0 0 1-12 0c0-3 3-6 6-10z',
  clock: 'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16zM12 8v4l3 2',
  calendar: 'M5 5h14v14H5zM5 9h14M9 3v4M15 3v4',
  /** 아픈 곳 동영상(S1m · 기록 줄) */
  video: 'M4 7h11v10H4zM15 11l5-3v8l-5-3',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9a1.5 1.5 0 1 1 0 .01',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20h4',
  /** O03 환자예요(B4 v4.9 사람 + 작은 점, D-B2-05) */
  person:
    'M12 3.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM5 20.5c0-4.4 3.1-7.5 7-7.5s7 3.1 7 7.5M14.5 16.1a.4.4 0 1 1 0 .8.4.4 0 0 1 0-.8z',
  /** OG1 가족을 새로 등록(사람 + 더하기, D-B4-05) */
  personAdd: 'M10 5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM3.5 19a6.5 6.5 0 0 1 13 0M19 8v6M16 11h6',
  /** OG1 6자리 코드(숫자 자판, D-B4-05) */
  keypad:
    'M6 6h12a2.5 2.5 0 0 1 2.5 2.5v7a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5v-7A2.5 2.5 0 0 1 6 6zM7.5 10h.01M11 10h.01M14.5 10h.01M17 10h.01M7.5 14h9',
  child: 'M12 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM8 21v-6l-2-3 3-2h6l3 2-2 3v6M10 21v-4h4v4',
  elder: 'M11 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM8 21l1-7-2-2 2-3h4l2 4M17 13v8M15 13h3',
  family:
    'M9 5a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM16 7a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 19c0-3.3 2.7-6 6-6s6 2.7 6 6M15 14c3 0 6 2 6 5',
  doc: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
  share:
    'M18 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM6 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM18 15a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM8 11l8-4M8 13l8 4',
  info: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 11v6M12 7.5v.5',
  /** 오류 접수(C7 줄 · C13) */
  alert: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v6M12 16.5v.5',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  /** 어르신 화면 [딸에게 전화] */
  call: 'M5.5 4h3.6l1.6 4.3-2.2 1.6a11.5 11.5 0 0 0 5.6 5.6l1.6-2.2 4.3 1.6v3.6a1.5 1.5 0 0 1-1.6 1.5A15.5 15.5 0 0 1 4 5.6 1.5 1.5 0 0 1 5.5 4z',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
}

export function Choice(props: {
  on?: boolean
  /** 먼저 권하는 방법(먹색 면) — 쓰는 화면이 범위 CSS로 모양을 정한다(B3 MN1) */
  lead?: boolean
  title: string
  /** 제목 옆 연주황 꼬리표(.tag, 예 OG1 '많이 써요') */
  tag?: string
  sub?: string
  icon?: string
  /** 선 아이콘 대신 넣는 그림(예: Google G 로고 — 색을 바꾸지 않는다) */
  pic?: string
  /** 그림 칸 바탕(카카오 말풍선만) */
  picTone?: 'kakao'
  /** 제목 글 앞 선 아이콘(XM 기록 고르기) */
  line?: LineIconName
  chev?: boolean
  /** 시험 이름표 역할(예 'self'). 화면 ID가 앞에 붙는다 */
  testid?: string
  onClick: () => void
}) {
  const id = useTestId(props.testid ?? 'choice')
  // 고르는 칸(chev 없음)은 dana-b4.css v1.3 모양: 흰 바탕 · 고르면 먹색 2px 테두리 + 오른쪽 동그라미 + 먹색 아이콘 칸
  const cls = ['choice', props.on && 'on', props.lead && 'lead', props.chev && 'with-icon'].filter(Boolean).join(' ')
  const dot = <span className="dot" aria-hidden />
  if (!props.icon && !props.pic && !props.chev)
    return (
      <button className={cls} data-testid={id} aria-pressed={props.on} onClick={props.onClick}>
        {/* dana-b4.css .choice는 가로 flex — 제목·설명을 한 칸에 묶어 위아래로(B0). 제목은 <b>(20) */}
        <span className="grow">
          <b>
            {props.line && <LineIcon name={props.line} />}
            {props.title}
          </b>
          {props.sub && <small>{props.sub}</small>}
        </span>
        {dot}
      </button>
    )
  return (
    <button className={cls} data-testid={id} aria-pressed={props.chev ? undefined : props.on} onClick={props.onClick}>
      {props.pic && (
        <span className={`icon pic${props.picTone ? ` ${props.picTone}` : ''}`} aria-hidden>
          <img src={props.pic} alt="" />
        </span>
      )}
      {props.icon &&
        (props.chev ? (
          <Badge d={props.icon} small />
        ) : (
          <span className="icon" aria-hidden>
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={props.icon} />
            </svg>
          </span>
        ))}
      <span className="grow">
        <b>
          {props.title}
          {props.tag && <span className="tag">{props.tag}</span>}
        </b>
        {props.sub && <small>{props.sub}</small>}
      </span>
      {props.chev ? (
        <span className="chev" aria-hidden>
          ›
        </span>
      ) : (
        dot
      )}
    </button>
  )
}

export function Chips<T extends string | number>(props: {
  /** off: 지금은 고를 수 없는 칩(흐리게 · 안 눌림) */
  options: { value: T; label: ReactNode; off?: boolean }[]
  value: T | T[] | null
  onChange: (v: T) => void
  /** 0.81 탭 모양(하루·추이·달력 같은 보기 바꾸기) */
  seg?: boolean
  /** I-037: 한 화면에 칩 줄이 여럿이면 이름표를 나눈다(X6-chip-motion-normal · X6-chip-size-normal) */
  name?: string
  /** 칩 줄 모양 더하기(예 'grid3' — OP7 3열) */
  className?: string
  /** 2.6 꺼진 [다음]이 포커스할 칸 id */
  id?: string
}) {
  const on = (v: T) => (Array.isArray(props.value) ? props.value.includes(v) : props.value === v)
  const chip = useTestId('chip')
  return (
    <div id={props.id} className={['chips', props.seg && 'seg', props.className].filter(Boolean).join(' ')}>
      {props.options.map((o) => (
        <button
          key={String(o.value)}
          className={on(o.value) ? 'chip on' : 'chip'}
          data-testid={props.name ? `${chip}-${props.name}-${o.value}` : `${chip}-${o.value}`}
          aria-pressed={on(o.value)}
          disabled={o.off}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Sheet(props: {
  /** 비우면 제목 줄 없이(머리를 안에서 그리는 시트) — 그때는 label로 읽는 이름을 준다 */
  title: string
  label?: string
  onClose: () => void
  children: ReactNode
  /** 2차 G7: 화면 대신 시트로 여는 것(S1)은 그 화면 이름표를 그대로 */
  className?: string
  screenId?: string
  /** 제목 줄 오른쪽 × (와이어프레임 B4 시트) */
  closeX?: boolean
  /** 제목 줄 오른쪽 작은 버튼(S1 '아픈 곳 목록 고치기') */
  action?: ReactNode
}) {
  // 아래에서 올라온 창이 열려 있으면 폰 뒤로 버튼은 창부터 닫는다
  useBack(() => {
    props.onClose()
    return true
  }, 2)
  const sheet = useTestId('sheet')
  useEffect(() => enterScreen(props.screenId), [props.screenId])
  return (
    <div className="sheet-bg" onClick={props.onClose}>
      <div
        className={props.className ? `sheet ${props.className}` : 'sheet'}
        role="dialog"
        aria-label={props.label ?? props.title}
        data-testid={props.screenId ? `screen-${props.screenId}` : sheet}
        onClick={(e) => e.stopPropagation()}
      >
        {props.title && (
          <h2>
            {props.title}
            {props.action}
            {props.closeX && (
              <button className="close" aria-label="닫기" onClick={props.onClose}>
                ×
              </button>
            )}
          </h2>
        )}
        {props.children}
      </div>
    </div>
  )
}

/** 아래 탭 5칸: 대화 · 홈 · ＋기록(가운데, 탭 화면이 아니라 빠른 기록 시트로 가는 버튼) · 약 · 더보기 */
export type Tab = 'C7' | 'H1' | 'PLUS' | 'M6' | 'X1'

/** B2 아이콘(24 격자, 선 1.75, 단색): 대화·홈·약·더보기 */
const ICON: Record<Exclude<Tab, 'PLUS'>, ReactNode> = {
  C7: <path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4 3v-3H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />,
  H1: <path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-5h-6v5H5a1 1 0 0 1-1-1z" />,
  M6: (
    <>
      <rect x="4" y="9" width="16" height="7" rx="3.5" transform="rotate(-35 12 12.5)" />
      <path d="M9.6 9.1l4.8 6.8" />
    </>
  ),
  X1: (
    <>
      <circle cx="6" cy="12" r="1.4" />
      <circle cx="12" cy="12" r="1.4" />
      <circle cx="18" cy="12" r="1.4" />
    </>
  ),
}

const TABS: [Tab, string][] = [
  ['C7', '대화'],
  ['H1', '홈'],
  ['PLUS', '기록'],
  ['M6', '약'],
  ['X1', '더보기'],
]

export function Tabs(props: { on: Tab; go: (t: Tab) => void }) {
  return (
    <nav className="tabs">
      {TABS.map(([t, label]) =>
        t === 'PLUS' ? (
          // 가운데 ＋기록: 주황 원형이 탭 바 위로 18px(.tab-plus). 누르면 환자 S1 · 보호자 GR1(B5)
          <button key={t} className="tab-plus" data-testid="tab-PLUS" onClick={() => props.go(t)}>
            <i aria-hidden>
              <svg
                viewBox="0 0 24 24"
                width="28"
                height="28"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                aria-hidden
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
            </i>
            {label}
          </button>
        ) : (
          <button
            key={t}
            className={props.on === t ? 'on' : ''}
            aria-current={props.on === t}
            data-testid={`tab-${t}`}
            onClick={() => props.go(t)}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinejoin="round"
              aria-hidden
            >
              {ICON[t]}
            </svg>
            {label}
            {t === 'C7' && <ChatBadge />}
          </button>
        ),
      )}
    </nav>
  )
}

/** 글 입력 칸(.field): 1.5px 테두리 · 오른쪽 연필(.pen)은 '고칠 수 있는 칸' 표시. className은 바깥 칸(label)에 붙는다 */
export const PEN = (
  <svg
    className="pen"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />
  </svg>
)

/**
 * 고르는 칸이 먼저인 화면: 다 고르면 적는 칸(id)에 커서를 준다(화면명세 2.6 '화면이 열릴 때').
 * 고를 것이 없으면 when이 처음부터 참이라 열리자마자 간다
 */
export function useFocusWhen(id: string, when: boolean) {
  useEffect(() => {
    if (when) document.getElementById(id)?.focus()
  }, [id, when])
}

/** 입력 칸 + 연필. cap을 주면 이름표가 칸 안 위쪽에 들어가는 .field.in-label(큰 입력 OP1 · OP1s) */
export function Field(
  props: InputHTMLAttributes<HTMLInputElement> & {
    cap?: string
    /** 칸 안 숫자 뒤 단위 글자(예: '일'). 입력 글자가 아니라 지워지지 않고 숫자만 고친다(R-1220-01) */
    unit?: string
    /** 단위 뒤 덧붙임(예: ' · 앞 약과 같음') */
    after?: string
  },
) {
  const { className, cap, unit, after, ...input } = props
  if (unit !== undefined) {
    // D-1221-01: 글자 수 클래스는 unit-w1~4. 예전 n1~n4는 전체화면 알람 .n2(position:fixed)와 이름이 겹쳐 두 자리 숫자가 화면 밖에 그려졌다
    const filled = input.value !== undefined && input.value !== ''
    return (
      <label className={['field has-unit', className].filter(Boolean).join(' ')}>
        <input
          {...input}
          className={filled ? `unit-w${Math.min(4, Math.max(1, String(input.value).length))}` : undefined}
        />
        {filled && (
          <span className="unit-after">
            {unit}
            {after}
          </span>
        )}
        {PEN}
      </label>
    )
  }
  if (cap)
    return (
      <label className={['field in-label', className].filter(Boolean).join(' ')}>
        <span className="cap">{cap}</span>
        <span className="row">
          <input {...input} />
          {PEN}
        </span>
      </label>
    )
  return (
    <label className={className ? `field ${className}` : 'field'}>
      <input {...input} />
      {PEN}
    </label>
  )
}

/** 체크 동그라미(동의 · 고르기 칸) */
export function Check(props: { on: boolean }) {
  return (
    <span className={props.on ? 'check on' : 'check'} aria-hidden>
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5 12l5 5 9-10" />
      </svg>
    </span>
  )
}

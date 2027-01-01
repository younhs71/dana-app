import type { ReactNode } from 'react'
import { useGoBack } from '../back'
import { useTestId } from '../kit'
import { Avatar, type AvatarValue } from './Avatar'
import { CmIcon, type CmIconName } from './icons'
import type { GroupKind } from '../../data/community/groups'
import { CIcon, EveryoneTile, IconTile } from '../colorIcons'

/**
 * 같은 병 모임 화면이 함께 쓰는 부품(APP-CMN-COM-7 · 와이어프레임 B4 v4.103 C7c · CM1~CM12).
 * 부품은 서버를 부르지 않고 받은 값만 그린다. 모양은 ui/community.css, 색은 토큰만. 모임 화면에는 노랑을 쓰지 않는다.
 */

/** 모임에서 보이는 사람. nickname은 모임에서만 쓰는 이름이다(진짜 이름이 아니다) */
export type CmPerson = {
  nickname: string
  role: 'patient' | 'family'
  avatar: AvatarValue
  /** 또래 모임에서만: 환자 · 가족 대신 나이를 보인다 */
  age?: number | null
}
export const roleLabel = (role: CmPerson['role']) => (role === 'patient' ? '환자' : '가족')
/** 이름 옆에 붙는 말: 환자 / 가족, 또래 모임이면 '15살' */
export const personTag = (p: Pick<CmPerson, 'role' | 'age'>) => (p.age ? `${p.age}살` : roleLabel(p.role))

/** 머리: ‹ · 제목과 작은 줄 · 오른쪽. Screen의 head 자리에 둔다 */
export function CmHead(props: { title: string; sub?: string; onBack: () => void; right?: ReactNode }) {
  const back = useTestId('back')
  useGoBack(props.onBack)
  return (
    <header className="cm-head">
      <button className="cm-tap" aria-label="뒤로" data-testid={back} onClick={props.onBack}>
        ‹
      </button>
      <div className="cm-grow">
        <h1>{props.title}</h1>
        {props.sub && <p>{props.sub}</p>}
      </div>
      {props.right}
    </header>
  )
}

export const countLine = (total: number, now: number) => `${total}명 · 지금 ${now}명`

/** 모임 안 화면의 머리(CM4 · CM6 · CM8): 이름 · 인원 · 찾기 · 저장함 · 방 서랍 */
export function RoomHead(props: {
  name: string
  /** 인원 앞에 붙는 말(또래 모임의 '14~19살') */
  lead?: string
  total: number
  now: number
  onBack: () => void
  onSearch: () => void
  onSaved: () => void
  onMenu: () => void
}) {
  const id = useTestId('room')
  const buttons: [string, CmIconName, string, () => void][] = [
    ['search', 'search', '찾기', props.onSearch],
    ['saved', 'bookmark', '저장함', props.onSaved],
    ['menu', 'menu', '방 서랍', props.onMenu],
  ]
  return (
    <CmHead
      title={props.name}
      sub={[props.lead, countLine(props.total, props.now)].filter(Boolean).join(' · ')}
      onBack={props.onBack}
      right={
        <div className="cm-head-tools">
          {buttons.map(([key, icon, label, go]) => (
            <button key={key} className="cm-tap" aria-label={label} data-testid={`${id}-${key}`} onClick={go}>
              <CmIcon name={icon} size={22} />
            </button>
          ))}
        </div>
      }
    />
  )
}

export type CmTab = 'talk' | 'posts'
const TABS: [CmTab, string][] = [
  ['talk', '대화'],
  ['posts', '경험 나눔'],
]
export function GroupTabs(props: { on: CmTab; go: (tab: CmTab) => void }) {
  const id = useTestId('tab')
  return (
    <nav className="cm-tabs" aria-label="모임 안 이동">
      {TABS.map(([tab, label]) => (
        <button
          key={tab}
          aria-current={tab === props.on ? 'page' : undefined}
          data-testid={`${id}-${tab}`}
          onClick={() => props.go(tab)}
        >
          {label}
        </button>
      ))}
    </nav>
  )
}

/** 대화방 위에 늘 있는 안전 안내 한 줄 */
export function SafeLine(props: { children: ReactNode }) {
  return (
    <p className="cm-safe">
      <CmIcon name="shield" size={15} />
      <span>{props.children}</span>
    </p>
  )
}

/** 묶음 이름. 오른쪽에 더 보기 버튼을 둘 수 있다 */
export function SectionLabel(props: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="cm-section">
      <h2>{props.children}</h2>
      {props.right}
    </div>
  )
}

/**
 * 모임 한 줄(C7c · CM1). state: join 들어가기 / joined 들어감 / full 꽉 참 / open 들어가서 볼 수 있는 모임(›) /
 * want 알림 받기 / wanted 알림을 켜 둠. unread가 있으면 안 읽은 수를 먼저 보인다.
 */
export function GroupRow(props: {
  name: string
  sub: string
  /** 왜 보여 드리는지 한 줄 */
  why?: string
  state: 'join' | 'joined' | 'full' | 'open' | 'want' | 'wanted'
  icon?: CmIconName
  /** 모임 종류 → 아이콘 칸. 환우 모임은 차례(order)에 따라 하트 · 편지 */
  group?: { kind: GroupKind; order: number }
  /** 오른쪽 위 마지막 말의 때 */
  at?: string
  unread?: number
  onClick: () => void
}) {
  const id = useTestId('group')
  return (
    <button
      className="cm-row"
      data-testid={id}
      onClick={props.onClick}
      aria-pressed={props.state === 'wanted' ? true : props.state === 'want' ? false : undefined}
    >
      {props.icon ? (
        <span className="cm-mark dashed">
          <CmIcon name={props.icon} size={26} />
        </span>
      ) : props.group?.kind === 'all' ? (
        <EveryoneTile />
      ) : (
        <IconTile
          name={!props.group || props.group.kind === 'family' ? 'family' : props.group.order % 2 ? 'heart' : 'note'}
        />
      )}
      <span className="cm-grow">
        <b>{props.name}</b>
        <small>{props.sub}</small>
        {props.why && <small className="cm-why">{props.why}</small>}
      </span>
      {props.unread || props.at ? (
        <span className="room-end">
          {props.at && <time>{props.at}</time>}
          {props.unread ? (
            <span className="unread" aria-label={`안 읽은 이야기 ${props.unread}개`}>
              {props.unread > 99 ? '99+' : props.unread}
            </span>
          ) : null}
        </span>
      ) : props.state === 'join' ? (
        <span className="cm-go">들어가기 ›</span>
      ) : props.state === 'want' ? (
        <span className="cm-go plain">알림 받기 ›</span>
      ) : props.state === 'wanted' ? (
        <span className="tag ok">알림 켬</span>
      ) : props.state === 'joined' ? (
        <span className="tag ok">들어감</span>
      ) : props.state === 'full' ? (
        <span className="cm-kind strong">꽉 참</span>
      ) : (
        <Chevron />
      )}
    </button>
  )
}

export const Chevron = () => (
  <span className="cm-chevron" aria-hidden>
    ›
  </span>
)

/** 여러 줄을 한 카드로 묶는다 */
export function RowCard(props: { children: ReactNode }) {
  return <div className="cm-rows">{props.children}</div>
}

/** 사람 한 줄(CM4m · CM9r) */
export function PersonRow(props: {
  person: CmPerson
  intro?: string
  me?: boolean
  right?: ReactNode
  onClick?: () => void
}) {
  const id = useTestId('person')
  const inner = (
    <>
      <Avatar value={props.person.avatar} size={props.intro ? 44 : 38} />
      <span className="cm-grow">
        <span className="cm-name">
          <b>{props.person.nickname}</b> · {personTag(props.person)}
          {props.me && <i className="cm-me">나</i>}
        </span>
        {props.intro && <small>{props.intro}</small>}
      </span>
      {props.right}
    </>
  )
  return props.onClick ? (
    <button className="cm-row person" data-testid={id} onClick={props.onClick}>
      {inner}
    </button>
  ) : (
    <div className="cm-row person" data-testid={id}>
      {inner}
    </div>
  )
}

/** 이름을 누르면 보이는 소개(CM3p · CM4c). 그 사람이 보여 주기로 고른 칸만 facts로 받는다 */
export function ProfileCard(props: { person: CmPerson; intro: string; facts?: [string, string][]; left?: boolean }) {
  return (
    <div className="cm-profile">
      <Avatar value={props.person.avatar} size={72} />
      <b>{props.person.nickname}</b>
      <small>{personTag(props.person)}</small>
      {props.left && <p className="left">지금은 모임에 없어요</p>}
      {props.intro && <p>{props.intro}</p>}
      {!!props.facts?.length && (
        <dl>
          {props.facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

/** 메뉴 한 줄(CM4d 방 서랍 · CM4c · CM9 시트) */
export function ActionRow(props: {
  icon?: CmIconName
  title: string
  sub?: string
  /** 화면으로 가는 줄은 오른쪽에 › */
  chevron?: boolean
  /** 끄고 켜는 줄(알림). 있으면 줄 전체가 스위치 */
  checked?: boolean
  /** 시험 이름표 끝 이름 */
  name: string
  onClick: () => void
}) {
  const id = useTestId('action')
  const toggle = props.checked !== undefined
  return (
    <button
      className="cm-action"
      data-testid={`${id}-${props.name}`}
      onClick={props.onClick}
      {...(toggle ? { role: 'switch', 'aria-checked': props.checked } : {})}
    >
      {props.icon && <CmIcon name={props.icon} size={22} />}
      <span className="cm-grow">
        <b>{props.title}</b>
        {props.sub && <small>{props.sub}</small>}
      </span>
      {toggle && <span className={props.checked ? 'switch on' : 'switch'} aria-hidden />}
      {props.chevron && <Chevron />}
    </button>
  )
}

/** 들어가는 조건 한 줄(CM2 · CM2b · CM2x). 안 된 줄에만 할 일 버튼을 둔다 */
export function CheckRow(props: {
  ok: boolean
  title: string
  sub?: string
  action?: { label: string; onClick: () => void }
}) {
  const id = useTestId('check-action')
  return (
    <li className="cm-check">
      <span className={props.ok ? 'cm-dot ok' : 'cm-dot'} role="img" aria-label={props.ok ? '됐어요' : '아직이에요'}>
        <CmIcon name={props.ok ? 'check' : 'lock'} size={16} />
      </span>
      <span className="cm-grow">
        <b>{props.title}</b>
        {props.sub && <small>{props.sub}</small>}
      </span>
      {!props.ok && props.action && (
        <button className="cm-pill" data-testid={id} onClick={props.action.onClick}>
          {props.action.label}
        </button>
      )}
    </li>
  )
}

/** 작은 안내 한 줄(아이콘 + 글, 상자 없음) */
export function Note(props: { icon?: CmIconName; children: ReactNode }) {
  return (
    <p className="cm-note">
      <CmIcon name={props.icon ?? 'info'} size={16} />
      <span>{props.children}</span>
    </p>
  )
}

/** 연한 살구 안내 상자. alert는 보낼 수 없는 말(CM4x)처럼 바로 읽어 줄 때 */
export function NoticeCard(props: { icon?: CmIconName; alert?: boolean; children: ReactNode }) {
  return (
    <div className="cm-notice" role={props.alert ? 'alert' : undefined}>
      {props.icon && <CmIcon name={props.icon} size={18} />}
      <div className="cm-grow">{props.children}</div>
    </div>
  )
}

/** 찾는 말 칸(CM1 · CM4s · CM6 · CMD1) */
export function SearchBox(props: {
  label: string
  value: string
  onChange: (v: string) => void
  id?: string
  autoFocus?: boolean
  max?: number
  /** 적은 것이 있으면 오른쪽에 × */
  clear?: boolean
}) {
  const id = useTestId('search')
  const clear = useTestId('clear')
  return (
    <label className="cm-search">
      <CIcon name="search" className="cic-26" />
      <input
        id={props.id}
        type="search"
        autoFocus={props.autoFocus}
        maxLength={props.max}
        enterKeyHint="search"
        aria-label={props.label}
        placeholder={props.label}
        value={props.value}
        data-testid={id}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {props.clear && props.value && (
        <button className="cm-tap" aria-label="지우기" data-testid={clear} onClick={() => props.onChange('')}>
          ×
        </button>
      )}
    </label>
  )
}

/** 경험 나눔 글 카드(CM6) */
export function PostCard(props: {
  /** 주제 · 환자인지 가족인지 · 켠 사람만 치료 상황 */
  tags: string
  title: string
  preview?: string
  /** 평가와 댓글 수 */
  meta: string
  /** 운영팀이 고름 / 환자끼리만 */
  mark?: 'picked' | 'patients'
  onClick: () => void
}) {
  const id = useTestId('post')
  return (
    <button className="cm-post" data-testid={id} onClick={props.onClick}>
      <span className="cm-tags">
        <span className="cm-grow">{props.tags}</span>
        {props.mark === 'picked' && <span className="cm-kind strong">운영팀이 고름</span>}
        {props.mark === 'patients' && (
          <span className="cm-kind">
            <CmIcon name="lock" size={12} />
            환자끼리
          </span>
        )}
      </span>
      <b className="cm-title">{props.title}</b>
      {props.preview && <span className="cm-preview">{props.preview}</span>}
      <span className="cm-line">{props.meta}</span>
    </button>
  )
}

/** 운영팀 공지 한 줄(CM4 위 · CM6 맨 위). 누르면 CME3 틀 */
export function NoticeBar(props: { title: string; name: string; boxed?: boolean; onClick: () => void }) {
  return (
    <button className={props.boxed ? 'cm-bar boxed' : 'cm-bar'} data-testid={props.name} onClick={props.onClick}>
      <span className="cm-kind strong">공지</span>
      <span className="cm-grow">다나 운영팀 · {props.title}</span>
      <Chevron />
    </button>
  )
}

type FootButton = { label: string; onClick: () => void; off?: boolean }
/** 맨 아래 버튼 줄: 하나이거나 둘(왼쪽 흰 버튼 · 오른쪽 먹색 버튼). 시트 안에서도 쓴다 */
export function FootButtons(props: { main: FootButton; side?: FootButton; plain?: boolean }) {
  const next = useTestId('next')
  const side = useTestId('side')
  return (
    <div className={props.plain ? 'btn-row' : 'btn-row cm-foot'}>
      {props.side && (
        <button className="btn" data-testid={side} disabled={props.side.off} onClick={props.side.onClick}>
          {props.side.label}
        </button>
      )}
      <button className="btn primary" data-testid={next} disabled={props.main.off} onClick={props.main.onClick}>
        {props.main.label}
      </button>
    </div>
  )
}

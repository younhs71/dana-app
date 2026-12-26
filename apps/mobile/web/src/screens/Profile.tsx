import { useState } from 'react'
import { guardianLabel, nameOf, useApp, useRows } from '../app/context'
import { roomName } from '../app/rooms'
import { agoLabel, lastSynced, markSynced } from '../app/lastSync'
import { localDay, monthDay, hhmm } from '../app/time'
import type { Row } from '../bridge/core'
import { faceLabel, myFace, PersonFace } from '../ui/faces'
import { usePhoto } from '../data/photos'
import { ICONS } from '../ui/kit'
import { Screen, useTestId } from '../ui/kit'
import { DeviceAlbum } from './SymptomMedia'
import { accountLine, AccountSheet, useAccountStatus } from './Account'

/**
 * 프로필 · 연결 관리 · 폰 바꾸기 · 동기화(와이어프레임 B4 v4.19 X7p · X7L · X7d, 명세 v4.24, 개정안 다나_프로필_연결관리_개정안_v4.0).
 * 데이터 · 서버 변경 없음: 사람 줄 · 챙김 관계(care_link)를 읽기만 하고, 고치기는 원래 화면(X7 · X7a · X7c · X7t · X7L)으로.
 */

export type Role = '환자' | '보호자' | '아이'

export type ProfileFacts = {
  /** 이 프로필의 사람(환자 폰 = 나, 보호자 폰 = 나(보호자), 아이 폰 F5 = 그 아이) */
  id: string
  name: string
  role: Role
  room: string
  /** 캐릭터(X7c, 남을 챙길 때만 · C-1). 없으면 이름 첫 글자 */
  face: string | null
  /** 연결 줄 작은 글 */
  connection: string
  /** 더보기 프로필 줄 '이름 · 역할 · 가족 N명' */
  summary: string
  /** 연결된 사람 수(더보기 '가족 · 연결 관리' 오른쪽 값) */
  count: number
}

const live = (l: Row) => !l.deleted_at

/** 환자 쪽에서 본 이 사람을 같이 보는 보호자 줄(본인 줄 빼고) */
const watchersOf = (links: Row[], person: string) =>
  links.filter((l) => l.person_id === person && l.guardian_id !== person && live(l))

/** 이 폰(또는 F5의 아이)의 프로필 사실들 — 화면은 이것만 그린다 */
export function profileFacts(o: {
  me: string
  persons: Row[]
  everybody: Row[]
  links: Row[]
  guardianPhone: boolean
  /** F5: 보호자 폰에서 보는 아이 */
  kid?: string
}): ProfileFacts {
  const who = o.kid ?? o.me
  const name = nameOf(o.everybody, who) || nameOf(o.persons, who)
  if (!o.kid && o.guardianPhone) {
    // 보호자 폰: 내가 챙기는 사람(MVP 한 명). 방 이름은 그 사람 방(rooms.ts)
    const cared = o.links.filter((l) => l.guardian_id === o.me && l.person_id !== o.me && live(l))
    const first = cared[0] ? String(cared[0].person_id) : null
    const firstName = first ? nameOf(o.persons, first) || nameOf(o.everybody, first) : ''
    const faces = cared.length ? myFace(o.links, o.me) : null
    return {
      id: who,
      name,
      role: '보호자',
      room: first ? roomName({ person: first, me: o.me, persons: o.persons, links: o.links }) : '',
      face: faces,
      count: cared.length,
      connection: cared.length ? `챙기는 사람 ${cared.length}명 · ${firstName}` : '아직 없어요 · 가족 초대',
      summary: [name, '보호자', `챙기는 사람 ${cared.length}명`].filter(Boolean).join(' · '),
    }
  }
  const w = watchersOf(o.links, who)
  const kid = Boolean(o.kid)
  const first = w[0]
  return {
    id: who,
    name,
    role: kid ? '아이' : '환자',
    room: roomName({ person: who, me: kid ? o.me : who, persons: kid ? o.persons : o.everybody, links: o.links }),
    face: null,
    count: w.length,
    connection: w.length
      ? `같이 보는 가족 ${w.length}명 · ${guardianLabel(first, o.everybody)}`
      : '같이 보는 가족 없음 · 가족 초대',
    summary: [name, kid ? '아이' : '환자', w.length ? `가족 ${w.length}명` : '가족 없음'].filter(Boolean).join(' · '),
  }
}

export function useProfileFacts(kid?: string): ProfileFacts | null {
  const app = useApp()
  const links = useRows('care_link', {})
  if (!app.me) return null
  return profileFacts({
    me: app.me,
    persons: app.persons,
    everybody: app.everybody,
    links,
    guardianPhone: app.guardianPhone,
    kid,
  })
}

/** 프로필 사진(B4 v4.69) → 캐릭터 → 이름 첫 글자 동그라미 */
export function ProfileFace(props: { id: string; face: string | null; name: string; size: 'md' | 'lg' }) {
  return <PersonFace person={props.id} face={props.face} name={props.name} size={props.size} />
}

/** X7p 머리 카드(F5 아이 폰 설정에도 읽기 전용으로) */
export function ProfileHead(props: { facts: ProfileFacts; onFace?: () => void }) {
  const id = useTestId('head')
  const f = props.facts
  const face = <ProfileFace id={f.id} face={f.face} name={f.name} size="lg" />
  return (
    <div className="card pf-head" data-testid={id}>
      {props.onFace ? (
        // B4 v4.69: 얼굴(작은 사진기 표시)을 누르면 X7c · X7cs
        <button className="pf-face-btn" aria-label="내 사진 바꾸기" data-testid={`${id}-face`} onClick={props.onFace}>
          {face}
          <span className="pf-cam" aria-hidden>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round">
              <path d={ICONS.camera} />
            </svg>
          </span>
        </button>
      ) : (
        face
      )}
      <div className="grow">
        <div className="pf-name">{f.name}</div>
        <div className="pf-tags">
          <span className="pf-tag" data-testid={`${id}-role`}>
            {f.role}
          </span>
          {f.room && (
            <span className="pf-tag" data-testid={`${id}-room`}>
              {f.room}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

type PfRow = { title: string; sub: string; go: () => void; testid: string; danger?: boolean }

function Rows(props: { rows: PfRow[] }) {
  const scope = useTestId('')
  return (
    <div className="card pf-rows">
      {props.rows.map((r) => (
        <button
          key={r.testid}
          className={r.danger ? 'list-row danger' : 'list-row'}
          data-testid={`${scope}${r.testid}`}
          onClick={r.go}
        >
          <span className="grow">
            <strong>{r.title}</strong>
            <small>{r.sub}</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
      ))}
    </div>
  )
}

/** 더보기(GM7) 머리 줄 오른쪽 끝 '프로필' 알약 → X7p (와이어프레임 B4 v4.26 X1-B · 희성님 12/20) */
export function ProfileMoreButton(props: { onClick: () => void }) {
  const f = useProfileFacts()
  const id = useTestId('profile')
  if (!f) return null
  return (
    <button className="pf-pill" data-testid={id} aria-label="프로필" onClick={props.onClick}>
      프로필
    </button>
  )
}

export type InfoFocus = 'cond' | 'consent' | 'export' | 'erase'

/** 진단 받은 병 첫 줄 '[병 이름] · 2019년' */
function condLine(p: Row | undefined): string {
  try {
    const list = JSON.parse(String(p?.conditions ?? '[]')) as { name?: string; year?: number | null }[]
    const c = list.find((x) => x?.name)
    if (!c) return '아직 없어요'
    return c.year ? `${c.name} · ${c.year}년` : String(c.name)
  } catch {
    return '아직 없어요'
  }
}

const SEX: Record<string, string> = { male: '남자', female: '여자', m: '남자', f: '여자' }

/** X7p 프로필(명세 v4.24): 머리 카드 / 내 정보 / 연결 / 기록과 동의 */
export function Profile(props: {
  onBack: () => void
  /** X7 기본 정보(이 사람). focus면 그 항목만 있는 화면(X7h · X7s · X7x) */
  info: (who: string, focus?: InfoFocus) => void
  face: () => void
  phones: () => void
  connections: () => void
  thisPhone: () => void
  /** X7g 계정(가입한 폰) */
  account?: () => void
  /** X7e 앱/프로필 초기화 */
  reset: () => void
  /** AC2 '예전 기록으로 가기' 뒤: 이 폰의 사람이 바뀌어 첫 화면으로 */
  onSwitched?: () => void
}) {
  const app = useApp()
  const links = useRows('care_link', {})
  const [asking, setAsking] = useState(false)
  const [joined, setJoined] = useState(0)
  const acc = useAccountStatus(joined)
  const f = useProfileFacts()
  const photo = usePhoto(app.me)
  if (!f || !app.me) return <Screen id="X7p" title="프로필" onBack={props.onBack} children={null} />
  const me = app.everybody.find((p) => p.id === app.me) ?? app.persons.find((p) => p.id === app.me)
  const decade = me?.birth_year ? `${Math.floor(Number(me.birth_year) / 10) * 10}년대` : ''
  const tel = String(me?.phone ?? '').replace(/\D/g, '')
  const basic = [f.name, decade, SEX[String(me?.sex ?? '')] ?? '', tel ? `전화 ••••${tel.slice(-4)}` : '']
    .filter(Boolean)
    .join(' · ')
  // C-1(희성님 12/13): 내 캐릭터는 내가 누군가를 챙길 때만
  const caring = links.some((l) => l.guardian_id === app.me && l.person_id !== app.me && live(l))
  const cared = links.filter((l) => l.guardian_id === app.me && l.person_id !== app.me && live(l))
  const viewOnly = cared.length > 0 && cared.every((l) => l.permission === 'view')
  const last = lastSynced()
  const info: PfRow[] = [
    { title: '기본 정보', sub: basic || '부르는 이름 · 태어난 해', go: () => props.info(f.id), testid: 'basic' },
    // 병은 환자 본인 것(보호자 폰은 챙기는 사람 정보에서 — X7L)
    ...(!app.guardianPhone
      ? [
          {
            title: '병 이름 · 처음 진단받은 해',
            sub: condLine(me),
            go: () => props.info(f.id, 'cond'),
            testid: 'cond',
          },
        ]
      : []),
    // B4 v4.69: 사진은 누구나(환자도), 캐릭터는 C-1대로 남을 챙길 때만(X7c · 환자는 X7cs)
    {
      title: '내 사진 · 캐릭터',
      sub: `가족 폰에도 보여요 · ${photo ? '내 사진' : caring ? faceLabel(myFace(links, app.me)) : '아직 없어요'}`,
      go: props.face,
      testid: 'face',
    },
    { title: '급할 때 걸 번호', sub: '가족 3명까지 · 병원', go: props.phones, testid: 'phones' },
  ]
  // B4 v4.69(희성님 12/26 14:27): 연결 관리는 더보기 '가족' 묶음으로 옮김(여기서는 뺌). 남은 묶음 이름은 '계정'(희성님 12/26 15:49)
  const conn: PfRow[] = [
    // IDN-3: 계정 줄은 Google을 쓸 수 있는 폰에서만. 대신 적기 꺼진(보기만) 가족은 없음. 가입 전이면 AC1 시트
    ...(acc.can && !viewOnly
      ? [
          {
            title: '계정',
            sub: accountLine(acc.known, acc.failed),
            go: () => (acc.known?.linked ? props.account?.() : acc.known && setAsking(true)),
            testid: 'account',
          },
        ]
      : []),
    {
      title: '폰 바꾸기 · 동기화',
      sub: `새 폰으로 옮기기 · 마지막 동기화 ${syncedLabel(last)}`,
      go: props.thisPhone,
      testid: 'phone',
    },
  ]
  const rec: PfRow[] = [
    { title: '동의 다시 보기', sub: '개인정보 · 건강 정보', go: () => props.info(f.id, 'consent'), testid: 'consent' },
    { title: '내 기록 내보내기', sub: 'CSV · JSON', go: () => props.info(f.id, 'export'), testid: 'export' },
    {
      title: '앱/프로필 초기화',
      sub: '모든 데이터를 지우고 새로 가입해요',
      go: props.reset,
      testid: 'erase',
      danger: true,
    },
  ]
  return (
    <Screen id="X7p" title="프로필" onBack={props.onBack}>
      <ProfileHead facts={f} onFace={props.face} />
      <p className="section">내 정보</p>
      <Rows rows={info} />
      <p className="section">계정</p>
      <Rows rows={conn} />
      <p className="section">기록과 동의</p>
      <Rows rows={rec} />
      {asking && (
        <AccountSheet
          why="keep"
          onClose={() => setAsking(false)}
          onJoined={() => {
            setAsking(false)
            setJoined((n) => n + 1)
          }}
          onSwitched={() => props.onSwitched?.()}
        />
      )}
    </Screen>
  )
}

/** X7d 폰 바꾸기 · 동기화: 새 폰으로 옮기기 · 서버 동기화하기 · 사진 · 영상 삭제 순(희성님 12/26) */
export function ThisPhone(props: { onBack: () => void; move: () => void }) {
  const app = useApp()
  const [last, setLast] = useState(lastSynced)
  const [msg, setMsg] = useState('')
  async function syncNow() {
    setMsg('')
    const ok = await app.store.sync().catch(() => false)
    app.bump()
    if (ok) {
      markSynced()
      setLast(lastSynced())
      setMsg('동기화했어요')
    } else setMsg('지금은 서버에 닿지 않아요. 잠시 뒤 다시 눌러 주세요')
  }
  return (
    <Screen id="X7d" title="폰 바꾸기 · 동기화" onBack={props.onBack}>
      <Rows
        rows={[
          {
            title: '새 폰으로 옮기기',
            sub: '폰을 바꿀 때 QR이나 번호로 옮겨요\n약 · 기록 · 가족 연결은 그대로예요\n사진 · 영상은 옮겨지지 않아요',
            go: props.move,
            testid: 'move',
          },
        ]}
      />
      <button className="btn pf-sync" data-testid="X7d-sync" onClick={() => void syncNow()}>
        <strong>서버 동기화하기</strong>
        <small data-testid="X7d-last">
          내 폰과 서버의 정보를 동기화해요
          <br />
          평소엔 저절로 돼요. 안 맞아 보이면 눌러요
          <br />
          마지막 동기화 {syncedLabel(last)}
        </small>
      </button>
      {msg && (
        <p className="notice" role="status">
          {msg}
        </p>
      )}
      <DeviceAlbum />
    </Screen>
  )
}

function syncedLabel(last: string | null): string {
  return agoLabel(last) ?? (last ? `${monthDay(localDay(last))} ${hhmm(last)}` : '아직 없어요')
}

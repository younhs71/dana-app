import { useEffect, useState } from 'react'
import { guardianLabel, nameOf, useApp, useRows } from '../app/context'
import { roomName } from '../app/rooms'
import { agoLabel, lastSynced, markSynced } from '../app/lastSync'
import { localDay, monthDay, hhmm } from '../app/time'
import type { Row } from '../bridge/core'
import type { PhoneInfo } from '../data/people'
import { faceLabel, myFace, PersonFace } from '../ui/faces'
import { usePhoto } from '../data/photos'
import { ICONS } from '../ui/kit'
import { Screen, useTestId } from '../ui/kit'
import { DeviceAlbum } from './SymptomMedia'
import { accountLine, AccountSheet, useAccountStatus } from './Account'

/**
 * 프로필 · 연결 관리 · 이 폰(와이어프레임 B4 v4.19 X7p · X7L · X7d, 명세 v4.24, 개정안 다나_프로필_연결관리_개정안_v4.0).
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

/** 더보기(X1 · GM7) 머리 줄 오른쪽 끝 '내 정보' 알약 → X7p (와이어프레임 B4 v4.26 X1-B · 희성님 12/20) */
export function ProfileMoreButton(props: { onClick: () => void }) {
  const f = useProfileFacts()
  const id = useTestId('profile')
  if (!f) return null
  return (
    <button className="pf-pill" data-testid={id} aria-label="내 정보 · 프로필" onClick={props.onClick}>
      내 정보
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
  /** X7 기본 정보(이 사람). focus면 그 항목만 있는 화면(X7h · X7s · X7x · X7e) */
  info: (who: string, focus?: InfoFocus) => void
  face: () => void
  phones: () => void
  connections: () => void
  thisPhone: () => void
  /** X7g 계정(가입한 폰) */
  account?: () => void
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
      title: '이 폰',
      sub: `마지막 맞춤 ${agoLabel(last) ?? (last ? `${monthDay(localDay(last))} ${hhmm(last)}` : '아직 없어요')} · 새 폰으로 옮기기`,
      go: props.thisPhone,
      testid: 'phone',
    },
  ]
  const rec: PfRow[] = [
    { title: '동의 다시 보기', sub: '개인정보 · 건강 정보', go: () => props.info(f.id, 'consent'), testid: 'consent' },
    { title: '내 기록 내보내기', sub: 'CSV · JSON', go: () => props.info(f.id, 'export'), testid: 'export' },
    {
      title: '모든 기록 지우기',
      sub: '확인을 두 번 받아요',
      go: () => props.info(f.id, 'erase'),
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

/** X7d 이 폰(명세 v4.24): 이 폰 · 연결된 폰 · 지금 맞추기 · 새 폰으로 옮기기 */
export function ThisPhone(props: {
  onBack: () => void
  appInfo: () => void
  connections: () => void
  move: () => void
}) {
  const app = useApp()
  const links = useRows('care_link', {})
  const [last, setLast] = useState(lastSynced)
  const [msg, setMsg] = useState('')
  const [kidPhone, setKidPhone] = useState<PhoneInfo | null>(null)
  // 연결된 폰: 환자 폰이면 보호자 폰들, 보호자 폰이면 챙기는 환자 · 아이 폰
  const phones: { id: string; label: string; state: string }[] = app.guardianPhone
    ? links
        .filter((l) => l.guardian_id === app.me && l.person_id !== app.me && live(l))
        .map((l) => {
          const p = app.persons.find((x) => x.id === l.person_id)
          const n = nameOf(app.persons, String(l.person_id)) || nameOf(app.everybody, String(l.person_id))
          if (p?.phone_kind === 'none') return { id: String(l.person_id), label: n, state: '폰 없이 대신 적어요' }
          if (p?.phone_kind === 'child')
            return {
              id: String(l.person_id),
              label: `${n} 폰`,
              state: kidPhone && !kidPhone.linked ? '아직 연결되지 않았어요' : '연결됨',
            }
          return { id: String(l.person_id), label: `${n} 폰`, state: '연결됨' }
        })
    : app.me
      ? watchersOf(links, app.me).map((l) => ({
          id: String(l.guardian_id),
          label: `${String(l.guardian_name ?? '') || guardianLabel(l, app.everybody)} 폰`,
          state: '연결됨',
        }))
      : []
  const kid = app.guardianPhone ? app.persons.find((p) => p.phone_kind === 'child') : undefined
  useEffect(() => {
    if (!kid) return
    let on = true
    app.people
      .phoneInfo(String(kid.id))
      .then((p) => on && setKidPhone(p))
      .catch(() => undefined)
    return () => {
      on = false
    }
  }, [app.people, kid])
  const shown = agoLabel(last) ?? (last ? `${monthDay(localDay(last))} ${hhmm(last)}` : '아직 없어요')
  async function syncNow() {
    setMsg('')
    const ok = await app.store.sync().catch(() => false)
    app.bump()
    if (ok) {
      markSynced()
      setLast(lastSynced())
      setMsg('맞췄어요')
    } else setMsg('지금은 서버에 닿지 않아요. 잠시 뒤 다시 눌러 주세요')
  }
  const rows: PfRow[] = [
    {
      title: '이 폰',
      sub: `이 폰 · 마지막 맞춘 시각 ${shown} · 앱 판은 앱 정보에서`,
      go: props.appInfo,
      testid: 'app',
    },
    {
      title: '연결된 폰',
      sub: phones.length ? phones.map((p) => `${p.label} · ${p.state}`).join(', ') : '아직 없어요',
      go: props.connections,
      testid: 'linked',
    },
  ]
  return (
    <Screen id="X7d" title="이 폰" onBack={props.onBack}>
      <Rows rows={rows} />
      <button className="btn" data-testid="X7d-sync" onClick={() => void syncNow()}>
        지금 맞추기
      </button>
      {msg && (
        <p className="notice" role="status">
          {msg}
        </p>
      )}
      <Rows
        rows={[
          {
            title: '새 폰으로 옮기기',
            sub: 'QR이나 번호로 새 폰에 그대로 옮겨요',
            go: props.move,
            testid: 'move',
          },
        ]}
      />
      <DeviceAlbum />
    </Screen>
  )
}

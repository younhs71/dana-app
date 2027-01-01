import { useEffect, useState } from 'react'
import { sunday } from '../data/history'
import { joinDoses } from '../data/twins'
import { nameOf, rowsUnread, useApp, useRows, useWriterName } from '../app/context'
import { addDays, localDay, notYet } from '../app/time'
import { now as nowMs, nowDate } from '../app/clock'
import { newId, todayIso } from '../data/store'
import { Sheet } from '../ui/kit'
import { CIcon, IconTile, type ColorIconName } from '../ui/colorIcons'

/** H1 세 칸 · 진료 당일 줄 · 받은 응원 줄 · 고마움 보내기 */

const DAY = ['일', '월', '화', '수', '목', '금', '토']

export function LineSvg(props: { d: string }) {
  return (
    <svg
      aria-hidden
      className="home-ico"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={props.d} />
    </svg>
  )
}

/** 다음 진료(3시간 전 것까지) · 오늘인지 */
export function useNextVisit() {
  const app = useApp()
  const visits = useRows('visit', app.person ? { person_id: app.person } : null, 'starts_at')
  const next = visits.find((v) => !v.deleted_at && new Date(String(v.starts_at)).getTime() >= nowMs() - 3 * 3600_000)
  const today = next !== undefined && localDay(next.starts_at) === todayIso()
  return { next, today }
}

/** 진료 당일: 첫 카드 맨 위 '오늘 진료가 있어요 · 시각 · 곳' */
export function VisitToday() {
  const { next, today } = useNextVisit()
  if (!next || !today) return null
  const d = new Date(String(next.starts_at))
  const time = `${d.getHours() < 12 ? '오전' : '오후'} ${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`
  return (
    <div className="fc-visit" data-testid="H1-visit-today">
      <span>오늘 진료가 있어요</span>
      <span>
        {time}
        {next.hospital ? ` · ${String(next.hospital)}` : ''}
      </span>
    </div>
  )
}

/** [지난 기록 | 진료 카드 | 응원 · 고마움]. 본인 폰에서 챙기는 가족이 없으면 두 칸 */
export function HomeCards(props: {
  records: () => void
  sheet: (visitId: string | null) => void
  /** 보호자 홈: 응원 보내기(F4). 없으면 내 홈 = 고마움 보내기(F4t) */
  cheer?: () => void
}) {
  const app = useApp()
  const where = app.person ? { person_id: app.person } : null
  const today = todayIso()
  const recs = useRows('symptom_record', where, 'started_at desc', 200).filter((r) => !r.deleted_at)
  const [week, setWeek] = useState({ taken: 0, total: 0 })
  useEffect(() => {
    if (!app.person) return
    let live = true
    // 이번 주(일요일부터 오늘까지) — 지난 기록 '일별'과 같은 수
    const days: string[] = []
    for (let d = sunday(today); d <= today; d = addDays(d, 1)) days.push(d)
    Promise.all(days.map((d) => app.store.doses(d, app.person!).then(joinDoses))).then((got) => {
      if (!live) return
      // D-1225-05: 지난 기록 · 약(D-034)과 같은 수 — 아직 시각이 안 된 회차는 세지 않는다
      const at = nowMs()
      const flat = got.flat().filter((d) => !notYet(d, at))
      setWeek({ taken: flat.filter((d) => d.status === 'taken').length, total: flat.length })
    })
    return () => {
      live = false
    }
  }, [app.store, app.person, app.tick, today])
  const pains = recs.filter((r) => String(r.local_date) >= sunday(today) && String(r.local_date) <= today).length
  // 칸이 좁아 한 가지만: 약이 있으면 이번 주 약, 없으면 아픈 곳
  const sub = week.total > 0 ? `약 ${week.taken}/${week.total}` : pains > 0 ? `아픈 곳 ${pains}번` : ''
  const thanks = useThanks()
  const visit = useNextVisit()
  let visitSub = '보여 줄 한 장'
  if (visit.next) {
    const day = localDay(visit.next.starts_at)
    const dday = Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000)
    const md = `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`
    visitSub = visit.today ? '오늘 진료 · 열기' : `${md} (${DAY[new Date(`${day}T00:00`).getDay()]}) · D-${dday}`
  }
  return (
    <div className="home-cards">
      <button className="home-card" data-testid="H1-records" onClick={props.records}>
        <IconTile name="chart" />
        <strong>지난 기록</strong>
        <small>{sub || '아직 기록 없음'}</small>
      </button>
      <button
        className={visit.today ? 'home-card today' : 'home-card'}
        data-testid="H1-visit-card"
        onClick={() => props.sheet(visit.next ? String(visit.next.id) : null)}
      >
        <IconTile name="clipboard" />
        <strong>진료 카드</strong>
        <small>{visitSub}</small>
      </button>
      {props.cheer ? (
        <button
          className="home-card"
          data-testid="H1-cheer"
          aria-label={`${nameOf(app.persons, app.person)} 님에게 응원 보내기`}
          onClick={props.cheer}
        >
          <IconTile name="heart" />
          <strong>응원</strong>
          <small>보내기</small>
        </button>
      ) : (
        thanks.on && (
          <button
            className="home-card"
            data-testid="H1-thanks"
            aria-label="가족에게 고마움 보내기"
            onClick={thanks.open}
          >
            <IconTile name="heart" />
            <strong>고마움</strong>
            <small>보내기</small>
          </button>
        )
      )}
      {thanks.sheet}
    </div>
  )
}

/** 홈의 얇은 한 줄(아이콘 · 글 · 오른쪽 ›) */
export function HomeRow(props: {
  icon: ColorIconName
  label: string
  right?: string
  testid: string
  accent?: boolean
  onClick: () => void
}) {
  return (
    <button
      className={props.accent ? 'home-row accent' : 'home-row'}
      data-testid={props.testid}
      onClick={props.onClick}
    >
      <CIcon name={props.icon} className="cic-26" />
      <strong>{props.label}</strong>
      <span className="hr-right">{props.right ?? '›'}</span>
    </button>
  )
}

/** 챙기는 가족(연결된 보호자) */
export function useGuardians() {
  const app = useApp()
  const links = useRows('care_link', app.person ? { person_id: app.person } : null)
  return links.filter((l) => !l.deleted_at && l.guardian_id && l.guardian_id !== app.me)
}

/** 고마움 보내기 시트(F4t): 챙기는 가족이 연결됐을 때만 */
function useThanks() {
  const guardians = useGuardians()
  const [open, setOpen] = useState(false)
  return {
    on: guardians.length > 0,
    open: () => setOpen(true),
    sheet: open && (
      <ThanksSheet
        name={(guardians.length === 1 && String(guardians[0].guardian_name ?? '')) || '가족'}
        onClose={() => setOpen(false)}
      />
    ),
  }
}

/**
 * 환자 홈: 가족이 보낸 응원 한 줄 '이름: 말 · 고마움 보내기 ›'.
 * D-1231-02: 그 뒤에 내가 답을 보냈으면 내린다(답했는데도 계속 답하라고 보였다)
 */
export function ThanksRow() {
  const app = useApp()
  const thanks = useThanks()
  const writer = useWriterName(app.person)
  const last = useRows(
    'chat_message',
    app.person ? { person_id: app.person, kind: 'cheer' } : null,
    'created_at desc',
    1,
  )[0]
  if (!thanks.on || !last || last.sender_id === app.me) return null
  return (
    <>
      <HomeRow
        icon="heart"
        label={`${writer(String(last.sender_id))}: ${String(last.body)}`}
        right="고마움 보내기 ›"
        testid="H1-got-cheer"
        onClick={thanks.open}
      />
      {thanks.sheet}
    </>
  )
}

const THANKS = ['고마워요', '사랑해요', '보고 싶어요', '덕분에 힘나요']

/** F4t 고마움 보내기: F4와 같은 시트, 환자 쪽. 가족 방에 말풍선(표 변경 없음) */
export function ThanksSheet(props: { name: string; onClose: () => void }) {
  const app = useApp()
  const room = useRows('chat_room', app.person ? { person_id: app.person, kind: 'family' } : null)[0]
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  async function send() {
    const body = text.trim() || picked
    if (!room || !body || !app.person) return
    await app.store.write('chat_message', {
      id: newId(),
      person_id: app.person,
      room_id: room.id,
      sender_kind: 'person',
      sender_id: app.me,
      kind: 'cheer',
      body,
      quiet: false,
      created_at: nowDate().toISOString(),
    })
    app.bump()
    props.onClose()
  }
  return (
    <Sheet title={`${props.name}에게 보내기`} onClose={props.onClose} screenId="F4t" className="cheer-sheet">
      <div className="chips">
        {THANKS.map((t, i) => (
          <button
            key={t}
            className={picked === t ? 'chip on' : 'chip'}
            data-testid={`F4t-thanks-${i}`}
            aria-pressed={picked === t}
            onClick={() => setPicked(picked === t ? null : t)}
          >
            {t}
          </button>
        ))}
      </div>
      <p className="label">직접 쓰기</p>
      <input
        className="field"
        aria-label="직접 쓰기"
        data-testid="F4t-write"
        maxLength={100}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="proxy-row">
        <button className="btn l" onClick={props.onClose}>
          취소
        </button>
        <button className="btn l primary" data-testid="F4t-send" disabled={!text.trim() && !picked} onClick={send}>
          보내기
        </button>
      </div>
      <p className="field-hint">{props.name} 폰에 말풍선으로 가요</p>
    </Sheet>
  )
}

/** 먹는(또는 먹었던) 약을 하나라도 적었는지: 약봉투 안내를 접는 기준. null이면 아직 못 읽음 */
export function useHasMeds(): boolean | null {
  const app = useApp()
  const meds = useRows('medication', app.person ? { person_id: app.person } : null)
  if (app.person && rowsUnread(meds)) return null
  return meds.some((m) => !m.deleted_at)
}

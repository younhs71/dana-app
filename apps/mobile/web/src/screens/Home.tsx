import { useEffect, useState } from 'react'
import { nameOf, useApp, useRows } from '../app/context'
import { addDays, localDay, monthDay, sev, notYet } from '../app/time'
import { todayIso } from '../data/store'
import { supply } from '../data/supply'
import { ICONS, Screen, Tabs, type Tab } from '../ui/kit'
import { Face } from '../ui/yeonami'
import { CheerCard, GuardianFirstCard, SelfFirstCard, TodayCard } from './HomeFirst'
import { HomeBanner } from './HomeBanner'
import { TimingBand } from './Body'
import { now as nowMs, nowDate } from '../app/clock'
import { PersonChips } from './PersonChips'
import type { ScenarioGo } from './ChatRoom'
import { Everyone } from './Everyone'
import { GuardianHome } from './GuardianHome'
import { CheerSheet } from './KidRoom'
import { josa } from '../app/josa'
import { ConsentPaused } from '../ui/ConsentPaused'

/** H1 홈: 다음 약 카드 · 오늘 약 · 배너 · 중요 증상. 할 일이 없으면 H3(빠른 버튼 4개는 B6에서 뺌) */
export function Home(props: {
  tab: (t: Tab) => void
  addMed: () => void
  openRoom: () => void
  go: (to: ScenarioGo) => void
  /** D-067 재는 중인 중요 증상으로 */
  openTimer?: (recordId: string) => void
  /** 배너 링크(정해진 앱 화면 ID · notice:<id>) */
  openLink?: (link: string) => void
  /** F4 응원 문구 고치기 › → F6 */
  phrases?: () => void
  /** 동의 안내 줄 → X7s 동의 다시 보기(그 사람) */
  consent?: (who: string) => void
}) {
  const app = useApp()
  const [cheerOpen, setCheerOpen] = useState(false)
  const hour = nowDate().getHours()
  const hello = hour < 11 ? '좋은 아침이에요' : hour < 17 ? '좋은 오후예요' : '편안한 저녁이에요'
  const name = nameOf(app.everybody, app.me)
  const guardian = app.person !== app.me
  // GM1: 여러 명 · 전체 탭 — '우리 가족' 사람 카드(걱정 있는 사람이 위)
  const family = (
    <span className="room-title">
      <b>우리 가족</b>
      <small className="sub">
        {app.everyone
          ? `챙기는 사람 ${app.persons.length}명 · 나 포함`
          : `${josa(nameOf(app.persons, app.person), '를')} 보는 중`}
      </small>
    </span>
  )
  if (app.everyone && app.persons.length > 1)
    return (
      <Screen id="GM1" title={family} tabs>
        <PersonChips all />
        <Everyone kind="home" />
        <Tabs on="H1" go={props.tab} />
      </Screen>
    )
  // GM2: 여러 명을 챙기는 보호자가 한 사람 탭을 볼 때(한 사람만 챙기면 G4 = 아래 보호자 홈)
  if (guardian && app.persons.length > 2)
    return (
      <Screen id="GM2" title={family} tabs>
        <PersonChips all />
        <GuardianHome
          openRoom={props.openRoom}
          records={() => props.go('records')}
          meds={() => props.tab('M6')}
          phone={() => props.go('kidSettings')}
        />
        <Tabs on="H1" go={props.tab} />
      </Screen>
    )
  return (
    <Screen
      id="H1"
      title="홈"
      tabs
      right={
        <>
          <button className="icon-btn" aria-label="달력" data-testid="H1-calendar" onClick={() => props.go('calendar')}>
            <HeadIcon d={ICONS.calendar} />
          </button>
          <button className="icon-btn" aria-label="화면 설정" data-testid="H1-gear" onClick={() => props.go('display')}>
            <HeadIcon d={ICONS.gear} />
          </button>
        </>
      }
    >
      <PersonChips all />
      <div className="row hello-row">
        <Face />
        <div className="grow">
          <strong className="hello-title">
            {name ? `${name}님, ` : ''}
            {hello}
          </strong>
          <div className="hello-sub">{monthDay(todayIso())}</div>
        </div>
      </div>
      {/* 2차 G6: 진한 첫 카드 하나 → 빠른 칸 한 줄 4칸 → 오늘 카드(다나_2차기준_G6G8G7 1장) */}
      {props.openTimer && <TimingBand open={props.openTimer} />}
      {guardian ? <GuardianFirstCard /> : <SelfFirstCard addMed={props.addMed} />}
      {/* 동의문구 v4.0 3장(D-1220-OVW): 거둔 동의 안내(환자 · 혼자 폰 = 이 폰에만 / 보호자 폰 = 나눔 멈춤) */}
      <ConsentPaused person={app.person} testid="H1-paused" open={props.consent} />
      <TodayCard guardian={guardian} openRoom={props.openRoom} />
      {!guardian && props.openLink && <HomeBanner open={props.openLink} />}
      <HomeMore go={props.go} visit={() => props.go('visit')} />
      {guardian && <CheerCard onClick={() => setCheerOpen(true)} />}
      {cheerOpen && app.person && (
        // D-758-05 · B4 G4 '응원 보내기 → F4': 전체 화면이 아니라 아래 시트
        <CheerSheet
          kid={app.person}
          kidName={nameOf(app.persons, app.person)}
          onClose={() => setCheerOpen(false)}
          edit={() => {
            setCheerOpen(false)
            props.phrases?.()
          }}
        />
      )}
      <Tabs on="H1" go={props.tab} />
    </Screen>
  )
}

/** H1 중요 증상 줄 + H2 홈 아래: 최근 아픈 곳 · 7일 복용 · 약 남은 양 · 다음 진료 · 가족 응원(B5 H1·H2) */
function HomeMore(props: { go: (to: ScenarioGo) => void; visit: () => void }) {
  const app = useApp()
  const where = app.person ? { person_id: app.person } : null
  const today = todayIso()
  const recent = useRows('symptom_record', where, 'started_at desc', 30).filter((r) => !r.deleted_at)
  const places = useRows('symptom_place', where).filter((p) => p.important)
  const homeBundles = useRows('med_bundle', where)
  const meds = useRows('medication', where).filter((m) => m.ends_date && String(m.ends_date) >= today)
  const homeItems = useRows('schedule_item', where)
  const visits = useRows('visit', where, 'starts_at').filter(
    (v) => !v.deleted_at && new Date(String(v.starts_at)).getTime() >= nowMs() - 3 * 3600_000,
  )
  const cheer = useRows('chat_message', where ? { ...where, kind: 'cheer' } : null, 'created_at desc', 1)[0]
  const [week, setWeek] = useState<{ taken: number; total: number; days: (boolean | null)[] } | null>(null)
  useEffect(() => {
    if (!app.person) return
    let live = true
    const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
    Promise.all(days.map((d) => app.store.doses(d, app.person!))).then((got) => {
      if (!live) return
      // D-1225-05: 지난 기록 · 약(D-034)과 같은 수 — 아직 시각이 안 된 회차는 세지 않는다
      const at = nowMs()
      const all = got.map((ds) => ds.filter((d) => !notYet(d, at)))
      const flat = all.flat()
      setWeek({
        taken: flat.filter((d) => d.status === 'taken').length,
        total: flat.length,
        days: all.map((ds) => (ds.length === 0 ? null : ds.every((d) => d.status === 'taken'))),
      })
    })
    return () => {
      live = false
    }
  }, [app.store, app.person, app.tick, today])
  const weekStart = addDays(today, -6)
  const { soon, left, visit: next, dday } = supply(meds, visits, today, undefined, homeBundles, homeItems)
  return (
    <>
      {places.map((p) => {
        const mine = recent.filter((r) => r.place_id === p.id)
        const todayHas = mine.some((r) => r.local_date === today)
        const weekN = mine.filter((r) => String(r.local_date) >= weekStart).length
        return (
          <button key={p.id} className="list-row card" onClick={() => props.go('symptom')}>
            <span className="grow">
              <strong>중요 증상 · {String(p.name)}</strong>
              <small>
                {todayHas ? '오늘 기록 있음' : '오늘 아직 없음'} · 이번 주 {weekN}번
              </small>
            </span>
            <span className="chev" aria-hidden>
              ›
            </span>
          </button>
        )
      })}
      {/* 검수 t1808 3장: 왼쪽 제목 · 오른쪽 짧은 요약 · › 한 줄 */}
      {recent.length > 0 && (
        <button className="list-row card home-line" data-testid="H1-recent" onClick={() => props.go('pains')}>
          <strong className="grow">최근 아픈 곳</strong>
          <small>
            {String(recent[0].place_name ?? '')} · {sev(recent[0])}
          </small>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
      )}
      {week && week.total > 0 && (
        <button className="list-row card home-line" data-testid="H1-week" onClick={() => props.go('trend')}>
          <strong className="grow">7일 복용</strong>
          <small>
            {week.total}번 중 {week.taken}번
          </small>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
      )}
      {soon && left !== null && (
        <div className={left <= 7 ? 'card' : 'card soft'}>
          <strong>약 남은 양{left <= 7 ? ' · 곧 떨어져요' : ''}</strong>
          <small style={{ display: 'block' }} className="sub">
            {String(soon.name)} · {left}일치 남았어요 · {monthDay(String(soon.ends_date))}까지
          </small>
        </div>
      )}
      {next && (
        <button className="list-row card" onClick={props.visit}>
          <span className="grow">
            <strong>다음 진료 · {monthDay(localDay(next.starts_at))}</strong>
            <small>{dday !== null && dday <= 0 ? '오늘' : `D-${dday}`} · 진료 때 보여 줄 한 장</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
      )}
      {cheer && (
        <div className="card soft">
          <strong>
            {nameOf(app.persons, String(cheer.sender_id)) || nameOf(app.everybody, String(cheer.sender_id)) || '가족'}의
            응원
          </strong>
          <div>{String(cheer.body)}</div>
        </div>
      )}
    </>
  )
}

function HeadIcon(props: { d: string }) {
  return (
    <svg
      aria-hidden
      width="22"
      height="22"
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

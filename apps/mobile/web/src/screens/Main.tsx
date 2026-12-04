import { useEffect, useState } from 'react'
import { nameOf, RECENT, useApp, useRows } from '../app/context'
import { hhmm, monthDay } from '../app/time'
import { SLOT_LABEL, type Slot } from '../data/planner'
import { runScenarios } from '../data/scenarioRun'
import { todayIso } from '../data/store'
import { Screen, Tabs, type Tab } from '../ui/kit'
import { countDone, DoseCard, nextDose, slotName, useDoses } from './Dose'

/** 여러 명을 챙기면 위에 사람 칩(GM 사람 탭, MVP는 사람 탭만) */
function PersonChips() {
  const app = useApp()
  if (app.persons.length < 2) return null
  return (
    <div className="chips" role="tablist">
      {app.persons.map((p) => (
        <button
          key={p.id}
          role="tab"
          aria-selected={p.id === app.person}
          className={p.id === app.person ? 'chip on' : 'chip'}
          onClick={() => app.setPerson(p.id)}
        >
          {p.id === app.me ? '나' : String(p.display_name)}
        </button>
      ))}
    </div>
  )
}

/** C7 대화 목록: 사람마다 여남이 방 + 가족 방(B5 2.1 첫 화면) */
export function ChatList(props: {
  tab: (t: Tab) => void
  open: (person: string) => void
  family: () => void
  firstTime?: boolean
  onSeen?: () => void
}) {
  const app = useApp()
  const doses = useDoses()
  return (
    <Screen title="대화" tabs>
      {props.firstTime && (
        <div className="card soft">
          <strong>다나는 아래 네 칸에서 찾아요</strong>
          <p className="sub">
            대화 · 여남이와 가족 대화방 목록 · 앱을 열면 여기부터 / 홈 · 오늘 약 · 빠른 버튼 · 지난 기록 / 내 약 · 약
            보기 · 약 추가 · 남은 양 / 더보기 · 진료 · 가족 · 알림 · 설정
          </p>
          <button className="btn small" onClick={props.onSeen}>
            알았어요
          </button>
        </div>
      )}
      {app.persons.map((p) => (
        <button
          key={p.id}
          className="choice"
          onClick={() => {
            app.setPerson(p.id)
            props.open(p.id)
          }}
        >
          {p.id === app.me ? '여남이 · 나의 약과 몸' : `${String(p.display_name)} · 여남이`}
          <small>{p.id === app.person ? `오늘 약 ${countDone(doses)}` : '대화방 열기'}</small>
        </button>
      ))}
      <button className="choice" onClick={props.family}>
        우리 가족
        <small>가족 소식과 응원이 이 방에 모여요</small>
      </button>
      <Tabs on="C7" go={props.tab} />
    </Screen>
  )
}

export type ScenarioGo = 'symptom' | 'night' | 'records' | 'alarm'

/** 시나리오 물음의 버튼 → 다음 화면(없으면 닫기만). B5 SC01~SC13 */
const SCENARIO_NEXT: Record<string, Record<string, ScenarioGo>> = {
  SC01: { 불편해요: 'symptom' },
  SC02: { '더 아파요': 'symptom' },
  SC07: { '지금 적기': 'night' },
  SC09: { '한 장 보기': 'records' },
  SC12: { 고치기: 'alarm' },
}

/** C1/C2 대화방: 오늘 약 물음 카드 → 답하면 기록 줄. 여남이가 먼저 거는 말(시나리오). 약이 없으면 C11 안내 */
export function ChatRoom(props: { onBack: () => void; addMed: () => void; go: (to: ScenarioGo) => void }) {
  const app = useApp()
  const doses = useDoses()
  const where = app.person ? { person_id: app.person } : null
  const meds = useRows('medication', where)
  const msgs = [...useRows('chat_message', where, 'created_at desc', RECENT)].reverse()
  const scenarioDefs = useRows('scenario_def', {})
  const title = app.person === app.me ? '여남이 · 나의 약과 몸' : `${nameOf(app.persons, app.person)} · 여남이`
  const next = nextDose(doses)
  useEffect(() => {
    // 내 방을 열 때 한 번: 엔진이 보낼 말을 고른다(하루 3개·조용한 시간·한 번만)
    if (app.person && app.person === app.me) runScenarios(app.store, app.person).then((n) => n && app.bump())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.person])
  async function answer(m: (typeof msgs)[number], button: string) {
    await app.store.write('chat_message', { id: m.id, state: 'answered' })
    if (m.scenario_code === 'SC02' && String(m.subject_key).startsWith('prn:') && button !== '더 아파요')
      await app.store.write('prn_dose', { id: String(m.subject_key).slice(4), recheck_answer: button })
    app.bump()
    const to = SCENARIO_NEXT[String(m.scenario_code)]?.[button]
    if (to) props.go(to)
  }
  return (
    <Screen title={title} onBack={props.onBack}>
      <p className="sub">
        오늘 약 {countDone(doses)}
        {next ? ` · 다음 ${slotName(next)} ${hhmm(next.movedAt ?? next.plannedAt)}` : ''}
      </p>
      <div className="line">오늘 {monthDay(todayIso())}</div>
      {meds.length === 0 && (
        <div className="bubble">
          <strong>시작할 때 넘긴 게 있어요</strong>
          <p className="sub">먹는 약 적기 · 아직 약이 없어서 알림이 오지 않아요</p>
          <button className="btn small" onClick={props.addMed}>
            먹는 약 적기 ›
          </button>
        </div>
      )}
      {msgs
        .filter((m) => String(m.created_at ?? '').slice(0, 10) === todayIso() || m.state === 'open')
        .map((m) => {
          const def = scenarioDefs.find((d) => d.code === m.scenario_code)
          const buttons = (def?.buttons as string[] | undefined) ?? []
          if (m.kind === 'recorded_line')
            return (
              <div key={m.id} className="line">
                대신 적어서 닫혔어요
              </div>
            )
          return (
            <div key={m.id} className={m.sender_kind === 'yeonami' ? 'bubble' : 'bubble me'}>
              <div>{String(m.body)}</div>
              {m.state === 'open' ? (
                <div className="chips" style={{ marginTop: 8 }}>
                  {buttons.map((b) => (
                    <button key={b} className="chip" onClick={() => answer(m, b)}>
                      {b}
                    </button>
                  ))}
                </div>
              ) : m.state === 'closed_silent' ? (
                <p className="sub">대신 적어서 닫혔어요</p>
              ) : null}
            </div>
          )
        })}
      {doses.map((d) => (
        <DoseCard key={d.id} dose={d} />
      ))}
      <div className="chips">
        <button className="chip" onClick={() => props.go('symptom')}>
          아픈 곳 기록하기
        </button>
        <button className="chip" onClick={() => props.go('night')}>
          오늘 정리
        </button>
      </div>
    </Screen>
  )
}

/** H1 홈: 다음 약 카드 · 빠른 버튼 · 오늘 약. 할 일이 없으면 H3 */
export function Home(props: {
  tab: (t: Tab) => void
  addMed: () => void
  openRoom: () => void
  go: (to: ScenarioGo) => void
}) {
  const app = useApp()
  const doses = useDoses()
  const next = nextDose(doses)
  return (
    <Screen title="홈" tabs>
      <PersonChips />
      <p className="sub">{monthDay(todayIso())}</p>
      {doses.length === 0 ? (
        <div className="card soft">
          <strong>약 적기</strong>
          <p className="sub">약을 적으면 먹을 시간에 알려 드려요</p>
          <button className="btn primary" onClick={props.addMed}>
            약 추가
          </button>
        </div>
      ) : next ? (
        <>
          <p className="sub">다음 약</p>
          <DoseCard dose={next} />
        </>
      ) : (
        <div className="card">
          <strong>지금은 할 일이 없어요</strong>
        </div>
      )}
      <div className="chips">
        <button className="chip" onClick={props.addMed}>
          약 추가
        </button>
        <button className="chip" onClick={() => props.go('symptom')}>
          아픈 곳
        </button>
        <button className="chip" onClick={() => props.go('records')}>
          지난 기록
        </button>
        <button className="chip" onClick={() => props.go('night')}>
          오늘 정리
        </button>
      </div>
      <div className="card">
        <div className="row">
          <strong className="grow">오늘 약 {countDone(doses)}</strong>
          <button className="btn small" onClick={props.openRoom}>
            대화로 보기 ›
          </button>
        </div>
        {doses.map((d) => (
          <div key={d.id} className="row">
            <span>{hhmm(d.plannedAt)}</span>
            <span className="grow">{slotName(d)}</span>
            <span className="sub">
              {d.status === 'taken'
                ? '먹었어요'
                : d.status === 'not_taken'
                  ? '안 먹어요'
                  : d.status === 'postponed'
                    ? '미룸'
                    : '남음'}
            </span>
          </div>
        ))}
      </div>
      <p className="sub">{app.person === app.me ? '' : `${nameOf(app.persons, app.person)}의 오늘`}</p>
      <Tabs on="H1" go={props.tab} />
    </Screen>
  )
}

/** M6 내 약: 때마다 묶음 카드, 남은 양 띠 */
export function MyMeds(props: { tab: (t: Tab) => void; addMed: () => void }) {
  const app = useApp()
  const where = app.person ? { person_id: app.person } : null
  const bundles = useRows('med_bundle', where)
  const meds = useRows('medication', where)
  const schedules = useRows('dose_schedule', where)
  const items = useRows('schedule_item', where)
  const life = useRows('life_time', where)
  const [ended, setEnded] = useState(false)
  const timeOf = (s: (typeof schedules)[number]) =>
    String(s.fixed_time ?? life.find((l) => l.slot === s.slot)?.at_time ?? '')
  const shown = bundles.filter((b) => (b.status === 'ended') === ended)
  return (
    <Screen title="내 약" tabs>
      <PersonChips />
      <div className="chips">
        <button className={!ended ? 'chip on' : 'chip'} onClick={() => setEnded(false)}>
          먹는 중
        </button>
        <button className={ended ? 'chip on' : 'chip'} onClick={() => setEnded(true)}>
          끝난 약
        </button>
      </div>
      {shown.length === 0 && <p className="sub">{ended ? '끝난 약이 없어요' : '아직 적은 약이 없어요'}</p>}
      {shown.map((b) => (
        <div key={b.id} className="card">
          <strong>{String(b.name)}</strong>
          {schedules
            .filter((s) => s.bundle_id === b.id)
            .sort((x, y) => timeOf(x).localeCompare(timeOf(y)))
            .map((s) => (
              <div key={s.id} style={{ marginTop: 8 }}>
                <div className="row">
                  <span className="grow">
                    {s.slot ? SLOT_LABEL[s.slot as Slot] : '직접'} {hhmm(timeOf(s))}
                    {s.meal === 'after' ? ' · 식후' : s.meal === 'before' ? ' · 식전' : ''}
                  </span>
                  <span className="sub">{s.alert_mode === 'quiet' ? '조용히' : '소리'}</span>
                </div>
                <p className="sub">
                  {items
                    .filter((i) => i.schedule_id === s.id)
                    .map((i) => {
                      const m = meds.find((x) => x.id === i.medication_id)
                      return m ? `${String(m.name)} ${Number(i.amount ?? m.amount)}${String(m.unit)}` : ''
                    })
                    .join(' · ')}
                </p>
              </div>
            ))}
          {meds
            .filter((m) => m.bundle_id === b.id && m.ends_on)
            .slice(0, 1)
            .map((m) => (
              <p key={m.id} className="notice">
                {monthDay(String(m.ends_on))}에 끝나요
              </p>
            ))}
        </div>
      ))}
      <button className="btn" onClick={props.addMed}>
        ＋ 약 추가
      </button>
      <Tabs on="M6" go={props.tab} />
    </Screen>
  )
}

/** X1 더보기 (S2: 알림 권한·생활 시간만. 나머지는 S3·S4) */
export function More(props: {
  tab: (t: Tab) => void
  lifeTime: () => void
  places: () => void
  records: () => void
  invite: () => void
  visit: () => void
}) {
  const app = useApp()
  const [status, setStatus] = useState<{ notifications: boolean; exactAlarm: boolean } | null>(null)
  return (
    <Screen title="더보기" tabs>
      <button className="choice" onClick={async () => setStatus(await app.store.alarmStatus())}>
        알림
        <small>소리 · 정확한 알람 · 배터리 제한 풀기</small>
      </button>
      {status && (
        <div className="card">
          <div className="row">
            <span className="grow">알림</span>
            {status.notifications ? (
              '켜짐'
            ) : (
              <button className="btn small" onClick={() => app.store.requestPermission('notifications')}>
                켜러 가기
              </button>
            )}
          </div>
          <div className="row">
            <span className="grow">정확한 시간에 울리기</span>
            {status.exactAlarm ? (
              '켜짐'
            ) : (
              <button className="btn small" onClick={() => app.store.requestPermission('exactAlarm')}>
                켜러 가기
              </button>
            )}
          </div>
        </div>
      )}
      <button className="choice" onClick={props.visit}>
        진료
        <small>다음 진료 · 보여 줄 한 장 · 지난 한 장</small>
      </button>
      <button className="choice" onClick={props.lifeTime}>
        생활 시간
        <small>아침 · 점심 · 저녁 · 자기 전 · 일하는/학교 시간</small>
      </button>
      <button className="choice" onClick={props.records}>
        지난 기록
        <small>하루 · 아픈 곳 · 약</small>
      </button>
      <button className="choice" onClick={props.invite}>
        가족
        <small>초대 · 아이 폰 잇기</small>
      </button>
      <button className="choice" onClick={props.places}>
        아픈 곳 목록
        <small>중요 증상 · 보이기</small>
      </button>
      <Tabs on="X1" go={props.tab} />
    </Screen>
  )
}

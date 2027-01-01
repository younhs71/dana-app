import { useState } from 'react'
import { DateBar, DaySwipe, TomorrowHome, useDayOffset, YesterdayHome } from './HomeDays'
import { nameOf, useApp, useRows, useWriteState } from '../app/context'
import { monthDay } from '../app/time'
import { todayIso } from '../data/store'
import { supply } from '../data/supply'
import { Screen, Tabs, type Tab } from '../ui/kit'
import { Face } from '../ui/yeonami'
import { GuardianFirstCard, PainToday, SelfFirstCard, TodayCard } from './HomeFirst'
import { HomeBanner } from './HomeBanner'
import { HomeCards, HomeRow, ThanksRow, useHasMeds, VisitToday } from './HomeCards'
import { TimingBand } from './Body'
import { nowDate } from '../app/clock'
import { PersonChips } from './PersonChips'
import type { ScenarioGo } from './ChatRoom'
import { Everyone } from './Everyone'
import { GuardianHome } from './GuardianHome'
import { CheerSheet } from './KidRoom'
import { josa } from '../app/josa'
import { MovingLine } from '../ui/MovingLine'
import { UpdateLine } from '../ui/UpdateLine'
import { NoticeLine } from '../ui/NoticeLine'
import type { NoticeItem } from '../data/notices'
import { useElder } from '../app/useElder'
import { ElderHome } from './ElderHome'
import { ConsentPaused } from '../ui/ConsentPaused'
import { CIcon } from '../ui/colorIcons'

export interface HomeProps {
  tab: (t: Tab) => void
  addMed: () => void
  openRoom: () => void
  go: (to: ScenarioGo) => void
  /** D-067 재는 중인 중요 증상으로 */
  openTimer?: (recordId: string) => void
  /** 배너 링크(정해진 앱 화면 ID · notice:<id>) */
  openLink?: (link: string) => void
  /** 공지 한 줄 → X17a */
  notice?: (n: NoticeItem) => void
  /** H1y 어제 아픈 곳 더하기 창의 '아픈 곳 목록 고치기' */
  places?: () => void
  /** F4 응원 문구 고치기 › → F6 */
  phrases?: () => void
  /** [진료 카드] → X9 보여 줄 한 장 */
  sheet?: (visitId: string | null) => void
  /** 동의 안내 줄 → X7s 동의 다시 보기(그 사람) */
  consent?: (who: string) => void
}

/** 홈: 어르신 화면이면 E1, 아니면 H1 */
export function Home(props: HomeProps) {
  const { elder } = useElder()
  return elder ? <ElderHome {...props} /> : <UsualHome {...props} />
}

/** H1 홈: 다음 약 카드 · 오늘 약 · 배너 · 중요 증상. 할 일이 없으면 H3(빠른 버튼 4개는 B6에서 뺌) */
function UsualHome(props: HomeProps) {
  const app = useApp()
  const [cheerOpen, setCheerOpen] = useState(false)
  const [offset, goDay] = useDayOffset()
  const hour = nowDate().getHours()
  // D-1226-34: 밤(22~5시)에는 '좋은 아침'이라고 하지 않는다
  const hello =
    hour < 5 || hour >= 22
      ? '편안한 밤이에요'
      : hour < 11
        ? '좋은 아침이에요'
        : hour < 17
          ? '좋은 오후예요'
          : '편안한 저녁이에요'
  const name = nameOf(app.everybody, app.me)
  const guardian = app.person !== app.me
  const hasMeds = useHasMeds()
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
        <UpdateLine still />
        {props.notice && <NoticeLine still open={props.notice} />}
        <MovingLine testid="GM1-moving" />
        <Everyone kind="home" />
        <Tabs on="H1" go={props.tab} />
      </Screen>
    )
  // GM2: 여러 명을 챙기는 보호자가 한 사람 탭을 볼 때(한 사람만 챙기면 G4 = 아래 보호자 홈)
  if (guardian && app.persons.length > 2)
    return (
      <Screen id="GM2" title={family} tabs>
        <PersonChips all />
        <UpdateLine still />
        {props.notice && <NoticeLine still open={props.notice} />}
        <MovingLine testid="GM2-moving" />
        <GuardianHome
          openRoom={props.openRoom}
          records={() => props.go('records')}
          meds={() => props.tab('M6')}
          phone={() => props.go('kidSettings')}
        />
        <Tabs on="H1" go={props.tab} />
      </Screen>
    )
  const who = guardian ? nameOf(app.persons, app.person) : undefined
  return (
    <Screen
      id="H1"
      title={
        // 머리 줄 = 여남이 + '○○님' + 인사(희성님 1/1 확정 그림). 화면 이름 '홈'은 아래 탭이 말한다
        <span className="hello">
          <Face />
          <span className="hello-title">
            {name && <small>{name}님</small>}
            {hello}
          </span>
        </span>
      }
      tabs
      right={
        <>
          <button className="icon-btn" aria-label="설정" data-testid="H1-gear" onClick={() => props.go('settings')}>
            <CIcon name="gear" className="cic-28" />
          </button>
        </>
      }
    >
      <DaySwipe offset={offset} go={goDay}>
        <PersonChips all />
        <UpdateLine still />
        {props.notice && <NoticeLine still open={props.notice} />}
        {offset === 0 ? (
          <>
            <DateBar offset={0} go={goDay} />
            <MovingLine testid="H1-moving" />
            {/* 명세 v4.73 · v4.75(B4 v4.82): 첫 카드 → 세 칸 → (보호자) 오늘 아픈 곳 → 오늘 약 → 중요 증상 → (약 남은 양) → 받은 응원 */}
            {props.openTimer && <TimingBand open={props.openTimer} />}
            {guardian ? <GuardianFirstCard /> : <SelfFirstCard addMed={props.addMed} top={<VisitToday />} />}
            {/* 동의문구 v4.0 3장(D-1220-OVW): 거둔 동의 안내(환자 · 혼자 폰 = 이 폰에만 / 보호자 폰 = 나눔 멈춤) */}
            <ConsentPaused person={app.person} testid="H1-paused" open={props.consent} />
            <HomeCards
              records={() => props.go('week')}
              sheet={(v) => props.sheet?.(v)}
              cheer={guardian ? () => setCheerOpen(true) : undefined}
            />
            {guardian && <PainToday open={() => props.go('week')} />}
            <TodayCard guardian={guardian} openRoom={props.openRoom} />
            <HomeMore go={props.go} />
            {/* 약봉투 안내는 약이 없을 때만. 그 밖의 관리자 배너는 있을 때만 맨 끝 */}
            {!guardian && hasMeds === false && props.openLink && <HomeBanner open={props.openLink} />}
            {!guardian && <ThanksRow />}
            {!guardian && hasMeds && props.openLink && <HomeBanner open={props.openLink} skip="MN1" />}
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
          </>
        ) : (
          <>
            <DateBar offset={offset} go={goDay} />
            {offset < 0 ? (
              <YesterdayHome who={who} records={() => props.go('records')} places={() => props.places?.()} />
            ) : (
              <TomorrowHome who={who} />
            )}
          </>
        )}
      </DaySwipe>
      <Tabs on="H1" go={props.tab} />
    </Screen>
  )
}

/** H1 중요 증상 한 줄 + 약 남은 양(곧 떨어질 때) */
function HomeMore(props: { go: (to: ScenarioGo) => void }) {
  const app = useApp()
  const where = app.person ? { person_id: app.person } : null
  const today = todayIso()
  // D-1226-28: 대신 적기가 꺼진 보호자에게는 적는 줄을 보이지 않는다
  const denied = useWriteState() === 'no'
  const places = useRows('symptom_place', where).filter((p) => p.important && !denied)
  const homeBundles = useRows('med_bundle', where)
  const meds = useRows('medication', where).filter((m) => m.ends_date && String(m.ends_date) >= today)
  const homeItems = useRows('schedule_item', where)
  const { soon, left } = supply(meds, [], today, undefined, homeBundles, homeItems)
  return (
    <>
      {places.map((p) => (
        <HomeRow
          key={p.id}
          icon="sick"
          label={`중요 증상 · ${String(p.name)}`}
          right="기록 ›"
          testid="H1-important"
          accent
          onClick={() => props.go('symptom')}
        />
      ))}
      {soon && left !== null && left <= 7 && (
        <div className="card">
          <strong>약 남은 양 · 곧 떨어져요</strong>
          <small style={{ display: 'block' }} className="sub">
            {String(soon.name)} · {left}일치 남았어요 · {monthDay(String(soon.ends_date))}까지
          </small>
        </div>
      )}
    </>
  )
}

import { isPainCheck } from '../data/painCheck'
import { answerAll, partsOf } from '../data/twins'
import { isMediaNote } from '../data/symptomMedia'
import { RoleGuide } from './RoleGuide'
import { useEffect, useState, type ReactNode } from 'react'
import {
  nameOf,
  RECENT,
  useApp,
  useCanWrite,
  useRelationName,
  useRows,
  useWriteState,
  useWriterName,
} from '../app/context'
import { now as nowMs, nowDate } from '../app/clock'
import { josa } from '../app/josa'
import { sore } from '../app/placeWords'
import { isPlaceAsk } from '../data/places'
import { PlaceAsk, PlaceSet, usePlaceAsks } from './PlaceAsk'
import { usePastDoses, useRoomOccurrences } from './PastDose'
import { useFitFirst } from './Places'
import { markRead, oneAlertEach, oneNoRecordEach } from '../data/reads'
import { keepSince, roomName, useChatKeepDays } from '../app/rooms'
import { addDays, hhmm, localDay, localToDate, minutesUntil, sev } from '../app/time'
import type { Dose, Row } from '../bridge/core'
import { telHref } from '../data/tel'
import { newId, todayIso } from '../data/store'
import { Screen, Sheet } from '../ui/kit'
import { TimeSheet } from '../ui/TimeSheet'
import { fromMin, toMin } from '../app/timePick'
import { faceOf, PersonFace } from '../ui/faces'
import { Face, Say } from '../ui/yeonami'
import facePic from '../assets/yeonami/face.webp'
import { WORDS } from './Body'
import { countDone, nextDose, slotName, useDoses } from './Dose'
import {
  HeldSheet,
  MemoFoot,
  memoItems,
  MemoList,
  MemoPages,
  MemoSafe,
  MemoTabs,
  SaidBubble,
  useFamilyMemo,
} from './FamilyMemo'
import { usePhrases } from './KidSettings'
import { SickCardScreen } from './SickCard'
import { newsTitle } from '../data/newsLines'
import { healthNote } from '../data/health'
import { lineBy, lineKindOf, lineVisible } from '../data/recordLines'
import { earlyMs } from '../data/settings'
import { CIcon } from '../ui/colorIcons'

/**
 * F3 보호자 · 아이 방(와이어프레임 B4 v4.5): 아이 폰이 있는 아이의 방을 보호자 폰에서 함께 본다.
 * 위 요약 띠 · 하늘이 답은 왼쪽 초록 완료 말풍선 · 엄마 글은 오른쪽 · 안내 알약 하나 ·
 * 아래 [하늘이 상태기록(F3b) | 대화하기(F4)]. 아주 많이 아프면 맨 위 위험 카드(S5 낮 · S6 밤, 확인했어요까지).
 */
export function KidRoom(props: {
  onBack: () => void
  settings: () => void
  phrases: () => void
  /** SC17 [알림 바꾸기] → GM8(이 아이 알림) */
  alerts?: () => void
  /** 자주 아픈 곳 등록 줄의 [목록 고치기] → S9 */
  places?: () => void
}) {
  const app = useApp()
  const kid = app.person!
  const kidName = nameOf(app.persons, kid)
  const writerName = useWriterName(kid)
  const relationName = useRelationName(kid)
  const me = nameOf(app.everybody, app.me) || '보호자'
  const links = useRows('care_link', { person_id: kid })
  const call = String(links.find((l) => l.guardian_id === app.me && !l.deleted_at)?.guardian_name ?? '') || me
  // 대신 적은 보호자의 부르는 말(다른 보호자가 적었으면 그 사람 말 · 없으면 나)
  const byName = (who: unknown) =>
    String(links.find((l) => l.guardian_id === who && !l.deleted_at)?.guardian_name ?? '') || call
  const title = roomName({ person: kid, me: app.me, persons: app.persons })
  const doses = useDoses()
  const occ = useRoomOccurrences(kid)
  const msgs = oneNoRecordEach(
    oneAlertEach([...useRows('chat_message', { person_id: kid }, 'created_at desc', RECENT)].reverse(), app.me),
  ).filter((m) => !isMediaNote(m) && !isPainCheck(m))
  // D-1225-03: 이 방을 열면 읽음(목록 동그라미 · 폰 알림이 남지 않게) — 소식은 여남이 방에 쌓인다
  const newsRoom = useRows('chat_room', { person_id: kid, kind: 'yeonami' })[0]
  const lastMsg = msgs.length ? String(msgs[msgs.length - 1].id) : ''
  useEffect(() => {
    markRead(app.store, newsRoom, app.me).catch(() => undefined)
  }, [app.store, app.me, newsRoom, lastMsg])
  const pains = useRows('symptom_record', { person_id: kid, local_date: todayIso() })
  // D-1231-01: 지난 날의 답 · 아픈 곳도 보관 기간 동안 남는다
  const since = keepSince(todayIso(), useChatKeepDays())
  const past = usePastDoses(kid, occ, since)
  const pastPains = useRows('symptom_record', { person_id: kid }, 'created_at desc', RECENT).filter((r) => {
    const day = String(r.local_date ?? '')
    return day >= since && day < todayIso()
  })
  // 다음 물음: 아직 오지 않은 회차(지난 회차는 대화에 이미 물음이 있음)
  const next = nextDose(doses.filter((d) => localToDate(d.movedAt ?? d.plannedAt).getTime() > nowMs()))
  const [sheet, setSheet] = useState<'F3b' | 'F4' | null>(null)
  // 명세 F3: 대신 적기(상태기록)는 '대신 적기'가 켜진 보호자에게만(D-1226-28). 응원은 누구나
  const can = useCanWrite(kid)
  // 아이 폰은 목록을 고칠 수 없어 보호자 폰이 이 방을 열 때 맞추고, 권하는 말도 여기서 묻는다
  useFitFirst(kid)
  const placeAsk = usePlaceAsks(kid, can)
  // S10g: 위험 카드의 '아플 때 카드' → 보호자 폰 아플 때 카드
  const [sick, setSick] = useState(false)
  const night = nowDate().getHours() >= 21 || nowDate().getHours() < 6

  const { risk, riskPlace, riskWord, before } = useRisk(msgs, pains)
  // 가족 메모 탭. 아주 아픔 카드가 떠 있으면 감추고 대화를 보인다
  const memos = useFamilyMemo({ person: kid, on: true, always: true })
  const onMemos = !risk && memos.tab === 'memo'
  const kidPhone = useRows('person', { id: kid })[0]?.phone as string | undefined

  // D-617-07 · G-12: 같은 방이라 환자 방(C1) 약 카드처럼 시각을 붙이고, 같은 때 묶음이 둘 이상이면 약 이름으로 가른다
  const bundles = useRows('med_bundle', { person_id: kid })
  const kidMeds = useRows('medication', { person_id: kid })
  const askName = (d: Dose) => {
    const twin = doses.some(
      (x) =>
        x.id !== d.id &&
        (x.bundleId !== d.bundleId || Boolean(x.twins ?? d.twins)) &&
        slotName(x) === slotName(d) &&
        hhmm(x.plannedAt) === hhmm(d.plannedAt),
    )
    // 직접 넣은 약은 묶음 이름이 날짜('12/19 받은 약')로 같을 수 있어, 같은 때 둘 이상이면 약 이름으로 가른다
    const name = !twin
      ? ''
      : kidMeds
          .filter((m) => partsOf(d).some((p) => p.bundleId === m.bundle_id) && !m.deleted_at)
          .map((m) => String(m.name))
          .join(' · ') || String(bundles.find((b) => b.id === d.bundleId)?.name ?? '')
    // '아침 8:00 약' · 같은 때 둘 이상이면 '새벽 0:40 약(A약)'
    return `${slotName(d).replace(/ ?약$/, '')} ${hhmm(d.plannedAt)} 약${name ? `(${name})` : ''}`
  }
  // 대화 줄: 약 물음(지났거나 답한 것) + 말, 시각 순서 · 날짜 구분선
  const items: { at: number; day: string; key: string; node: ReactNode }[] = []
  for (const d of [...past.map((p) => p.dose), ...doses]) {
    const at = localToDate(d.plannedAt).getTime()
    if (!d.status && at > nowMs()) continue
    const o = occ.find((x) => x.id === d.id) ?? past.find((p) => p.dose === d)?.row
    items.push({
      at,
      day: localDay(d.plannedAt),
      key: `q-${d.id}`,
      node: (
        <div className="who asked">
          <img className="face" src={facePic} alt="" />
          <div className="bubble yo">{askName(d)} 먹을 시간이에요. 먹었어요?</div>
        </div>
      ),
    })
    if (d.status === 'taken' || d.status === 'not_taken') {
      const byKid = o?.entered_via === 'child_phone' || o?.entered_via === 'self'
      const when = hhmm(String(o?.taken_at ?? o?.updated_at ?? d.plannedAt))
      items.push({
        at: at + 1,
        day: localDay(d.plannedAt),
        key: `a-${d.id}`,
        node: (
          <div className="kid-answer">
            <div className="who">
              {byKid ? (
                <span className="face name">{kidName.slice(0, 2)}</span>
              ) : (
                // X7c(C-1 희성님 12/13 재결정): '엄마가 대신' 기록 옆에는 적은 보호자의 캐릭터 얼굴
                <PersonFace
                  person={String(o?.entered_by ?? app.me)}
                  face={faceOf(links, kid, String(o?.entered_by ?? app.me))}
                />
              )}
              <div className="bubble done">
                {d.status === 'taken' ? (byKid ? '✓ 먹었어요' : '✓ 먹였어요') : '안 먹어요'}
              </div>
            </div>
            <span className="stamp left">
              {byKid ? `${kidName} · ${when} · 아이 폰` : `${josa(byName(o?.entered_by), '가')} 대신 · ${when}`}
            </span>
          </div>
        ),
      })
    }
  }
  // 아이 폰에서 적은 아픈 곳(S5 · S6): 오른쪽 옅은 말풍선, 아주 많이면 여남이가 '{보호자}에게 알렸어요'
  for (const r of [...pastPains, ...pains]) {
    if (r.entered_via !== 'child_phone') continue
    const at = Date.parse(String(r.started_at)) || 0
    const word = WORDS.child3.find((w) => w.value === r.severity_word)?.label
    items.push({
      at,
      day: localDay(r.started_at),
      key: `p-${r.id}`,
      node: (
        <div className="kid-answer mine">
          <div className="bubble kid-pain">
            {sore(String(r.place_name)) ? `${josa(String(r.place_name), '가')} 아파요` : String(r.place_name)}
            {word ? ` · ${word}` : ''}
          </div>
          <span className="stamp">
            {kidName} · {hhmm(String(r.started_at))} · 아이 폰
          </span>
        </div>
      ),
    })
    if (r.severity_word === 'c_very')
      items.push({
        at: at + 1,
        day: localDay(r.started_at),
        key: `pa-${r.id}`,
        node: (
          <div className="who">
            <img className="face" src={facePic} alt="" />
            <div className="bubble yo">{call}에게 알렸어요</div>
          </div>
        ),
      })
  }
  for (const m of msgs) {
    if (placeAsk && isPlaceAsk(m)) {
      items.push({
        at: Date.parse(String(m.created_at)) || 0,
        day: localDay(m.created_at),
        key: String(m.id),
        node: (
          <Say past={m.state !== 'open'} ask={m.state === 'open'}>
            <PlaceAsk msg={m} canAnswer={can} />
          </Say>
        ),
      })
      continue
    }
    if (m.kind === 'question' || String(m.subject_key ?? '').startsWith('alert:risk:')) continue
    if (!lineVisible(m, app.me, kid)) continue
    const mine = m.sender_id === app.me
    const at = Date.parse(String(m.created_at)) || 0
    const cheer = m.kind === 'cheer'
    const said = {
      id: String(m.id),
      who: writerName(String(m.sender_id || kid)),
      at: m.created_at,
      text: String(m.body ?? ''),
    }
    const who = m.sender_kind === 'system' || m.sender_kind === 'yeonami' ? '' : writerName(String(m.sender_id))
    items.push({
      at,
      day: localDay(m.created_at),
      key: String(m.id),
      node:
        placeAsk && lineKindOf(m) === 'place_set' ? (
          <PlaceSet msg={m} edit={can ? props.places : undefined} />
        ) : m.sender_kind === 'system' ? (
          <p className="pill-note">
            {healthNote(m) ?? newsTitle(m.body)}
            {lineBy(m, kid, relationName)}
          </p>
        ) : mine || m.sender_kind === 'guardian' ? (
          <div className="kid-answer mine">
            <SaidBubble className={cheer ? 'bubble cheer' : 'bubble me'} said={said} hold={memos.hold}>
              {cheer ? '응원 · ' : ''}
              {String(m.body)}
            </SaidBubble>
            <span className="stamp">
              {who} · {hhmm(String(m.created_at))}
            </span>
          </div>
        ) : (
          <div className="kid-answer">
            <div className="who">
              <span className="face name">{kidName.slice(0, 2)}</span>
              {m.sender_kind === 'yeonami' ? (
                <div className="bubble yo">{String(m.body)}</div>
              ) : (
                <SaidBubble className="bubble yo" said={said} hold={memos.hold}>
                  {String(m.body)}
                </SaidBubble>
              )}
            </div>
            <span className="stamp left">
              {kidName} · {hhmm(String(m.created_at))} · 아이 폰
            </span>
          </div>
        ),
    })
  }
  items.push(...memoItems(memos, since, app.me, writerName))
  items.sort((a, b) => a.at - b.at)
  const chat: ReactNode[] = []
  let lastDay = ''
  for (const it of items) {
    if (it.day !== lastDay) {
      // 오늘만 있으면 구분선 없이(와이어프레임 F3), 지난 날이 섞이면 날마다 한 줄
      if (lastDay || it.day !== todayIso())
        chat.push(
          <div key={`day-${it.day}`} className="day-line">
            {it.day === todayIso() ? '오늘' : it.day === addDays(todayIso(), -1) ? '어제' : it.day.slice(5)}
          </div>,
        )
      lastDay = it.day
    }
    chat.push(<div key={it.key}>{it.node}</div>)
  }

  async function ackRisk() {
    if (!risk) return
    await app.store.write('chat_message', { id: risk.id, state: 'answered' })
    app.bump()
  }

  const riskCard = risk && (
    <div
      className={night ? 'risk-card night' : 'risk-card'}
      role="alert"
      data-testid={night ? 'screen-S6' : 'screen-S5'}
    >
      <b>
        {night && riskWord !== IMPORTANT
          ? `${josa(kidName, '가')} ${riskPlace ? `${josa(String(riskPlace.name), '가')} ` : ''}${riskWord ?? ''} 아프대요`
          : [kidName, riskPlace?.name, riskWord].filter(Boolean).join(' · ')}
      </b>
      <small>
        {hhmm(String(risk.created_at))} {josa(kidName, '가')} 적음{before}
      </small>
      {telHref(kidPhone) ? (
        <a className="btn warn" href={telHref(kidPhone)!}>
          {kidName}에게 전화하기
        </a>
      ) : null}
      <button className="btn" onClick={() => setSick(true)}>
        아플 때 카드 · 병원 · 119 번호
      </button>
    </div>
  )

  const foot = risk ? (
    <div className="room-foot">
      <button className="btn l primary" data-testid="F3-ack" onClick={ackRisk}>
        확인했어요
      </button>
      <p className="foot-note mid">
        {can
          ? '누르면 위 카드가 접히고 대신 적기 · 응원 보내기가 다시 보여요'
          : '누르면 위 카드가 접히고 응원 보내기가 다시 보여요'}
      </p>
    </div>
  ) : (
    <div className="room-foot">
      <div className="btn-row">
        {can && (
          <button className="btn l primary" data-testid="F3-record" onClick={() => setSheet('F3b')}>
            {kidName} 상태기록
          </button>
        )}
        <button className={can ? 'btn l' : 'btn l primary'} data-testid="F3-talk" onClick={() => setSheet('F4')}>
          대화하기
        </button>
      </div>
      {can && <p className="foot-note">상태기록은 &lsquo;{josa(call, '가')} 대신&rsquo;으로 남아요</p>}
    </div>
  )

  if (memos.pages.length) return <MemoPages memo={memos} canAsk={can} />
  if (sick && riskPlace) return <SickCardScreen place={riskPlace} person={kid} onBack={() => setSick(false)} />
  return (
    <Screen
      id={risk ? (night ? 'S6' : 'S5') : onMemos ? 'FM1' : 'F3'}
      topClass="room"
      className={night && risk ? 'chat-screen kid-room dark' : 'chat-screen kid-room'}
      lead={<Face />}
      title={
        <span className="room-title">
          <b>{title}</b>
          <small className="sub">아이 폰 대화를 함께 보는 중</small>
        </span>
      }
      right={
        <button
          className="icon-btn"
          aria-label={`${kidName} 폰 설정`}
          data-testid="F3-settings"
          onClick={props.settings}
        >
          <CIcon name="gear" className="cic-28" />
        </button>
      }
      onBack={props.onBack}
      head={
        !risk && (
          <>
            <MemoTabs memo={memos} />
            {onMemos ? (
              <MemoSafe memo={memos} />
            ) : (
              <div className="band" data-testid="F3-band">
                <span>오늘</span>
                <span>약 {countDone(doses)}</span>
                <span>아픈 곳 {pains.length}</span>
                {next && (
                  <span className="strong">
                    다음 {slotName(next).replace(' 약', '')} {hhmm(next.movedAt ?? next.plannedAt)}
                  </span>
                )}
              </div>
            )}
          </>
        )
      }
      bottom={onMemos ? <MemoFoot memo={memos} /> : foot}
    >
      {riskCard}
      {onMemos ? (
        <MemoList memo={memos} />
      ) : (
        <div className="chat-flow" data-testid="F3-chat">
          {chat}
          {/* SC17 알림 받기 안내(설계 v4.0 3장): 보호자 폰에서 한 번씩 */}
          <RoleGuide msgs={msgs} changeAlerts={() => props.alerts?.()} seePeople={() => props.alerts?.()} />
          {next && !risk && (
            <p className="pill-note">
              ⏱ {slotName(next)}은 {hhmm(next.movedAt ?? next.plannedAt)}에 {kidName}에게 물어볼게요
            </p>
          )}
        </div>
      )}
      <HeldSheet memo={memos} />
      {sheet === 'F3b' && (
        <ProxySheet kid={kid} kidName={kidName} call={call} doses={doses} onClose={() => setSheet(null)} />
      )}
      {sheet === 'F4' && (
        <CheerSheet
          kid={kid}
          kidName={kidName}
          onClose={() => setSheet(null)}
          edit={() => {
            setSheet(null)
            props.phrases()
          }}
        />
      )}
    </Screen>
  )
}

/**
 * F3b 하늘이 상태기록(대신 답하기): 답 안 한 약 물음 하나 → 먹였어요(2/3) · 안 먹어요(1/3, 놓침과 따로) ·
 * 다시알림 10 · 20 · 30분 · 직접(시각). F3c 시간 바꾸기 시트는 이 안으로 합쳐 지움(v0.85).
 */
export function ProxySheet(props: {
  kid: string
  kidName: string
  call: string
  doses: Dose[]
  onClose: () => void
  /** GM2 줄의 '대신 적기': 그 회차 */
  doseId?: string
  /** GR1: 같은 시트에서 아픈 곳도 대신 적기 */
  onPain?: () => void
}) {
  const app = useApp()
  const picked = props.doseId ? props.doses.find((d) => d.id === props.doseId) : undefined
  const open =
    picked ??
    props.doses.find(
      (d) => (!d.status || d.status === 'postponed') && localToDate(d.plannedAt).getTime() <= nowMs() + earlyMs(),
    )
  const [mins, setMins] = useState(10)
  // '직접 ›' → TP1 시각 고르기(다시 물을 시각, 와이어프레임 B4 v4.7 F3b)
  const [pick, setPick] = useState(false)
  const nd = nowDate()
  const nowHm = `${String(nd.getHours()).padStart(2, '0')}:${String(nd.getMinutes()).padStart(2, '0')}`
  async function act(a: 'taken' | 'not_taken' | 'later', minutes?: number) {
    if (!open) return
    await answerAll(app.store, open, a, { personId: props.kid, minutes })
    app.bump()
    props.onClose()
  }
  function laterAt(hm: string) {
    const [h, m] = hm.split(':').map(Number)
    const t = nowDate()
    t.setHours(h, m, 0, 0)
    if (t.getTime() <= nowMs()) t.setDate(t.getDate() + 1)
    return act('later', Math.max(1, minutesUntil(t.getTime(), nowMs())))
  }
  return (
    <Sheet title={`${props.kidName} 상태기록`} onClose={props.onClose} screenId="F3b">
      {open ? (
        <>
          <div className="card">
            <span className="title">
              {hhmm(open.plannedAt)} 물음 · {slotName(open)} 먹었어요?
            </span>
            <span className="meta">{josa(props.kidName, '가')} 아직 답하지 않았어요</span>
          </div>
          <div className="proxy-row">
            <button className="btn l primary" data-testid="F3b-taken" onClick={() => act('taken')}>
              먹였어요
            </button>
            <button className="btn l" data-testid="F3b-skip" onClick={() => act('not_taken')}>
              안 먹어요
            </button>
          </div>
          <p className="label">
            다시알림 <small>({mins}분 뒤)</small>
          </p>
          <div className="proxy-later">
            {[10, 20, 30].map((m) => (
              <button
                key={m}
                className={mins === m ? 'btn s primary' : 'btn s'}
                data-testid={`F3b-later-${m}`}
                onClick={() => (setMins(m), act('later', m))}
              >
                {m}분
              </button>
            ))}
            <button className="btn s" data-testid="F3b-later-pick" onClick={() => setPick(true)}>
              직접 ›
            </button>
          </div>
          {pick && (
            <TimeSheet
              title="몇 시에 다시 물을까요?"
              value={fromMin(Math.ceil((toMin(nowHm) + 30) / 5) * 5)}
              onClose={() => setPick(false)}
              onPick={(t) => {
                setPick(false)
                void laterAt(t)
              }}
            />
          )}
          <p className="field-hint">&lsquo;{josa(props.call, '가')} 대신&rsquo;으로 남아요</p>
        </>
      ) : (
        <p className="sub">지금 답할 약 물음이 없어요</p>
      )}
      {props.onPain && (
        <button className="btn" data-testid="F3b-pain" onClick={props.onPain}>
          아픈 곳 대신 적기 ›
        </button>
      )}
    </Sheet>
  )
}

/** F4 응원 보내기(대화하기): 응원 문구 고르기 또는 직접 쓰기 → 아이 폰 K8 */
export function CheerSheet(props: { kid: string; kidName: string; onClose: () => void; edit: () => void }) {
  const app = useApp()
  const cheers = usePhrases(props.kid, 'cheer').texts
  const denied = useWriteState(props.kid) === 'no'
  const room = useRows('chat_room', { person_id: props.kid, kind: 'family' })[0]
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  async function send() {
    const body = text.trim() || picked
    if (!room || !body) return
    await app.store.write('chat_message', {
      id: newId(),
      person_id: props.kid,
      room_id: room.id,
      sender_kind: 'guardian',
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
    <Sheet title={`${props.kidName}에게 응원`} onClose={props.onClose} screenId="F4" className="cheer-sheet">
      {!denied && (
        <button className="cheer-edit" onClick={props.edit}>
          응원 문구 고치기 ›
        </button>
      )}
      <div className="chips">
        {cheers.map((t, i) => (
          <button
            key={t}
            className={picked === t ? 'chip on' : 'chip'}
            data-testid={`F4-cheer-${i}`}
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
        data-testid="F4-write"
        maxLength={100}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="proxy-row">
        <button className="btn l" onClick={props.onClose}>
          취소
        </button>
        <button className="btn l primary" data-testid="F4-send" disabled={!text.trim() && !picked} onClick={send}>
          보내기
        </button>
      </div>
      <p className="field-hint">{props.kidName} 폰에 말풍선과 소리로 가요</p>
    </Sheet>
  )
}

const IMPORTANT = '중요 증상'
/** 위험 카드에 쓰는 말: 아이 '아주 많이' · 어르신 '많이' · 어른 '극심 5/5'. 세기 없이 시작한 중요 증상은 '중요 증상' */
export const painWord = (r: Row): string =>
  WORDS.child3.find((w) => w.value === r.severity_word)?.label ??
  (r.severity === null || r.severity === undefined ? (r.timer_started_at ? IMPORTANT : '') : sev(r))

/** S5 · S6 · GM2: 아직 확인하지 않은 '아주 많이' 소식(하루 안)과 그 기록 · 곳 · 조금 전 같은 곳 기록 */
export function useRisk(msgs: Row[], pains: Row[]) {
  const risk = [...msgs]
    .reverse()
    .find(
      (m) =>
        String(m.subject_key ?? '').startsWith('alert:risk:') &&
        m.state !== 'answered' &&
        nowMs() - Date.parse(String(m.created_at)) < 86_400_000,
    )
  const riskRec = useRows('symptom_record', risk ? { id: String(risk.subject_key).split(':')[2] } : null)[0] as
    Row | undefined
  const riskPlace = useRows('symptom_place', riskRec ? { id: riskRec.place_id } : null)[0] as Row | undefined
  const riskWord = riskRec ? painWord(riskRec) : ''
  // 같은 곳을 조금 전에도 적었으면 함께 보여 준다(와이어프레임 '10분 전에도 배 · 많이')
  const at = (r: Row) => Date.parse(String(r.started_at))
  const prev = riskRec
    ? pains
        .filter((p) => p.id !== riskRec.id && p.place_id === riskRec.place_id && at(p) < at(riskRec))
        .sort((a, b) => at(b) - at(a))[0]
    : undefined
  const prevWord = prev ? painWord(prev) : ''
  const before =
    prev && riskRec
      ? ` · ${Math.max(1, Math.round((at(riskRec) - at(prev)) / 60_000))}분 전에도 ${String(riskRec.place_name)} · ${prevWord ?? ''}`
      : ''
  return { risk, riskRec, riskPlace, riskWord, before }
}

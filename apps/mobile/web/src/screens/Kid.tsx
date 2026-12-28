import { KidUpdateLine } from '../ui/UpdateLine'
import { liveItems } from '../data/medDraft'
import { askedItems } from '../data/medPeriod'
import { Capacitor } from '@capacitor/core'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLeaveLock } from '../app/useLeaveLock'
import { takeLockAlarm } from '../app/phoneOpen'
import { LockWait } from '../ui/LockWait'
import { getFor, setFor } from '../app/personKeys'
import { nameOf, RECENT, useApp, useRows, useWriterName } from '../app/context'
import { addDays, hhmm, localDay, localToDate } from '../app/time'
import type { Row } from '../bridge/core'
import { madeAt } from '../data/painCheck'
import { ETC, inOrder } from '../data/places'
import { shown } from '../data/rows'
import { sore } from '../app/placeWords'
import { placePickOn } from '../app/switches'
import { usePlaceBook } from './Places'
import { newId, todayIso } from '../data/store'
import { markRead } from '../data/reads'
import { earlyMs, snoozeDefault } from '../data/settings'
import { useBack } from '../ui/back'
import { Screen } from '../ui/kit'
import { MoodPic } from '../ui/yeonami'
import { faceOf, PersonFace } from '../ui/faces'
import facePic from '../assets/yeonami/face.webp'
import { useSpeak } from '../ui/Listen'
import helloPic from '../assets/yeonami/hello.webp'
import napPic from '../assets/yeonami/nap.webp'
import standPic from '../assets/yeonami/stand.webp'
import thumbsPic from '../assets/yeonami/thumbs.webp'
import { WORDS } from './Body'
import { PAIN_FACES, SeverityHelp } from '../ui/SeverityHelp'
import { dosesUnknown, slotName, useDoses } from './Dose'
import {
  freeTextOn,
  GROUP_MAX,
  groupOf,
  SEND_GROUPS,
  usePersonSetting,
  usePhrases,
  type SendGroup,
} from './KidSettings'
import { josa, ro } from '../app/josa'
import { now as nowMs, nowDate } from '../app/clock'

const PICS = { hello: helloPic, stand: standPic, thumbs: thumbsPic }
type Pic = keyof typeof PICS

/** 아이 폰 머리(와이어프레임 B4 v4.5 · 디자인 가이드 4-5 '아이'): 여남이 왼쪽 + 말풍선 바로 오른쪽 + ♪ */
function KidHead(props: {
  pic: Pic
  say: ReactNode
  size?: 'tall' | 'short'
  face?: 'k150' | 'k190' | 'k200'
  sound?: ReactNode
  spark?: boolean
}) {
  return (
    <div className={props.size ? `kid-head ${props.size}` : 'kid-head'}>
      <div className="say">{props.say}</div>
      {props.sound}
      <img className={props.face ? `face ${props.face}` : 'face'} src={PICS[props.pic]} alt="여남이" />
      {props.spark && (
        <>
          <span className="spark" aria-hidden>
            ✦
          </span>
          <span className="spark sm" aria-hidden>
            ✦
          </span>
        </>
      )}
    </div>
  )
}

/** 사람 아이콘(아파요) */
const PersonIcon = () => (
  <svg aria-hidden width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
    <circle cx="12" cy="6.5" r="3" />
    <path d="M5 20.5c0-4.4 3.1-7.5 7-7.5s7 3.1 7 7.5" strokeLinecap="round" />
    <circle cx="14.5" cy="16.5" r="1.2" fill="currentColor" stroke="none" />
  </svg>
)
const PillIcon = () => (
  <svg aria-hidden width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
    <rect x="3" y="8" width="18" height="8" rx="4" transform="rotate(-35 12 12)" />
    <path d="M9.6 8.6l4.8 6.8" />
  </svg>
)
const GearIcon = () => (
  <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
    <path d="M18.73 10.49 L20.89 10.57 L20.89 13.43 L18.73 13.51 L17.83 15.70 L19.30 17.27 L17.27 19.30 L15.70 17.83 L13.51 18.73 L13.43 20.89 L10.57 20.89 L10.49 18.73 L8.30 17.83 L6.73 19.30 L4.70 17.27 L6.17 15.70 L5.27 13.51 L3.11 13.43 L3.11 10.57 L5.27 10.49 L6.17 8.30 L4.70 6.73 L6.73 4.70 L8.30 6.17 L10.49 5.27 L10.57 3.11 L13.43 3.11 L13.51 5.27 L15.70 6.17 L17.27 4.70 L19.30 6.73 L17.83 8.30 Z" />
    <circle cx="12" cy="12" r="2.8" />
  </svg>
)

/** 날짜 구분선 글자: 오늘 · 어제 · 12월 5일 */
function dayLabel(day: string): string {
  const today = todayIso()
  if (day === today) return '오늘'
  if (day === addDays(today, -1)) return '어제'
  const [, m, d] = day.split('-').map(Number)
  return `${m}월 ${d}일`
}

/**
 * 아이 폰(B5 묶음 7): K4 대화창이 첫 화면. 약 시간이면 K2(먹었어요 · 조금 뒤에) → K3 칭찬.
 * 아파요 → K5 곳 → K6 조금·많이·아주 많이 → K7 알렸어요. ＋ → K4p 보낼 말. 설정은 없음(보호자가 F5에서).
 */
/** I-016: 곳에 맞는 물음(열은 '나요', 어지러움·피곤함은 그 느낌으로) */
export function howMuch(place: string, kid = place): string {
  const name = place.trim()
  if (kid === '다른 곳') return '얼마나 아파요?'
  if (name === '열') return '열이 얼마나 나요?'
  if (name === '어지러움' || name === '어지러워요') return '얼마나 어지러워요?'
  if (name === '피곤함' || name === '피곤해요') return '얼마나 피곤해요?'
  if (name === '메스꺼움' || name === '속이 메스꺼워요') return '얼마나 메스꺼워요?'
  // '속이 울렁거려요' → '얼마나 속이 울렁거려요?'
  if (kid !== place && kid.endsWith('요')) return `얼마나 ${kid}?`
  return `${josa(name, '가')} 얼마나 아파요?`
}

export function KidShell() {
  const app = useApp()
  const me = app.me!
  const doses = useDoses()
  const pickOn = placePickOn()
  const allPlaces = useRows('symptom_place', { person_id: me }, 'sort_order')
  const places = (pickOn ? inOrder(allPlaces) : allPlaces).filter(shown)
  // 아픈 곳 고르기(명세 v4.110 K5): 아이 말로 보이고, 기록에는 어른 말이 남는다
  const { book } = usePlaceBook(me)
  const kidSay = (name: unknown) =>
    !pickOn ? String(name) : name === ETC ? '다른 곳' : (book?.word(name)?.kid ?? String(name))
  const family = useRows('chat_room', { person_id: me, kind: 'family' })[0]
  const msgs = [...useRows('chat_message', family ? { room_id: family.id } : null, 'created_at desc', RECENT)].reverse()
  const occ = useRows('dose_occurrence', { person_id: me })
  const links = useRows('care_link', { person_id: me })
  const lastMsg = msgs.length ? String(msgs[msgs.length - 1].id) : ''
  useEffect(() => {
    markRead(app.store, family, me).catch(() => undefined)
  }, [app.store, me, family, lastMsg])
  const { refresh } = app
  useEffect(() => {
    void refresh()
  }, [refresh])
  // 사람 판(디자인 가이드 4-6): 아이 폰은 큰 버튼 72
  useEffect(() => {
    const root = document.documentElement
    root.dataset.persona = 'kid'
    return () => void delete root.dataset.persona
  }, [])
  const [step, setStep] = useState<'K4' | 'K3' | 'K5' | 'K6' | 'K7' | 'K4p' | 'K10' | 'F6'>('K4')
  // 폰 뒤로 버튼: 세기 고르기 → 아픈 곳, 그 밖 → 첫 화면, 첫 화면이면 앱을 뒤로
  useBack(() => {
    if (step === 'K4') return false
    setStep(step === 'K6' ? 'K5' : 'K4')
    return true
  }, 0)
  // D-098: 아픈 곳 고르기(K5 · K6)는 화면 수준(1)에서 따로 받는다 — 다른 틀의 처리기보다 먼저
  const hurtStep = step === 'K5' || step === 'K6'
  useBack(
    hurtStep
      ? () => {
          setStep(step === 'K6' ? 'K5' : 'K4')
          return true
        }
      : undefined,
  )
  // 적기 칸에서 바로 아파요를 누르면 자판이 남아 첫 뒤로를 자판이 먹는다 → K5로 갈 때 자판을 닫는다
  useEffect(() => {
    if (hurtStep) (document.activeElement as HTMLElement | null)?.blur?.()
  }, [hurtStep])
  const setting = usePersonSetting(me)
  const free = freeTextOn(setting?.child_free_text)
  const sendRows = sendRowsOf(usePhrases(me, 'send').rows)
  const replies = usePhrases(me, 'reply').texts
  const [place, setPlace] = useState<string | null>(null)
  const [took, setTook] = useState<{ slot: string; at: string } | null>(null) // D-043 K3 '✓ 아침 약 | 8:41 먹었어요'
  const [level, setLevel] = useState('c_little') // K6 기본으로 '조금'을 골라 둠(v0.85)
  const [draft, setDraft] = useState('')
  const [sent, setSent] = useState<{ what: string; place: string; at: string } | null>(null) // D-048 K7 무엇을 언제 보냈는지
  const [focusWrite, setFocusWrite] = useState(false) // K8 '다른 말 적기' → K4 적기 칸
  const typedAt = useRef(0)
  const now = nowDate()
  // 약 시간(예정 1시간(early_record_hours) 전부터) 또는 미룬 시각이 지났고 아직 답이 없으면 K2
  const due = doses.find(
    (d) =>
      // 네이티브는 답하지 않은 약의 status를 빼고 보낸다(undefined) — null과 같이 본다
      ((d.status ?? null) === null && localToDate(d.plannedAt).getTime() - now.getTime() < earlyMs()) ||
      (d.status === 'postponed' && d.movedAt && Date.parse(d.movedAt) <= now.getTime()),
  )
  const next = doses.find((d) => d.status !== 'taken' && d.status !== 'not_taken')
  const cheer = [...msgs].reverse().find((m) => m.kind === 'cheer')
  const guardian = useGuardianName(me)

  // ♪ 여남이 목소리(F5 · K10): 소리 없이면 ♪를 숨긴다. 폰 음성 기능이 없는 APK는 웹 음성으로 읽는다
  const voice = String(setting?.child_voice ?? 'sound')
  const speak = useSpeak()
  const Sound = (p: { text: string; className?: string }) =>
    voice === 'off' ? null : (
      <button className={p.className ?? 'sound'} aria-label="소리로 듣기" onClick={() => speak(p.text)}>
        ♪
      </button>
    )
  // K2L 잠금 화면 알람: 잠금 화면 위 약 알림으로 열리면 그 회차를 크게(보호자가 F5에서 켬)
  const [lockOcc, setLockOcc] = useState<string | null>(() =>
    // 캡처(?demo)만: 잠금 화면 모습을 찍으려고 첫 답 안 한 회차를 띄운다
    /[?&]demo\b/.test(window.location.search) && localStorage.getItem('dana.demoLock') ? 'next' : null,
  )
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const take = () => {
      if (document.visibilityState === 'hidden') return
      void takeLockAlarm().then((id) => id && setLockOcc(id))
    }
    take()
    document.addEventListener('visibilitychange', take)
    return () => document.removeEventListener('visibilitychange', take)
  }, [])

  // K1 처음 열 때 한 번
  const [intro, setIntro] = useState(() => !getFor('dana.kidIntro', me))
  // R7 K1 부르는 말: 처음 소개를 열 때 한 번 받아 보호자 부르는 말이 오면 바로 다시 그림
  useEffect(() => {
    if (intro) void app.refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // K8 새 응원(하루 안, 아직 안 본 것)
  const [cheerSeen, setCheerSeen] = useState(() => getFor('dana.cheerSeen', me))
  const newCheer =
    cheer && cheer.id !== cheerSeen && nowMs() - Date.parse(String(cheer.created_at)) < 86_400_000 ? cheer : null
  const markCheer = () => {
    if (!cheer) return
    setFor('dana.cheerSeen', me, String(cheer.id))
    setCheerSeen(String(cheer.id))
  }

  // K7 뒤 다시 묻기(B5-1): 아이 폰에서 적은 기록마다 간격 × 1·2번째. 답은 가족 방에 한 줄로 남긴다
  const recent = useRows('symptom_record', { person_id: me, entered_via: 'child_phone' }, 'created_at desc', 5)
  const mine = useRows('chat_message', { person_id: me }, 'created_at desc', 200)
  const answered = new Set(mine.map((m) => String(m.subject_key ?? '')).filter((k) => k.startsWith('recheck:')))
  const gap = Number(setting?.recheck_interval_min ?? snoozeDefault()) * 60_000
  const recheck = recent
    .flatMap((r) => {
      const at = madeAt(r)
      if (!at || now.getTime() - at > 3 * 3_600_000 || answered.has(`recheck:${r.id}:done`)) return []
      // 늦게 답한 것은 그 앞 차례도 답한 셈(두 번째에 답하면 첫 번째는 다시 묻지 않음)
      const last = answered.has(`recheck:${r.id}:2`) ? 2 : answered.has(`recheck:${r.id}:1`) ? 1 : 0
      return [1, 2]
        .filter((k) => k > last && now.getTime() >= at + gap * k)
        .slice(-1)
        .map((k) => ({ r, k }))
    })
    .at(0)
  async function answerRecheck(r: Row, k: number, answer: '나아졌어요' | '그대로예요' | '더 아파요') {
    if (!family) return
    await app.store.write('chat_message', {
      id: newId(),
      person_id: me,
      room_id: family.id,
      sender_kind: 'person',
      sender_id: me,
      kind: 'send_phrase',
      subject_key: `recheck:${r.id}:${answer === '그대로예요' ? k : 'done'}`,
      body: `${String(r.place_name)} · 지금은 ${answer}`,
      quiet: false,
      created_at: nowDate().toISOString(),
    })
    app.bump()
    if (answer === '더 아파요') {
      setPlace(String(r.place_id))
      setStep('K6')
    }
  }

  // F22 두 번 누름 막기: 보내는 동안·같은 말 3초 안에는 다시 보내지 않는다
  const sending = useRef<{ body: string; at: number } | null>(null)
  async function send(kind: 'send_phrase' | 'memo', body: string) {
    if (!family) return
    const last = sending.current
    if (last && last.body === body && nowMs() - last.at < 3000) return
    sending.current = { body, at: nowMs() }
    await app.store.write('chat_message', {
      id: newId(),
      person_id: me,
      room_id: family.id,
      sender_kind: 'person',
      sender_id: me,
      kind,
      body,
      quiet: false,
      created_at: nowDate().toISOString(),
    })
    app.bump()
  }

  async function pain(word: string) {
    const p = places.find((x) => x.id === place)!
    const w = WORDS.child3.find((x) => x.value === word)!
    await app.store.write('symptom_record', {
      id: newId(),
      person_id: me,
      place_id: p.id,
      place_name: String(p.name),
      severity: w.n,
      severity_word: w.value,
      started_at: nowDate().toISOString(),
      local_date: todayIso(),
      duration_unknown: false,
      entered_by: me,
      entered_via: 'child_phone',
      created_at: nowDate().toISOString(),
    })
    app.bump()
    const name = p.name === ETC ? kidSay(ETC) : String(p.name)
    // D-048 K7 보낸 줄(v0.85 문장): '배가 아주 많이 아팠어요' · '14:20 · 엄마에게 보냄'
    setSent({ what: hurtLine(name, w.label), place: name, at: hhmm(nowDate().toISOString()) })
    setLevel('c_little')
    setStep('K7')
  }

  // K2 약 정보 줄(B4): 무엇을 얼마나 · 언제, 어제 같은 때 기록
  const dueItems = useRows('schedule_item', due ? { schedule_id: due.scheduleId } : null)
  const myMeds = useRows('medication', { person_id: me })
  const myBundles = useRows('med_bundle', { person_id: me })
  const myPauses = useRows('med_pause', { person_id: me })
  const dueDay = due?.plannedAt.slice(0, 10) ?? ''
  const dueMeds = due
    ? askedItems(liveItems(dueItems, myMeds, dueDay), myMeds, myBundles, myPauses, dueDay)
        .map((i) => {
          const m = myMeds.find((x) => x.id === i.medication_id)
          return m ? `${String(m.shape || m.name)} ${Number(i.amount ?? m.amount)}${String(m.unit ?? '')}` : ''
        })
        .filter(Boolean)
        .join(' · ')
    : ''
  const dueInfo = due ? [dueMeds, hhmm(due.movedAt ?? due.plannedAt)].filter(Boolean).join(' · ') : ''
  const [yesterday, setYesterday] = useState<string>('')
  const dueSlot = due?.slot ?? null
  useEffect(() => {
    if (!dueSlot) return
    let live = true
    app.store
      .doses(addDays(todayIso(), -1), me)
      .then((ds) => {
        const d = ds.find((x) => x.slot === dueSlot)
        if (live && d) setYesterday(`어제 ${slotName(d)} · ${d.status === 'taken' ? '먹었어 ✓' : '기록이 없어'}`)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [app.store, me, dueSlot])

  const lockDose =
    lockOcc && !intro ? (lockOcc === 'next' ? (due ?? next) : doses.find((d) => d.id === lockOcc)) : undefined
  // 다른 자리에서 이미 답한 회차면 닫는다. 닫히면 앱이 잠금 위에 남지 않게(D-1226-60)
  const lockDone = lockDose?.status === 'taken' || lockDose?.status === 'not_taken'
  useEffect(() => {
    if (lockDone) setLockOcc(null)
  }, [lockDone])
  useLeaveLock(Boolean(lockOcc))
  async function took1(d: NonNullable<typeof due>) {
    await app.store.answer(d.id, 'taken', { personId: me })
    setTook({ slot: slotName(d), at: hhmm(nowDate().toISOString()) })
    setLockOcc(null)
    app.bump()
    setStep('K3')
  }
  async function later(d: NonNullable<typeof due>) {
    await app.store.answer(d.id, 'later', {
      minutes: Number(setting?.recheck_interval_min ?? snoozeDefault()),
      personId: me,
    })
    setLockOcc(null)
    app.bump()
  }

  // K2L 잠금 화면 알람(어두운 바탕, 잠금을 풀지 않고 답함)
  if (lockOcc && !intro && !lockDose) return <LockWait onClose={() => setLockOcc(null)} />
  if (lockDose && !lockDone)
    return (
      <div className="kid-lock" data-testid="screen-K2L" role="dialog" aria-label="약 시간 알람">
        <p className="clock">{hhmm(nowDate().toISOString())}</p>
        <p className="date">{`${nowDate().getMonth() + 1}월 ${nowDate().getDate()}일 ${'일월화수목금토'[nowDate().getDay()]}요일`}</p>
        <div className="pic">
          <img src={helloPic} alt="여남이" />
        </div>
        <p className="q">{slotName(lockDose)} 먹었어요?</p>
        {dueMeds && <p className="what">{dueMeds}</p>}
        <div className="acts">
          <button className="btn l primary" data-testid="K2L-took" onClick={() => took1(lockDose)}>
            먹었어요
          </button>
          <button className="btn l ghost" data-testid="K2L-later" onClick={() => later(lockDose)}>
            조금 뒤에
          </button>
          <p className="foot-note">잠금을 풀지 않고 답해요 · 여남이 목소리는 {josa(guardian, '가')} 정한 대로</p>
        </div>
      </div>
    )

  // D-082: 처음 이은 아이 폰은 약 시각이어도 K1 소개를 먼저(시작하기 뒤 K2)
  if (due && step === 'K4' && !intro)
    return (
      <KidScreen id="K2">
        <KidHead
          pic="hello"
          size="tall"
          face="k190"
          say={
            <>
              {slotName(due)}
              <br />
              먹었어요?
            </>
          }
          sound={<Sound text={`${slotName(due)} 먹었어요?`} />}
        />
        <div className="kid-card">
          {slotName(due)}
          <small>{dueInfo}</small>
        </div>
        <div className="kid-foot">
          <button data-testid="K2-took" className="btn l primary" onClick={() => took1(due)}>
            먹었어요
          </button>
          <button data-testid="K2-later" className="btn l" onClick={() => later(due)}>
            조금 뒤에
          </button>
          {yesterday && <p className="foot-note">{yesterday}</p>}
        </div>
      </KidScreen>
    )

  if (recheck && step === 'K4' && !intro)
    return (
      <KidScreen id="K2r">
        <KidHead
          pic="stand"
          size="tall"
          face="k190"
          say={
            <>
              {josa(recheck.r.place_name, '는')}
              <br />
              지금 어때요?
            </>
          }
          sound={<Sound text={`${josa(recheck.r.place_name, '는')} 지금 어때요?`} />}
        />
        <div className="kid-foot">
          {(['나아졌어요', '그대로예요', '더 아파요'] as const).map((a) => (
            <button
              key={a}
              className={a === '더 아파요' ? 'btn l primary' : 'btn l'}
              onClick={() => answerRecheck(recheck.r, recheck.k, a)}
            >
              {a}
            </button>
          ))}
          <p className="foot-note">누르면 {guardian}에게도 보여요</p>
        </div>
      </KidScreen>
    )

  if (newCheer && step === 'K4' && !intro)
    return (
      <KidScreen id="K8">
        <KidHead
          pic="thumbs"
          size="tall"
          face="k190"
          say={
            <>
              {josa(guardian, '가')}
              <br />
              응원을 보냈어요
            </>
          }
          sound={<Sound text={`${josa(guardian, '가')} 응원을 보냈어요. ${String(newCheer.body)}`} />}
        />
        <div className="kid-card cheer">
          {String(newCheer.body)} <small>· {guardian}</small>
        </div>
        <div className="kid-foot">
          <p className="kid-reply-label">{guardian}에게 답하기</p>
          <div className="kid-replies" data-testid="K8-grid">
            {replies.slice(0, 4).map((t, i) => (
              <button
                key={t}
                className={i === 0 ? 'btn primary' : 'btn'}
                onClick={async () => {
                  await send('send_phrase', t)
                  markCheer()
                }}
              >
                {t}
              </button>
            ))}
          </div>
          {free ? (
            <button
              className="link small"
              data-testid="K8-write"
              onClick={() => {
                markCheer()
                setFocusWrite(true)
              }}
            >
              다른 말 적기
            </button>
          ) : (
            <button className="link small" onClick={markCheer}>
              다음에 답할게요
            </button>
          )}
        </div>
      </KidScreen>
    )

  if (intro && step === 'K4')
    return (
      <KidScreen id="K1">
        <KidHead
          pic="hello"
          say={
            <>
              안녕하세요!
              <br />
              나는 여남이예요
            </>
          }
          sound={
            <Sound
              text={`안녕하세요! 나는 여남이예요. 이제부터 약 먹는 것도 아픈 곳도 같이 챙길게요. 아프면 아파요를 눌러요. ${josa(guardian, '가')} 바로 알아요.`}
            />
          }
        />
        <p className="kid-lead">
          이제부터 약 먹는 것도
          <br />
          아픈 곳도 같이 챙길게요
        </p>
        <div className="kid-info">
          <div>
            <span className="ico">
              <PillIcon />
            </span>
            <span>
              약 먹을 때가 되면
              <br />
              내가 먼저 물어볼게요
            </span>
          </div>
          <div>
            <span className="ico">
              <PersonIcon />
            </span>
            <span>
              아프면 <b>아파요</b>를 눌러요
              <br />
              {josa(guardian, '가')} 바로 알아요
            </span>
          </div>
          <div>
            <span className="ico">♪</span>
            <span>
              글자가 어려우면 ♪를 눌러요
              <br />
              소리로 읽어 줄게요
            </span>
          </div>
        </div>
        <div className="kid-foot">
          <button
            data-testid="K1-start"
            className="btn l primary"
            onClick={async () => {
              setFor('dana.kidIntro', me, '1')
              setIntro(false)
              // 아이 폰에는 더보기가 없어서 여기서 알림 허락을 한 번 묻는다(약 시간 알림·다시 묻기)
              const st = await app.store.alarmStatus().catch(() => null)
              if (st && !st.notifications) await app.store.requestPermission('notifications').catch(() => undefined)
            }}
          >
            좋아요, 같이 해요
          </button>
          <p className="foot-note">{guardian}도 이 대화를 같이 봐요</p>
        </div>
      </KidScreen>
    )

  switch (step) {
    case 'K3':
      return (
        <KidScreen id="K3">
          <KidHead pic="thumbs" size="tall" face="k200" spark say="잘했어요!" sound={<Sound text="잘했어요!" />} />
          {took && (
            <div className="kid-card done">
              ✓ {took.slot}
              <small>{took.at} 먹었어요</small>
            </div>
          )}
          <div className="kid-foot">
            <button data-testid="K3-ok" className="btn l primary" onClick={() => setStep('K4')}>
              확인
            </button>
          </div>
        </KidScreen>
      )
    case 'K5':
      return (
        <KidScreen id="K5">
          <KidHead pic="stand" size="short" face="k150" say="어디가 아파요?" />
          <div className="kid-pick grid">
            {places.map((p) => (
              <button
                data-testid={`K5-place-${p.id}`}
                key={p.id}
                className="btn l"
                onClick={() => {
                  setPlace(p.id)
                  setLevel('c_little')
                  setStep('K6')
                }}
              >
                {kidSay(p.name)}
              </button>
            ))}
          </div>
          <div className="kid-foot">
            <button className="btn l" onClick={() => setStep('K4')}>
              괜찮아요
            </button>
          </div>
        </KidScreen>
      )
    case 'K6': {
      const p = places.find((x) => x.id === place)
      return (
        <KidScreen id="K6">
          <KidHead pic="stand" size="short" face="k150" say={howMuch(String(p?.name ?? ''), kidSay(p?.name ?? ''))} />
          <div className="kid-pick pain">
            <SeverityHelp kid />
            {WORDS.child3.map((w, i) => (
              <button
                data-testid={`K6-level-${w.value}`}
                key={w.value}
                aria-pressed={level === w.value}
                className={`pain-card p${i + 1}${level === w.value ? ' on' : ''}`}
                onClick={() => setLevel(w.value)}
              >
                <img src={PAIN_FACES[i]} alt="" />
                <span>
                  {i + 1} {w.label}
                </span>
                {level === w.value && <i aria-hidden>✓</i>}
              </button>
            ))}
            <p className="why">고르고 확인을 누르면 {guardian}에게 바로 알려요</p>
          </div>
          <div className="kid-foot">
            <button data-testid="K6-ok" className="btn l primary" onClick={() => pain(level)}>
              확인
            </button>
            <button className="link small" onClick={() => setStep('K5')}>
              ‹ 다시 고를게요
            </button>
          </div>
        </KidScreen>
      )
    }
    case 'K7':
      return (
        <KidScreen id="K7">
          <KidHead
            pic="stand"
            size="tall"
            face="k190"
            say={
              <>
                {guardian}에게
                <br />
                알렸어요
              </>
            }
            sound={
              <Sound
                text={`${guardian}에게 알렸어요. ${sent ? `${sent.what}. ` : ''}조금 뒤에 지금은 어떤지 다시 물어볼게요`}
              />
            }
          />
          {sent && (
            <div className="kid-card sent" data-testid="K7-sent">
              <b>{sent.what}</b>
              <small>
                {sent.at} · {guardian}에게 보냄
              </small>
            </div>
          )}
          <p className="kid-note">조금 뒤에 {sent ? josa(sent.place, '가') : '지금'} 어떤지 다시 물어볼게요</p>
          <div className="kid-foot">
            <button data-testid="K7-ok" className="btn l primary" onClick={() => setStep('K4')}>
              알았어요
            </button>
          </div>
        </KidScreen>
      )
    case 'K10':
      return <KidSettingsScreen me={me} guardian={guardian} setting={setting} onBack={() => setStep('K4')} />
  }

  // K4 대화창(+ K4p 보낼 말 시트): 보관 기간 동안의 대화, 날짜 구분선, 맨 아래(오늘)에서 시작
  let lastDay = ''
  // 대화 줄: 가족 방 말 + 오늘 약 물음·답(와이어프레임 K4 '아침 약 먹었어요? · 먹었어요 · 잘했어요!'), 시각 순서
  const kidLines: { at: number; day: string; key: string; node: ReactNode }[] = msgs.map((m) => {
    const mine = m.sender_id === me
    const yeonami = m.sender_kind === 'yeonami' || m.sender_kind === 'system'
    return {
      at: Date.parse(String(m.created_at)) || 0,
      day: localDay(m.created_at),
      key: String(m.id),
      node: (
        <div className={mine ? 'kid-msg mine' : 'kid-msg'}>
          {mine && <span className="stamp">{hhmm(String(m.created_at))}</span>}
          {!mine &&
            (yeonami ? (
              <img className="who-pic" src={facePic} alt="" />
            ) : (
              <span className="who-name">{guardian.slice(0, 2)}</span>
            ))}
          <div className={mine ? 'kid-say me' : m.kind === 'cheer' ? 'kid-say cheer' : 'kid-say'}>{String(m.body)}</div>
          {!mine && <span className="stamp">{hhmm(String(m.created_at))}</span>}
        </div>
      ),
    }
  })
  for (const d of doses) {
    const at = localToDate(d.plannedAt).getTime()
    if (!d.status && at > now.getTime()) continue // 아직 오지 않은 약은 물음도 없음
    const day = localDay(d.plannedAt)
    kidLines.push({
      at,
      day,
      key: `q-${d.id}`,
      node: (
        <div className="kid-msg">
          <img className="who-pic" src={facePic} alt="" />
          <div className="kid-say">{slotName(d)} 먹었어요?</div>
          <span className="stamp">{hhmm(d.plannedAt)}</span>
        </div>
      ),
    })
    if (d.status !== 'taken' && d.status !== 'not_taken') continue
    const o = occ.find((x) => x.id === d.id)
    const when = String(o?.taken_at ?? o?.updated_at ?? d.plannedAt)
    const answerAt = Math.max(at + 1, Date.parse(when) || 0)
    const byKid = !o?.entered_via || o.entered_via === 'child_phone' || o.entered_via === 'self'
    if (byKid) {
      kidLines.push({
        at: answerAt,
        day,
        key: `a-${d.id}`,
        node: (
          <div className="kid-msg mine">
            <span className="stamp">{hhmm(when)}</span>
            <div className="kid-say me">{d.status === 'taken' ? '먹었어요' : '안 먹어요'}</div>
          </div>
        ),
      })
      if (d.status === 'taken')
        kidLines.push({
          at: answerAt + 1,
          day,
          key: `g-${d.id}`,
          node: (
            <div className="kid-msg">
              <img className="who-pic" src={facePic} alt="" />
              <div className="kid-say">잘했어요!</div>
              <span className="stamp">{hhmm(when)}</span>
            </div>
          ),
        })
    } else {
      // X7c(희성님 12/13 재결정 C-1 · 화면명세 v4.8): '엄마가 대신' 적은 기록 옆에 그 보호자의 캐릭터 얼굴 — 아이 폰에서도 같다
      const by = String(o?.entered_by ?? '')
      const byName = String(links.find((l) => l.guardian_id === by && !l.deleted_at)?.guardian_name ?? '') || guardian
      kidLines.push({
        at: answerAt,
        day,
        key: `a-${d.id}`,
        node: (
          <div className="kid-msg" data-testid="K4-proxy">
            <PersonFace person={by} face={faceOf(links, me, by)} size="md" />
            <div className="kid-say">{d.status === 'taken' ? '먹였어요' : '안 먹어요'}</div>
            <span className="stamp">
              {josa(byName, '가')} 대신 · {hhmm(when)}
            </span>
          </div>
        ),
      })
    }
  }
  kidLines.sort((a, b) => a.at - b.at)
  return (
    <KidScreen id={step === 'K4p' ? 'K4p' : 'K4'}>
      <header className="kid-top">
        <img className="nap" src={napPic} alt="여남이" />
        <div className="what">
          <b>
            {next
              ? `${slotName(next)} 때 또 알려 줄게요`
              : doses.length
                ? '오늘 약은 다 했어요'
                : dosesUnknown(doses)
                  ? ''
                  : '아직 약이 없어요'}
          </b>
          {next && <small>다음 약 · {hhmm(next.movedAt ?? next.plannedAt)}</small>}
        </div>
        <Sound
          className="sound"
          text={
            next ? `${slotName(next)} 때 또 알려 줄게요. 다음 약은 ${hhmm(next.movedAt ?? next.plannedAt)}` : '아파요'
          }
        />
        {/* F-05(희성님 12/12): 보호자가 켜지 않아도 톱니는 늘 보인다 */}
        <button className="gear" aria-label="내 설정" data-testid="K4-settings" onClick={() => setStep('K10')}>
          <GearIcon />
        </button>
      </header>
      <div className="kid-chat">
        {kidLines.map((it) => {
          const divider = it.day !== lastDay ? (lastDay = it.day) : null
          return (
            <div key={it.key} className="kid-row">
              {divider && <p className="kid-day">{dayLabel(it.day)}</p>}
              {it.node}
            </div>
          )
        })}
        {kidLines.length === 0 && (
          <div className="empty">
            <MoodPic mood="cheer" small />
            <p>{guardian}에게 하고 싶은 말을 보내 보세요</p>
          </div>
        )}
      </div>
      <div className="kid-bar">
        <button
          data-testid="K4-hurt"
          className="btn warn hurt"
          onClick={() => {
            // I-007 보내기 직후·자판이 닫히며 화면이 움직일 때 잘못 눌리지 않게 잠깐 무시
            if (nowMs() - typedAt.current < 900) return
            setStep('K5')
          }}
        >
          <PersonIcon />
          아파요
        </button>
        <div className="write">
          <button data-testid="K4-plus" className="btn plus" aria-label="보낼 말 고르기" onClick={() => setStep('K4p')}>
            ＋
          </button>
          {free && (
            <>
              <input
                aria-label={`${guardian}에게 적기`}
                data-testid="K4-write"
                placeholder={`${guardian}에게 적기`}
                maxLength={200}
                value={draft}
                autoFocus={focusWrite}
                onChange={(e) => setDraft(e.target.value)}
                onFocus={() => {
                  typedAt.current = nowMs()
                  setFocusWrite(false)
                }}
                onBlur={() => (typedAt.current = nowMs())}
              />
              <button
                data-testid="K4-send"
                className="btn primary send"
                disabled={!draft.trim()}
                onClick={async () => {
                  typedAt.current = nowMs()
                  ;(document.activeElement as HTMLElement | null)?.blur()
                  await send('memo', draft.trim())
                  setDraft('')
                  typedAt.current = nowMs()
                }}
              >
                보내기
              </button>
            </>
          )}
        </div>
      </div>
      {step === 'K4p' && (
        <div className="sheet-bg" onClick={(e) => e.target === e.currentTarget && setStep('K4')}>
          <div className="sheet kid-sheet" role="dialog" aria-label={`${guardian}에게 보낼 말`}>
            <h2>
              {guardian}에게 보낼 말
              <button className="close" onClick={() => setStep('K4')}>
                닫기
              </button>
            </h2>
            {sendGroups(sendRows, guardian).map((g) => (
              <div key={g.grp} className="kid-group">
                <b>{g.name}</b>
                <div className="grid">
                  {g.texts.map((t) => (
                    <button
                      key={t}
                      className="btn"
                      onClick={async () => {
                        await send('send_phrase', t)
                        setStep('K4')
                      }}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <p className="foot-note">누르면 바로 가요 · 문구는 {guardian} 폰에서 바꿀 수 있어요</p>
          </div>
        </div>
      )}
    </KidScreen>
  )
}

/** 아이 폰 화면 틀: 머리 · 본문 · 아래 버튼(탭 없음). 화면 ID는 시험 · 캡처 이름 */
function KidScreen(props: { id: string; children: ReactNode }) {
  return (
    <div className="kid-screen" data-testid={`screen-${props.id}`}>
      {props.children}
    </div>
  )
}

/** K7 문장: '배가 아주 많이 아팠어요' · 열은 '열이 많이 났어요' */
export function hurtLine(place: string, word: string): string {
  const name = place.trim()
  if (name === '열' || name === '열이 나요') return `열이 ${word} 났어요`
  if (!sore(name)) return `${name} · ${word}`
  return `${josa(name, '가')} ${word} 아팠어요`
}

/** 보낼 말 묶음(K4p · K10): 마음 · 지금 나는 · 엄마에게(묶음마다 4개까지) */
export function sendGroups(
  rows: { text: string; grp?: unknown }[],
  guardian: string,
): { grp: SendGroup; name: string; texts: string[] }[] {
  const names: Record<SendGroup, string> = { heart: '마음', now: '지금 나는', ask: `${guardian}에게` }
  return SEND_GROUPS.map((g) => ({
    grp: g.grp,
    name: names[g.grp],
    texts: rows
      .filter((r) => groupOf(r) === g.grp)
      .map((r) => r.text)
      .slice(0, GROUP_MAX),
  }))
}

/** K10 내 설정(F-05 늘 열림): 여남이 목소리 · 보낼 말(묶음 탭, 끌어서 순서 · 고치기 · 더하기). 바꾸면 보호자 방에 한 줄 */
function KidSettingsScreen(props: { me: string; guardian: string; setting?: Row; onBack: () => void }) {
  const app = useApp()
  const { me, guardian } = props
  const { rows } = usePhrases(me, 'send')
  const list = sendRowsOf(rows)
  const [tab, setTab] = useState<SendGroup>('heart')
  const [editing, setEditing] = useState<string | null>(null)
  const [text, setText] = useState('')
  const groups = sendGroups(list, guardian)
  const cur = groups.find((g) => g.grp === tab)!
  const full = cur.texts.length >= GROUP_MAX
  const busy = useRef(false)
  const family = useRows('chat_room', { person_id: me, kind: 'family' })[0]
  const voice = String(props.setting?.child_voice ?? 'sound')

  /** 보호자 방에 한 줄(F-05): '하늘이가 보낼 말을 바꿨어요' */
  async function tell(body: string) {
    if (!family) return
    await app.store.write('chat_message', {
      id: newId(),
      person_id: me,
      room_id: family.id,
      sender_kind: 'system',
      kind: 'news',
      body,
      quiet: true,
      created_at: nowDate().toISOString(),
    })
  }
  /** 기본 문구뿐이면 먼저 줄로 옮겨 적는다(묶음 · 순서 그대로) */
  async function materialize(): Promise<Row[]> {
    if (rows.length) return rows
    const made: Row[] = []
    for (const [i, r] of list.entries()) {
      const row = { id: newId(), person_id: me, kind: 'send', text: r.text, grp: groupOf(r), sort_order: i }
      await app.store.write('phrase', row)
      made.push(row as Row)
    }
    return made
  }
  async function once(job: () => Promise<void>, line?: string) {
    if (busy.current) return
    busy.current = true
    try {
      await job()
      if (line) await tell(line)
    } finally {
      busy.current = false
      app.bump()
    }
  }
  const me1 = nameOf(app.persons, me) || '아이'
  const save = () =>
    once(
      async () => {
        const t = text.trim()
        if (!t) return
        const all = await materialize()
        const inTab = all.filter((r) => groupOf(r) === tab)
        if (editing !== null) {
          const r = inTab.find((x) => String(x.text) === editing)
          if (r) await app.store.write('phrase', { id: r.id, text: t })
        } else if (inTab.length < GROUP_MAX && !all.some((r) => String(r.text) === t))
          await app.store.write('phrase', {
            id: newId(),
            person_id: me,
            kind: 'send',
            text: t,
            grp: tab,
            sort_order: all.length,
          })
        setText('')
        setEditing(null)
      },
      `${josa(me1, '가')} 보낼 말을 바꿨어요`,
    )
  const up = (t: string) =>
    once(
      async () => {
        const all = await materialize()
        const inTab = all.filter((r) => groupOf(r) === tab)
        const i = inTab.findIndex((r) => String(r.text) === t)
        if (i <= 0) return
        const a = inTab[i]
        const b = inTab[i - 1]
        await app.store.write('phrase', { id: a.id, sort_order: Number(b.sort_order) })
        await app.store.write('phrase', { id: b.id, sort_order: Number(a.sort_order) })
      },
      `${josa(me1, '가')} 보낼 말 순서를 바꿨어요`,
    )
  const setVoice = (v: string) => {
    const label = VOICES.find((x) => x.v === v)?.label ?? ''
    return once(
      async () => {
        const ps = props.setting
        if (ps) await app.store.write('person_setting', { id: ps.id, child_voice: v })
        else await app.store.write('person_setting', { id: newId(), person_id: me, child_voice: v })
      },
      `${josa(me1, '가')} 여남이 목소리를 '${label}'${ro(label).slice(label.length)} 바꿨어요`,
    )
  }
  return (
    <Screen id="K10" title="내 설정" onBack={props.onBack}>
      <div className="kid-set">
        <KidUpdateLine guardian={guardian} />
        <div className="box">
          <b>여남이 목소리</b>
          <div className="kid-seg" role="radiogroup" aria-label="여남이 목소리">
            {VOICES.map((x) => (
              <button
                key={x.v}
                role="radio"
                aria-checked={voice === x.v}
                className={voice === x.v ? 'on' : undefined}
                onClick={() => setVoice(x.v)}
              >
                {x.label}
              </button>
            ))}
          </div>
        </div>
        <div className="head">
          <b>{guardian}에게 보낼 말</b>
          <small>묶음마다 {GROUP_MAX}개까지</small>
        </div>
        <div className="kid-seg grp" role="tablist">
          {groups.map((g) => (
            <button
              key={g.grp}
              role="tab"
              aria-selected={tab === g.grp}
              className={tab === g.grp ? 'on' : undefined}
              onClick={() => (setTab(g.grp), setEditing(null), setText(''))}
            >
              {g.name} {g.texts.length}
            </button>
          ))}
        </div>
        <div className="kid-list" data-testid="K10-list">
          {cur.texts.map((t, i) => (
            <div key={t}>
              <button className="handle" aria-label={`${t} 위로`} disabled={i === 0} onClick={() => up(t)}>
                ≡
              </button>
              {editing === t ? (
                <input
                  aria-label="고칠 말"
                  autoFocus
                  maxLength={30}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && save()}
                />
              ) : (
                <span className="text">{t}</span>
              )}
              <button className="edit" onClick={() => (editing === t ? save() : (setEditing(t), setText(t)))}>
                {editing === t ? '저장' : '고치기'}
              </button>
            </div>
          ))}
          {editing === '' && (
            <div>
              <input
                aria-label="더할 말"
                autoFocus
                maxLength={30}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <button
                className="edit"
                disabled={!text.trim()}
                onClick={() => {
                  setEditing(null)
                  void save()
                }}
              >
                더하기
              </button>
            </div>
          )}
        </div>
        {editing !== '' && (
          <button className="kid-add" disabled={full} onClick={() => (setEditing(''), setText(''))}>
            ＋ 말 더하기{' '}
            {full && (
              <small>
                · {josa(cur.name, '는')} {GROUP_MAX}개가 다 찼어요
              </small>
            )}
          </button>
        )}
        <p className="why">바꾸면 {guardian} 폰에도 알려 줘요.</p>
      </div>
    </Screen>
  )
}

const VOICES = [
  { v: 'sound', label: '소리로' },
  { v: 'vibrate', label: '진동만' },
  { v: 'off', label: '소리 없이' },
]

/** 보낼 말 줄(고친 줄이 없으면 기본 문구) */
function sendRowsOf(rows: Row[]): { text: string; grp?: unknown }[] {
  return rows.length
    ? rows.map((r) => ({ text: String(r.text), grp: r.grp }))
    : SEND_GROUPS.flatMap((g) => g.texts.map((t) => ({ text: t, grp: g.grp })))
}

/**
 * 아이 폰에서 보호자를 부르는 말(F4). 아이 폰은 보호자 사람 행을 받지 않으므로
 * 챙김 관계(care_link.guardian_name, 이을 때 서버가 채움)에서 읽는다. 없으면 '가족'
 */
function useGuardianName(me: string | null): string {
  const app = useApp()
  const links = useRows('care_link', me ? { person_id: me } : null).filter((l) => l.guardian_id !== me && !l.deleted_at)
  const named = links.find((l) => l.guardian_name)
  if (named) return String(named.guardian_name)
  const creator = String(app.persons.find((p) => p.id === me)?.created_by ?? '')
  return nameOf(app.persons, creator) || nameOf(app.everybody, creator) || getFor('dana.guardianName', me) || '가족'
}

/** C8 가족 방(보호자 쪽): 아이가 보낸 말·응원 주고받기(F4 응원 보내기) */
export function FamilyRoom(props: { onBack: () => void; settings?: () => void }) {
  const app = useApp()
  const cheers = usePhrases(app.person, 'cheer').texts
  const isKid = app.persons.find((p) => p.id === app.person)?.relation === 'child'
  const writerName = useWriterName(app.person) // D-050: 다른 보호자(Dad) 말도 부르는 말로
  const room = useRows('chat_room', app.person ? { person_id: app.person, kind: 'family' } : null)[0]
  const msgs = [...useRows('chat_message', room ? { room_id: room.id } : null, 'created_at desc', RECENT)].reverse()
  const lastMsg = msgs.length ? String(msgs[msgs.length - 1].id) : ''
  useEffect(() => {
    markRead(app.store, room, app.me).catch(() => undefined)
  }, [app.store, app.me, room, lastMsg])
  const { refresh } = app
  useEffect(() => {
    void refresh()
  }, [refresh, app.person])
  const [text, setText] = useState('')
  async function cheer(body: string) {
    if (!room || !body.trim()) return
    await app.store.write('chat_message', {
      id: newId(),
      person_id: app.person,
      room_id: room.id,
      sender_kind: 'guardian',
      sender_id: app.me,
      kind: 'cheer',
      body: body.trim(),
      quiet: false,
      created_at: nowDate().toISOString(),
    })
    setText('')
    app.bump()
  }
  return (
    <Screen
      id="F3"
      title={`${nameOf(app.persons, app.person)} · 가족`}
      onBack={props.onBack}
      right={
        isKid && props.settings ? (
          <button className="btn text" onClick={props.settings}>
            폰 설정
          </button>
        ) : undefined
      }
    >
      {msgs.length === 0 && (
        <div className="empty">
          <MoodPic mood="cheer" small />
          <p className="sub">
            {/* D-068: 본인 폰이면 본인에게 응원이 아니라 가족에게 말 */}
            {app.person === app.me
              ? '아직 주고받은 말이 없어요. 아래에서 가족에게 말을 보내 보세요.'
              : `아직 주고받은 말이 없어요. 아래에서 ${nameOf(app.persons, app.person)}에게 응원을 보내 보세요.`}
          </p>
        </div>
      )}
      {msgs.map((m) => (
        <div key={m.id} className={m.sender_id === app.me ? 'bubble me' : 'bubble'}>
          <div className="sub">
            {writerName(String(m.sender_id))} · {hhmm(String(m.created_at))}
          </div>
          {String(m.body)}
        </div>
      ))}
      <p className="section">{app.person === app.me ? '가족에게 한마디' : '응원 보내기'}</p>
      <div className="chips">
        {cheers.map((t) => (
          <button key={t} className="chip" data-testid={`F3-cheer-${cheers.indexOf(t)}`} onClick={() => cheer(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="row">
        <input
          className="field grow"
          aria-label="직접 쓰기"
          data-testid="F3-write"
          placeholder="직접 쓰기"
          value={text}
          maxLength={100}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn small answer" data-testid="F3-send" disabled={!text.trim()} onClick={() => cheer(text)}>
          보내기
        </button>
      </div>
    </Screen>
  )
}

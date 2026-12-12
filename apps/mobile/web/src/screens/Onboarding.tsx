import { ShareConsent } from '../ui/ShareConsent'
import { Capacitor } from '@capacitor/core'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Ask, Tick } from '../ui/intro'
import { InviteCode } from '../ui/InviteCode'
import { MoveIn } from './Transfer'
import wordmarkPic from '../assets/intro/O00_wordmark@2x.png'
import emblemPic from '../assets/intro/O00_emblem@2x.png'
import doneEmblem from '../assets/intro/O10_emblem@2x.png'
import symMed from '../assets/intro/O01_sym_med@2x.png'
import symFamily from '../assets/intro/O01_sym_family@2x.png'
import symRecord from '../assets/intro/O01_sym_record@2x.png'
import { useApp } from '../app/context'
import { hhmm } from '../app/time'
import { DanaCore } from '../bridge/core'
import { COMMON_CONDITIONS, SEX_OPTIONS } from '../data/conditions'
import { OVERSEAS, SENSITIVE, type ConsentRow } from '../data/consentText'
import { slotsFor } from '../data/envelope'
import { readNotice } from '../data/readNotice'
import { readEnvelope } from '../data/photoRead'
import { inviteUrl, type Invite } from '../data/invites'
import { NeedNetwork, StepError, why, type PersonInput } from '../data/people'
import { DEFAULT_LIFE_TIME, SLOT_LABEL, type Slot } from '../data/planner'
import { newId, todayIso } from '../data/store'
import { writeOnboardMeds, type OnboardMemo } from '../data/onboardMeds'
import { Badge, Chips, Choice, Field, ICONS, Next, Question, Screen, TestScope, useTestId } from '../ui/kit'
import { useToTop } from '../ui/scroll'
import { setLook } from '../ui/look'
import { useBack } from '../ui/back'
import { InviteAccept } from './Family'
import { josa } from '../app/josa'
import { failMessage, ServerError } from '../data/people'
import { nowDate } from '../app/clock'

/**
 * 첫 실행(인트로) — B5 화면명세 v1.0 인트로 절 · B4 v1.0 3.1 흐름 그대로(12/5 팀장: 축소 철회, 지시문 W0).
 * 공통: O00 → O01 → O02 → O03
 * 환자 본인: OP1 → OP2 (→ OP4) → OP5 → OP7 → OP8 → OP9 → OM1–OM4 → O08 → O09 → OP5a → OP11 → O10
 * 보호자가 가족을 새로: OG1 → OGN → OP1 … OP5a → 나를 부르는 말 → OP11 → OF1(14세 미만 아이) → O10
 * 초대받은 보호자: OG1 → OGL(받은 링크) · OG2(6자리 코드) → OG8 → OG9 → OG10
 * 저장 순서: 사람·동의는 OP5a(또는 혼자만) 때 서버에 만들고, 그 전에 고른 병 이름·약·보는 방식은 그 뒤 한 번에 쓴다
 * (동의 전에는 서버가 건강 기록을 받지 않으므로). '나중에'로 넘긴 것은 O10과 대화방 C11에 남는다.
 */
type Step =
  | 'O00'
  | 'O00r'
  | 'O01'
  | 'O02'
  | 'O02b'
  | 'O03'
  | 'O03a'
  | 'O03b'
  | 'OG1'
  | 'OGN'
  | 'OP1'
  | 'OP1s'
  | 'OP2'
  | 'OP4'
  | 'OP5'
  | 'OP7'
  | 'OP8'
  | 'OM1'
  | 'OM2'
  | 'OM2x'
  | 'OM3'
  | 'OM4'
  | 'O08'
  | 'O09'
  | 'OP5a'
  | 'ME'
  | 'OP11'
  | 'OF1'
  | 'O10'
  | 'OGC'
  | 'OG8'
  | 'OG9'
  | 'OG10'

/** 준비 완료(O10)에서 '고치기 ›'로 열 화면 */
export type AfterIntro = 'info' | 'add' | 'alarm' | 'familyList' | 'invite'

const THIS_YEAR = nowDate().getFullYear()
const SLOTS: Slot[] = ['morning', 'lunch', 'dinner', 'bedtime']

interface Med {
  id: string
  name: string
  amount: number
  unit: string
}

/** 사람·동의를 서버에 만든 뒤의 단계: 뒤로 가도 만들기 전 화면으로 돌아가지 않는다 */
const AFTER_SAVE = new Set<string>(['OP11', 'OF1', 'O10', 'OG8', 'OG9', 'OG10'])

/** O02 연습 칩 · 아픈 정도 5칸(B4 v4.3 O02) */
const PRACTICE = ['머리가 아파요', '어지러워요', '속이 메스꺼워요', '피곤해요']
const LEVEL_WORD = ['아주 약해요', '약해요', '보통', '심해요', '아주 심해요']
/** 보호자 연결 진행 막대 2칸 이름(B4 v4.3 OG1 · OGN · OG8–OG9) */
const GUARD_STEPS = ['연결', '알림']
/** 환자 본인 길(OP1s …)은 첫 칸 이름이 '나' */
const SELF_STEPS = ['나', '가족과 나누기', '병과 약', '알림·가족']

function hhmmNow() {
  return hhmm(nowDate().toISOString())
}

/** O01 · O02 위 점 2개(지금 단계만 길게) + '1 / 2' */
function Dots(props: { n: number }) {
  return (
    <div className="dots" aria-label={`2단계 중 ${props.n}단계`}>
      {[1, 2].map((i) => (
        <i key={i} className={i === props.n ? 'on' : undefined} />
      ))}
      <span>{props.n} / 2</span>
    </div>
  )
}

export function Onboarding(props: {
  onDone: (to?: AfterIntro) => void
  link?: string | null
  /** F-03: 관리자가 해제한 폰이면 O00r(주황 안내 한 줄) */
  revoked?: boolean
  /** O00r에서 '시작하기' — 해제 표시를 지운다 */
  onRestart?: () => void
}) {
  const app = useApp()
  const created = useRef<{ me: string | null; target: string | null; meds?: OnboardMemo }>({
    me: null,
    target: null,
  })
  const [step, setStepRaw] = useState<Step>(props.link ? 'OG1' : props.revoked ? 'O00r' : 'O00')
  const [trail, setTrail] = useState<Step[]>([])
  useToTop(step) // D-033 단계가 바뀌면 맨 위부터
  const go = (s: Step) => {
    setTrail((t) => [...t, step])
    setStepRaw(s)
  }
  const back = () =>
    setTrail((t) => {
      if (t.length) setStepRaw(t[t.length - 1])
      return t.slice(0, -1)
    })
  // 폰 뒤로 버튼(BACK-02·07·09): 화면에 '‹'가 없는 단계도 한 단계씩. 사람을 만든 뒤(초대·요약·알림 허락)에는
  // 만들기 전 단계로 돌아가지 않는다(다시 저장되지 않게). 첫 화면(O00)에서만 앱을 뒤로 보낸다
  useBack(() => {
    if (AFTER_SAVE.has(step)) {
      const prev = trail[trail.length - 1]
      if (prev && AFTER_SAVE.has(prev)) back()
      return true
    }
    if (trail.length === 0) return false
    back()
    return true
  }, 0)

  const [role, setRole] = useState<'patient' | 'guardian' | 'invited'>('patient')
  const [start, setStart] = useState<'new' | 'link' | 'code'>(props.link ? 'link' : 'new')
  const [who, setWho] = useState<'child' | 'parent' | 'other'>('child')
  const [name, setName] = useState('')
  const [slotTimes, setSlotTimes] = useState<Partial<Record<Slot, string>>>({})
  const [year, setYear] = useState(THIS_YEAR - 30)
  const [sex, setSex] = useState<'female' | 'male' | 'none' | ''>('')
  const [legal, setLegal] = useState(false)
  const [relation, setRelation] = useState<string | null>(null)
  const [share, setShare] = useState(true)
  const [shareAgree, setShareAgree] = useState(false) // I-024 ④
  const [conds, setConds] = useState<{ name: string; year: number | null }[]>([])
  const [condDraft, setCondDraft] = useState('')
  const [condIdx, setCondIdx] = useState(0)
  const [view, setView] = useState<'all' | 'step'>('all')
  // FR-PLT-007: OP9에서 고른 보는 방식이 X6 '보는 방식'의 처음 값
  useEffect(() => setLook({ view }), [view])
  const [meds, setMeds] = useState<Med[]>([])
  const [medDraft, setMedDraft] = useState('')
  const [slots, setSlots] = useState<Slot[]>(['morning', 'dinner'])
  const [moreSlots, setMoreSlots] = useState(false) // D-042 OM4 '+ 시간 더하기'
  // D-042 O09·OG9: 허락 상태를 스위치로(폰 설정을 다녀오면 다시 읽음)
  const [perm, setPerm] = useState<{ notifications: boolean; exactAlarm: boolean } | null>(null)
  const permStep = step === 'O09' || step === 'OG9'
  useEffect(() => {
    if (!permStep) return
    const read = () =>
      app.store
        .alarmStatus()
        .then((st) => setPerm({ notifications: Boolean(st.notifications), exactAlarm: Boolean(st.exactAlarm) }))
        .catch(() => undefined)
    void read()
    const on = () => document.visibilityState === 'visible' && read()
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [permStep, app.store])
  const permSwitch = (on: boolean | undefined, testid: string) => (
    <span className={on ? 'switch on' : 'switch'} role="img" aria-label={on ? '켜짐' : '꺼짐'} data-testid={testid} />
  )
  const [days, setDays] = useState<number | null>(null)
  const [received, setReceived] = useState(todayIso())
  const [notif, setNotif] = useState<boolean | null>(null)
  const [agree, setAgree] = useState({ sensitive: false, overseas: false })
  const [fromPhoto, setFromPhoto] = useState(false)
  // 약 이름을 못 찾아 Nano로 한 번 더 읽는 중(OM2 문구)
  const [readingAgain, setReadingAgain] = useState(false)
  // 사진에서 일부만 읽혔을 때 OM3에 보여 줄 안내
  const [photoNotice, setPhotoNotice] = useState<string[]>([])
  // F21 O10: 아이 폰이 실제로 이어졌는지(코드로 이었으면 '이어짐')
  const [kidLinked, setKidLinked] = useState(false)
  const kidChecked = useRef(false)
  const readTurn = useRef(0)
  const [myName, setMyName] = useState('')
  const [practice, setPractice] = useState<{ place: string; level: number }>({ place: '', level: 0 })
  const [kidWay, setKidWay] = useState<'link' | 'qr' | null>(null)
  const [famRel, setFamRel] = useState<string | null>(null)
  const [famPerm, setFamPerm] = useState<'view' | 'manage'>('manage')
  const [famInv, setFamInv] = useState<Invite | null>(null)
  const [kidInv, setKidInv] = useState<Invite | null>(null)
  const [error, setError] = useState('')
  useEffect(() => setError(''), [step]) // D-059: 화면이 바뀌면 앞 화면의 저장 오류를 지움
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)

  const isOther = role === 'guardian'
  // OG8 · OG10: 이어진 가족 이름(새로 등록했으면 그 이름, 초대로 이었으면 내 사람 아닌 첫 사람)
  const linkedName = isOther ? name : String(app.persons.find((p) => p.id !== app.me)?.display_name ?? '')
  const age = THIS_YEAR - year
  const under14 = age < 14
  // DEC-019 ①(I-038): 태어난 해만 받으므로 14세가 되는 해(생일 전이면 만 13세)도 법정대리인 확인(OP4)
  const needLegal = age <= 14
  const kidPhone = isOther && who === 'child'
  const total = 4
  // 누구를 챙기는지 고르면 태어난 해 시작값도 그 나이대로(아이 10세 · 어르신 75세 · 그 밖 30세)
  const pick = (w: typeof who) => {
    setWho(w)
    setYear(THIS_YEAR - (w === 'child' ? 10 : w === 'parent' ? 75 : 30))
  }
  const subj = isOther ? josa(name, '는') : `${name}님은`

  /** 사람·동의를 서버에 만들고, 앞에서 고른 병 이름·약·보는 방식을 쓴다. 다시 눌러도 같은 사람을 또 만들지 않는다 */
  async function finish(consent: boolean, guardianName?: string): Promise<boolean> {
    setBusy(true)
    setError('')
    try {
      const person: PersonInput = {
        display_name: name.trim(),
        birth_year: year,
        relation: isOther ? (who === 'child' ? 'child' : who === 'parent' ? 'parent' : 'other') : 'self',
        phone_kind: isOther ? (who === 'child' ? 'child' : 'none') : 'own',
      }
      let me: string
      let target: string
      if (isOther) {
        me =
          created.current.me ??
          (await app.people.createMe({
            display_name: guardianName!,
            birth_year: null,
            relation: 'self',
            phone_kind: 'own',
          }))
        created.current.me = me
        app.setMe(me)
        target = created.current.target ?? (await app.people.createOther(person))
        created.current.target = target
      } else {
        me = created.current.me ?? (await app.people.createMe(person))
        created.current.me = me
        app.setMe(me)
        target = me
      }
      const kinds = ['share', 'sensitive', 'overseas', ...(needLegal ? ['legal_rep'] : [])]
      await app.people.consent(target, me, kinds, consent).catch((e) => {
        throw new StepError('동의 저장', e)
      })
      if (conds.length || sex)
        await app.store
          .write('person', {
            id: target,
            ...(conds.length ? { conditions: JSON.stringify(conds) } : {}),
            ...(sex ? { sex } : {}),
          })
          .catch((e) => Promise.reject(new StepError('병 이름 저장', e)))
      if (meds.length) await writeMeds(target).catch((e) => Promise.reject(new StepError('약 저장', e)))
      setLook({ view })
      app.setPerson(target)
      app.bump()
      return true
    } catch (e) {
      setError(
        e instanceof NeedNetwork || e instanceof ServerError
          ? failMessage(e)
          : `저장하지 못했어요. 다시 눌러 주세요 (${e instanceof StepError ? e.message : why(e)})`,
      )
      return false
    } finally {
      setBusy(false)
    }
  }

  /** OM1–OM4에서 고른 약: 묶음 하나, 고른 때마다 일정(D-119: 다시 눌러도 같은 id — data/onboardMeds) */
  async function writeMeds(person: string) {
    await writeOnboardMeds(
      app.store,
      person,
      { meds, slots, slotTimes, days, received },
      created.current.meds,
      (m) => (created.current.meds = m), // 쓰기가 도중에 실패해도 다음 시도가 같은 묶음 id를 쓰게
    )
  }

  async function readPhoto(source: 'camera' | 'gallery') {
    if (!Capacitor.isNativePlatform()) return go('OM3') // 브라우저에서는 직접 적기
    setReading(true)
    go('OM2')
    const turn = ++readTurn.current
    try {
      const out = await DanaCore.readPhoto({ source })
      // BACK-11 읽는 중에 뒤로 갔으면 늦게 온 결과는 버린다
      if (turn !== readTurn.current) return
      if (out.cancelled) return back()
      // 약 이름을 못 찾았을 때만 기기 안 Nano로 한 번 더(지원 폰만). 처음 시작은 사전 없이
      const r = await readEnvelope(out.lines, todayIso(), null, {
        askNano: () => DanaCore.askNano(),
        dropPhoto: () => DanaCore.dropPhoto(),
        onNano: () => turn === readTurn.current && setReadingAgain(true),
      })
      setReadingAgain(false)
      if (turn !== readTurn.current) return
      const e = r.envelope
      if (e.meds.length === 0) return setStepRaw('OM2x')
      setMeds(e.meds.map((m) => ({ id: newId(), ...m })))
      setFromPhoto(true)
      setPhotoNotice(readNotice(e, e.meds).lines)
      if (e.received) setReceived(e.received)
      if (e.days) setDays(e.days)
      const pickSlots = slotsFor(e.timesPerDay)
      if (pickSlots.length) setSlots(pickSlots)
      setStepRaw('OM3')
    } catch {
      if (turn === readTurn.current) setStepRaw('OM2x')
    } finally {
      setReading(false)
    }
  }

  async function makeInvite(kind: 'family' | 'kid'): Promise<Invite | null> {
    setError('')
    const target = created.current.target ?? created.current.me
    if (!target) return null
    try {
      if (kind === 'family') {
        // I-024 ④: 초대를 만들 때마다 따로 받아 서버에 먼저 올린다(서버가 30분 안 동의를 확인)
        await app.people.consent(target, created.current.me ?? target, ['share_guardian'], true)
        await app.store.sync().catch(() => false)
        const inv = await app.invites.create(target, 'guardian_phone', famPerm)
        setFamInv(inv)
        return inv
      }
      const inv = await app.invites.create(target, 'patient_phone')
      setKidInv(inv)
      return inv
    } catch (e) {
      setError(failMessage(e, '초대를 만들지 못했어요. 다시 눌러 주세요'))
      return null
    }
  }

  const progress = (n: number): [number, number] => [n, total]

  return <TestScope id={step}>{body()}</TestScope>

  function body() {
    switch (step) {
      case 'O00':
      case 'O00r':
        // O00r(F-03): 해제된 폰 — 주황 안내 한 줄만(빨강 아님), 버튼은 O00과 같다
        return (
          <Screen
            className="intro"
            footer={
              <Next
                label="시작하기"
                onClick={() => {
                  props.onRestart?.()
                  go('O01')
                }}
              />
            }
          >
            <div className="splash">
              <img className="wordmark-pic" src={wordmarkPic} alt="다나 DANA" />
              <img className="emblem-pic" src={emblemPic} alt="" aria-hidden />
              <p className="line1">
                약은 꼬박꼬박,
                <br />몸 상태는 바로바로.
              </p>
              <p className="line2">매일 곁에서, 늘 함께</p>
              <p className="line3">가입 없이 시작해요 · 가족과 나눌지는 직접 정해요</p>
              {step === 'O00r' && (
                <p className="notice-box" data-testid="O00r-note">
                  이 폰은 연결이 풀렸어요. 다시 쓰려면 처음부터 시작하거나 새 폰으로 옮겨 오세요
                </p>
              )}
            </div>
          </Screen>
        )
      case 'O01':
        return (
          <Screen className="intro" footer={<Next onClick={() => go('O02')} />}>
            <Dots n={1} />
            <p className="kicker-line">01 · 다나가 하는 일</p>
            <p className="q big">
              다나가 곁에서
              <br />
              이렇게 도와요
            </p>
            <div className="feature">
              <span className="sym" aria-hidden>
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
                  <rect x="5" y="3" width="14" height="18" rx="2" />
                  <path d="M9 8h6M9 12h6M9 16h3M15.5 15.5l1.5 1.5 3-3" />
                </svg>
              </span>
              <span className="grow">
                <b>진료 카드를 만들어 줘요</b>
                <small>진료 때 쓸 수 있게 복약·증상 정보를 요약해 줘요</small>
              </span>
            </div>
            {(
              [
                [symMed, '약 먹을 시간을 알려 줘요', "알림에서 바로 '먹었어요'를 눌러요"],
                [symRecord, '기록이 남아요', '누른 것과 적은 것이 날짜별로 쌓여요'],
                [symFamily, '가족과 같이 봐요', '먹었는지, 몸은 어떤지 가족 폰에도 보여요'],
              ] as const
            ).map(([pic, t, sub]) => (
              <div key={t} className="feature">
                <img src={pic} alt="" aria-hidden />
                <span className="grow">
                  <b>{t}</b>
                  <small>{sub}</small>
                </span>
              </div>
            ))}
          </Screen>
        )
      case 'O02':
        return (
          <Screen className="intro" footer={<Next onClick={() => go('O03')} />}>
            <Dots n={2} />
            <p className="kicker-line">02 · 직접 해보기</p>
            <p className="q big">
              누르기만 하면
              <br />
              기록이 끝나요
            </p>
            <p className="why lead">불편한 곳 하나, 아픈 정도 하나만 골라 보세요. 연습이라 기록에는 남기지 않아요.</p>
            <div className="practice">
              <p className="label">지금 기록하기 · 연습</p>
              <Chips
                options={PRACTICE.map((v) => ({ value: v, label: v }))}
                value={practice.place}
                onChange={(place) => setPractice({ ...practice, place })}
              />
              <p className="label">얼마나 아파요?</p>
              <div className="scale5" data-testid="O02-scale">
                {LEVEL_WORD.map((w, i) => (
                  <button
                    key={w}
                    data-testid={`O02-chip-${i + 1}`}
                    className={`l${i + 1}${practice.level === i + 1 ? ' on' : ''}`}
                    aria-pressed={practice.level === i + 1}
                    onClick={() => setPractice({ ...practice, level: i + 1 })}
                  >
                    <b>{i + 1}</b>
                    <small>{w}</small>
                  </button>
                ))}
              </div>
              <div className="scale-ends">
                <span>← 견딜 만해요</span>
                <span>참기 힘들어요 →</span>
              </div>
              <button
                className={practice.place && practice.level ? 'btn primary l' : 'btn l'}
                disabled={!practice.place || !practice.level}
                onClick={() => go('O02b')}
              >
                저장하기
              </button>
            </div>
          </Screen>
        )
      case 'O02b':
        return (
          <Screen className="intro" footer={<Next onClick={() => go('O03')} />}>
            <Dots n={2} />
            <p className="kicker-line">02 · 직접 해보기</p>
            <p className="q big">
              잘했어요!
              <br />
              이렇게 남아요
            </p>
            <div className="chat">
              <div className="who">
                <img className="face" src={doneEmblem} alt="" aria-hidden />
                <p className="bubble yo">
                  기록했어요. 실제로 쓸 때는 대화방에 이렇게 한 줄로 남고, 가족과 나누면 가족 폰에도 보여요.
                </p>
              </div>
            </div>
            <div className="practice-line">
              <span className="mark" aria-hidden>
                ✓
              </span>
              <span className="grow">
                <b>
                  {practice.place} · {practice.level} {LEVEL_WORD[practice.level - 1]}
                </b>
                <small>{hhmmNow()} · 연습이라 기록에는 남지 않아요</small>
              </span>
            </div>
            <button
              className="link"
              data-testid="O02b-again"
              onClick={() => {
                setPractice({ place: '', level: 0 })
                back()
              }}
            >
              한 번 더 해 볼게요
            </button>
          </Screen>
        )
      case 'O03':
        return (
          <Screen
            className="intro"
            onBack={back}
            title=""
            footer={
              <>
                <Next
                  onClick={() => {
                    // 화면명세 v4.6 OP1s: 처음 열면 첫 칩('하늘이')이 골라진 상태
                    if (role === 'patient') {
                      setName((n) => n || '하늘이')
                      return go('OP1s')
                    }
                    // 초대를 받았어요: 보호자 시작 화면을 건너뛰고 바로 코드 칸(OG2)
                    if (role === 'invited') {
                      setStart('code')
                      return go('OGC')
                    }
                    go('OG1')
                  }}
                />
                <button className="link small" data-testid="O03-move" onClick={() => go('O03a')}>
                  이미 쓰고 있어요 · 새 폰으로 옮겨요
                </button>
              </>
            }
          >
            <Ask
              kicker="시작하기"
              q="누구로 시작할까요?"
              why="고른 쪽에 맞춰 다음 질문이 달라져요. 나중에 바꿀 수 있어요."
            />
            <Choice
              on={role === 'patient'}
              icon={ICONS.pill}
              title="환자예요"
              testid="patient"
              sub="내 약과 몸 상태를 이 폰에 적어요"
              onClick={() => setRole('patient')}
            />
            <Choice
              on={role === 'guardian'}
              icon={ICONS.family}
              title="보호자예요"
              testid="guardian"
              sub="가족의 기록을 같이 보고 챙겨요"
              onClick={() => setRole('guardian')}
            />
            <Choice
              on={role === 'invited'}
              icon={ICONS.link}
              title="초대를 받았어요"
              testid="invited"
              sub="가족이 보낸 링크나 6자리 코드로 이어요"
              onClick={() => setRole('invited')}
            />
          </Screen>
        )
      case 'O03a':
        return <MoveIn onBack={back} noOld={() => go('O03b')} onDone={() => props.onDone()} />
      case 'O03b':
        return (
          <Screen
            className="intro"
            onBack={back}
            title=""
            footer={<Next label="처음 화면으로" onClick={() => go('O03')} />}
          >
            <Ask
              kicker="새 폰으로 옮겨오기"
              q="예전 폰이 없나요?"
              why="운영팀이 확인한 뒤 옮겨 드릴 수 있어요. 아래처럼 알려 주세요."
            />
            <div className="card">
              <p className="title">같이 보는 가족이 있으면</p>
              <p className="meta">
                가족 폰의 더보기 › 도움 · 문의 › 묻고 답하기에서 '가족 연결'을 골라 알려 주세요. 가족 확인이 한 번에
                돼요.
              </p>
            </div>
            <div className="card">
              <p className="title">같이 보는 가족이 없으면</p>
              <p className="meta">운영팀 메일 [운영 메일 주소]로 쓰던 이름과 바꾼 날을 알려 주세요.</p>
            </div>
            <p className="notice-box">새로 시작하면 예전 기록은 이 폰에 오지 않아요. 옮긴 뒤에는 그대로 이어져요.</p>
          </Screen>
        )
      case 'OG1':
        return (
          <Screen
            className="intro"
            title=""
            onBack={trail.length ? back : undefined}
            progress={[1, 2]}
            steps={GUARD_STEPS}
            footer={
              <Next
                onClick={() => {
                  if (start === 'new') {
                    setRole('guardian')
                    pick(who)
                    return go('OGN')
                  }
                  go('OGC')
                }}
              />
            }
          >
            <Ask
              kicker="보호자 · 시작"
              q="어떻게 시작할까요?"
              why="챙길 가족이 아직 다나를 안 쓰면, 이 폰에서 먼저 등록하고 그 가족 폰을 불러요."
            />
            <Choice
              on={start === 'new'}
              icon={ICONS.child}
              title="가족을 새로 등록할게요"
              sub="많이 써요 · 아이·어르신의 약과 병을 제가 적어요"
              onClick={() => setStart('new')}
            />
            <Choice
              on={start === 'link'}
              icon={ICONS.link}
              title="받은 링크가 있어요"
              sub="카톡·문자의 링크를 다시 눌러 주세요"
              onClick={() => setStart('link')}
            />
            <Choice
              on={start === 'code'}
              icon={ICONS.pen}
              title="6자리 코드로 이을게요"
              sub="상대 폰의 더보기 › 가족에 코드가 있어요"
              onClick={() => setStart('code')}
            />
          </Screen>
        )
      case 'OGC':
        // OGL(받은 링크) · OG2(6자리 코드): 이어지면 보호자는 OG8 → OG9 → OG10, 아이·환자 폰은 바로 시작
        return (
          <InviteAccept
            needName
            link={start === 'link' ? props.link : null}
            onBack={back}
            onDone={(_me, r) => (r === 'guardian_phone' ? go('OG8') : props.onDone())}
          />
        )
      case 'OGN':
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            progress={[1, 2]}
            steps={GUARD_STEPS}
            footer={
              <>
                <Next
                  onClick={() => {
                    // 화면명세 v4.6 OP1: 처음 열면 첫 칩('첫째')이 골라진 상태
                    setName((n) => n || '첫째')
                    go('OP1')
                  }}
                />
                <p className="foot-note">등록한 가족 폰은 마지막에 링크로 불러요 · 폰이 없어도 돼요</p>
              </>
            }
          >
            <Ask
              kicker="보호자 · 가족 등록"
              q="누구를 챙기나요?"
              why="고른 분에 맞춰 화면과 말투를 정해 드려요. 약과 병은 보호자가 대신 적어요."
            />
            <Choice
              on={who === 'child'}
              icon={ICONS.child}
              title="아이"
              sub="아이 폰은 큰 버튼 하나씩 · 여남이와 함께"
              onClick={() => pick('child')}
            />
            <Choice
              on={who === 'parent'}
              icon={ICONS.elder}
              title="어르신"
              sub="글씨를 크게 · 한 화면에 하나씩"
              onClick={() => pick('parent')}
            />
            <Choice
              on={who === 'other'}
              icon={ICONS.family}
              title="다른 가족"
              sub="배우자·형제 등 · 보통 화면"
              onClick={() => pick('other')}
            />
          </Screen>
        )
      case 'OP1':
      case 'OP1s':
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            progress={progress(1)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={<Next disabled={!name.trim()} onClick={() => go('OP2')} />}
          >
            <Ask
              q={isOther ? '챙길 가족을(아픈 환자) 뭐라고 부를까요?' : '뭐라고 불러 드릴까요?'}
              why="부르는 이름으로 호칭이나 애칭을 써 주세요."
            />
            <label className="label" htmlFor="op1-name">
              부르는 이름 <small>· 눌러서 쓰기</small>
            </label>
            <Field
              id="op1-name"
              className={name.trim() ? 'big filled' : 'big'}
              aria-label="부르는 이름"
              data-testid={`${step}-name`}
              placeholder={isOther ? '예: 첫째, 우리 딸' : '예: 하늘이'}
              value={name}
              maxLength={20}
              onChange={(e) => setName(e.target.value)}
            />
            <Chips
              options={(isOther ? ['첫째', '둘째', '막내'] : ['하늘이', '별이', '바다']).map((v) => ({
                value: v,
                label: v,
              }))}
              value={name}
              onChange={setName}
            />
            <p className="field-hint">별명도 좋아요. 잠금 화면 알림에는 이름이 나오지 않아요.</p>
          </Screen>
        )
      case 'OP2':
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            progress={progress(1)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <>
                <Next
                  onClick={() => {
                    // I-005 보호자 폰은 보호자 기준(아이 나이로 고르지 않음)
                    setView(!isOther && (age <= 13 || age >= 65) ? 'step' : 'all')
                    go(needLegal ? 'OP4' : 'OP5')
                  }}
                />
                <p className="foot-note">태어난 해와 성별은 이 폰에만 두어요</p>
              </>
            }
          >
            <Ask
              q={
                <>
                  {subj} 언제
                  <br />
                  태어났어요?
                </>
              }
              why="나이에 맞춰 글씨와 화면을 맞춰 드려요. 태어난 해만 받아요."
            />
            <YearPicker value={year} steps={[-10, -1, 1, 10]} onChange={setYear} label={`${age}세`} />
            <p className="field-hint">칸을 눌러 바로 써도 되고, 버튼으로 바꿔도 돼요</p>
            <p className="label">
              성별 <small>· 골라도, 안 골라도 돼요</small>
            </p>
            <Chips options={SEX_OPTIONS} value={sex} onChange={(v) => setSex(sex === v ? '' : (v as typeof sex))} />
            {/* D-049 · I-005: 본인 길만 */}
            {!isOther && (age <= 13 || age >= 65) && (
              <p className="notice-box">
                <b>한 단계씩 천천히 보여 드릴게요</b>
                {age <= 13 ? '13세 이하라서' : '65세 이상이라서'} 골라 둔 거예요 · 더보기 › 화면에서 바꿀 수 있어요
              </p>
            )}
          </Screen>
        )
      case 'OP4':
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            progress={progress(1)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={<Next label="확인했어요" disabled={!legal || !relation} onClick={() => go('OP5')} />}
          >
            <Ask
              q="만 14세 미만은 부모님 확인이 필요해요"
              why="건강 기록은 민감한 정보라서, 법정대리인이 대신 동의해야 해요."
            />
            <p className="why lead">
              지금 이 폰을 들고 있는 분이 <b>{name}</b>의 부모나 후견인이라면 아래를 눌러 주세요.
            </p>
            <button
              data-testid={`${step}-agree-all`}
              className={legal ? 'agree-card on' : 'agree-card'}
              aria-pressed={legal}
              onClick={() => setLegal((v) => !v)}
            >
              <Tick on={legal} />
              저는 {name}의 법정대리인(부모·후견인)이에요
            </button>
            <p className="label">{josa(name, '와')}의 관계</p>
            <Chips
              options={['엄마', '아빠', '후견인', '기타'].map((v) => ({ value: v, label: v }))}
              value={relation}
              onChange={(v) => {
                setRelation(v)
                // F18 뒤 '나를 뭐라고 부르나요?'에 미리 채움
                if (v === '엄마' || v === '아빠') setMyName((n) => n || v)
              }}
            />
          </Screen>
        )
      case 'OP5':
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            progress={progress(2)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <>
                <Next onClick={() => go('OP7')} />
                <p className="foot-note">실제로 나누는 것은 설정 끝에서 동의한 뒤예요</p>
              </>
            }
          >
            <Ask
              q="가족과 같이 볼까요?"
              why={
                isOther
                  ? '나누면 다른 가족 폰에도 알림이 가고, 폰을 바꿔도 기록이 남아요.'
                  : '나누면 보호자 폰에도 알림이 가고, 폰을 바꿔도 기록이 남아요.'
              }
            />
            <Choice
              on={share}
              icon={ICONS.family}
              title="가족과 같이 봐요 · 권해요"
              testid="share"
              sub="보호자 폰에서도 보고, 기록이 없으면 알려 줘요"
              onClick={() => setShare(true)}
            />
            <Choice
              on={!share}
              icon={ICONS.lock}
              title="혼자만 봐요"
              testid="alone"
              sub={
                isOther
                  ? '지금은 이 폰에서만 챙겨요 · 나중에 가족을 더할 수 있어요'
                  : '기록은 이 폰 안에만 · 나중에 가족을 더할 수 있어요'
              }
              onClick={() => setShare(false)}
            />
          </Screen>
        )
      case 'OP7': {
        const typed = condDraft.trim()
        const count = conds.length + (typed && !conds.some((c) => c.name === typed) ? 1 : 0)
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            progress={progress(3)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <>
                <Next
                  label={count ? `${count}개 골랐어요 · 다음` : '다음'}
                  disabled={count === 0}
                  onClick={() => {
                    // 직접 쓴 이름은 '더하기' 없이 [다음]을 누를 때 함께 넣는다(B4 v0.84)
                    if (typed && !conds.some((c) => c.name === typed))
                      setConds((cs) => [...cs, { name: typed, year: THIS_YEAR - 1 }])
                    setCondDraft('')
                    setCondIdx(0)
                    go('OP8')
                  }}
                />
                <button
                  data-testid={`${step}-unknown`}
                  className="link small"
                  onClick={() => {
                    setConds([])
                    // B3 전까지 지금 약 등록 길(MN1은 B3)
                    go('OM1')
                  }}
                >
                  아직 몰라요 · 나중에 적을게요
                </button>
              </>
            }
          >
            <Ask
              q={`${josa(name, '는')} 어디가 아파요?`}
              why="병원에서 들은 병 이름을 골라 주세요. 여러 개 골라도 돼요."
            />
            <Chips
              className="grid3"
              options={[...new Set([...COMMON_CONDITIONS, ...conds.map((c) => c.name)])].map((n) => ({
                value: n,
                label: n,
              }))}
              value={conds.map((c) => c.name)}
              onChange={(n) =>
                setConds((cs) =>
                  cs.some((c) => c.name === n)
                    ? cs.filter((c) => c.name !== n)
                    : [...cs, { name: n, year: THIS_YEAR - 1 }],
                )
              }
            />
            <Field
              aria-label="병 이름"
              data-testid="OP7-condition"
              placeholder="목록에 없으면 직접 쓰기 · 예: [병 이름]"
              maxLength={40}
              value={condDraft}
              onChange={(e) => setCondDraft(e.target.value)}
            />
            <p className="field-hint">병 이름은 암호화해 보관하고 잠금 화면 알림에는 나오지 않아요</p>
          </Screen>
        )
      }
      case 'OP8': {
        const c = conds[condIdx]
        // OP9(보는 방식)는 지웠다(B4 v0.85). 다음은 MN1 — B3 전까지 지금 약 등록 길(OM1)
        const nextCond = () => (condIdx + 1 < conds.length ? setCondIdx(condIdx + 1) : go('OM1'))
        if (!c) return null
        const setYearOf = (y: number | null) =>
          setConds((cs) => cs.map((x, i) => (i === condIdx ? { ...x, year: y } : x)))
        return (
          <Screen
            className="intro"
            title=""
            onBack={() => (condIdx > 0 ? setCondIdx(condIdx - 1) : back())}
            progress={progress(3)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <>
                <Next onClick={nextCond} />
                <button
                  className="link small"
                  onClick={() => {
                    setYearOf(null)
                    nextCond()
                  }}
                >
                  몰라요 · 건너뛸게요
                </button>
                <p className="foot-note">진단받은 해는 이 폰에만 두어요</p>
              </>
            }
          >
            <Ask
              q="언제 처음 진단받았어요?"
              why={`${c.name}${conds.length > 1 ? ` · ${condIdx + 1}/${conds.length}` : ''} · 진단받은 해만 받아요. 모르면 건너뛰어도 돼요.`}
            />
            <YearPicker
              value={c.year ?? THIS_YEAR}
              steps={[-5, -1, 1, 5]}
              onChange={setYearOf}
              label={`${Math.max(0, THIS_YEAR - (c.year ?? THIS_YEAR))}년 됐어요`}
            />
            <p className="field-hint">연도를 바로 써도 되고 버튼으로 눌러도 돼요.</p>
            <p className="notice-box">
              <b>진료 한 장에 함께 적혀요</b>
              언제부터 치료했는지 의사 선생님이 바로 봐요
            </p>
          </Screen>
        )
      }
      case 'OM1':
        return (
          <Screen
            title="약 등록"
            onBack={back}
            progress={progress(3)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <button className="btn" onClick={() => go('O08')}>
                나중에 등록할게요
              </button>
            }
          >
            <Question
              q="먹는 약을 알려 주세요"
              why="약봉투가 있으면 찍기만 하면 돼요. 글자는 이 폰 안의 AI가 읽어요."
            />
            <Choice
              icon={ICONS.camera}
              title="약봉투 찍기"
              sub="가장 빨라요"
              chev
              onClick={() => readPhoto('camera')}
            />
            <Choice
              icon={ICONS.camera}
              title="처방전 찍기"
              sub="약봉투가 없을 때"
              chev
              onClick={() => readPhoto('camera')}
            />
            <Choice
              icon={ICONS.image}
              title="사진에서 고르기"
              sub="미리 찍어 둔 약봉투·처방전 사진"
              chev
              onClick={() => readPhoto('gallery')}
            />
            <Choice icon={ICONS.pen} title="직접 적기" sub="약 이름을 하나씩" chev onClick={() => go('OM3')} />
          </Screen>
        )
      case 'OM2':
        return (
          <Screen
            title="약봉투 찍기"
            onBack={() => {
              readTurn.current++
              back()
            }}
          >
            <Question
              q={
                readingAgain ? '한 번 더 꼼꼼히 읽는 중이에요' : reading ? '약 이름을 읽는 중이에요' : '사진을 기다려요'
              }
              why={
                readingAgain
                  ? '약 이름이 잘 안 보여서 다시 읽고 있어요(10초쯤). 이 폰 안에서만 읽어요.'
                  : '이 폰 안에서만 읽어요. 사진은 서버로 가지 않아요.'
              }
            />
          </Screen>
        )
      case 'OM2x':
        return (
          <Screen
            title="약봉투 찍기"
            onBack={back}
            progress={progress(3)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <button className="btn" onClick={() => go('O08')}>
                약은 나중에 등록할게요
              </button>
            }
          >
            <Question q="글자를 못 읽었어요" why="빛이 반사되거나 흔들리면 그럴 수 있어요. 다른 방법으로 이어 가요." />
            <Choice
              icon={ICONS.camera}
              title="다시 찍기"
              sub="밝은 곳에서, 봉투를 평평하게"
              chev
              onClick={() => readPhoto('camera')}
            />
            <Choice
              icon={ICONS.calendar}
              title="사진에서 고르기"
              sub="찍어 둔 사진이 있으면"
              chev
              onClick={() => readPhoto('gallery')}
            />
            <Choice icon={ICONS.pen} title="직접 적기" sub="약 이름을 하나씩" chev onClick={() => go('OM3')} />
          </Screen>
        )
      case 'OM3':
        return (
          <Screen
            title="약 확인"
            onBack={back}
            progress={progress(3)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <Next label={`약 ${meds.length}개 · 다음`} disabled={meds.length === 0} onClick={() => go('OM4')} />
            }
          >
            <Question
              q={fromPhoto ? '이렇게 읽었어요' : '약 이름을 적어 주세요'}
              why={
                fromPhoto
                  ? '다르게 읽은 약만 고치거나 빼 주세요. 양·기간은 나중에 내 약에서 채워도 돼요.'
                  : '여러 개 넣을 수 있어요. 양·기간은 나중에 내 약에서 채워도 돼요.'
              }
            />
            {fromPhoto && photoNotice.length > 0 && (
              <div className="notice" data-testid="OM3-notice">
                {photoNotice.map((l) => (
                  <p key={l}>{l}</p>
                ))}
              </div>
            )}
            <div className="group">
              {meds.map((m) => (
                <div key={m.id} className="row place-row">
                  <Field
                    className="grow"
                    aria-label="약 이름"
                    data-testid="OM3-med"
                    value={m.name}
                    onChange={(e) =>
                      setMeds((ms) => ms.map((x) => (x.id === m.id ? { ...x, name: e.target.value } : x)))
                    }
                  />
                  <span className="sub" data-testid="OM3-sum">
                    {m.amount}
                    {m.unit} · 하루 {slots.length || 1}번
                  </span>
                  <button className="btn text" onClick={() => setMeds((ms) => ms.filter((x) => x.id !== m.id))}>
                    빼기
                  </button>
                </div>
              ))}
            </div>
            <div className="row">
              <Field
                className="grow"
                aria-label="약 더 넣기"
                data-testid="OM3-more"
                placeholder="약 이름"
                maxLength={40}
                value={medDraft}
                onChange={(e) => setMedDraft(e.target.value)}
              />
              <button
                data-testid="OM3-add"
                className="btn small answer"
                disabled={!medDraft.trim()}
                onClick={() => {
                  setMeds((ms) => [...ms, { id: newId(), name: medDraft.trim(), amount: 1, unit: '정' }])
                  setMedDraft('')
                }}
              >
                약 더 넣기
              </button>
            </div>
          </Screen>
        )
      case 'OM4':
        return (
          <Screen
            title="약 먹을 시간"
            onBack={back}
            progress={progress(3)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={<Next label="좋아요 · 다음" disabled={slots.length === 0} onClick={() => go('O08')} />}
          >
            <Question
              q="약 먹을 시간이에요"
              why="같이 먹는 약은 한 번에 알려 드려요. 시각을 누르면 바꿀 수 있어요. 바꾼 시각은 생활 시간이 돼요."
            />
            {SLOTS.filter((s) => moreSlots || slots.includes(s)).map((s) => {
              const on = slots.includes(s)
              return (
                <div key={s} className="row">
                  <button
                    className={on ? 'choice on with-icon grow' : 'choice with-icon grow'}
                    aria-pressed={on}
                    onClick={() =>
                      setSlots((ss) =>
                        on ? ss.filter((x) => x !== s) : SLOTS.filter((x) => x === s || ss.includes(x)),
                      )
                    }
                  >
                    <span className="grow">
                      {SLOT_LABEL[s]} · {hhmm(slotTimes[s] ?? DEFAULT_LIFE_TIME[s])}
                      <small>{meds.map((m) => m.name).join(', ')}</small>
                    </span>
                    <span className={on ? 'check on' : 'check'} aria-hidden>
                      ✓
                    </span>
                  </button>
                  {on && (
                    <input
                      className="field time"
                      type="time"
                      aria-label={`${SLOT_LABEL[s]} 시각 바꾸기`}
                      data-testid={`O08-time-${s}`}
                      value={slotTimes[s] ?? DEFAULT_LIFE_TIME[s]}
                      onChange={(e) => e.target.value && setSlotTimes((t) => ({ ...t, [s]: e.target.value }))}
                    />
                  )}
                </div>
              )
            })}
            {!moreSlots && slots.length < SLOTS.length && (
              <button className="btn" data-testid="OM4-more" onClick={() => setMoreSlots(true)}>
                ＋ 시간 더하기
              </button>
            )}
          </Screen>
        )
      case 'O08':
        return (
          <Screen
            title="알림·가족"
            onBack={back}
            progress={progress(4)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <div style={{ display: 'grid', gap: 8 }}>
                <Next label="알림 켜러 가기" onClick={() => go('O09')} />
                <button
                  data-testid={`${step}-skip`}
                  className="btn"
                  onClick={() => {
                    setNotif(false)
                    void afterNotif()
                  }}
                >
                  알림 없이 계속
                </button>
              </div>
            }
          >
            <Question q="잠금 화면에 이렇게 떠요" why="허락 창을 띄우기 전에, 무엇이 오는지 먼저 보여 드려요." />
            {/* D-028 실제 알림과 같게: 잠금 화면엔 앱 이름만, 풀면 때만(이름·약 이름·병 이름 없음) */}
            <div className="card">
              <span className="sub">잠금 화면</span>
              <strong style={{ display: 'block' }}>다나</strong>
            </div>
            <div className="card">
              <span className="sub">잠금을 풀면 · 다나 · 지금</span>
              <strong style={{ display: 'block' }}>여남이: 아침 약 시간이에요</strong>
              <span className="sub">눌러서 대화방에서 확인해요</span>
              <div className="chips">
                <span className="chip">먹었어요</span>
                <span className="chip">조금 있다가</span>
              </div>
            </div>
            <p className="section">받는 사람마다 말이 달라요</p>
            <div className="group" data-testid="O08-who">
              <div className="row place-row">
                <strong className="grow">내 폰</strong>
                <span className="sub">아침 약 시간이에요 · 눌러서 대화방에서 확인해요</span>
              </div>
              <div className="row place-row">
                <strong className="grow">아이 폰</strong>
                <span className="sub">아침 약 시간이에요 · 눌러서 답해요</span>
              </div>
              <div className="row place-row">
                <strong className="grow">가족 폰</strong>
                <span className="sub">답이 없을 때만 · 아침 약 기록이 아직 없어요</span>
              </div>
            </div>
            <p className="sub">알림에는 이름·약 이름·병 이름이 나오지 않아요</p>
            {error && <p className="notice">{error}</p>}
          </Screen>
        )
      case 'O09':
        return (
          <Screen
            title="알림 허락"
            onBack={back}
            progress={progress(4)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <div style={{ display: 'grid', gap: 8 }}>
                <Next
                  label="켜고 계속"
                  onClick={async () => {
                    await app.store.requestPermission('notifications').catch(() => undefined)
                    const st = await app.store.alarmStatus().catch(() => null)
                    setNotif(st ? st.notifications : true)
                    void afterNotif()
                  }}
                />
                <button
                  data-testid={`${step}-later`}
                  className="btn"
                  onClick={() => {
                    setNotif(false)
                    void afterNotif()
                  }}
                >
                  나중에 할게요
                </button>
              </div>
            }
          >
            <Question
              q="알림을 켜면 준비가 거의 끝나요"
              why="허락 창은 켠 것마다 한 번씩 떠요. 나머지는 쓸 때 여쭤봐요."
            />
            <div className="list-row">
              <Badge d={ICONS.bell} />
              <span className="grow">
                <strong>알림</strong>
                <small>약 먹을 시간에 알려 드려요</small>
              </span>
              {permSwitch(perm?.notifications, 'O09-notif')}
            </div>
            <div className="list-row">
              <Badge d={ICONS.clock} />
              <span className="grow">
                <strong>정확한 시간에 울리기</strong>
                <small>절전 중에도 제시간에 · 대화방 안내에서 켜요</small>
              </span>
              {permSwitch(perm?.exactAlarm, 'O09-exact')}
            </div>
            <div className="list-row">
              <Badge d={ICONS.camera} />
              <span className="grow">
                <strong>카메라</strong>
                <small>약봉투를 찍을 때만 써요 · 쓸 때만</small>
              </span>
            </div>
            {error && <p className="notice">{error}</p>}
          </Screen>
        )
      case 'OP5a': {
        const all = agree.sensitive && agree.overseas
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            progress={progress(4)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <>
                <Next
                  label={isOther ? '동의하고 다음' : busy ? '저장 중…' : '동의하고 연결하기'}
                  disabled={!all || busy}
                  onClick={async () => {
                    if (isOther) return go('ME')
                    if (await finish(true)) go('OP11')
                  }}
                />
                {!isOther ? (
                  <button
                    className="link small"
                    disabled={busy}
                    onClick={async () => {
                      setShare(false)
                      if (await finish(false)) go('O10')
                    }}
                  >
                    혼자만 볼게요
                  </button>
                ) : (
                  // 보호자 길(B5 OP5a): 동의는 같고, 다른 가족 초대(OP11)만 건너뛴다
                  <button
                    className="link small"
                    disabled={!all || busy}
                    onClick={() => {
                      setShare(false)
                      go('ME')
                    }}
                  >
                    동의하고 혼자만 볼게요
                  </button>
                )}
                <p className="foot-note">동의는 더보기 › 내 정보에서 언제든 거둘 수 있어요</p>
              </>
            }
          >
            <Ask q="동의가 필요해요" why="법으로 받아야 하는 동의예요. 하나씩 펼쳐서 읽을 수 있어요." />
            <button
              data-testid={`${step}-agree-all`}
              className={all ? 'agree-card on' : 'agree-card'}
              aria-pressed={all}
              onClick={() => setAgree({ sensitive: !all, overseas: !all })}
            >
              <Tick on={all} />
              모두 동의해요
            </button>
            <AgreeItem
              on={agree.sensitive}
              title="① 건강 정보(민감 정보) 수집·이용"
              testid="sensitive"
              onClick={() => setAgree((a) => ({ ...a, sensitive: !a.sensitive }))}
            >
              <p>{SENSITIVE.lead}</p>
              <ConsentTable rows={SENSITIVE.rows} />
              <p>{SENSITIVE.note}</p>
            </AgreeItem>
            <AgreeItem
              on={agree.overseas}
              title="② 기록 보관 서버(국외) 이전"
              testid="overseas"
              onClick={() => setAgree((a) => ({ ...a, overseas: !a.overseas }))}
            >
              <p>{OVERSEAS.lead}</p>
              <ConsentTable rows={OVERSEAS.rows} />
            </AgreeItem>
            <p className="notice-box">
              <b>왜 서버에 두나요?</b>
              보호자 폰과 같은 기록을 보고, 폰을 바꿔도 기록이 이어지게 하려고요.
            </p>
            {error && <p className="notice">{error}</p>}
          </Screen>
        )
      }
      case 'ME':
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            progress={progress(4)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <Next
                label={busy ? '저장 중…' : '다음'}
                disabled={!myName.trim() || busy}
                onClick={async () => {
                  if (await finish(true, myName.trim())) go(share ? 'OP11' : kidPhone && under14 ? 'OF1' : 'O10')
                }}
              />
            }
          >
            <Ask
              q={`${josa(name, '는')} 나를 뭐라고 부르나요?`}
              why="알림과 기록에 '엄마가 대신'처럼 이 말로 보여요."
            />
            <Chips
              options={['엄마', '아빠', '할머니', '할아버지'].map((v) => ({ value: v, label: v }))}
              value={myName}
              onChange={setMyName}
            />
            <Field
              aria-label="부르는 말"
              data-testid="OP11-call"
              value={myName}
              maxLength={20}
              onChange={(e) => setMyName(e.target.value)}
            />
            {error && <p className="notice">{error}</p>}
          </Screen>
        )
      case 'OP11': {
        const nextAfter: Step = kidPhone && under14 ? 'OF1' : 'O10'
        // OP11q 보호자 초대 · 코드: 초대를 만들면 같은 자리에서 코드 화면으로
        if (famInv)
          return (
            <TestScope id="OP11q">
              <Screen
                className="intro"
                title=""
                progress={progress(4)}
                steps={isOther ? undefined : SELF_STEPS}
                footer={<Next label="다음" onClick={() => go(nextAfter)} />}
              >
                <Ask
                  q={
                    <>
                      같이 챙길 가족을
                      <br />
                      초대해 주세요
                    </>
                  }
                  why="받은 분이 코드를 넣거나 카카오톡 링크를 누르면 바로 이어져요."
                />
                <InviteCode
                  inv={famInv}
                  who={`${famRel && famRel !== '기타' ? famRel : '가족'}에게 알려 줄 코드`}
                  text={`${name}의 기록을 같이 봐요`}
                  onRenew={(c) => setFamInv({ ...famInv, ...c })}
                />
              </Screen>
            </TestScope>
          )
        return (
          <Screen
            className="intro"
            title=""
            progress={progress(4)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <>
                <Next
                  label="카카오톡 · QR로 초대"
                  disabled={!famRel || !shareAgree}
                  onClick={() => makeInvite('family')}
                />
                <button data-testid={`${step}-later`} className="link small" onClick={() => go(nextAfter)}>
                  나중에 할게요
                </button>
              </>
            }
          >
            <Ask
              q={
                <>
                  같이 챙길 가족을
                  <br />
                  초대해 주세요
                </>
              }
              why="받은 분이 코드를 넣거나 카카오톡 링크를 누르면 바로 이어져요."
            />
            <Chips
              options={['엄마', '아빠', '배우자', '형제', '자녀', '기타'].map((v) => ({ value: v, label: v }))}
              value={famRel}
              onChange={setFamRel}
            />
            <div className="group">
              <div className="kv">
                <span>할 수 있는 일</span>
                <Chips
                  options={[
                    { value: 'manage', label: '보기와 같이 기록' },
                    { value: 'view', label: '보기만' },
                  ]}
                  value={famPerm}
                  onChange={setFamPerm}
                />
              </div>
              <div className="kv">
                <span>알림</span>
                <b>기록이 없을 때 · 30분 뒤</b>
              </div>
            </div>
            <div className="card">
              <ShareConsent
                who={famRel && famRel !== '기타' ? famRel : ''}
                perm={famPerm}
                on={shareAgree}
                onToggle={() => setShareAgree((v) => !v)}
              />
            </div>
            {error && <p className="notice">{error}</p>}
          </Screen>
        )
      }
      case 'OF1':
        return (
          <Screen
            className="intro"
            title=""
            progress={progress(4)}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <>
                <Next label="다음" onClick={() => go('O10')} />
                <button className="link small" data-testid="OF1-none" onClick={() => go('O10')}>
                  {josa(name, '는')} 폰이 없어요 · 나중에
                </button>
              </>
            }
          >
            <Ask q={`${josa(name, '를')} 초대할까요?`} why="초대하면 같이 챙길 수 있어요" />
            <Choice
              on={kidWay === 'link'}
              icon={ICONS.link}
              title="카카오톡으로 보내기"
              testid="share"
              sub={`${name} 폰에서 링크를 눌러요`}
              onClick={async () => {
                setKidWay('link')
                const inv = kidInv ?? (await makeInvite('kid'))
                if (inv)
                  await navigator
                    .share?.({
                      title: '다나 초대',
                      text: `${name} 폰에서 이 링크를 눌러요`,
                      url: inviteUrl(inv.link_token),
                    })
                    .catch(() => undefined)
              }}
            />
            <Choice
              on={kidWay === 'qr'}
              icon={ICONS.qr}
              title="QR 보여 주기"
              testid="qr"
              sub={`${name} 폰으로 찍어요`}
              onClick={async () => {
                setKidWay('qr')
                if (!kidInv) await makeInvite('kid')
              }}
            />
            {kidInv && kidWay === 'qr' && (
              <InviteCode
                inv={kidInv}
                who={`${name} 폰에 넣을 코드`}
                text={`${name} 폰에서 이 링크를 눌러요`}
                qrFirst
                onRenew={(c) => setKidInv({ ...kidInv, ...c })}
              />
            )}
            {error && <p className="notice">{error}</p>}
          </Screen>
        )
      case 'O10': {
        if (kidInv && !kidChecked.current && created.current.target) {
          kidChecked.current = true
          void app.people
            .patientPhone(created.current.target)
            .then((v) => v && setKidLinked(true))
            .catch(() => undefined)
        }
        // 화면명세 v4.5 O10: 줄은 이름 · 약 · 약 알림 · 가족(가족과 같이 봐요 · 병 이름 · 아이 폰 줄은 지움)
        const lines: [boolean, string, string, AfterIntro][] = [
          [true, `${name} · ${age}세`, `${year}년생`, 'info'],
          [
            meds.length > 0,
            meds.length ? `약 ${meds.length}개` : '약',
            meds.length ? meds.map((m) => m.name).join(' · ') : '나중에 등록',
            'add',
          ],
          [Boolean(notif), '약 알림', notif ? '잠금 화면에 보여요' : '나중에 켜기', 'alarm'],
          [
            Boolean(famInv || kidLinked),
            '가족',
            famInv
              ? `${famRel && famRel !== '기타' ? famRel : '가족'} 초대함`
              : kidLinked
                ? `${name} 폰 이어짐`
                : '나중에 초대',
            'familyList',
          ],
        ]
        return (
          <Screen
            className="intro"
            footer={
              <Next
                label="시작하기"
                onClick={() => {
                  // 시작하기 갈래(화면명세 v4.5 O10): ① 본인 → 대화 목록 ② 보호자가 가족을 새로 등록 → OG8 → OG10
                  // ③ 65세 이상 · 어르신(E0)은 MVP2 — 그때까지 지금 길(①)
                  if (isOther) return go('OG8')
                  props.onDone()
                }}
              />
            }
          >
            <div className="done-head">
              <img src={doneEmblem} alt="" aria-hidden />
              <p className="kicker-line">준비 완료</p>
              <p className="q big">
                이제 {name}의 치유를
                <br />
                제가 도울게요
              </p>
            </div>
            <div className="group">
              {lines.map(([ok, title, sub, to]) => (
                <div key={title} className="done-row">
                  <Tick on={ok} />
                  <span className="grow">
                    <b>{title}</b>
                    <small>{sub}</small>
                  </span>
                  <button className="fix" onClick={() => props.onDone(to)}>
                    고치기 ›
                  </button>
                </div>
              ))}
            </div>
          </Screen>
        )
      }
      case 'OG8':
        return (
          <Screen
            className="intro"
            title=""
            onBack={AFTER_SAVE.has(trail[trail.length - 1] ?? '') ? undefined : back}
            progress={[2, 2]}
            steps={GUARD_STEPS}
            footer={
              <>
                <Next label="알림 켜러 가기" onClick={() => go('OG9')} />
                <button data-testid={`${step}-skip`} className="link small" onClick={() => go('OG10')}>
                  알림 없이 계속
                </button>
              </>
            }
          >
            <Ask
              kicker="알림 · 미리보기"
              q="이런 알림이 와요"
              why="허락 창을 띄우기 전에, 무엇이 오는지 먼저 보여 드려요."
            />
            <div className="lock-mock" aria-label="잠금 화면 알림 모양">
              <div className="note">
                <span className="meta">
                  <span>다나 · 지금</span>
                  <span>08:30</span>
                </span>
                <b>{linkedName ? `${linkedName} 님의` : '가족의'} 아침 약 기록이 아직 없어요</b>
                <span className="btn-row">
                  <span className="btn s primary">전화하기</span>
                  <span className="btn s">대신 적기</span>
                </span>
              </div>
            </div>
            <ul className="dot-list">
              <li>기록이 없을 때 30분 뒤</li>
              <li>중요 증상 · 많이 아플 때는 바로</li>
              <li>그 밖의 기록은 하루 요약으로</li>
            </ul>
          </Screen>
        )
      case 'OG9':
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            progress={[2, 2]}
            steps={GUARD_STEPS}
            footer={
              <>
                <Next
                  label="다음"
                  onClick={async () => {
                    await app.store.requestPermission('notifications').catch(() => undefined)
                    go('OG10')
                  }}
                />
                <button data-testid={`${step}-later`} className="link small" onClick={() => go('OG10')}>
                  나중에 할게요
                </button>
              </>
            }
          >
            <Ask kicker="알림 허락" q="알림을 켜면 준비가 끝나요" why="허락 창이 한 번 떠요." />
            <div className="card row">
              <Badge d={ICONS.bell} small />
              <span className="grow">
                <b className="title">알림</b>
                <small className="meta">기록이 없거나 많이 아플 때 알려 드려요</small>
              </span>
              {permSwitch(perm?.notifications, 'OG9-notif')}
            </div>
            <button
              className="card row"
              onClick={() => app.store.requestPermission('exactAlarm').catch(() => undefined)}
            >
              <Badge d={ICONS.clock} small />
              <span className="grow">
                <b className="title">정확한 시간에 울리기</b>
                <small className="meta">절전 중에도 제시간에</small>
              </span>
              {permSwitch(perm?.exactAlarm, 'OG9-exact')}
            </button>
          </Screen>
        )
      case 'OG10':
        return (
          <Screen className="intro" footer={<Next label="시작하기" onClick={() => props.onDone()} />}>
            <div className="done-head">
              <img src={doneEmblem} alt="" aria-hidden />
              <p className="kicker-line">준비 완료</p>
              {/* D-041 · t1312: 이어진 사람 이름(B4 OG10 '민지 님의 기록을…') */}
              <p className="q big">
                {linkedName ? `${linkedName} 님의 기록을` : '가족의 기록을'}
                <br />
                같이 볼 준비가 됐어요
              </p>
            </div>
            <div className="group">
              <div className="done-row">
                <Tick on />
                <span className="grow">
                  <b>{linkedName ? `${linkedName} 님과 이어졌어요` : '가족과 이어졌어요'}</b>
                  <small>{famPerm === 'view' && !isOther ? '보기만' : '보기와 같이 기록'}</small>
                </span>
              </div>
              <div className="done-row">
                <Tick on />
                <span className="grow">
                  <b>알림</b>
                  <small>기록이 없을 때 · 30분 뒤</small>
                </span>
              </div>
            </div>
          </Screen>
        )
    }
  }

  async function afterNotif() {
    // 환자 본인이 '혼자만 봐요'면 동의(OP5a)를 건너뛰고 바로 저장 → 준비 완료
    if (!isOther && !share) {
      if (await finish(false)) go('O10')
      return
    }
    go('OP5a')
  }
}

/** 연도 칸(OP2 · OP8): 칸을 눌러 바로 쓰거나 −10 −1 +1 +10 버튼으로(B4 v4.3) */
function YearPicker(props: { value: number; steps: number[]; onChange: (y: number) => void; label: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const clamp = (y: number) => Math.min(THIS_YEAR, Math.max(1900, y))
  const id = useTestId('year')
  return (
    <>
      <label className="field year big filled">
        <input
          className="num"
          inputMode="numeric"
          aria-label="연도"
          data-testid={id}
          maxLength={4}
          value={draft ?? String(props.value)}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '').slice(0, 4)
            setDraft(v)
            if (v.length === 4) props.onChange(clamp(Number(v)))
          }}
          onBlur={() => setDraft(null)}
        />
        <span className="unit">년</span>
        <span className="age" aria-live="polite">
          {props.label}
        </span>
        <svg className="pen" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
          <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />
        </svg>
      </label>
      <div className="year-steps">
        {props.steps.map((d) => (
          <button
            key={d}
            className={Math.abs(d) === 1 ? 'btn mid' : 'btn'}
            onClick={() => {
              setDraft(null)
              props.onChange(clamp(props.value + d))
            }}
          >
            {d > 0 ? `+${d}` : `−${-d}`}
          </button>
        ))}
      </div>
    </>
  )
}

/** 동의 한 줄: 누르면 체크, '자세히'로 문구를 펼친다(B4 v4.3 OP5a: 체크 · 제목 · 필수 · 자세히) */
function AgreeItem(props: {
  on: boolean
  title: string
  onClick: () => void
  children: ReactNode
  /** 시험 이름표 역할(예 'sensitive') — 화면 ID가 앞에 붙는다 */
  testid?: string
}) {
  const [open, setOpen] = useState(false)
  const id = useTestId(`agree-${props.testid ?? 'item'}`)
  return (
    <div className="agree-box">
      <div className="agree-line">
        <button className="agree-tap" data-testid={id} aria-pressed={props.on} onClick={props.onClick}>
          <Tick on={props.on} />
          <span className="grow">{props.title}</span>
          <span className="need">필수</span>
        </button>
        <button className="more" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? '접기' : '자세히'}
        </button>
      </div>
      {open && <div className="consent-text">{props.children}</div>}
    </div>
  )
}

export function ConsentTable(props: { rows: ConsentRow[] }) {
  return (
    <dl>
      {props.rows.map((r) => (
        <div key={r.k}>
          <dt>{r.k}</dt>
          <dd>{r.v}</dd>
        </div>
      ))}
    </dl>
  )
}

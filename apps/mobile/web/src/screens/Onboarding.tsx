import { ShareConsent } from '../ui/ShareConsent'
import { saveLifeTimes, type LifeValue } from '../data/lifeTimes'
import type { Slot } from '../data/planner'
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
import { hhmm, WORD5 } from '../app/time'
import { SeverityHelp } from '../ui/SeverityHelp'
import { ampmLabel } from '../app/timePick'
import { COMMON_CONDITIONS, SEX_OPTIONS } from '../data/conditions'
import { OVERSEAS, SENSITIVE, type ConsentRow } from '../data/consentText'
import { inviteUrl, type Invite } from '../data/invites'
import { NeedNetwork, StepError, why, type PersonInput } from '../data/people'
import { toRows } from '../data/medDraft'
import { MedNew, type IntroMeds } from './MedNew'
import { Chips, Choice, Field, ICONS, Next, Screen, TestScope, useTestId } from '../ui/kit'
import { useToTop } from '../ui/scroll'
import { setLook } from '../ui/look'
import { useBack } from '../ui/back'
import { InviteAccept } from './Family'
import { josa } from '../app/josa'
import { failMessage, ServerError } from '../data/people'
import { nowDate } from '../app/clock'
import { useFill } from '../data/settings'
import { LineIcon } from '../ui/icons'

/**
 * 첫 실행(인트로) — B5 화면명세 v1.0 인트로 절 · B4 v1.0 3.1 흐름 그대로(12/5 팀장: 축소 철회, 지시문 W0).
 * 공통: O00 → O01 → O02 → O03
 * 환자 본인: OP1s → OP2 (→ OP4) → OP7 → OP8 → MN → OP5a(가족과 같이 볼까요? + 동의) → OP11 → O10
 *   (명세 v4.21: OP5 삭제 — OP5a가 항상 나오고 '혼자만 볼게요'면 O10)
 *   OP1s 아래 '가족이 먼저 나를 등록했어요' → OG2p(환자용 6자리 코드, 폰 연결 초대만) → 바로 시작
 * 보호자가 가족을 새로: OG1 → OGN → OP1 … OP5a → 나를 부르는 말 → OP11 → OF1(14세 미만 아이) → O10
 * 초대받은 보호자: OG1 → OGL(받은 링크) · OG2(6자리 코드) → OGM(이름) → OG8(알림, OG9 합침) → OG10
 * 가족초대 링크(`/i/`, 구분자 family)로 열면 O03 · 역할 선택 · 동의 없이 OGL부터(정의 v4.2 1장)
 * 새 폰으로: O03 '기존 사용자이신가요?' → O03a(번호 · QR) · O03b(예전 폰이 없어요)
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
  | 'OP7'
  | 'OP8'
  | 'MN'
  | 'OP5a'
  | 'OP11'
  | 'OF1'
  | 'O10'
  | 'OGC'
  | 'OG2p'
  | 'OG8'
  | 'OGM'
  | 'OG10'

/** 준비 완료(O10)에서 '고치기 ›'로 열 화면 */
export type AfterIntro = 'info' | 'add' | 'alarm' | 'familyList' | 'invite'

const THIS_YEAR = nowDate().getFullYear()

/** 사람·동의를 서버에 만든 뒤의 단계: 뒤로 가도 만들기 전 화면으로 돌아가지 않는다 */
const AFTER_SAVE = new Set<string>(['OP11', 'OF1', 'O10', 'OGM', 'OG8', 'OG10'])

/** O02 연습 칩 · 아픈 정도 5칸(B4 v4.3 O02) */
const PRACTICE = ['머리가 아파요', '어지러워요', '속이 메스꺼워요', '피곤해요']
/** 보호자 연결 진행 막대 2칸 이름(B4 v4.3 OG1 · OGN · OG8) */
const GUARD_STEPS = ['연결', '알림']
/** 설계 v4.1 R-03 OGM 관계 칩(B4 v4.16). '그 밖에'는 관계 '가족'으로 남긴다 */
const OGM_RELS = ['엄마', '아빠', '배우자', '자녀', '형제자매', '그 밖에']
/** 보호자 가족 새로 등록 길: 이름은 준비 완료 뒤 OGM에서 받으므로 그때까지 쓰는 이름 */
const GUARD_NAME_LATER = '보호자'
/** 환자 본인 길(OP1s …)은 첫 칸 이름이 '나' */
const SELF_STEPS = ['내정보', '가족 초대', '병과 약', '알림설정']

function hhmmNow() {
  return hhmm(nowDate().toISOString())
}

/** O01 · O02 맨 위 64px 줄: 점 2개(지금 단계만 길게) + '1 / 2'. 와이어프레임처럼 본문 밖 머리 자리(결함 D-B2-01) */
function Dots(props: { n: number }) {
  return (
    <div className="intro-dots" aria-label={`2단계 중 ${props.n}단계`}>
      <span className="pips">
        {[1, 2].map((i) => (
          <i key={i} className={i === props.n ? 'on' : undefined} />
        ))}
      </span>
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
  /**
   * D-B6-06 GM4 '＋ 챙길 사람 더하기': 가입된 보호자 폰에서 OGN부터 사람 하나를 더 등록한다.
   * 나(보호자)는 이미 있지만 이 사람이 나를 부르는 말은 다를 수 있어 '나를 부르는 말'(ME)은 꼭 받는다(B-5 희성님 12/13 재결정).
   * 이 폰의 보는 방식(X6)은 바꾸지 않는다.
   * OGN의 ‹(또는 폰 뒤로)는 onCancel로 GM4에 돌아간다.
   */
  add?: { onCancel: () => void }
}) {
  const fill = useFill()
  const app = useApp()
  const adding = Boolean(props.add)
  const created = useRef<{ me: string | null; target: string | null }>({
    me: adding ? app.me : null,
    target: null,
  })
  // 정의 v4.2 1장: 가족초대 링크(구분자 family)로 열면 O03 · 역할 선택 · 동의를 건너뛰고 OGL(OGC)부터
  const [step, setStepRaw] = useState<Step>(adding ? 'OGN' : props.link ? 'OGC' : props.revoked ? 'O00r' : 'O00')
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
    if (trail.length === 0) {
      if (!props.add) return false
      props.add.onCancel()
      return true
    }
    back()
    return true
  }, 0)

  // 명세 v4.21 O03: 환자예요 · 보호자예요 · 기존 사용자이신가요?(새 폰으로 옮기기)
  const [role, setRole] = useState<'patient' | 'guardian' | 'move'>(adding ? 'guardian' : 'patient')
  const [start, setStart] = useState<'new' | 'link' | 'code'>(props.link ? 'link' : 'new')
  const [who, setWho] = useState<'child' | 'parent' | 'other'>('child')
  const [name, setName] = useState('')
  // 더하기(GM4)로 열면 OG1을 거치지 않으므로 아이(첫 칸)에 맞춘 태어난 해로 시작
  const [year, setYear] = useState(THIS_YEAR - (adding ? 10 : 30))
  const [sex, setSex] = useState<'female' | 'male' | 'none' | ''>('')
  const [legal, setLegal] = useState(false)
  const [relation, setRelation] = useState<string | null>(null)
  const [shareAgree, setShareAgree] = useState(false) // I-024 ④
  const [conds, setConds] = useState<{ name: string; year: number | null }[]>([])
  const [condDraft, setCondDraft] = useState('')
  const [condIdx, setCondIdx] = useState(0)
  const [view, setView] = useState<'all' | 'step'>('all')
  // FR-PLT-007: OP9에서 고른 보는 방식이 X6 '보는 방식'의 처음 값
  useEffect(() => {
    if (!adding) setLook({ view })
  }, [view, adding])
  const [introMeds, setIntroMeds] = useState<IntroMeds | null>(null)
  // 설계 v4.1 R-04 OG8: 알림 허락 결과(거절이면 OG10 알림 줄 '알림 꺼짐')
  const [guardNotif, setGuardNotif] = useState<boolean | null>(null)
  // D-695-03: OG8 '알림 켜러 가기'로 허락을 물었는지('알림 없이 계속'이면 OG10은 꺼짐 그대로)
  const askedNotif = useRef(false)
  // 설계 v4.1 R-03 OGM: 보호자 이름(필수) · 관계(초대에 담긴 값이 처음 값)
  const [ogmName, setOgmName] = useState('')
  const [ogmRel, setOgmRel] = useState('엄마')
  const [ogmFromInvite, setOgmFromInvite] = useState(false)
  const [notif, setNotif] = useState<boolean | null>(null)
  const [agree, setAgree] = useState({ sensitive: false, overseas: false })
  // F21 O10: 아이 폰이 실제로 이어졌는지(코드로 이었으면 '연결됨')
  const [kidLinked, setKidLinked] = useState(false)
  const kidChecked = useRef(false)
  const [practice, setPractice] = useState<{ place: string; level: number }>({ place: '', level: 0 })
  const [kidWay, setKidWay] = useState<'link' | 'qr' | null>(null)
  const [famRel, setFamRel] = useState<string | null>(null)
  const famPerm = 'manage' as const // 12/19 결정: 초대에서 역할을 묻지 않음(처음 값 대신 적기 켬, 바꾸기는 설정)
  const [famInv, setFamInv] = useState<Invite | null>(null)
  const [kidInv, setKidInv] = useState<Invite | null>(null)
  const [error, setError] = useState('')
  useEffect(() => setError(''), [step]) // D-059: 화면이 바뀌면 앞 화면의 저장 오류를 지움
  // D-695-03: OG10에서 폰 알림 상태를 다시 읽는다 — 허락 창 · 설정 화면에서 돌아온 뒤에 켰어도 '알림 꺼짐'에 머물지 않게
  // (옛 네이티브는 허락 창의 답을 기다리지 않고 끝내 OG8이 답하기 전 상태를 읽었다)
  useEffect(() => {
    if (step !== 'OG10' || guardNotif !== false || !askedNotif.current) return
    const read = () =>
      void app.store
        .alarmStatus()
        .then((st) => st.notifications && setGuardNotif(true))
        .catch(() => undefined)
    const onShow = () => document.visibilityState === 'visible' && read()
    read()
    document.addEventListener('visibilitychange', onShow)
    window.addEventListener('focus', read)
    return () => {
      document.removeEventListener('visibilitychange', onShow)
      window.removeEventListener('focus', read)
    }
  }, [step, guardNotif, app.store])
  const [busy, setBusy] = useState(false)
  // R-758-01: 코드·링크로 합류한 환자·아이 폰도 합류 직후 알림 → 정확한 시간 허락을 바로 묻는다(거절해도 이어감, OG8과 같은 순서)
  async function askAlarmThenDone() {
    await app.store.requestPermission('notifications').catch(() => undefined)
    await app.store.requestPermission('exactAlarm').catch(() => undefined)
    props.onDone()
  }

  const isOther = role === 'guardian'
  // OG8 · OG10: 이어진 가족 이름(새로 등록했으면 그 이름, 초대로 이었으면 내 사람 아닌 첫 사람)
  const [ogmSubject, setOgmSubject] = useState('')
  const linkedName =
    ogmSubject || (isOther ? name : String(app.persons.find((p) => p.id !== app.me)?.display_name ?? ''))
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
  async function finish(consent: boolean, guardianName?: string, meds = introMeds): Promise<boolean> {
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
        target =
          created.current.target ??
          (await app.people.createOther({ ...person, ...(guardianName ? { guardian_name: guardianName } : {}) }))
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
      if (meds?.draft.meds.length)
        await writeMeds(target, meds).catch((e) => Promise.reject(new StepError('약 저장', e)))
      if (!adding) setLook({ view })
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

  /** MN 흐름에서 넣은 약 · 약 먹는 시간 · 알림 받기: 사람을 만든 뒤 한 번에(D-119: 다시 눌러도 같은 id — toRows가 uuid5) */
  async function writeMeds(person: string, meds: IntroMeds) {
    // CR-09: 첫날 지난 칸 계산에 고른 약 먹는 시간을 쓴다
    const life = Object.fromEntries(Object.entries(meds.life).map(([k, v]) => [k, v.at]))
    const r = toRows(meds.draft, person, {}, life)
    await app.store.write('med_bundle', r.bundle)
    for (const m of r.meds) await app.store.write('medication', m)
    for (const x of r.schedules) await app.store.write('dose_schedule', x)
    for (const x of r.items) await app.store.write('schedule_item', x)
    for (const x of r.prn) await app.store.write('prn_rule', x)
    await saveLifeTimes(app.store, person, meds.life as Partial<Record<Slot, LifeValue>>)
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
        const inv = await app.invites.create(
          target,
          'guardian_phone',
          famPerm,
          famRel && famRel !== '기타' ? famRel : undefined,
        )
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
              <p className="line3">가입 없이 바로 시작해요</p>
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
          <Screen className="intro dotted" head={<Dots n={1} />} footer={<Next onClick={() => go('O02')} />}>
            <p className="kicker-line">01 · 다나가 하는 일</p>
            <p className="q big">다나가 곁에서 이렇게 도와요</p>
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
          <Screen className="intro dotted" head={<Dots n={2} />} footer={<Next onClick={() => go('O03')} />}>
            <p className="kicker-line">02 · 직접 해보기</p>
            <p className="q big">누르기만 하면 기록이 끝나요</p>
            <p className="why lead">아픈 곳과 정도를 골라 보세요 · 연습이에요</p>
            <div className="practice">
              <p className="label">지금 기록하기 · 연습</p>
              <Chips
                options={PRACTICE.map((v) => ({ value: v, label: v }))}
                value={practice.place}
                onChange={(place) => setPractice({ ...practice, place })}
              />
              <div className="sev-head">
                <p className="label">얼마나 아파요?</p>
                <SeverityHelp />
              </div>
              <div className="scale5" data-testid="O02-scale">
                {WORD5.map((w, i) => (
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
                className={practice.place && practice.level ? 'btn accent' : 'btn'}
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
          <Screen className="intro dotted" head={<Dots n={2} />} footer={<Next onClick={() => go('O03')} />}>
            <p className="kicker-line">02 · 직접 해보기</p>
            <p className="q big">잘했어요! 이렇게 남아요</p>
            <div className="chat">
              <div className="who o02b-who">
                <img className="face" src={doneEmblem} alt="" aria-hidden />
                <p className="bubble yo">이렇게 한 줄로 남아요 · 가족 폰에도 보여요</p>
              </div>
            </div>
            <div className="practice-line">
              <span className="mark" aria-hidden>
                ✓
              </span>
              <span className="grow">
                <b>
                  {practice.place} · {practice.level} {WORD5[practice.level - 1]}
                </b>
                <small>{ampmLabel(hhmmNow())} · 연습이라 기록에는 남지 않아요</small>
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
                    // 명세 v4.21: 기존 사용자이신가요? → 새 폰으로 옮겨오기(O03a)
                    if (role === 'move') return go('O03a')
                    go('OG1')
                  }}
                />
              </>
            }
          >
            <Ask
              kicker="시작하기"
              q="누구로 시작할까요?"
              why="보호자를 선택하면 환자의 상황을 같이 보고 도와줄 수 있어요"
            />
            <Choice
              on={role === 'patient'}
              icon={ICONS.person}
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
              on={role === 'move'}
              icon={ICONS.link}
              title="기존 사용자이신가요?"
              testid="move"
              sub="이미 쓰고 있다면 새 폰으로 옮겨요"
              onClick={() => setRole('move')}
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
            <p className="notice-box">새로 시작하면 예전 기록은 이 폰에 오지 않아요. 옮긴 뒤에는 그대로 연결돼요.</p>
          </Screen>
        )
      case 'OG1':
        return (
          <Screen
            className="intro"
            title=""
            onBack={trail.length ? back : undefined}
            progress={[1, 2]}
            fill={33}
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
              icon={ICONS.personAdd}
              title="가족을 새로 등록할게요"
              tag="많이 써요"
              sub="아이·어르신의 약과 병을 제가 적어요"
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
              icon={ICONS.keypad}
              testid="code"
              title="6자리 코드로 연결할게요"
              sub="상대 폰의 더보기 › 프로필 › 연결 관리에 코드가 있어요"
              onClick={() => setStart('code')}
            />
          </Screen>
        )
      case 'OGC':
        // OGL(받은 링크) · OG2(6자리 코드): 이어지면 보호자는 OGM → OG8 → OG10, 아이·환자 폰은 바로 시작
        return (
          <InviteAccept
            link={start === 'link' ? props.link : null}
            expect="guardian_phone"
            // 링크로 바로 열었으면(앞 화면 없음) ‹ → OG1(명세 OGL ‹ → OG1)
            onBack={trail.length ? back : () => setStepRaw('OG1')}
            onDone={(_me, r, relation, personName) => {
              if (r !== 'guardian_phone') return void askAlarmThenDone()
              // D-758-02: 코드로 이어도 받자마자 환자 이름을 OGM에 쓴다(받기가 늦어도 '가족 님'으로 안 나오게)
              if (personName) setOgmSubject(personName)
              // 설계 v4.1 R-03: 이어진 뒤 OGM(보호자 이름 · 관계) → OG8
              if (relation) {
                setOgmRel(OGM_RELS.includes(relation) ? relation : '그 밖에')
                setOgmFromInvite(true)
              }
              go('OGM')
            }}
          />
        )
      case 'OG2p':
        // 명세 v4.21 OP1s: '가족이 먼저 나를 등록했어요' → 환자용 6자리 코드(OG2 변형, QR 포함). 폰 연결 초대만 받는다.
        // 붙으면 보호자가 만든 사람(가상 환자 · 아이)에 이 폰이 이어지고 인트로는 여기서 끝(이름은 보호자가 적어 둔 그대로)
        return (
          <InviteAccept
            link={null}
            expect="patient_phone"
            patient
            onBack={back}
            onDone={() => void askAlarmThenDone()}
          />
        )
      case 'OGN':
        return (
          <Screen
            className="intro"
            title=""
            onBack={trail.length === 0 && props.add ? props.add.onCancel : back}
            progress={[1, 2]}
            fill={50}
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
            fill={33}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <>
                <Next disabled={!name.trim()} why="이름을 적어 주세요" focus="op1-name" onClick={() => go('OP2')} />
                {step === 'OP1s' && (
                  <button className="link small" data-testid="OP1s-registered" onClick={() => go('OG2p')}>
                    가족이 먼저 나를 등록했어요
                  </button>
                )}
              </>
            }
          >
            <Ask q={isOther ? '환자를 뭐라고 부를까요?' : '뭐라고 불러 드릴까요?'} why="호칭이나 별명도 좋아요" />
            <Field
              id="op1-name"
              cap="부르는 이름 · 눌러서 쓰기"
              className={name.trim() ? 'filled' : undefined}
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
            <p className="field-hint">
              <LineIcon name="lock" />
              잠금 화면 알림에는 이름이 안 나와요
            </p>
          </Screen>
        )
      case 'OP2':
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            progress={progress(1)}
            fill={66}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <Next
                // 성별은 꼭 골라야 다음(희성님 12/19 · 명세 OP2 개정)
                disabled={!sex}
                why="성별을 골라 주세요"
                focus="op2-sex"
                onClick={() => {
                  // I-005 보호자 폰은 보호자 기준(아이 나이로 고르지 않음)
                  setView(!isOther && (age <= 13 || age >= 65) ? 'step' : 'all')
                  // 명세 v4.21: OP5 삭제 — 병 이름(OP7)으로 바로
                  go(needLegal ? 'OP4' : 'OP7')
                }}
              />
            }
          >
            <Ask q={<>{subj} 언제 태어났어요?</>} why="나이에 맞춰 화면을 맞춰요 · 해만 받아요" />
            <YearPicker value={year} steps={[-10, -1, 1, 10]} onChange={setYear} label={`${age}세`} />
            <p className="field-hint">칸을 눌러 써도 돼요</p>
            <p className="label">성별</p>
            <Chips
              id="op2-sex"
              options={SEX_OPTIONS.filter((x) => x.value !== 'none')}
              value={sex}
              onChange={(v) => setSex(v as typeof sex)}
            />
            {/* D-049 · I-005: 본인 길만 */}
            {!isOther && (age <= 13 || age >= 65) && (
              <p className="notice-box">
                <b>한 단계씩 천천히 보여 드릴게요</b>
                {age <= 13 ? '13세 이하라' : '65세 이상이라'} 골라 뒀어요 · 나중에 바꿀 수 있어요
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
            footer={
              <Next
                label="확인했어요"
                disabled={!legal || !relation}
                why={!legal ? '법정대리인 확인을 눌러 주세요' : '관계를 골라 주세요'}
                focus={!legal ? 'op4-legal' : 'op4-rel'}
                onClick={() => go('OP7')}
              />
            }
          >
            <Ask
              q="만 14세 미만은 부모님 확인이 필요해요"
              why="건강 기록은 민감한 정보라서, 법정대리인이 대신 동의해야 해요."
            />
            <p className="why lead">
              지금 이 폰을 들고 있는 분이 <b>{name}</b>의 부모나 후견인이라면 아래를 눌러 주세요.
            </p>
            <button
              id="op4-legal"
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
              id="op4-rel"
              options={['엄마', '아빠', '후견인', '기타'].map((v) => ({ value: v, label: v }))}
              value={relation}
              onChange={(v) => {
                setRelation(v)
                // 설계 v4.1 OGM '나는' 관계 칩에 미리 고름
                if (v === '엄마' || v === '아빠') setOgmRel(v)
              }}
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
            fill={20}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <>
                <Next
                  label={count ? `${count}개 골랐어요 · 다음` : '다음'}
                  disabled={count === 0}
                  why="병을 하나 골라 주세요"
                  focus="op7-conds"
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
                    go('MN')
                  }}
                >
                  아직 몰라요 · 나중에 적을게요
                </button>
              </>
            }
          >
            <Ask q={`${josa(name, '는')} 어디가 아파요?`} why="여러 개 골라도 돼요" />
            <Chips
              id="op7-conds"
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
            <div className="cond-add">
              <Field
                aria-label="병 이름"
                data-testid="OP7-condition"
                placeholder="목록에 없으면 직접 쓰기"
                maxLength={40}
                value={condDraft}
                onChange={(e) => setCondDraft(e.target.value)}
              />
              <button
                type="button"
                className="btn add-cond"
                data-testid="OP7-add"
                aria-label="병 더하기"
                disabled={!typed}
                onClick={() => {
                  // OP7 ＋: 쓴 이름을 칩으로 올리고 칸을 비운다(안 눌러도 [다음]에서 함께 넣음, B4 v4.9)
                  if (!conds.some((c) => c.name === typed))
                    setConds((cs) => [...cs, { name: typed, year: THIS_YEAR - 1 }])
                  setCondDraft('')
                }}
              >
                ＋
              </button>
            </div>
            <p className="field-hint">
              <LineIcon name="lock" />병 이름은 잠금 화면 알림에 안 나와요
            </p>
          </Screen>
        )
      }
      case 'OP8': {
        const c = conds[condIdx]
        // OP9(보는 방식)는 지웠다(B4 v0.85). 다음은 MN1(B3)
        const nextCond = () => (condIdx + 1 < conds.length ? setCondIdx(condIdx + 1) : go('MN'))
        if (!c) return null
        const setYearOf = (y: number | null) =>
          setConds((cs) => cs.map((x, i) => (i === condIdx ? { ...x, year: y } : x)))
        return (
          <Screen
            className="intro"
            title=""
            onBack={() => (condIdx > 0 ? setCondIdx(condIdx - 1) : back())}
            progress={progress(3)}
            fill={40}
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
            <Ask q={`${josa(c.name, '는')} 언제 진단받았어요?`} why="모르면 건너뛰어도 돼요" />
            <YearPicker
              value={c.year ?? THIS_YEAR}
              steps={[-5, -1, 1, 5]}
              onChange={setYearOf}
              label={`${Math.max(0, THIS_YEAR - (c.year ?? THIS_YEAR))}년 됐어요`}
            />
            <p className="field-hint">칸을 눌러 써도 돼요</p>
          </Screen>
        )
      }
      case 'MN':
        // B3: 약 단계는 새 약 등록 흐름 MN1 … MN7 → MN34 → MN8(알림 허락 합침) → OP5a (화면명세 v4.7 MN8)
        return (
          <MedNew
            intro={{
              name,
              onBack: back,
              later: () => {
                setNotif(false)
                void afterNotif()
              },
              done: (r) => {
                setIntroMeds(r)
                setNotif(r.notify)
                // 결함 D-B4-01: 같은 누름 안에서 바로 저장하면 introMeds 상태가 아직 비어 있어 약이 빠졌다 → 값을 넘긴다
                void afterNotif(r)
              },
            }}
          />
        )
      case 'OP5a': {
        const all = agree.sensitive && agree.overseas
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            progress={progress(4)}
            fill={75}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <>
                <Next
                  label={isOther ? '동의하고 다음' : busy ? '저장 중…' : '동의하고 연결하기'}
                  disabled={!all || busy}
                  why={
                    all
                      ? undefined
                      : !agree.sensitive
                        ? '① 건강 정보 동의를 눌러 주세요'
                        : '② 국외 이전 동의를 눌러 주세요'
                  }
                  focus="op5-all"
                  onClick={async () => {
                    // 설계 v4.1 R-03: 보호자 이름 · 관계는 준비 완료 뒤 OGM에서 받는다(그때까지 '보호자'로 만들어 둠)
                    if (isOther) {
                      if (await finish(true, GUARD_NAME_LATER)) go('OP11')
                      return
                    }
                    if (await finish(true)) go('OP11')
                  }}
                />
                {!isOther ? (
                  <button
                    className="link small"
                    data-testid={`${step}-alone`}
                    disabled={busy}
                    onClick={async () => {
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
                    onClick={async () => {
                      if (await finish(true, GUARD_NAME_LATER)) go(kidPhone && under14 ? 'OF1' : 'O10')
                    }}
                  >
                    동의하고 혼자만 볼게요
                  </button>
                )}
                <p className="foot-note">동의는 더보기 › 프로필에서 언제든 거둘 수 있어요</p>
              </>
            }
          >
            {/* 명세 v4.21: OP5를 합쳐 제목이 '가족과 같이 볼까요?'(동의 문구는 그 아래, 미리 체크 없음) */}
            <Ask q="가족과 같이 볼까요?" why="법으로 받아야 하는 동의예요. 하나씩 펼쳐서 읽을 수 있어요." />
            <button
              id="op5-all"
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
                fill={90}
                steps={isOther ? undefined : SELF_STEPS}
                footer={<Next label="다음" onClick={() => go(nextAfter)} />}
              >
                <Ask
                  q={<>같이 챙길 가족을 초대해 주세요</>}
                  why={
                    <>
                      코드를 넣거나 <LineIcon name="chat" />
                      카톡 링크를 누르면 연결돼요
                    </>
                  }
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
            fill={90}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <>
                <Next
                  label={famRel && !shareAgree ? '초대하기 · ④에 동의하면 켜져요' : '카카오톡 · QR로 초대'}
                  disabled={!famRel || !shareAgree}
                  why={famRel ? undefined : '관계를 골라 주세요'}
                  focus="op11-rel"
                  onClick={() => makeInvite('family')}
                />
                <button data-testid={`${step}-later`} className="link small" onClick={() => go(nextAfter)}>
                  나중에 할게요
                </button>
              </>
            }
          >
            <Ask
              q={<>같이 챙길 가족을 초대해 주세요</>}
              why={
                <>
                  코드를 넣거나 <LineIcon name="chat" />
                  카톡 링크를 누르면 연결돼요
                </>
              }
            />
            <Chips
              id="op11-rel"
              options={['엄마', '아빠', '배우자', '형제', '자녀', '기타'].map((v) => ({ value: v, label: v }))}
              value={famRel}
              onChange={setFamRel}
            />
            <div className="group">
              <div className="kv">
                <span>알림</span>
                <b>{fill('기록이 없을 때 · {late_min}분 뒤')}</b>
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
        const n = introMeds?.draft.meds.length ?? 0
        // 화면명세 v4.5 O10: 줄은 이름 · 약 · 약 알림 · 가족(가족과 같이 봐요 · 병 이름 · 아이 폰 줄은 지움)
        const lines: [boolean, string, string, AfterIntro][] = [
          [true, `${name} · ${age}세`, `${year}년생`, 'info'],
          [
            n > 0,
            n ? `약 ${n}개` : '약',
            n ? introMeds!.draft.meds.map((m) => m.name).join(' · ') : '나중에 등록',
            'add',
          ],
          [Boolean(notif), '약 알림', notif ? '잠금 화면에 보여요' : '나중에 켜기', 'alarm'],
          [
            Boolean(famInv || kidLinked),
            '가족',
            famInv
              ? `${famRel && famRel !== '기타' ? famRel : '가족'} 초대함`
              : kidLinked
                ? `${name} 폰 연결됨`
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
                  // ③ 65세 이상 · 어르신(E0)은 MVP2 — 그때까지 지금 길(①). 설계 v4.1: 보호자 길은 OGM(이름) → OG8
                  if (isOther) return go('OGM')
                  props.onDone()
                }}
              />
            }
          >
            <div className="done-head">
              <img src={doneEmblem} alt="" aria-hidden />
              <p className="kicker-line">준비 완료</p>
              <p className="q big">이제 {name}의 치유를 제가 도울게요</p>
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
      case 'OGM': {
        // 설계 v4.1 R-03 · B4 v4.16 OGM: 보호자 이름(필수) + 관계. 이름 = 내 사람 display_name, 관계 = 챙김 관계 guardian_name
        const subject = linkedName || '가족'
        const rel = ogmRel === '그 밖에' ? '가족' : ogmRel
        return (
          <Screen
            className="intro"
            title=""
            onBack={AFTER_SAVE.has(trail[trail.length - 1] ?? '') ? undefined : back}
            progress={[1, 2]}
            fill={100}
            steps={GUARD_STEPS}
            footer={
              <Next
                disabled={!ogmName.trim() || busy}
                why={ogmName.trim() ? undefined : '이름을 적어 주세요'}
                focus="ogm-name"
                onClick={async () => {
                  if (await saveGuardianName(ogmName.trim(), rel)) go('OG8')
                }}
              />
            }
          >
            <Ask kicker="연결 · 내 이름" q="보호자님 이름을 알려 주세요" />
            <p className="why">
              {subject} 님 폰에 '{rel}(이름)'으로 보여요
            </p>
            <Field
              id="ogm-name"
              cap="내 이름 · 필수 · 눌러서 쓰기"
              placeholder="예: 서연"
              data-testid="OGM-name"
              aria-invalid={!ogmName.trim() || undefined}
              value={ogmName}
              maxLength={20}
              onChange={(e) => setOgmName(e.target.value)}
            />
            <p className="label">{subject} 님에게 나는</p>
            <Chips options={OGM_RELS.map((v) => ({ value: v, label: v }))} value={ogmRel} onChange={setOgmRel} />
            {ogmFromInvite && <p className="field-hint">바꿀 수 있어요</p>}
            {error && <p className="notice">{error}</p>}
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
            fill={50}
            steps={GUARD_STEPS}
            footer={
              <>
                <Next
                  label="알림 켜러 가기"
                  onClick={async () => {
                    // 설계 v4.1 R-04(OG9 합침): 바로 폰 알림 허락 창 → (안드로이드 12+) 정확한 시간 허락 → OG10. 거절해도 OG10
                    askedNotif.current = true
                    await app.store.requestPermission('notifications').catch(() => undefined)
                    await app.store.requestPermission('exactAlarm').catch(() => undefined)
                    const st = await app.store.alarmStatus().catch(() => null)
                    setGuardNotif(Boolean(st?.notifications))
                    go('OG10')
                  }}
                />
                <button
                  data-testid={`${step}-skip`}
                  className="link small"
                  onClick={() => {
                    askedNotif.current = false
                    setGuardNotif(false)
                    go('OG10')
                  }}
                >
                  알림 없이 계속
                </button>
              </>
            }
          >
            <Ask
              kicker="알림 · 미리보기"
              q="이런 알림이 와요"
              why="아래 버튼을 누르면 폰의 알림 허락 창이 바로 떠요. 이어서 '정확한 시간' 허락도 물어요."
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
              <li>{fill('기록이 없을 때 {late_min}분 뒤')}</li>
              <li>중요 증상 · 많이 아플 때는 바로</li>
              <li>그 밖의 기록은 하루 요약으로</li>
            </ul>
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
                {/* D-695-06: 줄바꿈 자리에 띄어쓰기('기록을 같이') */}
                {linkedName ? `${linkedName} 님의 기록을` : '가족의 기록을'} 같이 볼 준비가 됐어요
              </p>
            </div>
            <div className="group">
              <div className="done-row">
                <Tick on />
                <span className="grow">
                  <b>{linkedName ? `${linkedName} 님과 연결했어요` : '가족과 연결했어요'}</b>
                  <small>보기와 같이 기록</small>
                </span>
              </div>
              <div className="done-row">
                <Tick on />
                <span className="grow">
                  <b>알림</b>
                  {/* B4 v4.11 OG10: 처음 값 '놓쳤을 때만'(인트로에서 묻지 않음, 바꾸는 곳은 설정 › 함께하는 사람).
                      v4.16: 폰 알림을 거절했으면 '알림 꺼짐' */}
                  <small>
                    {guardNotif === false
                      ? '알림 꺼짐 · 설정에서 켤 수 있어요'
                      : fill('놓쳤을 때만 · 약 시각 {late_min}분 뒤')}
                  </small>
                </span>
              </div>
            </div>
          </Screen>
        )
    }
  }

  /** 설계 v4.1 R-03 OGM: 내 이름(person.display_name)과 관계(내 챙김 관계 guardian_name)를 쓰고 서버에 올린다 */
  async function saveGuardianName(display: string, rel: string): Promise<boolean> {
    const me = created.current.me ?? app.me
    const target = created.current.target ?? app.person
    if (!me) return true
    setBusy(true)
    setError('')
    try {
      await app.store.write('person', { id: me, display_name: display })
      const link = (await app.store.select('care_link', { guardian_id: me })).find(
        (l) => l.person_id === target && !l.deleted_at,
      )
      if (link) await app.store.write('care_link', { id: link.id, guardian_name: rel })
      void app.store.sync().catch(() => false)
      app.bump()
      return true
    } catch (e) {
      setError(`저장하지 못했어요. 다시 눌러 주세요 (${why(e)})`)
      return false
    } finally {
      setBusy(false)
    }
  }

  /** 약 단계(MN8) 뒤: 명세 v4.21 — OP5를 지워 OP5a(가족과 같이 볼까요? + 동의)가 늘 나온다 */
  async function afterNotif(meds?: IntroMeds) {
    if (meds) setIntroMeds(meds)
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
  const fill = useFill()
  return (
    <dl>
      {props.rows.map((r) => (
        <div key={r.k}>
          <dt>{r.k}</dt>
          <dd>{fill(r.v)}</dd>
        </div>
      ))}
    </dl>
  )
}

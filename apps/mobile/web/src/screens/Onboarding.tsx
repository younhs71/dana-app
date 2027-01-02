import { saveLifeTimes, type LifeValue } from '../data/lifeTimes'
import type { Slot } from '../data/planner'
import { useEffect, useRef, useState, type ReactNode, useCallback } from 'react'
import { Ask, Tick } from '../ui/intro'
import { InviteCode } from '../ui/InviteCode'
import { MoveIn } from './Transfer'
import wordmarkPic from '../assets/intro/O00_wordmark@2x.png'
import emblemPic from '../assets/intro/O00_emblem@2x.png'
import googleG from '../assets/google_g.svg'
import appleLogo from '../assets/apple_logo.svg'
import kakaoTalk from '../assets/kakao_talk.svg'
import doneEmblem from '../assets/intro/O10_emblem@2x.png'
import symMed from '../assets/intro/O01_sym_med@2x.png'
import symFamily from '../assets/intro/O01_sym_family@2x.png'
import symRecord from '../assets/intro/O01_sym_record@2x.png'
import { useApp } from '../app/context'
import { hhmm, WORD5 } from '../app/time'
import { SeverityHelp } from '../ui/SeverityHelp'
import { ampmLabel } from '../app/timePick'
import { COMMON_CONDITIONS, SEX_OPTIONS } from '../data/conditions'
import { useConditionList } from '../data/conditionList'
import { saveNotes, type Cond, type CondNotes } from '../data/personConditions'
import { ConditionHome, ConditionSteps, type PickAt } from './community/ConditionPick'
import { OVERSEAS, SENSITIVE } from '../data/consentText'
import type { Invite } from '../data/invites'
import { inviteText, sendInviteLink } from '../data/inviteShare'
import { NeedNetwork, StepError, why, type PersonInput } from '../data/people'
import { toRows } from '../data/medDraft'
import { MedNew, type IntroMeds } from './MedNew'
import { setAskAgain } from '../data/askAgain'
import { Chips, Choice, Field, ICONS, Next, Screen, TestScope, useTestId } from '../ui/kit'
import { useToTop } from '../ui/scroll'
import { setLook } from '../ui/look'
import { applyLarge, elderAge, type LargePatch } from '../app/elder'
import { conditionPickOn, elderUiOn } from '../app/switches'
import { saveMyLook } from '../data/personLook'
import { ElderStart } from './ElderStart'
import { PickColor } from '../ui/PalPicker'
import { useBack } from '../ui/back'
import { InviteAccept, KakaoNext, LinkHow, notReady, OtherInvite, otherWay } from './Family'
import { josa, ro } from '../app/josa'
import { failMessage, ServerError } from '../data/people'
import { nowDate } from '../app/clock'
import { useFill, useSetting } from '../data/settings'
import { isIosShell } from '../ui/ios'
import { phoneWords } from '../ui/phoneWords'
import { LineIcon } from '../ui/icons'
import { ConsentTable } from '../ui/ConsentTable'
import { JoinConsent, OnceNote, SignUpButtons, useApple, useGoogle, useKakao } from '../ui/JoinConsent'
import { join } from '../app/join'
import { settle } from '../app/arrive'
import { waitFor, waiting } from '../app/inviteWait'
import type { Ended, Incoming } from '../data/addressInvites'
import { SHARE_CONSENT_KINDS } from '../data/consentState'
import { callOf } from '../ui/AddressForm'
import { agreeToShare, ShareBox } from '../ui/ShareConsent'
import { endText, Received, WaitConfirm } from './Invited'
import {
  AccountError,
  emailOf,
  isOff,
  PROVIDER_WORD,
  SIGN_IN_MESSAGE,
  type Found,
  type FoundRecord,
  type Provider,
} from '../data/account'
import { shareText } from '../data/shareText'
import { accountMessage, KeepHere, takeOver } from './Account'
import { MoveNotice } from './MoveNotice'
import { MoveExpired, MoveRefused, ReleasedPhone } from './Released'
import { moveWait } from '../data/moving'
import { MOVE_REFUSED } from '../data/transfers'
import type { Released } from '../data/revoked'
import { PEN } from '../ui/kit'
import { CIcon } from '../ui/colorIcons'

/**
 * 첫 실행(인트로) — B5 화면명세 v1.0 인트로 절 · B4 v1.0 3.1 흐름 그대로(12/5 팀장: 축소 철회, 지시문 W0).
 * 공통: O00 → O01 → O02 → O03
 * 환자 본인: OP1s → OP2 (→ OP4) → OP7 → OP8 → MN → OP5a(회원 가입할까요? + 동의 + 카카오 · Google) → OP11 → O10
 *   ('가입 없이 혼자 쓸게요'면 O10)
 * 초대받은 사람: O03 '초대를 받았어요' → OGI(Google로 초대 확인 · 코드 · QR) → OGS(초대 없음). 초대에 가입이 필수가 되기
 *   전(family_requires_account 0)에는 바로 코드 · QR(OGC)
 * 보호자: OG1에서 카카오 · Google로 가입 → 환자가 이미 쓰면 OGW(초대 부탁, 스위치 0이면 코드 · 링크 OGC) · 먼저 시작하면 OGN
 * Google 확인이 끝나면 어느 길이든 서버가 가른다(전체 흐름 '한 가지 규칙'): 쓰던 기록 있음 → O03r(이전 폰이 있을 때 확인) 또는
 *   바로 불러오기 / 없음 → 들어온 길의 다음 화면
 * 보호자가 가족을 새로: OG1 → OGN → OP1 … OP5a → 나를 부르는 말 → OP11 → OF1(14세 미만 아이) → O10
 * 초대받은 보호자: OG1 → OGL(받은 링크) · OG2(6자리 코드) → OGM(이름) → OG8(알림, OG9 합침) → OG10
 * 가족초대 링크(`/i/`, 구분자 family)로 열면 O03 · 역할 선택 · 동의 없이 OGL부터(정의 v4.2 1장)
 * Google 주소로 온 초대(IDN-4): Google 확인 뒤 초대가 있으면 고른 길과 상관없이 OGA(받은 초대) → 수락 → OGAw(보낸 쪽 확인 기다림) →
 *   보호자 OGM → OG8 → OG10 / 환자 본인 폰은 알림 허락 뒤 바로 시작. 기다리는 동안 앱을 껐다 켜도 OGAw부터
 * 새 폰으로: O03 '기존 사용자이신가요?' → O03g(카카오 · Google로 로그인) · O03a(번호 · QR) · O03b(둘 다 없어요)
 * 저장 순서: 사람·동의는 OP5a(또는 혼자만) 때 서버에 만들고, 그 전에 고른 병 이름·약·보는 방식은 그 뒤 한 번에 쓴다
 * (동의 전에는 서버가 건강 기록을 받지 않으므로). '나중에'로 넘긴 것은 O10과 대화방 C11에 남는다.
 */
type Step =
  | 'O00'
  | 'O00e'
  | 'O00r'
  | 'O01'
  | 'O02'
  | 'O02b'
  | 'O03'
  | 'O03a'
  | 'O03b'
  | 'O03g'
  | 'O03r'
  | 'O03r2'
  | 'O03r2g'
  | 'OG1'
  | 'OGN'
  | 'OP1'
  | 'OP1s'
  | 'OP2'
  | 'E0'
  | 'OP4'
  | 'OP7'
  | 'OP8'
  | 'MN'
  | 'OP5a'
  | 'OP11'
  | 'OF1'
  | 'O10'
  | 'OGI'
  | 'OGS'
  | 'OGW'
  | 'OGWk'
  | 'OGC'
  | 'OGA'
  | 'OGAw'
  | 'OG8'
  | 'OGM'
  | 'OG10'

/** 준비 완료(O10)에서 '고치기 ›'로 열 화면 */
export type AfterIntro = 'info' | 'add' | 'alarm' | 'familyList' | 'invite'

/** 전에 허락한 계정의 기록 찾기: 서버에 못 닿으면 다시 묻기까지 기다리는 시간 */
const LOOK_AGAIN_MS = [0, 3_000, 10_000]

const THIS_YEAR = nowDate().getFullYear()

/** 다른 폰에서 탈퇴해 풀린 폰: 까닭 화면 대신 '모두 지웠어요'(O00e) */
const erased = (why?: boolean | Released) => typeof why === 'object' && why.reason === 'erase'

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
/** OP1 · OP1s 이름 추천 칩(화면명세 v4.146, R-0101-01) */
const NAME_CHIPS = ['첫째', '둘째', '아빠', '엄마', '할머니', '할아버지']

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
  /** link: 쓰던 기록을 불러온 뒤 이어서 열 초대 링크 */
  onDone: (to?: AfterIntro, link?: string) => void
  link?: string | null
  /** 이 화면이 켜져 있는 동안 누른 초대 링크(폰이 한 번만 준다). 앱으로 돌아올 때마다 묻는다 */
  pendingLink?: () => Promise<string | null>
  /** F-03: 서버가 푼 폰이면 O00r(까닭 · 때 · 새 폰). 까닭을 모르면 true */
  revoked?: boolean | Released
  /** 앱/프로필 초기화를 끝낸 폰이면 O00e(명세 v4.81) */
  fresh?: boolean
  /** IDN-2: 기기 열쇠를 잃은 폰의 사람 id(사본은 남아 있음) → 첫 화면 대신 쓰던 기록 불러오기(O03g) */
  lost?: string | null
  /** O00r [확인]: 뒤에서 아직 비우는 중이면 끝날 때까지 기다린다 */
  onCleared?: () => Promise<void>
  /** O00r · O00e에서 '시작하기' — 표시를 지운다 */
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
  const held = useRef(adding ? null : waiting())
  const [step, setStepRaw] = useState<Step>(
    adding
      ? 'OGN'
      : held.current?.intro
        ? 'OGAw'
        : props.link
          ? 'OGC'
          : props.lost
            ? 'O03g'
            : props.fresh || erased(props.revoked)
              ? 'O00e'
              : props.revoked
                ? 'O00r'
                : moveWait()
                  ? 'O03a' // 이전 폰의 허락을 기다리던 폰(O03w)
                  : 'O00',
  )
  const [trail, setTrail] = useState<Step[]>(
    adding || props.link ? [] : props.lost ? ['O03'] : step === 'O03a' ? ['O03', 'O03g'] : [],
  )
  const [moveNote, setMoveNote] = useState('') // 이전 폰에서 멈춰 돌아온 새 폰(O03a의 한 줄)
  // 첫 화면을 연 뒤에야 풀린 폰인 것을 알았으면(뒤에서 이미 비워진 폰) 아직 시작하지 않은 동안만 까닭 화면으로
  const [told, setTold] = useState(false) // 까닭 화면에서 [확인]을 누름
  if (props.revoked && !told && step === 'O00') setStepRaw(erased(props.revoked) ? 'O00e' : 'O00r')
  useToTop(step) // D-033 단계가 바뀌면 맨 위부터
  const go = (s: Step) => {
    setTrail((t) => [...t, step])
    setStepRaw(s)
    setWay('kakao')
  }
  const back = () => {
    setWay('kakao')
    setTrail((t) => {
      if (t.length) setStepRaw(t[t.length - 1])
      return t.slice(0, -1)
    })
  }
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
  const [start, setStart] = useState<'join' | 'new'>('join')
  // OGC로 들어온 길: 받은 링크 · 보호자(OG1) · 초대를 받았어요(누구든)
  const [link, setLink] = useState(props.link ?? null)
  const [via, setVia] = useState<'link' | 'guardian' | 'any'>(props.link ? 'link' : 'any')
  // 계정 확인(카카오 · Google)에서 받은 ID 토큰: 사람을 만든 뒤 가입(연결)할 때까지 이 화면 메모리에만 둔다
  const token = useRef<string | null>(null)
  const [mail, setMail] = useState('')
  // OP11 · OF1a에서 카카오톡 말고 고른 길: 다른 방법(F2g) · 코드 화면(OP11q)
  const [way, setWay] = useState<'kakao' | 'other' | 'code'>('kakao')
  // Google 주소로 보낸 초대(O10 '가족' 줄)
  const [sentTo, setSentTo] = useState<{ family?: boolean; patient?: boolean }>({})
  const [offers, setOffers] = useState<Incoming[]>([])
  // OGA를 거절하거나 닫으면 이어 갈, 들어온 길의 다음 화면
  const afterOffer = useRef<() => unknown>(() => undefined)
  const [waitId, setWaitId] = useState<{ id: string; from?: string } | null>(held.current?.intro ? held.current : null)
  const [found, setFound] = useState<FoundRecord | null>(null)
  const joined = useRef(false) // 이 화면에서 가입(계정 연결)을 마쳤는지
  // O03b '새로 가입하기'로 온 환자: 약을 넣기 전에 가입부터(명세 v4.106)
  const joinFirst = useRef(false)
  const [fresh, setFresh] = useState<'join' | 'kid'>('join') // O03b
  const [missing, setMissing] = useState<Provider | null>(null) // O03gn · O03gk: 로그인한 계정에 기록이 없음
  const [joinAgree, setJoinAgree] = useState(false)
  const [loadWay, setLoadWay] = useState<Provider | 'move' | null>(null) // O03g(고르기 전: 카카오가 되면 카카오)
  const kakao = useKakao()
  const apple = useApple()
  const google = useGoogle()
  const [inviteWay, setInviteWay] = useState<'google' | 'code'>('google') // OGI
  const [invited, setInvited] = useState<'join' | 'new'>('join') // OGS
  const [who, setWho] = useState<'child' | 'parent' | 'other'>('child')
  const [name, setName] = useState('')
  // 더하기(GM4)로 열면 OG1을 거치지 않으므로 아이(첫 칸)에 맞춘 태어난 해로 시작
  const [year, setYear] = useState(THIS_YEAR - (adding ? 10 : 30))
  const [sex, setSex] = useState<'female' | 'male' | 'none' | ''>('')
  const [legal, setLegal] = useState(false)
  const [relation, setRelation] = useState<string | null>(null)
  const [shareAgree, setShareAgree] = useState(false) // I-024 ④
  const [conds, setConds] = useState<Cond[]>([])
  const [condNotes, setCondNotes] = useState<CondNotes>({})
  const [condAt, setCondAt] = useState<PickAt | null>(null)
  const condList = useConditionList()
  const [condDraft, setCondDraft] = useState('')
  const [condIdx, setCondIdx] = useState(0)
  const [view, setView] = useState<'all' | 'step'>('all')
  // FR-PLT-007: OP9에서 고른 보는 방식이 X6 '보는 방식'의 처음 값
  useEffect(() => {
    if (!adding) setLook({ view })
  }, [view, adding])
  /** E0에서 고른 화면 크기: 사람을 만든 뒤 사람 설정에도 쓴다 */
  const large = useRef<LargePatch | null>(null)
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
  // 화면을 옮긴 뒤에 보일 말(예: '초대가 취소됐어요')
  const [later, setLater] = useState('')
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

  /** 서버 판단. 가입을 아직 안 켠 서버(IDN0005)는 null */
  async function lookUp(t: string): Promise<Found | null> {
    try {
      return await app.account.preview(t)
    } catch (e) {
      if (isOff(e)) return null
      throw e
    }
  }
  async function loadRecord(rec: FoundRecord) {
    await takeOver(app, rec, async () => {
      const f = token.current ? await lookUp(token.current) : null
      return f?.found === 'record' ? f : null
    })
    props.onDone(undefined, keepLink.current ?? undefined)
  }
  /** 받은 링크로 들어와 수락하며 가입하려는데 그 계정에 쓰던 기록이 있음: 불러온 뒤 이 초대를 다시 연다 */
  const keepLink = useRef<string | null>(null)
  /** OGL [카카오 로그인] · [Google로 가입하기] */
  async function signUpToAccept(provider: Provider): Promise<{ token?: string; error?: string } | null> {
    const s = await app.account.signIn(provider)
    if (s.token === null) return s.reason === 'not_ready' ? {} : { error: SIGN_IN_MESSAGE[s.reason] }
    try {
      const f = await lookUp(s.token)
      if (!f) return {}
      token.current = s.token
      if (f.found !== 'record') return { token: s.token }
      keepLink.current = via === 'link' ? link : null
      await pickUp(f)
      return null
    } catch (e) {
      return { error: accountMessage(e) }
    }
  }
  /**
   * 계정 확인(카카오 · Google) → 어느 길이든 같은 판단(흐름 v4.1 한 가지 규칙): 쓰던 기록이 있으면 불러오기, 없으면 next(들어온 길의 다음).
   * load: 쓰던 기록을 불러오려고 로그인한 자리(O03g). 나머지는 가입하는 자리라 기록이 있으면 늘 묻는다(O03r, D-1226-57).
   * offered: 초대가 있을 때 OGA보다 먼저 할 일(OP5a: 적던 기록으로 가입부터 — 그래야 XM에서 두 기록 중 고를 수 있다).
   * 계정을 아직 못 쓰는 앱 · 서버면 가입 없이 next(예전 길 그대로).
   */
  async function withAccount(provider: Provider, next: () => unknown, offered?: () => Promise<boolean>, load = false) {
    setError('')
    const s = await app.account.signIn(provider)
    if (s.token === null) {
      if (s.reason === 'not_ready') return void (await next())
      return setError(SIGN_IN_MESSAGE[s.reason])
    }
    try {
      const f = await lookUp(s.token)
      token.current = f ? s.token : null
      setMail(emailOf(s.token) || f?.email_hint || '')
      if (f?.found === 'record') return await pickUp(f, load)
      if (f?.found === 'invite') {
        if (offered && !(await offered())) return
        if (await openOffers(next)) return
      }
      await next()
    } catch (e) {
      setError(accountMessage(e))
    }
  }
  /** 이 주소로 온 초대 → OGA. 그새 취소돼 하나도 없으면 false(들어온 길 그대로) */
  async function openOffers(next: () => unknown): Promise<boolean> {
    const { incoming } = await app.invites.address.inbox(token.current)
    if (!incoming.length) return false
    setOffers(incoming)
    afterOffer.current = next
    go('OGA')
    return true
  }
  /** OGA를 지나 들어온 길의 다음으로(뒤로 가도 닫은 초대는 다시 나오지 않게) */
  function passOffers() {
    void Promise.resolve(afterOffer.current()).then(() => setTrail((t) => t.filter((x) => x !== 'OGA')))
  }
  /** 수락함(OGA · OGL): 보낸 쪽 확인을 기다린다 */
  function accepted(inv: Incoming) {
    const intro = !app.me
    waitFor({ id: inv.invite_id, intro })
    // 이미 적던 기록이 있으면(OP5a) 기다리지 않고 이어 간다 — 확인되면 앱이 알려 준다
    if (!intro) return go('O10')
    setWaitId({ id: inv.invite_id, from: inv.from })
    setTrail([])
    setStepRaw('OGAw')
  }
  /** 보낸 쪽이 마지막으로 확인함: 서버가 이 폰의 사람 · 관계 · 계정을 만들어 두었다 */
  async function linked(p: Ended) {
    if (p.state !== 'linked') {
      waitFor(null)
      setWaitId(null)
      setTrail([])
      setStepRaw('O03')
      return setLater(endText(p) ?? '')
    }
    const patient = p.role === 'patient_phone'
    created.current = { me: p.me, target: p.person_id }
    setOgmSubject(p.person_name)
    await settle(app, p.me, p.person_id)
    // OGA에서 받은 동의를 이제 생긴 사람에 남긴다(환자 본인은 건강 정보 · 국외 보관까지)
    await app.people
      .consent(p.me, p.me, ['account', ...(patient ? SHARE_CONSENT_KINDS : [])], true)
      .catch(() => undefined)
    token.current = null
    if (patient) return askAlarmThenDone()
    if (p.relation) {
      setOgmRel(OGM_RELS.includes(p.relation) ? p.relation : p.relation === '형제' ? '형제자매' : '그 밖에')
      setOgmFromInvite(true)
    }
    if (p.my_name) setOgmName(p.my_name)
    setTrail([])
    // OGL에서 이름을 적고 수락했고 관계도 초대에 있으면 다시 묻지 않는다
    setStepRaw(p.my_name && p.relation ? 'OG8' : 'OGM')
  }
  /**
   * 찾은 기록: 가입하다 찾았으면 O03r로 묻고, 불러오려고 로그인했으면(load) 안내(O03r2g)로 바로 간다.
   * 묻지 않고 바로 여는 것은 같은 폰에 앱을 다시 깐 경우와 열쇠를 잃은 바로 그 사람뿐이다.
   */
  async function pickUp(f: FoundRecord, load = false) {
    if (f.person_id === props.lost || (load && f.same_phone)) return loadRecord(f)
    setFound(f)
    go(load ? 'O03r2g' : 'O03r')
  }
  // 기존 사용자 자동 알아채기(희성님 12/25 07:26): 전에 허락한 Google 계정이 있으면 묻지 않고 확인한다.
  // 답이 늦어 이미 무언가 고르기 시작했으면(O03 다음) 아무것도 하지 않는다
  const now = useRef(step)
  now.current = step
  useEffect(() => {
    if (adding || props.link || props.revoked || props.fresh) return
    const early = () => ['O00', 'O01', 'O02', 'O02b', 'O03', 'O03g'].includes(now.current)
    void (async () => {
      if (!(await app.account.available())) return
      const t = await app.account.silent()
      if (!t || !early()) return
      // 잠든 서버 · 끊긴 인터넷이면 몇 번 더 묻는다(D-1226-03: 한 번 못 닿으면 이 실행에서는 불러오기가 안 떴다)
      let f: Found | null = null
      for (const wait of LOOK_AGAIN_MS) {
        await new Promise((r) => setTimeout(r, wait))
        if (!early()) return
        try {
          f = await lookUp(t)
          break
        } catch (e) {
          if (e instanceof AccountError) return // 서버가 답했다(토큰 거절 등): 다시 물어도 같음
        }
      }
      if (f?.found !== 'record' || !early()) return
      token.current = t
      await pickUp(f, true)
    })().catch(() => undefined)
    // 앱을 열 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  /** O03r · O03r2g '이전으로 돌아가기': 이전 폰은 그대로. 확인만 한 계정은 잊는다 */
  function dropFound() {
    token.current = null
    keepLink.current = null
    back()
  }
  /** 가입: 사람이 생긴 뒤 계정을 잇는다. 이미 이었거나 계정 확인을 안 한 길이면 할 일 없음 */
  async function joinNow(me: string) {
    if (!token.current) return
    await join(app, me, token.current)
    joined.current = true
    token.current = null
  }
  /** OP5a: 사람 · 동의를 만들고 가입까지. 가입이 안 되면 화면에 남아 다시 누를 수 있다 */
  async function finishAndJoin(guardianName?: string): Promise<boolean> {
    if (!(await finish(true, guardianName))) return false
    setBusy(true)
    try {
      await joinNow(created.current.me!)
      return true
    } catch (e) {
      if (isOff(e)) return true
      setError(accountMessage(e))
      return false
    } finally {
      setBusy(false)
    }
  }

  const isOther = role === 'guardian'
  // OG8 · OG10: 이어진 가족 이름(새로 등록했으면 그 이름, 초대로 이었으면 내 사람 아닌 첫 사람)
  const [ogmSubject, setOgmSubject] = useState('')
  const linkedName =
    ogmSubject || (isOther ? name : String(app.persons.find((p) => p.id !== app.me)?.display_name ?? ''))
  const age = THIS_YEAR - year
  const elderFrom = useSetting('elder_from_age')
  /** '한 단계씩'을 미리 고르는 나이(명세 v4.84 ⑥ · 어르신은 설정값) */
  const stepAge = age <= 13 || age >= elderFrom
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
  async function finish(consent: boolean | null, guardianName?: string, meds = introMeds): Promise<boolean> {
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
      // null: 동의는 앞에서 이미 받음(먼저 가입한 환자)
      if (consent !== null)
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
      saveNotes(target, conds, condNotes)
      if (meds?.draft.meds.length)
        await writeMeds(target, meds).catch((e) => Promise.reject(new StepError('약 저장', e)))
      if (!isOther && large.current) await saveMyLook(app.store, me, large.current)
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

  /** OP7 병 이름(와이어프레임 B4 v4.110 OP7 · OP7k): 찾거나 나이대별 큰 묶음에서 고른다 */
  function newOP7() {
    if (condAt)
      return (
        <ConditionSteps
          list={condList.list}
          birthYear={year}
          at={condAt}
          conds={conds}
          notes={condNotes}
          newYear={THIS_YEAR - 1}
          onClose={() => setCondAt(null)}
          onDone={(next) => {
            setConds(next.conds)
            setCondNotes(next.notes)
            setCondAt(null)
          }}
        />
      )
    return (
      <Screen
        className="intro cond-home"
        title=""
        onBack={trail.length ? back : undefined}
        progress={progress(3)}
        fill={20}
        steps={isOther ? undefined : SELF_STEPS}
        footer={
          <>
            <Next
              label={conds.length ? `${conds.length}개 골랐어요 · 다음` : '다음'}
              ask
              disabled={conds.length === 0}
              why="병을 하나 골라 주세요"
              onClick={() => {
                setCondIdx(0)
                go('OP8')
              }}
            />
            <button
              data-testid="OP7-unknown"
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
        <Ask
          q={`${isOther ? `${josa(name, '는')} ` : ''}어떤 병으로 약을 먹나요?`}
          why="이름으로 찾거나 묶음에서 골라요 · 여러 개 돼요"
        />
        <ConditionHome
          list={condList.list}
          ready={condList.ready}
          birthYear={year}
          picked={conds}
          newYear={THIS_YEAR - 1}
          onChange={setConds}
          open={setCondAt}
        />
      </Screen>
    )
  }

  /** MN 흐름에서 넣은 약 · 약 먹는 시간 · 알림 받기: 사람을 만든 뒤 한 번에(D-119: 다시 눌러도 같은 id — toRows가 uuid5) */
  async function writeMeds(person: string, meds: IntroMeds) {
    // CR-09: 첫날 지난 칸 계산에 고른 약 먹는 시간을 쓴다
    const life = Object.fromEntries(Object.entries(meds.life).map(([k, v]) => [k, v.at]))
    const r = toRows(meds.draft, person, {}, life)
    await app.store.write('med_bundle', r.bundle)
    for (const m of r.meds) await app.store.write('medication', m)
    if (meds.again !== undefined) await setAskAgain(app.store, meds.again)
    for (const x of r.schedules) await app.store.write('dose_schedule', x)
    for (const x of r.items) await app.store.write('schedule_item', x)
    for (const x of r.prn) await app.store.write('prn_rule', x)
    await saveLifeTimes(app.store, person, meds.life as Partial<Record<Slot, LifeValue>>)
  }

  async function makeInvite(kind: 'family' | 'kid'): Promise<Invite | null> {
    setError('')
    const made = kind === 'family' ? famInv : kidInv
    if (made) return made
    const target = created.current.target ?? created.current.me
    if (!target) return null
    try {
      if (kind === 'family') {
        // I-024 ④: 초대를 만들 때마다 따로 받아 서버에 먼저 올린다(서버가 30분 안 동의를 확인)
        await agreeToShare(app, target, created.current.me ?? target)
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

  /** [카카오톡으로 초대]: 초대를 만들고(이미 있으면 그것) 공유 창을 연다. 열렸으면 true */
  async function byKakao(kind: 'family' | 'kid'): Promise<boolean> {
    const inv = await makeInvite(kind)
    if (!inv) return false
    const fail = await sendInviteLink(inv.link_token, inviteText(name, kind === 'kid' && kidPhone))
    setError(fail)
    return !fail
  }

  // 인트로를 켜 둔 채 카톡 초대 링크를 누르면 앱이 앞으로 나올 때 바로 OGL로(희성님 실사용 12/26).
  // 사람을 만들었거나 수락하고 기다리는 중이면 꺼내지 않는다 → 인트로 뒤 대화 화면(App Shell)이 이어서 연다
  const { pendingLink } = props
  const holdLink = adding || AFTER_SAVE.has(step) || step === 'OGAw'
  /** 그사이 받은 초대 링크가 있으면 연결 화면(OGL)으로. 열었으면 true */
  const takeLink = useCallback(async () => {
    if (!pendingLink || holdLink || created.current.me) return false
    const t = await pendingLink().catch(() => null)
    if (!t) return false
    setLink(t)
    setVia('link')
    setTrail([])
    setStepRaw('OGC')
    return true
  }, [pendingLink, holdLink])
  useEffect(() => {
    const take = () => void (document.visibilityState !== 'hidden' && takeLink())
    // D-758-08: 앱이 앞에 있는 채 링크를 열면 visibility가 안 바뀐다 → 새 APK는 'danaLink'로 알려 줌
    document.addEventListener('visibilitychange', take)
    window.addEventListener('danaLink', take)
    return () => {
      document.removeEventListener('visibilitychange', take)
      window.removeEventListener('danaLink', take)
    }
  }, [takeLink])

  const progress = (n: number): [number, number] => [n, total]
  /** 가족 초대에 가입이 필수인가(서버 설정 family_requires_account, IDN-4 두 폰 시험 뒤 켬) */
  const accountFirst = useSetting('family_requires_account') === 1
  /** Google 주소로 부르기: 이 폰이 가입했을 때만. 아니면(Google 없는 폰) 지금 링크 · 코드 길 */
  const byAddress = accountFirst && joined.current
  function startPatient() {
    go('OP1s')
  }
  /** 내 정보 다음: 병 이름(OP7). '새로 가입하기'로 온 환자는 가입(OP5a)부터 하고 이어 적는다 */
  const afterMe = () => go(joinFirst.current && !isOther && !created.current.me ? 'OP5a' : 'OP7')
  /** OP5a에서 사람을 만든 뒤: 먼저 가입한 사람은 병 이름 · 약으로 이어 가고, 만들기 전 화면으로는 돌아가지 않는다 */
  function afterJoin(next: Step) {
    if (!joinFirst.current) return go(next)
    setTrail([])
    setStepRaw('OP7')
  }
  const note = () =>
    error && (
      <p className="notice" role="alert">
        {error}
      </p>
    )

  return <TestScope id={step}>{body()}</TestScope>

  function body() {
    switch (step) {
      case 'O00r': {
        const why = typeof props.revoked === 'object' ? props.revoked : {}
        const leave = (to: Step, from: Step[] = []) => {
          setTold(true)
          props.onRestart?.()
          setTrail(from)
          setStepRaw(to)
        }
        if (why.reason === 'expired')
          return <MoveExpired onAgain={() => leave('O03g', ['O03'])} onStart={() => leave('O00')} />
        if (why.reason === 'refused')
          return (
            <MoveRefused
              onSeen={() => {
                setMoveNote(MOVE_REFUSED)
                leave('O03a', ['O03', 'O03g'])
              }}
            />
          )
        return (
          <ReleasedPhone
            why={why}
            onDone={async () => {
              await props.onCleared?.()
              leave('O00')
            }}
          />
        )
      }
      case 'O00':
      case 'O00e':
        return (
          <Screen
            className="intro"
            footer={
              <Next
                label="시작하기"
                onClick={async () => {
                  setTold(true)
                  props.onRestart?.()
                  // D-758-08: 첫 화면에 있는 동안 연 초대 링크가 있으면 [시작하기]가 그 초대로 간다(옛 APK도)
                  if (!(await takeLink())) go('O01')
                }}
              />
            }
          >
            <div className="splash">
              <img className="wordmark-pic" src={wordmarkPic} alt="다나 DANA" />
              <img className="emblem-pic" src={emblemPic} alt="" aria-hidden />
              <p className="line1">
                {step === 'O00e' ? (
                  '모두 지웠어요'
                ) : (
                  <>
                    약은 꼬박꼬박,
                    <br />몸 상태는 바로바로.
                  </>
                )}
              </p>
              <p className="line2">{step === 'O00e' ? '처음부터 다시 시작해요' : '매일 곁에서, 늘 함께'}</p>
              {step === 'O00' && <p className="line3">가입 없이 바로 시작해요</p>}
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
                <CIcon name="clipboard" className="cic-40" />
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
            className="intro pick"
            onBack={trail.length ? back : undefined}
            title=""
            footer={
              <>
                <Next
                  onClick={() => {
                    setLater('')
                    if (role === 'patient') return startPatient()
                    // 기존 사용자이신가요? → 쓰던 기록 불러오기(계정 먼저, 번호 · QR은 보조)
                    if (role === 'move') return go('O03g')
                    go('OG1')
                  }}
                />
                <button
                  className="link"
                  data-testid="O03-invited"
                  onClick={() => {
                    setVia('any')
                    // 초대에 가입이 필수가 되기 전에는 지금처럼 바로 코드 · QR(IT-AC-014E)
                    go(accountFirst && google ? 'OGI' : 'OGC')
                  }}
                >
                  초대를 받았어요
                </button>
              </>
            }
          >
            <Ask kicker="시작하기" q="누구로 시작할까요?" />
            <Choice
              on={role === 'patient'}
              color="person"
              title="환자예요"
              testid="patient"
              sub="내 약과 몸 상태를 적어요"
              onClick={() => setRole('patient')}
            />
            <Choice
              on={role === 'guardian'}
              color="family"
              title="보호자예요"
              testid="guardian"
              sub="가족의 기록을 같이 봐요"
              onClick={() => setRole('guardian')}
            />
            <Choice
              on={role === 'move'}
              color="link"
              title="기존 사용자이신가요?"
              testid="move"
              sub="쓰던 기록을 불러와요"
              onClick={() => setRole('move')}
            />
            {later && (
              <p className="notice" role="status">
                {later}
              </p>
            )}
          </Screen>
        )
      case 'O03g': {
        // 희성님 12/25 22:10: O03처럼 위에서 고르고 아래 [다음]
        const load = loadWay ?? (kakao ? 'kakao' : apple ? 'apple' : 'google')
        const other: Provider = missing === 'kakao' ? 'google' : 'kakao'
        return (
          <Screen
            className="intro pick"
            onBack={back}
            title=""
            footer={
              <>
                {missing && (
                  // O03gn(Google) · O03gk(카카오): 어느 계정으로 가입했는지는 알려 주지 않는다
                  <p
                    className="notice-box"
                    role="alert"
                    data-testid={{ kakao: 'O03gk', apple: 'O03ga', google: 'O03gn' }[missing]}
                  >
                    <b>이 {PROVIDER_WORD[missing]} 계정에는 쓰던 기록이 없어요.</b>
                    {apple
                      ? '다른 계정으로 가입하셨다면 그 계정으로 로그인해 주세요.'
                      : kakao &&
                        google &&
                        `${ro(PROVIDER_WORD[other])} 가입하셨다면 ${ro(PROVIDER_WORD[other])} 로그인해 주세요.`}
                  </p>
                )}
                <Next
                  onClick={() => {
                    if (load === 'move') return go('O03a')
                    setMissing(null)
                    return withAccount(
                      load,
                      () => {
                        token.current = null // 로그인만 해 본 것 — 가입 동의를 받지 않았으니 나중에 잇지 않는다
                        if (now.current === 'OGA') return back()
                        setMissing(load)
                        // 다른 쪽 계정을 미리 골라 둔다. 새 기록은 만들지 않는다
                        if (kakao && google && load !== 'apple') setLoadWay(load === 'kakao' ? 'google' : 'kakao')
                      },
                      undefined,
                      true,
                    )
                  }}
                />
                <button className="link" data-testid="O03g-prev" onClick={back}>
                  이전으로
                </button>
              </>
            }
          >
            <Ask
              kicker="기존 사용자"
              q="쓰던 기록 불러오기"
              why="가입할 때 쓴 계정으로 로그인해 주세요. 계정이 다르면 쓰던 기록을 불러올 수 없어요."
            />
            {kakao && (
              <Choice
                on={load === 'kakao'}
                pic={kakaoTalk}
                picTone="kakao"
                title="카카오로 로그인"
                testid="kakao"
                sub="가입한 계정으로 불러와요"
                onClick={() => setLoadWay('kakao')}
              />
            )}
            {apple && (
              <Choice
                on={load === 'apple'}
                pic={appleLogo}
                picTone="apple"
                title="Apple로 로그인"
                testid="apple"
                sub="가입한 계정으로 불러와요"
                onClick={() => setLoadWay('apple')}
              />
            )}
            {google && (
              <Choice
                on={load === 'google'}
                pic={googleG}
                title="Google로 로그인"
                testid="google"
                sub="가입한 계정으로 불러와요"
                onClick={() => setLoadWay('google')}
              />
            )}
            <Choice
              on={load === 'move'}
              color="phone"
              title="이전 폰 연결하기"
              testid="move"
              sub="QR로 연결하기"
              onClick={() => setLoadWay('move')}
            />
            {note()}
          </Screen>
        )
      }
      case 'O03r':
        return (
          found && (
            <KeepHere
              rec={found}
              // 명세 v4.106: 가입하다 찾은 기록은 같은 기종이어도 늘 안내(O03r2)를 거친다(D-1226-57)
              onKeep={() => go('O03r2')}
              onCancel={dropFound}
            />
          )
        )
      case 'O03r2':
        return found && <MoveNotice rec={found} onKeep={() => loadRecord(found)} onCancel={back} />
      case 'O03r2g':
        return found && <MoveNotice rec={found} card onKeep={() => loadRecord(found)} onCancel={dropFound} />
      case 'O03a':
        return <MoveIn onBack={back} noOld={() => go('O03b')} onDone={() => props.onDone()} note={moveNote} />
      case 'O03b':
        return (
          <Screen
            className="intro pick"
            onBack={back}
            title=""
            footer={
              <>
                <Next
                  onClick={() => {
                    if (fresh === 'kid') return go('O03a')
                    joinFirst.current = true
                    setRole('patient')
                    go('O03')
                  }}
                />
                <button
                  className="link"
                  data-testid="O03b-first"
                  onClick={() => {
                    joinFirst.current = false
                    go('O03')
                  }}
                >
                  처음으로 돌아가기
                </button>
              </>
            }
          >
            <Ask
              kicker="쓰던 기록 불러오기"
              q="이전 폰도 계정도 없나요?"
              why="쓰던 기록을 불러오려면 이전 폰이나 가입한 계정이 있어야 해요."
            />
            <Choice
              on={fresh === 'join'}
              icon={ICONS.plus}
              title="새로 가입하기"
              testid="join"
              sub="다음에 폰을 바꿔도 기록이 남아요"
              onClick={() => setFresh('join')}
            />
            <Choice
              on={fresh === 'kid'}
              color="phone"
              title="아이 폰이에요"
              testid="kid"
              sub="보호자 폰에서 연결해 주세요"
              onClick={() => setFresh('kid')}
            />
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
              <SignUpButtons
                agreed={joinAgree}
                testid="next"
                onPick={(provider) =>
                  withAccount(provider, () => {
                    if (start === 'new') {
                      setRole('guardian')
                      pick(who)
                      return go('OGN')
                    }
                    setVia('guardian')
                    if (!accountFirst) return go('OGC')
                    // 카카오 · Apple로 가입하면 주소가 없어 환자가 찾아 부를 수 없다 → 카톡 링크를 부탁한다
                    go(provider === 'google' ? 'OGW' : 'OGWk')
                  })
                }
              />
            }
          >
            <Ask kicker="보호자 · 시작" q="어떻게 시작할까요?" />
            <Choice
              on={start === 'join'}
              testid="join"
              title="환자가 이미 다나를 써요"
              sub="초대를 받아 연결해요"
              onClick={() => setStart('join')}
            />
            <Choice
              on={start === 'new'}
              testid="new"
              title="제가 먼저 시작할게요"
              sub="환자를 등록하고 나중에 초대해요"
              onClick={() => setStart('new')}
            />
            <JoinConsent on={joinAgree} onToggle={() => setJoinAgree((v) => !v)} />
            <OnceNote />
            {note()}
          </Screen>
        )
      case 'OGI':
        // 희성님 12/25 22:42: O03 · O03g처럼 위에서 고르고 아래 [다음]. 동의는 Google로 확인할 때만 받는다
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            footer={
              <Next
                disabled={inviteWay === 'google' && !joinAgree}
                why="동의를 눌러 주세요"
                focus="join-agree"
                onClick={() => (inviteWay === 'code' ? go('OGC') : withAccount('google', () => go('OGS')))}
              />
            }
          >
            <Ask kicker="가족 초대" q="초대를 받았어요" why="어떻게 연결할까요?" />
            <Choice
              on={inviteWay === 'google'}
              pic={googleG}
              title="Google로 초대 확인"
              testid="google"
              sub="받은 초대를 찾아 드려요"
              onClick={() => setInviteWay('google')}
            />
            <Choice
              on={inviteWay === 'code'}
              color="link"
              title="초대 코드로 연결하기"
              testid="code"
              sub="코드를 넣거나 QR을 찍어요"
              onClick={() => setInviteWay('code')}
            />
            {inviteWay === 'google' && <JoinConsent on={joinAgree} onToggle={() => setJoinAgree((v) => !v)} />}
            {note()}
          </Screen>
        )
      case 'OGS':
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            footer={
              <Next
                onClick={() => {
                  if (invited === 'join') return go('OGW')
                  setRole('patient')
                  startPatient()
                }}
              />
            }
          >
            <Ask kicker="가족 초대" q="아직 온 초대가 없어요" />
            <Choice
              on={invited === 'join'}
              testid="join"
              title="가족이 이미 다나를 써요"
              sub="초대를 부탁해요"
              onClick={() => setInvited('join')}
            />
            <Choice
              on={invited === 'new'}
              testid="new"
              title="제가 먼저 시작할게요"
              sub="약을 등록한 뒤 가족(보호자)를 초대해요"
              onClick={() => setInvited('new')}
            />
          </Screen>
        )
      case 'OGW':
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            footer={
              <>
                <Next
                  label="초대 확인하기"
                  onClick={async () => {
                    setError('')
                    try {
                      const f = token.current ? await lookUp(token.current) : null
                      if (f?.found === 'record') return await pickUp(f)
                      if (f?.found === 'invite' && (await openOffers(() => setStepRaw('OGW')))) return
                      setError('아직 온 초대가 없어요')
                    } catch (e) {
                      setError(accountMessage(e))
                    }
                  }}
                />
                <button
                  className="btn sub"
                  data-testid="OGW-share"
                  onClick={() =>
                    void shareText(
                      `다나 › 더보기 › 가족(보호자) 연결 › 가족(보호자) 초대하기에서 이 Google 주소로 저를 초대해 주세요\n${mail}`,
                    )
                  }
                >
                  <LineIcon name="chat" />
                  카톡으로 부탁하기
                </button>
              </>
            }
          >
            <Ask
              kicker="보호자 · 연결"
              q="환자에게 초대를 부탁하세요"
              why="환자 폰에서 이 주소로 초대하면 바로 보여요."
            />
            <div className="group">
              <div className="kv wide">
                <span>내 Google 주소</span>
                <b data-testid="OGW-mail">{mail}</b>
              </div>
              <div className="kv wide">
                <span>환자 폰에서</span>
                <b>더보기 › 가족(보호자) 연결 › 가족(보호자) 초대하기</b>
              </div>
            </div>
            {note()}
          </Screen>
        )
      case 'OGWk':
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            footer={
              <>
                <Next
                  label="카톡으로 부탁하기"
                  testid="share"
                  icon={<LineIcon name="chat" />}
                  onClick={() =>
                    shareText(
                      '다나에서 저를 초대해 주세요. 더보기 › 가족(보호자) 연결 › 가족(보호자) 초대하기',
                      'kakaotalk',
                    ).then((r) =>
                      setError(
                        r === 'failed'
                          ? '보내지 못했어요. 다시 눌러 주세요'
                          : r === 'copied'
                            ? '글을 복사했어요. 보낼 곳에 붙여 넣어 주세요'
                            : '',
                      ),
                    )
                  }
                />
                <button className="link" data-testid="OGWk-code" onClick={() => go('OGC')}>
                  초대 코드로 연결하기
                </button>
              </>
            }
          >
            <Ask
              kicker="보호자 · 연결"
              q="환자에게 초대를 부탁하세요"
              why="받은 카톡 링크를 누르면 연결할 수 있어요."
            />
            <div className="group">
              <div className="kv wide">
                <span>환자 폰에서</span>
                <b>더보기 › 가족(보호자) 연결 › 가족(보호자) 초대하기</b>
              </div>
            </div>
            {note()}
          </Screen>
        )
      case 'OGC':
        // OG2(6자리 코드 · QR) · OGL(받은 링크): 수락 → OGAw(보낸 쪽 확인 기다림). 아이 폰만 바로 연결하고 시작
        return (
          <InviteAccept
            key={via === 'link' ? link : 'code'}
            link={via === 'link' ? link : null}
            // 보호자 길(OG1)만 보호자 초대로 좁힌다. '초대를 받았어요'는 환자 · 아이 폰 연결 초대도 받는다
            expect={via === 'any' ? undefined : 'guardian_phone'}
            // 링크로 바로 열었으면(앞 화면 없음) ‹ → OG1(명세 OGL ‹ → OG1)
            onBack={trail.length ? back : () => setStepRaw('OG1')}
            signUp={signUpToAccept}
            token={app.me ? null : token.current}
            agreed={joinAgree}
            onDone={() => void askAlarmThenDone()}
            onWaiting={accepted}
            onNone={() => {
              setTrail([])
              setStepRaw('O03')
            }}
          />
        )
      case 'OGA':
        return (
          <Received
            invites={offers}
            token={app.me ? null : token.current}
            agreed={joinAgree || Boolean(created.current.me)}
            onBack={() => (created.current.me ? passOffers() : back())}
            onNone={passOffers}
            onAccepted={accepted}
          />
        )
      case 'OGAw':
        return (
          waitId && (
            <WaitConfirm
              id={waitId.id}
              from={waitId.from}
              onBack={() => {
                // 기다리지 않고 처음부터: 보낸 쪽이 확인해도 이 폰은 이어지지 않는다
                waitFor(null)
                setWaitId(null)
                setStepRaw('O03')
              }}
              onEnd={(p) => void linked(p)}
            />
          )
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
                <Next onClick={() => go('OP1')} />
                <p className="foot-note">환자 폰은 마지막에 링크로 불러요 · 폰이 없어도 돼요</p>
              </>
            }
          >
            <Ask kicker="보호자 · 환자 등록" q="누구를 챙기나요?" why="고른 분에 맞춰 화면과 말투를 정해 드려요." />
            <Choice
              on={who === 'child'}
              color="child"
              title="아이"
              sub="아이 폰은 큰 버튼 하나씩 · 여남이와 함께"
              onClick={() => pick('child')}
            />
            <Choice
              on={who === 'parent'}
              color="elder"
              title="어르신"
              sub="글씨를 크게 · 한 화면에 하나씩"
              onClick={() => pick('parent')}
            />
            <Choice
              on={who === 'other'}
              color="family"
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
                <Next ask disabled={!name.trim()} why="이름을 적어 주세요" focus="op1-name" onClick={() => go('OP2')} />
              </>
            }
          >
            <Ask q={isOther ? '환자를 뭐라고 부를까요?' : '뭐라고 불러 드릴까요?'} why="호칭이나 별명도 좋아요" />
            {/* 화면명세 v4.147: 비운 채 열고 바로 커서(2.6.1). 적은 이름이 있으면 그대로 */}
            <Field
              key="op1-name"
              id="op1-name"
              autoFocus={!name}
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
              options={NAME_CHIPS.map((v) => ({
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
                // 성별은 꼭 골라야 다음(희성님 12/19). 버튼은 켜 두고 누르면 알려 준다(희성님 12/27)
                ask
                disabled={!sex}
                why="성별을 골라 주세요"
                focus="op2-sex"
                onClick={() => {
                  const elder = !isOther && !adding && elderUiOn() && elderAge(year)
                  // 어르신으로 크게 골랐다가 태어난 해를 고치면 보통으로
                  if (!elder && large.current) {
                    applyLarge(false)
                    large.current = null
                  }
                  // I-005 보호자 폰은 보호자 기준(아이 나이로 고르지 않음)
                  setView(!isOther && stepAge ? 'step' : 'all')
                  // 명세 v4.21: OP5 삭제 — 병 이름(OP7)으로 바로
                  if (elder) return go('E0')
                  if (needLegal) return go('OP4')
                  afterMe()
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
            {!isOther && stepAge && (
              <p className="notice-box">
                <b>한 단계씩 천천히 보여 드릴게요</b>
                {age <= 13 ? '13세 이하라' : `${elderFrom}세 이상이라`} 골라 뒀어요 · 나중에 바꿀 수 있어요
              </p>
            )}
          </Screen>
        )
      case 'E0':
        return (
          <ElderStart
            onBack={back}
            onPick={(v) => {
              large.current = applyLarge(v === 'large')
              afterMe()
            }}
          />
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
                ask={legal}
                disabled={!legal || !relation}
                why={!legal ? '법정대리인 확인을 눌러 주세요' : '관계를 골라 주세요'}
                focus={!legal ? 'op4-legal' : 'op4-rel'}
                onClick={afterMe}
              />
            }
          >
            <Ask
              q="만 14세 미만은 부모님 확인이 필요해요"
              why="건강 기록은 민감한 정보라서, 법정대리인이 대신 동의해야 해요."
            />
            <p className="why lead op4-say">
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
        if (conditionPickOn()) return newOP7()
        const typed = condDraft.trim()
        const count = conds.length + (typed && !conds.some((c) => c.name === typed) ? 1 : 0)
        return (
          <Screen
            className="intro"
            title=""
            onBack={trail.length ? back : undefined}
            progress={progress(3)}
            fill={20}
            steps={isOther ? undefined : SELF_STEPS}
            footer={
              <>
                <Next
                  label={count ? `${count}개 골랐어요 · 다음` : '다음'}
                  ask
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
              self: !isOther,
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
        // 환자: 회원 가입(희성님 12/25 10:04 확정). 가입하면 가족 초대(OP11)로, 가입 없이면 혼자 쓰기로 준비 완료(O10)
        if (!isOther)
          return (
            <Screen
              className="intro"
              title=""
              onBack={back}
              footer={
                <>
                  <SignUpButtons
                    agreed={all}
                    testid="next"
                    onPick={(provider) =>
                      withAccount(
                        provider,
                        async () => {
                          // 초대를 보느라 이미 가입했으면 다시 만들지 않는다
                          if (joined.current || (await finishAndJoin())) afterJoin('OP11')
                        },
                        finishAndJoin,
                      )
                    }
                  />
                  <button
                    className="link"
                    data-testid="OP5a-alone"
                    disabled={busy}
                    onClick={async () => {
                      token.current = null
                      if (await finish(false)) afterJoin('O10')
                    }}
                  >
                    가입 없이 혼자 쓸게요
                  </button>
                </>
              }
            >
              <Ask kicker={joinFirst.current ? '시작하기' : '마지막'} q="회원 가입할까요?" />
              <div className="group">
                <p className="join-good">
                  <LineIcon name="family" />
                  가족과 같이 볼 수 있어요
                </p>
                <p className="join-good">
                  <LineIcon name="phone" />
                  폰을 바꿔도 기록이 남아요
                </p>
              </div>
              <JoinConsent health on={all} onToggle={() => setAgree({ sensitive: !all, overseas: !all })} />
              <OnceNote />
              {note()}
            </Screen>
          )
        return (
          <Screen
            className="intro"
            title=""
            onBack={back}
            progress={progress(4)}
            fill={75}
            footer={
              <>
                <Next
                  label={busy ? '저장 중…' : '동의하고 다음'}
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
                    if (await finishAndJoin(GUARD_NAME_LATER)) go('OP11')
                  }}
                />
                {/* 보호자 길(B5 OP5a): 동의는 같고, 다른 가족 초대(OP11)만 건너뛴다 */}
                <button
                  className="link small"
                  disabled={!all || busy}
                  onClick={async () => {
                    if (await finishAndJoin(GUARD_NAME_LATER)) go(kidPhone && under14 ? 'OF1' : 'O10')
                  }}
                >
                  동의하고 혼자만 볼게요
                </button>
                <p className="foot-note">동의는 더보기 › 프로필에서 언제든 취소할 수 있어요</p>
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
        // 보호자가 등록한 환자 본인 폰은 OF1(아이) · OF1a(어른 · 청소년)에서 부른다
        const nextAfter: Step = isOther ? 'OF1' : 'O10'
        const call = callOf(famRel)
        const relation = famRel && famRel !== '기타' ? famRel : undefined
        const ready = notReady(famRel, shareAgree)
        if (way === 'code' && famInv)
          return codeScreen('OP11q', famInv, setFamInv, `${call}에게 알려 줄 코드`, () => go(nextAfter))
        if (way === 'other')
          return (
            <OtherInvite
              who={call}
              role="guardian_phone"
              person={created.current.target ?? created.current.me ?? app.me!}
              givenBy={created.current.me ?? app.me!}
              relation={relation}
              error={error}
              onBack={() => setWay('kakao')}
              onSent={() => {
                setSentTo((v) => ({ ...v, family: true }))
                go(nextAfter)
              }}
              onCode={async () => (await makeInvite('family')) && setWay('code')}
            />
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
                <LinkHow who={call} />
                <KakaoNext
                  why={ready}
                  focus={famRel ? 'agree-share' : 'op11-rel'}
                  onClick={async () => (await byKakao('family')) && go(nextAfter)}
                />
                <button
                  className="link small"
                  data-testid="OP11-other"
                  onClick={async () => {
                    if (ready) return setError(ready)
                    if (byAddress) return setWay('other')
                    if (await makeInvite('family')) setWay('code')
                  }}
                >
                  {otherWay(byAddress)}
                </button>
                <button data-testid="OP11-later" className="link small" onClick={() => go(nextAfter)}>
                  나중에 할게요
                </button>
              </>
            }
          >
            <Ask q="가족(보호자)를 초대해요" />
            <p className="label">초대할 가족(보호자)는 {isOther ? name : '나'}의 누구예요?</p>
            <Chips
              id="op11-rel"
              options={['엄마', '아빠', '배우자', '형제', '자녀', '기타'].map((v) => ({ value: v, label: v }))}
              value={famRel}
              onChange={(v) => {
                setFamRel(v)
                setFamInv(null) // 관계는 초대에 담기므로 새로 만든다
              }}
            />
            <ShareBox
              who={call}
              whose={isOther ? name : undefined}
              on={shareAgree}
              onToggle={() => setShareAgree((v) => !v)}
            />
            {note()}
          </Screen>
        )
      }
      case 'OF1':
        // OF1a 어른 · 청소년 본인 폰: 카카오톡 링크로(수락 뒤 내가 확인). 14세 미만 아이 폰은 아래 OF1
        if (!(kidPhone && under14)) {
          if (way === 'code' && kidInv)
            return codeScreen('OF1a', kidInv, setKidInv, `${name} 폰에 넣을 코드`, () => {
              setSentTo((v) => ({ ...v, patient: true }))
              go('O10')
            })
          if (way === 'other')
            return (
              <OtherInvite
                who={name}
                role="patient_phone"
                person={created.current.target!}
                givenBy={created.current.me!}
                error={error}
                onBack={() => setWay('kakao')}
                onSent={() => {
                  setSentTo((v) => ({ ...v, patient: true }))
                  go('O10')
                }}
                onCode={async () => (await makeInvite('kid')) && setWay('code')}
              />
            )
          return (
            <TestScope id="OF1a">
              <Screen
                className="intro"
                title=""
                progress={progress(4)}
                footer={
                  <>
                    <LinkHow who={name} />
                    <KakaoNext
                      onClick={async () => {
                        if (!(await byKakao('kid'))) return
                        setSentTo((v) => ({ ...v, patient: true }))
                        go('O10')
                      }}
                    />
                    <button
                      className="link small"
                      data-testid="OF1a-other"
                      onClick={async () => {
                        if (byAddress) return setWay('other')
                        if (await makeInvite('kid')) setWay('code')
                      }}
                    >
                      {otherWay(byAddress)}
                    </button>
                    <button className="link small" data-testid="OF1a-none" onClick={() => go('O10')}>
                      {josa(name, '는')} 폰이 없어요 · 나중에
                    </button>
                  </>
                }
              >
                <Ask q={`${josa(name, '를')} 초대할까요?`} why="초대하면 같이 챙길 수 있어요" />
                {note()}
              </Screen>
            </TestScope>
          )
        }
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
              color="link"
              title={phoneWords().sendLink}
              testid="share"
              sub={`${name} 폰에서 링크를 눌러요`}
              onClick={async () => {
                setKidWay('link')
                await byKakao('kid')
              }}
            />
            <Choice
              on={kidWay === 'qr'}
              color="qr"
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
                text={inviteText(name, true)}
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
            Boolean(famInv || sentTo.family || sentTo.patient || kidLinked),
            '가족',
            famInv || sentTo.family
              ? `${famRel && famRel !== '기타' ? famRel : '가족'} 초대함`
              : sentTo.patient
                ? `${name} 님 초대함`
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
            {/* 가족을 새로 등록하는 보호자는 뒤에 OG10이 있어 거기서 한 번만 */}
            {!isOther && <PickColor scope="O10" />}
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
                ask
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
            <p className="why lead">
              {subject} 님 폰에 '{rel}(이름)'으로 보여요
            </p>
            <Field
              key="ogm-name"
              id="ogm-name"
              autoFocus={!ogmName}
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
                    // 아이폰의 알람은 이 폰의 약 시각에만 쓰므로 보호자에게는 묻지 않는다
                    if (!isIosShell()) await app.store.requestPermission('exactAlarm').catch(() => undefined)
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
            <Ask kicker="알림 · 미리보기" q="이런 알림이 와요" why={phoneWords().guardAsk} />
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
                  {/* B4 v4.11 OG10: 처음 값 '약을 안 먹었을 때만'(인트로에서 묻지 않음, 바꾸는 곳은 설정 › 함께하는 사람).
                      v4.16: 폰 알림을 거절했으면 '알림 꺼짐' */}
                  <small>
                    {guardNotif === false
                      ? '알림 꺼짐 · 설정에서 켤 수 있어요'
                      : fill('약을 안 먹었을 때만 · 약 시각 {late_min}분 뒤')}
                  </small>
                </span>
              </div>
            </div>
            <PickColor scope="OG10" />
          </Screen>
        )
    }
  }

  /** OP11q 초대 코드 · QR(보호자를 부를 때) · 어른 환자 폰에 넣을 코드 */
  function codeScreen(id: string, inv: Invite, set: (v: Invite) => void, who: string, next: () => void) {
    return (
      <TestScope id={id}>
        <Screen
          className="intro"
          title=""
          onBack={() => setWay(byAddress ? 'other' : 'kakao')}
          progress={progress(4)}
          fill={90}
          steps={isOther ? undefined : SELF_STEPS}
          footer={<Next label="다음" onClick={next} />}
        >
          <Ask
            q={id === 'OP11q' ? '같이 챙길 가족을 초대해 주세요' : `${josa(name, '를')} 초대해 주세요`}
            why="받은 폰에 넣은 뒤, 내가 확인하면 연결돼요"
          />
          <InviteCode inv={inv} who={who} text={inviteText(name)} onRenew={(c) => set({ ...inv, ...c })} />
        </Screen>
      </TestScope>
    )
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
    // 먼저 가입한 환자(O03b)는 끝에서 다시 묻지 않고, 만들어 둔 사람에 병 이름 · 약만 더 쓴다
    if (joinFirst.current && !isOther && created.current.me) {
      if (await finish(null, undefined, meds ?? introMeds)) go(joined.current ? 'OP11' : 'O10')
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
        {PEN}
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

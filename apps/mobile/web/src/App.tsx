import { isIosShell } from './ui/ios'
import { Capacitor } from '@capacitor/core'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { defaultApi } from './api/client'
import { releaseBehind } from './app/alarmGate'
import { AppProvider, ReadFirst, useApp } from './app/context'
import { DanaCore } from './bridge/core'
import { demoInvites, offlineInvites, serverInvites } from './data/invites'
import { demoAccount, offlineAccount, serverAccount } from './data/account'
import { lostMe } from './data/lost'
import { demoTransfers, markMovePending, movePending, offlineTransfers, serverTransfers } from './data/transfers'
import { memoryPeople, serverPeople } from './data/people'
import { memorySupport, serverSupport, getSupport, setSupport, type Ticket } from './data/support'
import { AskList, AskNew, AskView, BugDone, BugReport, FaqList, FaqView, HelpHome } from './screens/Help'
import { memoryStore, nativeStore, type Store } from './data/store'
import { withChangeLog } from './data/changeLog'
import { isReload, startOtaLive } from './app/otaLive'
import { useLeaveLock } from './app/useLeaveLock'
import { isPainAlarm, useLockAlarm, type LockView } from './app/useLockAlarm'
import { LockWait } from './ui/LockWait'
import { LifeTimeEdit, MedNew } from './screens/MedNew'
import { DayRecords, ImportantTimer, NightClose, ongoingTimer, PlaceList, SymptomRecord } from './screens/Body'
import { FamilyInvite, InviteAccept } from './screens/Family'
import { FamilyRoom, KidShell } from './screens/Kid'
import { KidPhoneSettings, PhraseEdit, type PhraseKind } from './screens/KidSettings'
import { BundleEdit, PrnTake } from './screens/Meds'
import { AlarmFull } from './screens/AlarmFull'
import { ElderPainAlarm } from './screens/ElderAlarm'
import { MedHistory, TimeEdit } from './screens/MedEdit'
import { AlarmSettings, FamilyList, MyInfo, PersonAlarm } from './screens/Settings'
import { AccountScreen } from './screens/Account'
import { Profile, ThisPhone, type InfoFocus } from './screens/Profile'
import { PeopleList } from './screens/People'
import { usePersonLook } from './data/personLook'
import { RingSettings } from './screens/Ring'
import { EmergencyPhones } from './screens/Phones'
import { MyFace } from './screens/MyFace'
import { setPhotosApi } from './data/photos'
import { AppInfo, LegalView, Recommend, UpdateRequired } from './screens/AppInfo'
import { ConsentFlow, NoticeList, NoticeView, ReconsentRoute, usePendingDoc } from './screens/News'
import { markNoticeRead, setNoticesApi, type NoticeItem } from './data/notices'
import { setDocsApi, type DocKind } from './data/legal'
import { withWriteFaults } from './data/testFaults'
import { noteSettings } from './data/settings'
import { demoPhone, setSymptomMedia } from './data/symptomMedia'
import { demoUpdateNotice, noteNewNative } from './data/updateNotice'
import { markUpdateRequired, setVersionCall, useUpdateRequired, versionNeedsUpdate } from './data/update'
import { communityOn, noteSwitches, reportRoomOn } from './app/switches'
import { ReportRoom } from './screens/ReportRoom'
import { conditionDemo } from './data/conditionDemo'
import { setConditionApi } from './data/conditionList'
import { setCommunityApi } from './data/community/api'
import { communityDemo } from './data/community/demo'
import { setFamilyMemoApi } from './data/familyMemo'
import { familyMemoDemo, type MemoDemo } from './data/familyMemoDemo'
import { CommunityPage } from './screens/community/CommunityPage'
import type { CmPage } from './screens/community/pages'
import { noteDictVersion } from './data/drugDictStore'
import { appFeatures } from './data/localPrefs'
import { ChatList } from './screens/ChatList'
import { ChatRoom, type ScenarioGo } from './screens/ChatRoom'
import { parseOpen, useOpenTarget } from './app/openTarget'
import { KidRoom } from './screens/KidRoom'
import { WhoRecord } from './screens/GuardianHome'
import { ChatKeep } from './screens/ChatKeep'
import { Home } from './screens/Home'
import { ElderSick } from './screens/ElderSick'
import { ElderStart } from './screens/ElderStart'
import { useElder, useElderAsk, useElderRoot, useSetLarge } from './app/useElder'
import { useInviteDesk } from './screens/InviteDesk'
import { waitFor, waiting } from './app/inviteWait'
import { More, SettingsHub } from './screens/More'
import { MyMeds } from './screens/MyMeds'
import { Display } from './screens/Display'
import { FamilyMove, MoveOut } from './screens/Transfer'
import { MoveCheck } from './screens/MoveCheck'
import { MoveQuestion, useMoveAsk } from './screens/MoveAsk'
import { setMoving, useMoving } from './data/moving'
import { Onboarding, type AfterIntro } from './screens/Onboarding'
import { VisitEdit, VisitHome, VisitSheet } from './screens/Visit'
import { forgetMe, rememberedMe } from './app/myself'
import { getFor } from './app/personKeys'
import { askMoved, askReleased, releasedSeen } from './app/releasedPhone'
import { startUp, wakeServer } from './app/startup'
import { clearRevoked, isRevoked, markRevoked, movedAway, onRevoked, releasedWhy, sweepReleased } from './data/revoked'
import { resetFresh, resetHolding, resetStarted, resetTried, resetWiped } from './data/resetMark'
import { finishReset } from './app/resetPhone'
import { Reset } from './screens/Reset'
import { noPatientPage } from './screens/NoPatient'
import { useBack } from './ui/back'
import { markSynced } from './app/lastSync'
import { setPersonMotion } from './ui/look'
import { AppLock } from './ui/lock'
import type { Row } from './bridge/core'
import type { Tab } from './ui/kit'

const WEB_VERSION = Number(import.meta.env.VITE_WEB_VERSION || 0)
// 빈 값이면 기본 주소(CI 변수 DANA_SERVER_URL이 아직 없을 때)
const API_BASE = import.meta.env.VITE_API_BASE || 'https://dana-api.yoonmaru.com'

type Route =
  | { tab: Tab }
  | {
      name:
        | 'room'
        | 'add'
        | 'life'
        | 'night'
        | 'records'
        | 'week'
        | 'trend'
        | 'pains'
        | 'calendar'
        | 'invite'
        | 'invitePhone'
        | 'family'
        | 'prn'
    }
  /** sick: E3에서 열었다(뒤로 가면 E3) */
  | { name: 'places'; sick?: boolean }
  | { name: 'bundle'; id: string }
  | { name: 'timeEdit'; ids: string[] }
  | { name: 'cm'; page: CmPage }
  | { name: 'medHistory'; id: string }
  | {
      name:
        | 'alarm'
        | 'personAlarm'
        | 'people'
        | 'addPerson'
        | 'familyList'
        | 'patientLink'
        | 'display'
        | 'settings'
        | 'ring'
        | 'phones'
        | 'appInfo'
        | 'recommend'
        | 'move'
        | 'myFace'
        | 'chatKeep'
        | 'profile'
        | 'thisPhone'
        | 'account'
        | 'reset'
    }
  | { name: 'info'; who?: string; focus?: InfoFocus; fromProfile?: boolean }
  | { name: 'legal'; kind: DocKind | 'licenses' }
  | { name: 'timer'; record: string }
  | { name: 'visit' }
  | { name: 'kidSettings' }
  | { name: 'phrases'; kind: PhraseKind }
  | { name: 'visitEdit'; visit: string | null; memo?: boolean }
  | { name: 'visitSheet'; visit?: string | null }
  | { name: 'help' | 'notices' | 'reconsent' | 'report' }
  | { name: 'notice'; id: string }
  | { name: 'faq'; query?: string }
  | { name: 'faqItem'; id: string }
  | { name: 'ask'; kind?: 'question' | 'bug' }
  | { name: 'askNew' }
  | { name: 'askView'; id: string }
  | { name: 'bug'; category?: string; note?: string }
  | { name: 'joinInvite'; link: string | null }
  | { name: 'familyMove'; person: string; who: string }
  | { name: 'bugDone'; ticket: Ticket }

/** 화면 쌓기의 바닥: 홈. 대화 목록은 그 위(뒤로 → 홈) */
const HOME: Route[] = [{ tab: 'H1' }]
const CHAT: Route[] = [...HOME, { tab: 'C7' }]

/** 화면 이동: 하단 탭 위에 화면이 쌓인다. 뒤로(‹·폰 버튼) = 하나 빼기 → 첫 화면(홈) → 앱을 뒤로 */
export function Shell(props: { firstTime: boolean; after?: AfterIntro; link?: string }) {
  const app = useApp()
  const mine = app.everybody.find((p) => p.id === app.me)
  // 사람 줄을 아직 못 읽었으면(막 켠 때) 아이 화면을 연 적이 있는 폰인지로 본다 → 큰 화면이 먼저 비치지 않게
  const kid = mine
    ? mine.relation === 'child' && mine.phone_kind === 'child'
    : Boolean(app.me && getFor('dana.kidIntro', app.me))
  // B3 N2 · K2L: 잠금 화면 위 약 알림으로 열리면 전체화면 알람(옛 APK는 lockAlarm이 없어 그냥 앱 화면)
  const lock = useLockAlarm(!kid)
  // 움직임 기본값: 아이 폰은 신나게, 13세 이하 · 어르신(설정 elder_from_age)은 차분하게(person.motion), 설정에서 바꾸면 그 값
  useEffect(() => setPersonMotion(mine?.motion as string | undefined, kid), [mine?.motion, kid])
  usePersonLook() // D-B6-05: 보호자가 바꾼 글자 크기 · 크게 보기를 이 폰에
  // 아이 폰: 이 폰의 사람이 아이(아이 폰)면 아이 화면만(탭·설정 없음)
  if (kid)
    return (
      <div className="kid">
        <KidShell lock={lock} />
      </div>
    )
  return <AdultShell {...props} lock={lock} />
}

/**
 * D-033: 새 화면(열기·탭 바꾸기)은 맨 위부터, '뒤로' 돌아온 화면은 떠날 때 보던 자리로.
 * 화면 묶음 스택의 깊이마다 마지막 스크롤 위치를 기억한다.
 */
function useScrollPerScreen(route: object, depth: number) {
  const saved = useRef<number[]>([])
  const prev = useRef<{ route: object; depth: number }>({ route, depth })
  useEffect(() => {
    const onScroll = () => {
      saved.current[prev.current.depth - 1] = window.scrollY
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  useLayoutEffect(() => {
    const was = prev.current
    if (was.route === route) return
    const back = depth < was.depth
    saved.current.length = depth // 더 깊은 화면의 자리는 버린다
    window.scrollTo(0, back ? (saved.current[depth - 1] ?? 0) : 0)
    prev.current = { route, depth }
  }, [route, depth])
}

function AdultShell(props: { firstTime: boolean; after?: AfterIntro; link?: string; lock: LockView }) {
  const app = useApp()
  // 첫 화면은 홈(희성님 12/27). 새 폰으로 옮긴 뒤 기록을 받는 중이면 받기 줄이 있는 대화 목록.
  // 준비 완료(O10)의 '고치기 ›'로 시작하면 그 화면을, 초대 링크로 들어와 쓰던 기록을 불러왔으면 그 초대를 위에 연다
  const [stack, setStack] = useState<Route[]>(() => [
    ...(movePending() ? CHAT : HOME),
    ...(props.after ? [{ name: props.after }] : []),
    ...(props.link ? [{ name: 'joinInvite' as const, link: props.link }] : []),
  ])
  const route = stack[stack.length - 1]
  const kidRoom =
    !!app.person && app.person !== app.me && app.persons.find((p) => p.id === app.person)?.phone_kind === 'child'
  useScrollPerScreen(route, stack.length)
  // 12/19 희성님: 처음 안내 팝업(C7a)은 뺌. 처음 연 뒤 처음 누른 탭은 그대로 셈(지표 first_list_opened, 한 번만)
  const firstTab = useRef(props.firstTime)
  const needUpdate = useUpdateRequired()
  const elderNow = useElder()
  const { elder } = elderNow
  useElderRoot(elderNow)
  const askSize = useElderAsk(props.firstTime)
  const setLarge = useSetLarge()
  // FR-PLT-005: 켤 때 판 정보를 한 번 받아(원격 스위치 · update_native) 최소 판 미만이면 X14a
  useEffect(() => {
    void getSupport()
      .enabled()
      .catch(() => false)
    // D-107: 앱 켤 때 폰의 판 확인 · 동기화가 426을 받았으면 X14a(돌아올 때 · 1분마다 다시 봄)
    const look = () =>
      void appFeatures().then((i) => {
        if (i?.updateState)
          DanaCore.updateState()
            .then((r) => r.required && markUpdateRequired())
            .catch(() => undefined)
      })
    look()
    const t = setInterval(look, 60_000)
    document.addEventListener('visibilitychange', look)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', look)
    }
  }, [])
  const open = (r: Route) => setStack((s) => [...s, r])
  // 어르신 화면은 방이 하나라 대화 목록을 거치지 않는다(E1 '대화 → E2' · E2 '‹ → E1'). 새 폰으로 기록을 받는 중이면 받기 줄이 있는 목록
  const skipList = () => elder && !movePending()
  const back = () => {
    // E3 [아픈 곳 목록 고치기]로 연 목록은 다시 E3로
    if ('name' in route && route.name === 'places' && route.sick) setSymptom(true)
    setStack((s) => {
      const below = s.length > 1 ? s.slice(0, -1) : s
      const top = below[below.length - 1]
      return skipList() && below.length > 1 && 'tab' in top && top.tab === 'C7' ? below.slice(0, -1) : below
    })
  }
  // 여러 사람을 챙기는 보호자는 첫 화면이 '우리 가족'(GM1)
  const pickedAll = useRef(false)
  useEffect(() => {
    if (pickedAll.current || !app.guardianPhone || app.persons.length < 2) return
    pickedAll.current = true
    app.setEveryone(true)
  }, [app.guardianPhone, app.persons.length, app])
  // 탭을 누르면 쌓인 화면을 비우고 그 탭부터. 첫 화면(홈)은 늘 맨 아래에 둔다
  const tab = (t: Tab) => {
    // ＋기록: 탭 화면을 바꾸지 않고 아픈 곳 빠른 기록(S1)을 연다. 보호자 GR1 · 어르신 E3는 B5·MVP2
    if (t === 'PLUS') {
      // G5e: 챙기는 가족이 없으면 적을 사람이 없다
      if (app.left) return open({ name: 'records' })
      // GR1: 여러 사람을 챙기면 누구 기록인지 먼저 고른다
      if (app.persons.length > 1) setWho(true)
      else setSymptom(true)
      return
    }
    // 처음 연 뒤 처음 누른 탭(지표 first_list_opened, 한 번만)
    if (firstTab.current) {
      firstTab.current = false
      app.people.metric('first_list_opened', { tab: t })
    }
    if (t === 'C7' && skipList()) {
      if (app.me) app.setPerson(app.me)
      return setStack([...HOME, { name: 'room' }])
    }
    setStack(t === 'H1' ? HOME : [...HOME, { tab: t }])
  }
  // D-067: 중요 증상 시간을 재던 중 앱이 꺼졌다 다시 켜지면 S3로 돌아와 시작 시각부터 이어서 잰다(R12)
  useEffect(() => {
    let live = true
    ongoingTimer(app.store).then((r) => {
      if (live && r) setStack((s) => [...s, { name: 'timer', record: String(r.id) }])
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // D-100: 가입된 폰에서 받은 초대 링크를 열면(앱을 켠 채 · 끈 채) OGC 연결 화면으로. 폰은 링크 토큰을 한 번만 준다
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const take = () => {
      if (document.visibilityState === 'hidden') return
      DanaCore.pendingLink()
        .then((r) => r?.token && setStack((s) => [...s, { name: 'joinInvite', link: r.token }]))
        .catch(() => undefined)
    }
    take()
    document.addEventListener('visibilitychange', take)
    // 아이폰은 링크를 화면이 앞에 온 뒤에 넘기기도 한다
    if (isIosShell()) window.addEventListener('danaLink', take)
    return () => {
      document.removeEventListener('visibilitychange', take)
      window.removeEventListener('danaLink', take)
    }
  }, [])
  const { lockOcc, addLock, closeLock } = props.lock
  // 알람 화면을 닫으면(뜨기 전에 껐어도) 뒤 화면이 다시 읽는다
  useEffect(() => (lockOcc ? releaseBehind : undefined), [lockOcc])
  useEffect(() => {
    // 캡처(?demo)만: 잠금 화면 모습을 찍으려고 폰이 넘길 것을 화면이 대신 받는다
    if (Capacitor.isNativePlatform() || !/[?&]demo\b/.test(window.location.search)) return
    const show = (e: Event) => {
      const id = (e as CustomEvent<string | null>).detail
      if (id) addLock(id)
      else closeLock()
    }
    window.addEventListener('dana:demoLock', show)
    return () => window.removeEventListener('dana:demoLock', show)
  }, [addLock, closeLock])
  // 도움·문의: 서버 오류 · 알림 막힘 안내의 '문제 알리기 ›' → X13(분류 미리 고름)
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ category?: string; note?: string }>).detail ?? {}
      setStack((s) => [...s, { name: 'bug', category: d.category, note: d.note }])
    }
    window.addEventListener('dana:report', on)
    return () => window.removeEventListener('dana:report', on)
  }, [])
  // 2차 G7: 아픈 곳 기록(S1)은 화면을 넘기지 않고 지금 화면 위 아래 시트로
  const [symptom, setSymptom] = useState(false)
  // 어르신 화면의 '아직 아파요': 그 기록의 곳 그대로 정도만 다시 고른다(E4)
  const [still, setStill] = useState<Row | null>(null)
  const [pending, donePending] = usePendingDoc(Boolean(app.me) && !props.firstTime)
  const [who, setWho] = useState(false)
  // 공지 줄: 글 안 링크가 정해진 앱 화면이면 그 화면으로(MN1 새 약 · X3 가족 · X14c 다시 동의), 아니면 공지 보기(X17a)
  const openLink = (link: string) => {
    if (link === 'MN1') open({ name: 'add' })
    else if (link === 'X3' || link === 'X7L')
      open({ name: 'familyList' }) // X3 가족 → X7L 연결 관리(명세 v4.24)
    else if (link === 'X14c') open({ name: 'reconsent' })
    else if (link.startsWith('notice:')) open({ name: 'notice', id: link.slice(7) })
    else open({ name: 'notices' })
  }
  const openNotice = (n: NoticeItem) => {
    if (!n.link) return open({ name: 'notice', id: n.id })
    // 다른 화면으로 바로 가는 공지는 공지 보기(X17a)를 거치지 않으므로 여기서 읽음으로
    void markNoticeRead(n.id)
    openLink(n.link)
  }
  // 홈 · 대화 목록의 공지 한 줄: 더보기 › 공지 위에 연다(뒤로 → 공지 목록)
  const fromLine = (n: NoticeItem) => {
    open({ name: 'notices' })
    openNotice(n)
  }
  // IDN-4: 받은 초대(OGA) · 보낸 초대의 마지막 확인(ACK). 적던 것을 덮지 않게 탭 화면에서만, 알림을 눌러 온 대화방에서는 한 번
  useLeaveLock(Boolean(lockOcc) || Boolean(still))
  const [moveAsk, closeMoveAsk] = useMoveAsk()
  const free = !symptom && !who && !lockOcc
  const desk = useInviteDesk(!free ? null : 'tab' in route ? 'tab' : route.name === 'room' ? 'room' : null)
  // D-1225-03: 폰 알림을 누르면 그 대화방으로(뒤로 → 대화 목록 → 홈). 아이 폰(K4)은 이 화면을 쓰지 않는다
  useOpenTarget((target) => {
    const to = parseOpen(target, app.me)
    if (!to) return
    // N5j 새 폰으로 옮길까요 → 첫 화면 위에 O00q가 뜬다
    if (to === 'move') return setStack(HOME)
    if (to === 'help') {
      const help: Route = { name: 'help' }
      setStack([...CHAT, help])
      // '문의에 답이 왔어요': 오류 신고의 새 답이면 오류 접수 방(C13)으로. 그새 다른 화면으로 옮겼으면 그대로 둔다
      if (reportRoomOn() && !elder)
        void getSupport()
          .list()
          .then((l) => {
            if (l.items.some((t) => t.kind === 'bug' && t.new_answer))
              setStack((s) => (s[s.length - 1] === help ? [...CHAT, { name: 'report' }] : s))
          })
          .catch(() => undefined)
      return
    }
    if (to === 'news') return setStack([{ tab: 'X1' }, { name: 'notices' }])
    // D-1226-23: 밤 정리 알림 → 환자 폰은 내 밤 정리(S8), 보호자 폰은 챙기는 사람의 밤 정리(S8g). 뒤로 → 그 방 → 대화 목록
    if (to === 'night') {
      const whose = app.guardianPhone ? app.persons[0]?.id : app.me
      if (!whose) return setStack(CHAT)
      app.setPerson(String(whose))
      return setStack([...CHAT, { name: 'room' }, { name: 'night' }])
    }
    // 모임 알림: 모임을 쓸 수 있을 때만. 닫혀 있으면 대화 목록
    if ('club' in to)
      return setStack(communityOn() ? [...CHAT, { name: 'cm', page: { at: 'push', id: to.club } }] : CHAT)
    // 그새 연결이 끊긴 사람이면 대화 목록만
    if (!app.persons.some((p) => p.id === to.room)) return setStack(CHAT)
    app.setPerson(to.room)
    setStack([...CHAT, { name: 'room' }])
    desk.look()
  })
  const go = (to: ScenarioGo) => (to === 'symptom' ? setSymptom(true) : open({ name: to }))
  // 화면에 '‹'가 없을 때(탭 화면·시간 재기) 폰 뒤로 버튼
  useBack(() => {
    if (stack.length <= 1) return false
    back()
    return true
  }, 0)
  const sickDone = () => {
    setSymptom(false)
    setStill(null)
  }
  const stillHurts = (record: Row) => {
    setStill(record)
    setSymptom(true)
  }
  // 어르신 화면은 시트 대신 화면을 바꿔 두 단계로 적는다(E3)
  const elderSick = symptom && elder && (
    <ElderSick
      key={still?.id}
      still={still}
      onBack={sickDone}
      onHome={() => {
        sickDone()
        setStack(HOME)
      }}
      phones={() => {
        sickDone()
        open({ name: 'phones' })
      }}
      editList={() => {
        sickDone()
        open({ name: 'places', sick: true })
      }}
    />
  )
  const sheet = symptom && !elder && (
    <SymptomRecord
      onBack={() => setSymptom(false)}
      onImportant={(record) => {
        setSymptom(false)
        open({ name: 'timer', record })
      }}
      editList={() => {
        setSymptom(false)
        open({ name: 'places' })
      }}
    />
  )
  // FR-PLT-005: 서버 426 · 최소 판 미만이면 어느 화면에서든 X14a(뒤로 없음)
  if (needUpdate) return <UpdateRequired />
  // X14c 바뀐 약관 다시 동의: 다시 동의가 필요한 판이 게시되면 다음 실행 때 한 번(멈춤 규칙은 파일럿 전, 화면 · API만)
  if (pending && 'tab' in route) return <ConsentFlow doc={pending} onDone={donePending} />
  // O00q 가족이 새 폰을 연결하고 있다: 적던 것을 덮지 않게 탭 화면에서만, 약 알람이 울리면 알람이 먼저
  if (moveAsk && 'tab' in route && !lockOcc) return <MoveQuestion ask={moveAsk} onDone={closeMoveAsk} />
  if (desk.page) return desk.page
  // E0 화면 크기 물음은 탭 화면에서만, 약 알람이 울리면 알람이 먼저
  if (askSize && 'tab' in route && !lockOcc) return <ElderStart onPick={(v) => void setLarge(v === 'large')} />
  return (
    <>
      {elderSick || renderRoute()}
      {desk.sheet}
      {sheet}
      {who && !symptom && (
        <WhoRecord
          onClose={() => setWho(false)}
          symptom={() => {
            setWho(false)
            setSymptom(true)
          }}
        />
      )}
      {lockOcc && !isPainAlarm(lockOcc) && (
        <ReadFirst>
          <AlarmFull occurrenceId={lockOcc} onClose={closeLock} />
        </ReadFirst>
      )}
      {lockOcc && isPainAlarm(lockOcc) && !elder && <LockWait onClose={closeLock} />}
      {lockOcc && isPainAlarm(lockOcc) && elder && (
        <ReadFirst>
          <ElderPainAlarm key={lockOcc} id={lockOcc} onClose={closeLock} onStill={stillHurts} />
        </ReadFirst>
      )}
    </>
  )
  function renderRoute() {
    const register = () => open({ name: 'addPerson' })
    const none = app.left && noPatientPage(route, { tab, back, register })
    if (none) return none
    if ('name' in route) {
      switch (route.name) {
        case 'alarm':
          return (
            <AlarmSettings onBack={back} lifeTime={() => open({ name: 'life' })} ring={() => open({ name: 'ring' })} />
          )
        case 'personAlarm':
          return (
            <PersonAlarm onBack={back} lifeTime={() => open({ name: 'life' })} ring={() => open({ name: 'ring' })} />
          )
        case 'addPerson':
          // D-B6-06 GM4 ＋ 챙길 사람 더하기 → OGN … OG10. 끝나면 그 사람 홈(G5 갈래)으로
          return <Onboarding add={{ onCancel: back }} onDone={(to) => setStack(to ? [...HOME, { name: to }] : HOME)} />
        case 'people':
          return (
            <PeopleList
              onBack={back}
              // 설계 v4.1 R-02: 보호자 1명은 환자 1명(MVP) — '＋ 챙길 사람 더하기' 숨김(확산 단계에서 되살림)
              open={(id) => {
                app.setPerson(id)
                const p = app.persons.find((x) => x.id === id)
                if (p?.phone_kind === 'child') open({ name: 'kidSettings' })
                else open({ name: 'personAlarm' })
              }}
            />
          )
        case 'ring':
          return <RingSettings onBack={back} />
        case 'info':
          return (
            <MyInfo
              key={`${route.who ?? ''}-${route.focus ?? ''}`}
              onBack={back}
              who={route.who}
              focus={route.focus}
              openPart={
                route.fromProfile
                  ? undefined
                  : (who, focus) =>
                      open(focus === 'erase' && who === app.me ? { name: 'reset' } : { name: 'info', who, focus })
              }
              phones={() => open({ name: 'phones' })}
              face={() => open({ name: 'myFace' })}
            />
          )
        case 'profile':
          // X7p 프로필(명세 v4.24): 더보기 맨 위 '프로필' 줄
          return (
            <Profile
              onBack={back}
              info={(who, focus) => open({ name: 'info', who, focus, fromProfile: true })}
              face={() => open({ name: 'myFace' })}
              phones={() => open({ name: 'phones' })}
              connections={() => open({ name: 'familyList' })}
              thisPhone={() => open({ name: 'thisPhone' })}
              account={() => open({ name: 'account' })}
              reset={() => open({ name: 'reset' })}
              onSwitched={() => setStack(HOME)}
            />
          )
        case 'account':
          return <AccountScreen onBack={back} />
        case 'reset':
          return <Reset onBack={back} />
        case 'thisPhone':
          // X7d 폰 바꾸기 · 동기화
          return <ThisPhone onBack={back} move={() => open({ name: 'move' })} />
        case 'myFace':
          return <MyFace onBack={back} />
        case 'move':
          return <MoveOut onBack={back} />
        case 'phones':
          return <EmergencyPhones onBack={back} />
        case 'chatKeep':
          return <ChatKeep onBack={back} />
        case 'notices':
          return <NoticeList onBack={back} open={openNotice} />
        case 'notice':
          return <NoticeView id={route.id} onBack={back} />
        case 'reconsent':
          return <ReconsentRoute onBack={back} />
        case 'appInfo':
          return <AppInfo onBack={back} doc={(kind) => open({ name: 'legal', kind })} />
        case 'legal':
          return <LegalView kind={route.kind} onBack={back} />
        case 'recommend':
          return <Recommend onBack={back} />
        case 'display':
          return <Display onBack={back} />
        case 'settings':
          return (
            <SettingsHub
              onBack={back}
              profile={() => open({ name: 'profile' })}
              alarm={() => open({ name: 'alarm' })}
              personAlarm={() => open({ name: 'personAlarm' })}
              lifeTime={() => open({ name: 'life' })}
              places={() => open({ name: 'places' })}
              display={() => open({ name: 'display' })}
              chat={() => open({ name: 'chatKeep' })}
            />
          )
        case 'familyList':
        case 'patientLink':
          return (
            <FamilyList
              key={route.name}
              patient={route.name === 'patientLink'}
              onBack={back}
              invite={() => open({ name: 'invite' })}
              connect={() => open({ name: 'invitePhone' })}
              join={() => open({ name: 'joinInvite', link: null })}
              move={(person, who) => open({ name: 'familyMove', person, who })}
              info={(who) => open({ name: 'info', who })}
            />
          )
        case 'familyMove':
          return <FamilyMove person={route.person} name={route.who} onBack={back} />
        case 'prn':
          return <PrnTake onBack={back} addPrn={() => open({ name: 'add' })} />
        case 'cm':
          return (
            <CommunityPage
              page={route.page}
              onBack={back}
              open={(page) => open({ name: 'cm', page })}
              swap={(page) => setStack((s) => [...s.slice(0, -1), { name: 'cm', page }])}
              toList={() => setStack(CHAT)}
            />
          )
        case 'bundle':
          return <BundleEdit bundleId={route.id} onBack={back} />
        case 'timeEdit':
          return <TimeEdit scheduleIds={route.ids} onBack={back} history={(id) => open({ name: 'medHistory', id })} />
        case 'medHistory':
          return <MedHistory medId={route.id} onBack={back} />
        case 'room':
          // F3: 아이 폰이 있는 아이의 방은 보호자 폰에서 '함께 보는' 방으로 연다(B5)
          if (kidRoom)
            return (
              <KidRoom
                onBack={back}
                settings={() => open({ name: 'kidSettings' })}
                phrases={() => open({ name: 'phrases', kind: 'cheer' })}
                alerts={() => open({ name: 'personAlarm' })}
                places={() => open({ name: 'places' })}
              />
            )
          return (
            <ChatRoom
              onBack={back}
              addMed={() => open({ name: 'add' })}
              go={go}
              stillHurts={stillHurts}
              openBundle={(id) => open({ name: 'bundle', id })}
              openTime={(ids) => open({ name: 'timeEdit', ids })}
              openSheet={(visit) => open({ name: 'visitSheet', visit })}
              phrases={() => open({ name: 'phrases', kind: 'cheer' })}
              confirms={desk.confirms}
              openConfirm={desk.look}
            />
          )
        case 'add':
          return <MedNew onBack={back} onDone={() => tab('M6')} />
        case 'life':
          return <LifeTimeEdit onBack={back} />
        case 'timer':
          return <ImportantTimer recordId={route.record} onDone={back} openInfo={() => open({ name: 'info' })} />
        case 'places':
          return <PlaceList onBack={back} />
        case 'night':
          return <NightClose onBack={back} onDone={back} />
        case 'records':
          return <DayRecords onBack={back} visit={() => open({ name: 'visitSheet' })} />
        case 'week':
          // H1 [지난 기록] → 전체 · 7일(명세 v4.68)
          return <DayRecords onBack={back} visit={() => open({ name: 'visitSheet' })} initial="week" />
        case 'trend':
          // H2 '7일 복용' → 지난 기록 · 약 · 7일(R4w), '최근 아픈 곳' → 아픈 곳 · 30일(R2m) — 명세 v4.35
          return <DayRecords onBack={back} visit={() => open({ name: 'visitSheet' })} initial="trend" />
        case 'pains':
          return <DayRecords onBack={back} visit={() => open({ name: 'visitSheet' })} initial="pain" />
        case 'calendar':
          // H1 머리 달력 → H5 (R1 안 '달력' 보기로 바로)
          return <DayRecords onBack={back} visit={() => open({ name: 'visitSheet' })} initial="cal" />
        case 'invite':
        case 'invitePhone':
          return (
            <FamilyInvite
              key={route.name}
              patientPhone={route.name === 'invitePhone'}
              onBack={back}
              // 보낸 초대는 가족(보호자) 연결(X7L) · 환자 연결(X7P)의 '보낸 초대'에서 본다
              onSent={() =>
                setStack((s) => {
                  const below = s.slice(0, -1)
                  const top = below[below.length - 1]
                  const list = {
                    name: route.name === 'invitePhone' ? ('patientLink' as const) : ('familyList' as const),
                  }
                  return top && 'name' in top && top.name === list.name ? below : [...below, list]
                })
              }
            />
          )
        case 'joinInvite':
          // D-100: 가입된 폰이 새 초대(링크 · 6자리 코드)를 받기. 원래 챙기던 사람은 그대로, 새 사람 방이 생김
          return (
            <InviteAccept
              link={route.link}
              onBack={back}
              onNone={back}
              onDone={() => setStack(CHAT)}
              onWaiting={(inv) => {
                setStack(CHAT)
                desk.accepted(inv)
              }}
            />
          )
        case 'family':
          if (kidRoom)
            return (
              <KidRoom
                onBack={back}
                settings={() => open({ name: 'kidSettings' })}
                phrases={() => open({ name: 'phrases', kind: 'cheer' })}
                alerts={() => open({ name: 'personAlarm' })}
                places={() => open({ name: 'places' })}
              />
            )
          return <FamilyRoom onBack={back} settings={() => open({ name: 'kidSettings' })} />
        case 'kidSettings':
          return (
            <KidPhoneSettings
              onBack={back}
              phrases={(kind) => open({ name: 'phrases', kind })}
              night={() => open({ name: 'night' })}
            />
          )
        case 'phrases':
          return <PhraseEdit kind={route.kind} person={app.person!} onDone={back} />
        case 'visit':
          return (
            <VisitHome
              onBack={back}
              edit={(visit, memo) => open({ name: 'visitEdit', visit, memo })}
              sheet={(visit) => open({ name: 'visitSheet', visit })}
            />
          )
        case 'visitEdit':
          return <VisitEdit visitId={route.visit} memo={route.memo} onDone={back} />
        case 'visitSheet':
          return <VisitSheet visitId={route.visit} onBack={back} />
        // 오류 접수 방(B4 v4.119 C13)
        case 'report':
          return <ReportRoom onBack={back} />
        // 도움·문의(v0.82 X10~X13a)
        case 'help':
          return (
            <HelpHome
              onBack={back}
              search={(query) => open({ name: 'faq', query })}
              faq={() => open({ name: 'faq' })}
              ask={() => open({ name: 'ask' })}
              bug={() => open({ name: 'bug' })}
            />
          )
        case 'faq':
          return (
            <FaqList
              onBack={back}
              query={route.query}
              open={(id) => open({ name: 'faqItem', id })}
              ask={() => open({ name: 'askNew' })}
            />
          )
        case 'faqItem':
          return (
            <FaqView
              id={route.id}
              onBack={back}
              alarm={() => open({ name: 'alarm' })}
              ask={() => open({ name: 'askNew' })}
              bug={(category) => open({ name: 'bug', category })}
            />
          )
        case 'ask':
          return (
            <AskList
              onBack={back}
              kind={route.kind}
              open={(t) => open({ name: 'askView', id: t.id })}
              newAsk={() => open({ name: 'askNew' })}
              newBug={() => open({ name: 'bug' })}
            />
          )
        case 'askNew':
          return (
            <AskNew onBack={back} sent={(t) => setStack((s) => [...s.slice(0, -1), { name: 'askView', id: t.id }])} />
          )
        case 'askView':
          return <AskView id={route.id} onBack={back} alarm={() => open({ name: 'alarm' })} />
        case 'bug':
          return (
            <BugReport
              onBack={back}
              category={route.category}
              note={route.note}
              sent={(ticket) => setStack((s) => [...s.slice(0, -1), { name: 'bugDone', ticket }])}
            />
          )
        case 'bugDone':
          return (
            <BugDone
              ticket={route.ticket}
              onOk={back}
              list={() =>
                setStack((s) => [
                  ...s.slice(0, -1),
                  reportRoomOn() && !elder ? { name: 'report' } : { name: 'ask', kind: 'bug' },
                ])
              }
            />
          )
      }
    }
    switch (route.tab) {
      case 'C7':
        return (
          <ChatList
            tab={tab}
            open={() => open({ name: 'room' })}
            family={() => open({ name: 'family' })}
            register={register}
            settings={() => open({ name: 'chatKeep' })}
            notice={fromLine}
            report={() => open({ name: 'report' })}
            community={communityOn() ? (page) => open({ name: 'cm', page }) : undefined}
            consent={(who) => open({ name: 'info', who, focus: 'consent' })}
          />
        )
      case 'H1':
        return (
          <Home
            tab={tab}
            addMed={() => open({ name: 'add' })}
            openRoom={() => open({ name: 'room' })}
            go={go}
            sheet={(visit) => open({ name: 'visitSheet', visit })}
            openTimer={(record) => open({ name: 'timer', record })}
            openLink={openLink}
            notice={fromLine}
            places={() => open({ name: 'places' })}
            phrases={() => open({ name: 'phrases', kind: 'cheer' })}
            consent={(who) => open({ name: 'info', who, focus: 'consent' })}
          />
        )
      case 'M6':
        return (
          <MyMeds
            tab={tab}
            addMed={() => open({ name: 'add' })}
            open={(id) => open({ name: 'bundle', id })}
            editTime={(ids) => open({ name: 'timeEdit', ids })}
            prn={() => open({ name: 'prn' })}
          />
        )
      case 'X1':
        return (
          <More
            tab={tab}
            lifeTime={() => open({ name: 'life' })}
            places={() => open({ name: 'places' })}
            records={() => open({ name: 'records' })}
            invite={() => open({ name: 'familyList' })}
            patient={() => open({ name: 'patientLink' })}
            phones={() => open({ name: 'phones' })}
            profile={() => open({ name: 'profile' })}
            visit={() => open({ name: 'visit' })}
            alarm={() => open({ name: 'alarm' })}
            people={() => open({ name: 'people' })}
            personAlarm={() => open({ name: 'personAlarm' })}
            info={() => open({ name: 'info' })}
            display={() => open({ name: 'display' })}
            help={() => open({ name: 'help' })}
            appInfo={() => open({ name: 'appInfo' })}
            recommend={() => open({ name: 'recommend' })}
            chat={() => open({ name: 'chatKeep' })}
            notices={() => open({ name: 'notices' })}
          />
        )
    }
  }
}

const nextLink = async () => (await DanaCore.pendingLink())?.token ?? null

function Gate() {
  return <Root />
}

/** 캡처(?demo) 주소에 붙인 값 */
const query = (name: string) => new URLSearchParams(window.location.search).get(name)

/** 받았지만 아직 마치지 않은 새 폰은 앱을 다시 켜도 O03v부터 */
export function Entry(p: Parameters<typeof Shell>[0]) {
  return useMoving() ? <MoveCheck /> : <Shell {...p} />
}

/** 앱 안: 폰 DB + 서버. 브라우저(개발): 메모리 저장소 */
function Root() {
  const native = Capacitor.isNativePlatform()
  // 쓰는 중에도 새 화면 확인 · 돌아올 때 적용(희성님 12/20 09:56)
  useEffect(() => {
    if (native) void startOtaLive()
  }, [native])
  const [ready, setReady] = useState<{ me: string | null; link: string | null } | null>(null)
  const memMe = useMemo(() => ({ id: null as string | null }), [])
  const store: Store = useMemo(
    () =>
      withChangeLog(
        withWriteFaults(native ? nativeStore : memoryStore(() => memMe.id ?? 'local')),
        String(WEB_VERSION),
      ),
    [native, memMe],
  )
  const api = useMemo(() => defaultApi(API_BASE, WEB_VERSION), [])
  const people = useMemo(
    () => (native ? serverPeople(api, store) : memoryPeople(store, memMe)),
    [native, api, store, memMe],
  )
  // 화면 캡처 · 시험(브라우저 주소 ?demo): 초대 코드 · 옮기기 번호를 고정값으로 그린다(서버 없음)
  const demo = !native && /[?&]demo\b/.test(window.location.search)
  const invites = useMemo(
    () => (native ? serverInvites(api) : demo ? demoInvites(query('invite')) : offlineInvites),
    [native, api, demo],
  )
  const transfers = useMemo(
    () => (native ? serverTransfers(api) : demo ? demoTransfers(query('move')) : offlineTransfers),
    [native, api, demo],
  )
  // IDN-3 Google 가입 · 불러오기: 앱 안이면 서버, 캡처(?demo)는 고정 답(&account=record|taken|off)
  const account = useMemo(
    () => (native ? serverAccount(api) : demo ? demoAccount(query('account')) : offlineAccount),
    [native, api, demo],
  )
  // 캡처(?demo)만: 대화방 시나리오 카드 · 소식 줄을 그리려고 캡처 스크립트가 메모리 저장소에 줄을 넣는다(앱 안 · 서버 없음)
  if (demo) {
    const w = window as unknown as {
      __danaDemo?: {
        store: Store
        update: typeof demoUpdateNotice
        moving: typeof setMoving
        support: typeof getSupport
      }
    }
    w.__danaDemo = { ...w.__danaDemo, store, update: demoUpdateNotice, moving: setMoving, support: getSupport }
  }
  // 도움·문의: 앱 안이면 서버(문의 · 신고는 내 것만), 브라우저(개발)면 메모리
  useMemo(() => setSupport(native ? serverSupport(api) : memorySupport()), [native, api])
  // 아픈 곳 사진 · 동영상(이 폰에만): 앱 안이면 새 APK 플러그인, 캡처(?demo)는 고정 그림
  useMemo(() => setSymptomMedia(demo ? demoPhone(Number(query('album'))) : undefined), [demo])
  // FR-PLT-006 처리방침 · 약관: 앱 안이면 서버 문서(폰에 둠), 브라우저(개발)면 안내 한 장
  useMemo(() => setDocsApi(native ? api : null), [native, api])
  // 공지 · 홈 배너(B6): 앱 안이면 서버, 브라우저(개발)면 빈 목록(?demo만 견본)
  useMemo(() => setNoticesApi(native ? api : null), [native, api])
  // 병 이름 목록(명세 v4.109): 앱 안이면 서버, 캡처(?demo)는 고정 목록
  useMemo(() => setConditionApi(native ? api : null, demo ? conditionDemo() : undefined), [native, api, demo])
  // 같은 병 모임: 앱 안이면 서버, 캡처(?demo)는 메모리 서버
  useMemo(() => setCommunityApi(native ? api : demo ? communityDemo(query('cm')) : null), [native, api, demo])
  // 환자 방 가족 메모: 앱 안이면 서버, 캡처(?demo)는 메모리 서버(빈 채로 시작, 글은 캡처 스크립트가 seed로 넣는다)
  useMemo(() => {
    if (!demo) return setFamilyMemoApi(native ? api : null)
    const w = window as unknown as { __danaDemo?: { app?: { me: string | null }; memos?: MemoDemo } }
    const memos = familyMemoDemo(() => String(w.__danaDemo?.app?.me))
    w.__danaDemo = { ...w.__danaDemo, memos }
    setFamilyMemoApi(memos)
  }, [native, api, demo])
  // 프로필 사진(B4 v4.69): 앱 안이면 서버(본인 올리기 · 가족 사진 받기), 브라우저(개발)면 이 폰에만
  useMemo(() => setPhotosApi(native ? api : null), [native, api])
  // D-107: 화면 쪽 판 확인(426이면 api가 X14a 표시)
  useMemo(
    () =>
      setVersionCall(
        native
          ? async () => {
              const r = await api<{
                update_native?: boolean
                new_native?: unknown
                drug_dict?: string
                switches?: Record<string, boolean>
                settings?: unknown
              }>({
                method: 'GET',
                path: '/v1/app/version',
              })
              if (r.data?.update_native) markUpdateRequired()
              noteDictVersion(r.data?.drug_dict)
              noteSwitches(r.data?.switches)
              if (r.status === 200) noteSettings(r.data?.settings)
              if (r.status === 200) noteNewNative(r.data?.new_native)
              return r.status
            }
          : null,
      ),
    [native, api],
  )
  const [onboarded, setOnboarded] = useState(false)
  const [after, setAfter] = useState<AfterIntro | undefined>()
  const [laterLink, setLaterLink] = useState<string | undefined>() // 쓰던 기록을 불러온 뒤 이어서 열 초대
  // 뒤 받기가 끝난 횟수 — 화면을 한 번 다시 읽게 AppProvider에 넘긴다(F-01)
  const [synced, setSynced] = useState(0)
  const introDone = useRef(false)
  const [revoked, setRevoked] = useState(isRevoked)
  // 옮긴 이전 폰: 까닭 화면으로 먼저 가려 두고 뒤에서 비우는 중. 그 사이 [확인]을 눌렀으면 다 비운 뒤 첫 화면으로
  const clearing = useRef<Promise<void> | null>(null)
  const confirmed = useRef(false)
  const [fresh, setFresh] = useState(resetFresh) // 앱/프로필 초기화를 끝낸 폰 → O00e
  useEffect(() => {
    if (native && !isReload()) DanaCore.webReady().catch(() => undefined)
    // 화면이 꺼진 사이에 폰이 스스로 비워졌으면 까닭을 폰에서 받는다(새 앱, D-1226-58)
    if (native) void askReleased()
    // F-01 첫 화면 먼저: 폰 DB에 이 폰의 사람이 있으면 바로 대화 목록, 없으면 첫 실행. 서버 받기는 뒤에서
    void startUp({
      store,
      native,
      // 초대 링크로 처음 열었으면 코드 없이 바로 잇기(OG2)
      // 캡처(?demo&link=…)는 주소의 링크를 받은 초대로 본다(OGL)
      pendingLink: async () => (demo ? query('link') : nextLink()),
      show: setReady,
      // 받기 전에 서버를 깨워 둔다(잠든 서버를 받기가 기다리면 폰 DB 읽기가 그 뒤에 줄 섬)
      // D-1226-45: 깨어난 김에 서버 설정 · 스위치를 받는다 — 새로 깐 폰이 가입 중에도 새 값(가족 연결 가입 등)을 보게
      wake: async () => {
        await wakeServer(API_BASE)
        void versionNeedsUpdate()
        // D-1226-58: 풀린 폰이면 폰이 사본을 비우기 전에 까닭 · 때 · 새 폰을 받아 적는다(새 토큰을 받은 뒤에는 알 수 없다)
        if (rememberedMe()) await api({ method: 'GET', path: '/v1/me' }).catch(() => undefined)
      },
      synced: (me) => {
        markSynced() // X7d 마지막 맞춘 시각
        if (!me) {
          // 스스로 초기화한 폰을 이제야 다 비웠다: 폰이 적은 까닭을 다음에 켤 때 또 보이지 않게
          if (native && resetHolding()) void releasedSeen()
          resetWiped()
        }
        setSynced((n) => n + 1)
        // 다시 깐 폰: 받기로 이 폰의 사람이 생겼고 인트로를 아직 끝내지 않았으면 대화 목록으로
        // 초대를 수락하고 기다리던 폰이면 인트로에 머문다(이름 · 알림을 받아야 함, IDN-4)
        if (me && !introDone.current && !waiting()?.intro) setReady((r) => (r && !r.me ? { me, link: null } : r))
      },
      lost: () => native && lostMe() !== null,
      reset: resetHolding,
      moving: () => (native && movePending() ? rememberedMe() : null),
      // F-03: 해제돼 폰 사본이 비었으면 첫 화면을 O00r로
      revoked: () => {
        if (confirmed.current) return // 까닭을 이미 보고 [확인]을 눌렀다
        // 초기화를 보냈는데 답을 못 받았던 폰: 서버에서는 지워졌다 → 이 폰을 마저 비우고 O00e
        const tried = resetTried()
        if (tried) return void finishReset(store, tried.album)
        markMovePending(false)
        markRevoked()
        sweepReleased()
        setRevoked(true)
        setReady({ me: null, link: null })
      },
    })
    // 쓰는 중에 DEV0003을 받으면: 받기로 사본을 비우고(네이티브) 처음부터 다시 연다 → O00r
    const off = onRevoked(() => {
      const tried = resetTried()
      if (tried) return void finishReset(store, tried.album)
      // 새 폰으로 옮긴 폰은 비우기를 기다리지 않고 옛 화면부터 가린다(명세 '앱을 열 때': 풀린 폰이면 바로 가리고 까닭 화면)
      if (movedAway(releasedWhy())) {
        setRevoked(true)
        setReady({ me: null, link: null })
      }
      clearing.current = store
        .sync()
        .catch(() => false)
        .then(async () => {
          if (confirmed.current) {
            clearRevoked()
            await releasedSeen()
          }
          sweepReleased()
          window.location.reload()
        })
    })
    const gone = () => void askMoved()
    window.addEventListener('danaReleased', gone)
    return () => {
      off()
      window.removeEventListener('danaReleased', gone)
    }
  }, [native, store, demo, api])
  if (!ready) return null
  // 초대를 수락한 새 폰: 확인되는 새 서버가 사람을 이어 줬어도 인트로(기다림 → OGM · OG8)를 마친 뒤에 연다
  const joining = !onboarded && Boolean(waiting()?.intro)
  return (
    <AppProvider
      key={ready.me ?? 'new'}
      store={store}
      people={people}
      invites={invites}
      transfers={transfers}
      account={account}
      me={ready.me}
      synced={synced}
    >
      {native && <AppLock />}
      {(ready.me && !joining) || onboarded ? (
        <Entry firstTime={onboarded} after={after} link={laterLink} />
      ) : (
        <Onboarding
          link={ready.link}
          pendingLink={native ? nextLink : undefined}
          revoked={revoked && releasedWhy()}
          fresh={fresh}
          lost={native ? lostMe() : null}
          onCleared={async () => {
            if (!clearing.current) return
            confirmed.current = true
            await clearing.current
          }}
          onRestart={() => {
            if (revoked) forgetMe()
            clearRevoked()
            if (native && revoked) void releasedSeen()
            setRevoked(false)
            resetStarted()
            setFresh(false)
          }}
          onDone={(to, link) => {
            introDone.current = true
            if (waiting()?.intro) waitFor(null)
            setAfter(to)
            if (link) setLaterLink(link)
            setOnboarded(true)
          }}
        />
      )}
    </AppProvider>
  )
}

export function App() {
  return <Gate />
}

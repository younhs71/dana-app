import { Capacitor } from '@capacitor/core'
import { useEffect, useMemo, useState } from 'react'
import { defaultApi } from './api/client'
import { AppProvider, useApp } from './app/context'
import { DanaCore } from './bridge/core'
import { offlineInvites, serverInvites } from './data/invites'
import { memoryPeople, serverPeople } from './data/people'
import { memoryStore, nativeStore, type Store } from './data/store'
import { AddMed } from './screens/AddMed'
import { DayRecords, ImportantTimer, NightClose, PlaceList, SymptomRecord } from './screens/Body'
import { FamilyInvite } from './screens/Family'
import { FamilyRoom, KidShell } from './screens/Kid'
import { KidPhoneSettings, PhraseEdit, type PhraseKind } from './screens/KidSettings'
import { LifeTime } from './screens/LifeTime'
import { ChatList, ChatRoom, Home, More, MyMeds, type ScenarioGo } from './screens/Main'
import { Onboarding } from './screens/Onboarding'
import { VisitEdit, VisitHome, VisitSheet } from './screens/Visit'
import type { Tab } from './ui/kit'
import './ui/theme.css'

const WEB_VERSION = Number(import.meta.env.VITE_WEB_VERSION || 0)
// 빈 값이면 기본 주소(CI 변수 DANA_SERVER_URL이 아직 없을 때)
const API_BASE = import.meta.env.VITE_API_BASE || 'https://dana-api.yoonmaru.com'

type Route =
  | { tab: Tab }
  | { name: 'room' | 'add' | 'life' | 'symptom' | 'places' | 'night' | 'records' | 'invite' | 'family' }
  | { name: 'timer'; record: string }
  | { name: 'visit' }
  | { name: 'kidSettings' }
  | { name: 'phrases'; kind: PhraseKind }
  | { name: 'visitEdit'; visit: string | null; memo?: boolean }
  | { name: 'visitSheet'; visit: string | null }

/** 화면 이동: 하단 탭 + 그 위에 쌓이는 화면 하나. 뒤로 = 탭으로 */
export function Shell(props: { firstTime: boolean }) {
  const app = useApp()
  const mine = app.persons.find((p) => p.id === app.me)
  // 아이 폰: 이 폰의 사람이 아이(아이 폰)면 아이 화면만(탭·설정 없음)
  if (mine && mine.relation === 'child' && mine.phone_kind === 'child')
    return (
      <div className="kid">
        <KidShell />
      </div>
    )
  return <AdultShell firstTime={props.firstTime} />
}

function AdultShell(props: { firstTime: boolean }) {
  const app = useApp()
  const [route, setRoute] = useState<Route>({ tab: 'C7' })
  const [first, setFirst] = useState(props.firstTime)
  const tab = (t: Tab) => setRoute({ tab: t })
  const back = () => setRoute({ tab: 'C7' })
  const go = (to: ScenarioGo) => setRoute(to === 'alarm' ? { tab: 'X1' } : { name: to })
  if ('name' in route) {
    switch (route.name) {
      case 'room':
        return <ChatRoom onBack={back} addMed={() => setRoute({ name: 'add' })} go={go} />
      case 'add':
        return <AddMed onClose={() => setRoute({ tab: 'H1' })} onDone={() => setRoute({ tab: 'M6' })} />
      case 'life':
        return <LifeTime onBack={() => setRoute({ tab: 'X1' })} />
      case 'symptom':
        return (
          <SymptomRecord
            onBack={() => setRoute({ name: 'room' })}
            onImportant={(record) => setRoute({ name: 'timer', record })}
            editList={() => setRoute({ name: 'places' })}
          />
        )
      case 'timer':
        return <ImportantTimer recordId={route.record} onDone={() => setRoute({ name: 'room' })} />
      case 'places':
        return <PlaceList onBack={() => setRoute({ tab: 'X1' })} />
      case 'night':
        return <NightClose onBack={() => setRoute({ name: 'room' })} onDone={() => setRoute({ name: 'room' })} />
      case 'records':
        return <DayRecords onBack={() => setRoute({ tab: 'H1' })} />
      case 'invite':
        return <FamilyInvite onBack={() => setRoute({ tab: 'X1' })} />
      case 'family':
        return <FamilyRoom onBack={back} settings={() => setRoute({ name: 'kidSettings' })} />
      case 'kidSettings':
        return (
          <KidPhoneSettings
            onBack={() => setRoute({ name: 'family' })}
            phrases={(kind) => setRoute({ name: 'phrases', kind })}
          />
        )
      case 'phrases':
        return <PhraseEdit kind={route.kind} person={app.person!} onDone={() => setRoute({ name: 'kidSettings' })} />
      case 'visit':
        return (
          <VisitHome
            onBack={() => setRoute({ tab: 'X1' })}
            edit={(visit, memo) => setRoute({ name: 'visitEdit', visit, memo })}
            sheet={(visit) => setRoute({ name: 'visitSheet', visit })}
          />
        )
      case 'visitEdit':
        return <VisitEdit visitId={route.visit} memo={route.memo} onDone={() => setRoute({ name: 'visit' })} />
      case 'visitSheet':
        return <VisitSheet visitId={route.visit} onBack={() => setRoute({ name: 'visit' })} />
    }
  }
  switch (route.tab) {
    case 'C7':
      return (
        <ChatList
          tab={tab}
          open={() => setRoute({ name: 'room' })}
          family={() => setRoute({ name: 'family' })}
          firstTime={first}
          onSeen={() => setFirst(false)}
        />
      )
    case 'H1':
      return (
        <Home tab={tab} addMed={() => setRoute({ name: 'add' })} openRoom={() => setRoute({ name: 'room' })} go={go} />
      )
    case 'M6':
      return <MyMeds tab={tab} addMed={() => setRoute({ name: 'add' })} />
    case 'X1':
      return (
        <More
          tab={tab}
          lifeTime={() => setRoute({ name: 'life' })}
          places={() => setRoute({ name: 'places' })}
          records={() => setRoute({ name: 'records' })}
          invite={() => setRoute({ name: 'invite' })}
          visit={() => setRoute({ name: 'visit' })}
        />
      )
  }
}

function Gate() {
  return <Root />
}

/** 앱 안: 폰 DB + 서버. 브라우저(개발): 메모리 저장소 */
function Root() {
  const native = Capacitor.isNativePlatform()
  const [ready, setReady] = useState<{ me: string | null; link: string | null } | null>(null)
  const memMe = useMemo(() => ({ id: null as string | null }), [])
  const store: Store = useMemo(() => (native ? nativeStore : memoryStore('local')), [native])
  const api = useMemo(() => defaultApi(API_BASE, WEB_VERSION), [])
  const people = useMemo(
    () => (native ? serverPeople(api, store) : memoryPeople(store, memMe)),
    [native, api, store, memMe],
  )
  const invites = useMemo(() => (native ? serverInvites(api) : offlineInvites), [native, api])
  useEffect(() => {
    if (native) DanaCore.webReady().catch(() => undefined)
    // 폰 DB에 이 폰의 사람이 있으면 바로 대화 목록(첫 화면), 없으면 첫 실행
    const load = async () => {
      if (native) await store.sync().catch(() => false)
      const all = await store.select('person').catch(() => [])
      const mine = all.find((p) => p.relation === 'self') ?? (all.length === 1 ? all[0] : undefined)
      // 초대 링크로 처음 열었으면 코드 없이 바로 잇기(OG2)
      const link = native && !mine ? ((await DanaCore.pendingLink().catch(() => null))?.token ?? null) : null
      setReady({ me: mine?.id ?? null, link })
    }
    void load()
  }, [native, store])
  const [onboarded, setOnboarded] = useState(false)
  if (!ready) return null
  return (
    <AppProvider store={store} people={people} invites={invites} me={ready.me}>
      {ready.me || onboarded ? (
        <Shell firstTime={onboarded} />
      ) : (
        <Onboarding link={ready.link} onDone={() => setOnboarded(true)} />
      )}
    </AppProvider>
  )
}

export function App() {
  return <Gate />
}

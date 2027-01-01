import { useCanInvite } from '../app/useCanInvite'
import { useSupportState } from './Help'
import { nameOf, useApp, useRows } from '../app/context'
import { Badge, Screen, Tabs, useTestId, type Tab } from '../ui/kit'
import { PersonChips } from './PersonChips'
import { keepLabel } from './ChatKeep'
import { useNotices } from './News'
import { ProfileFace, ProfileMoreButton, useProfileFacts, type ProfileFacts } from './Profile'
import { CIcon, IconTile, type ColorIconName } from '../ui/colorIcons'
import { phoneWords } from '../ui/phoneWords'

function MoreIcon(props: { d: ColorIconName }) {
  return <Badge color={props.d} />
}
/** X1 더보기(희성님 1/1 확정): 프로필 카드 · 자주 쓰는 것 두 칸 여섯 개 · 설정과 도움 줄 목록 */
export function More(props: {
  tab: (t: Tab) => void
  /** X7p 프로필(명세 v4.24) */
  profile?: () => void
  lifeTime: () => void
  places: () => void
  records: () => void
  /** 가족(보호자) 연결(X7L) */
  invite: () => void
  /** 환자 연결(X7P) — 보호자 폰에만 */
  patient?: () => void
  /** 급할 때 걸 번호(X7a) */
  phones?: () => void
  /** 가족 초대(바로 초대 화면) */
  addFamily?: () => void
  visit: () => void
  alarm: () => void
  info: () => void
  display: () => void
  help?: () => void
  appInfo?: () => void
  recommend?: () => void
  chat?: () => void
  /** X17 공지 */
  notices?: () => void
  /** GM7(여러 명): 챙기는 사람 GM4 · 사람별 알림 GM8 */
  people?: () => void
  personAlarm?: () => void
}) {
  const app = useApp()
  const support = useSupportState()
  const news = useNotices()
  const facts = useProfileFacts()
  const guardians = useRows('care_link', app.person ? { person_id: app.person } : null).filter(
    (l) => l.guardian_id !== app.person && !l.deleted_at,
  )
  if (app.persons.length >= 2 && props.people && props.personAlarm)
    return (
      <MoreMulti
        {...props}
        people={props.people}
        personAlarm={props.personAlarm}
        support={support}
        unread={news.unread}
      />
    )
  const list: RowItem[] = [
    { icon: D.text, title: '화면과 잠금', go: props.display },
    // X16 대화 보관 기간(B4)
    ...(props.chat
      ? [{ icon: D.chat, title: '대화 보관 기간', value: keepLabel(), testid: 'X1-chat', go: props.chat }]
      : []),
    // X17 공지(B6): 안 읽은 수 알약
    ...(props.notices
      ? [
          {
            icon: D.horn,
            title: '공지',
            tag: news.unread > 0 ? `새 글 ${news.unread}` : undefined,
            tagId: 'X1-notices-new',
            testid: 'X1-notices',
            go: props.notices,
          },
        ]
      : []),
    // 도움·문의(v0.82 X10): 원격 스위치 support가 켜졌을 때만
    ...(support.on && props.help
      ? [
          {
            icon: D.ask,
            title: '도움·문의',
            tag: support.newAnswers > 0 ? `답 ${support.newAnswers}` : undefined,
            tagId: 'X1-help-new',
            testid: 'X1-help',
            go: props.help,
          },
        ]
      : []),
    // FR-PLT-009 앱 추천하기(X15) · FR-PLT-005 앱 정보(X14)
    ...(props.recommend ? [{ icon: D.share, title: '앱 추천하기', testid: 'X1-recommend', go: props.recommend }] : []),
    ...(props.appInfo ? [{ icon: D.pin, title: '앱 정보', testid: 'X1-appinfo', go: props.appInfo }] : []),
  ]
  const family = guardians.length ? `관리 · ${guardians.length}명` : '초대하기'
  const patient = facts?.count ? `관리 · ${facts.count}명` : '아직 없어요'
  return (
    <Screen id="X1" title="더보기" tabs>
      <PersonChips />
      {props.profile && facts && (
        <ProfileCard facts={facts} open={props.profile} phones={props.phones} addFamily={props.addFamily} />
      )}
      <p className="section">자주 쓰는 것</p>
      <div className="more-grid">
        <MoreTile icon="chart" title="지난 기록" sub="하루 · 기간별" go={props.records} />
        <MoreTile icon="clipboard" title="진료 관리" sub="일정 · 진료 카드" go={props.visit} />
        <MoreTile icon="clock" title="약 먹는 시간" sub="아침 · 점심 · 저녁" go={props.lifeTime} />
        <MoreTile icon="bell" title="알림" sub="소리 · 조용히" go={props.alarm} />
        <MoreTile icon="family" title="가족 연결" sub={family} testid="X1-family" go={props.invite} />
        {app.guardianPhone && props.patient && (
          <MoreTile icon="family" title="환자 연결" sub={patient} testid="X1-patient" go={props.patient} />
        )}
        <MoreTile icon="pin" title="아픈 곳 목록" sub="설정 · 중요 증상" go={props.places} />
      </div>
      <p className="section">설정과 도움</p>
      <div className="more-list">
        {list.map(({ title, ...row }) => (
          <Line key={title} title={title} {...row} plain />
        ))}
      </div>
      <Tabs on="X1" go={props.tab} />
    </Screen>
  )
}

type RowItem = Omit<Parameters<typeof Line>[0], 'plain'>

/** 맨 위 프로필 카드: 얼굴 · 이름 · 역할 → X7p, 아래 두 버튼 급할 때 걸 번호(X7a) · 가족 초대 */
function ProfileCard(props: { facts: ProfileFacts; open: () => void; phones?: () => void; addFamily?: () => void }) {
  const f = props.facts
  const canInvite = useCanInvite()
  return (
    <section className="more-me" aria-label="나">
      <button className="more-me-top" data-testid="X1-profile" onClick={props.open}>
        <ProfileFace id={f.id} face={f.face} name={f.name} size="lg" />
        <span className="grow">
          <strong>
            {f.name}
            <span className="pill">{f.role}</span>
          </strong>
          <small>{f.count ? f.connection : '아직 연결된 가족(보호자)가 없어요'}</small>
        </span>
        <span className="chev" aria-hidden>
          ›
        </span>
      </button>
      {props.phones && props.addFamily && (
        <div className="more-me-acts">
          <button data-testid="X1-phones" onClick={props.phones}>
            <CIcon name="call" />
            급할 때 걸 번호
          </button>
          {canInvite && (
            <button data-testid="X1-invite" onClick={props.addFamily}>
              <CIcon name="personAdd" />
              가족 초대
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function MoreTile(props: { icon: ColorIconName; title: string; sub: string; testid?: string; go: () => void }) {
  return (
    <button className="more-tile" data-testid={props.testid} onClick={props.go}>
      <IconTile name={props.icon} size="sm" />
      <span className="grow">
        <strong>{props.title}</strong>
        <small>{props.sub}</small>
      </span>
    </button>
  )
}

/**
 * X18 설정(B4 v4.103 · 명세 v4.98, 희성님 12/27): 홈 톱니바퀴. 줄마다 더보기의 같은 줄과 똑같이 움직인다.
 * 챙기는 폰(2명 이상)에서 다른 사람 것을 보는 중이면 더보기(GM7)처럼 그 사람 알림. 화면과 잠금은 늘 내 폰 설정(명세 v4.140)
 */
export function SettingsHub(props: {
  onBack: () => void
  profile: () => void
  alarm: () => void
  personAlarm: () => void
  lifeTime: () => void
  places: () => void
  display: () => void
  chat: () => void
}) {
  const app = useApp()
  const facts = useProfileFacts()
  const other = app.persons.length >= 2 && app.person !== app.me
  return (
    <Screen id="X18" title="설정" onBack={props.onBack}>
      {facts && (
        <>
          <p className="section">나</p>
          <div className="group x1">
            <ProfileRow facts={facts} onClick={props.profile} />
          </div>
        </>
      )}
      <p className="section">알림과 기록 설정</p>
      <div className="group x1">
        <Line icon={D.bell} title="알림" testid="X18-alarm" go={other ? props.personAlarm : props.alarm} />
        <Line icon={D.clock} title="약 먹는 시간" testid="X18-life" go={props.lifeTime} />
        <Line icon={D.places} title="아픈 곳 목록 설정" testid="X18-places" go={props.places} />
      </div>
      <p className="section">앱 설정</p>
      <div className="group x1">
        <Line icon={D.text} title="화면과 잠금" testid="X18-display" go={props.display} />
        <Line icon={D.chat} title="대화 보관 기간" value={keepLabel()} testid="X18-chat" go={props.chat} />
      </div>
    </Screen>
  )
}

function ProfileRow(props: { facts: ProfileFacts; onClick: () => void }) {
  const id = useTestId('profile')
  const f = props.facts
  return (
    <button className="list-row" data-testid={id} onClick={props.onClick}>
      <ProfileFace id={f.id} face={f.face} name={f.name} size="md" />
      <span className="grow">
        <strong>프로필</strong>
        <small>{f.summary}</small>
      </span>
      <span className="chev" aria-hidden>
        ›
      </span>
    </button>
  )
}

/** X1 한 줄: 아이콘 · 이름(안 읽은 알약) · 오른쪽 지금 값 · › */
function Line(props: {
  icon: ColorIconName
  title: string
  value?: string
  tag?: string
  tagId?: string
  testid?: string
  /** 바탕 칸 없이 아이콘만(X1 줄 목록) */
  plain?: boolean
  go: () => void
}) {
  return (
    <button className="list-row" data-testid={props.testid} onClick={props.go}>
      {props.plain ? <CIcon name={props.icon} /> : <MoreIcon d={props.icon} />}
      <span className="grow">
        <strong>
          {props.title}
          {props.tag && (
            <span className="pill on" data-testid={props.tagId}>
              {' '}
              {props.tag}
            </span>
          )}
        </strong>
      </span>
      {props.value && <span className="sub">{props.value}</span>}
      <span className="chev" aria-hidden>
        ›
      </span>
    </button>
  )
}

type Row3 = { icon: ColorIconName; title: string; sub: string; go: () => void; testid?: string; tag?: string }

function Rows(props: { rows: Row3[] }) {
  return (
    <div className="group">
      {props.rows.map((r) => (
        <button key={r.title} className="list-row" data-testid={r.testid} onClick={r.go}>
          <MoreIcon d={r.icon} />
          <span className="grow">
            <strong>
              {r.title}
              {r.tag && <span className="pill on"> {r.tag}</span>}
            </strong>
            <small>{r.sub}</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
      ))}
    </div>
  )
}

/** X1 · X18 · GM7 줄 아이콘(B4 v4.122): 색 아이콘 키 */
const D = {
  calendar: 'chart',
  clock: 'clock',
  text: 'monitor',
  chat: 'chat',
  horn: 'mega',
  ask: 'help',
  share: 'share',
  paper: 'clipboard',
  bell: 'bell',
  people: 'family',
  info: 'person',
  pin: 'info',
  places: 'pin',
} as const satisfies Record<string, ColorIconName>

/**
 * GM7 더보기 · 사람별과 공통(와이어프레임 B4 v4.5, 여러 명을 챙길 때):
 * 위 = 사람 탭에 따라 바뀌는 것(진료 · 알림 · 화면 · 함께 보는 가족 · 정보), 아래 = 모두 같이(챙기는 사람 · 내 폰 알림 방식 · 내 정보 · 동의).
 * 아래에 '앱' 묶음(공지 · 도움 · 앱 정보 등 폰 전체 것)을 더해 길을 잃지 않게 한다.
 */
function MoreMulti(
  props: Parameters<typeof More>[0] & {
    people: () => void
    personAlarm: () => void
    support: { on: boolean; newAnswers: number }
    unread: number
  },
) {
  const app = useApp()
  const mine = app.person === app.me
  const name = app.person
    ? mine
      ? '나'
      : String(app.persons.find((p) => p.id === app.person)?.display_name ?? '')
    : ''
  // D-670-01: 함께 보는 가족은 견본이 아니라 이 사람에게 이어진 보호자 이름(나는 '나')
  const links = useRows('care_link', {})
  const family = links
    .filter((l) => l.person_id === app.person && !l.deleted_at && l.guardian_id !== app.person)
    .map((l) =>
      l.guardian_id === app.me ? '나' : String(l.guardian_name ?? '') || nameOf(app.persons, String(l.guardian_id)),
    )
    .filter(Boolean)
  const familySub = family.length ? [...new Set(family)].join(' · ') : '아직 없어요 · 초대하기'
  const forPerson: Row3[] = [
    { icon: D.paper, title: '진료 · 보여 줄 한 장', sub: `${name} 진료 일정 · 한 장`, go: props.visit },
    {
      icon: D.bell,
      title: '알림',
      sub: '약 시각 · 밤 정리 · 시나리오 켜고 끄기',
      go: props.personAlarm,
      testid: 'GM7-alarm',
    },
    // 명세 v4.140: 늘 내 폰 설정으로 간다(그 사람 폰 글자 크기는 그 화면 맨 아래 줄)
    {
      icon: D.text,
      title: '화면과 잠금',
      sub: '글자 크기 · 색 · 잠금',
      go: props.display,
      testid: 'GM7-display',
    },
    // 명세 v4.24 GM7: '함께 보는 가족' → '연결 관리'(X7L)
    ...(props.patient
      ? [{ icon: D.people, title: '환자 연결', sub: name, go: props.patient, testid: 'GM7-patient' }]
      : []),
    { icon: D.people, title: '가족(보호자) 연결', sub: familySub, go: props.invite, testid: 'GM7-connections' },
    { icon: D.info, title: `${name} 정보`, sub: '병 이름 · 태어난 해', go: props.info },
  ]
  const common: Row3[] = [
    {
      icon: D.people,
      title: '챙기는 사람',
      sub: `${app.persons.length}명 · 더하기 · 순서`,
      go: props.people,
      testid: 'GM7-people',
    },
    {
      icon: D.bell,
      title: '내 폰 알림 방식',
      sub: phoneWords().alarmRow,
      go: props.alarm,
      testid: 'GM7-phone-alarm',
    },
    {
      icon: D.info,
      title: '내 정보 · 동의',
      sub: '부르는 이름 · 동의 다시 보기',
      go: () => {
        if (app.me) app.setPerson(app.me)
        props.info()
      },
    },
  ]
  const apps: Row3[] = [
    { icon: D.places, title: '아픈 곳 목록 설정', sub: '중요 증상 · 보이기', go: props.places },
    { icon: D.clock, title: '약 먹는 시간', sub: '아침 식전 · 아침 · 점심 · 저녁 · 자기 전', go: props.lifeTime },
    ...(props.chat
      ? [
          {
            icon: D.chat,
            title: '대화',
            sub: `대화 보관 기간 · ${keepLabel()}`,
            go: props.chat,
            testid: 'X1-chat',
          },
        ]
      : []),
    ...(props.recommend
      ? [
          {
            icon: D.share,
            title: '앱 추천하기',
            sub: '다나를 아는 분께 소개 글 보내기',
            go: props.recommend,
            testid: 'X1-recommend',
          },
        ]
      : []),
    ...(props.notices
      ? [
          {
            icon: D.horn,
            title: '공지',
            sub: '점검 · 새 판 · 약관 바뀜',
            go: props.notices,
            testid: 'X1-notices',
            tag: props.unread > 0 ? `새 글 ${props.unread}` : undefined,
          },
        ]
      : []),
    ...(props.support.on && props.help
      ? [
          {
            icon: D.ask,
            title: '도움·문의',
            sub: '자주 묻는 질문 · 묻고 답하기 · 오류 신고',
            go: props.help,
            testid: 'X1-help',
            tag: props.support.newAnswers > 0 ? `답 ${props.support.newAnswers}` : undefined,
          },
        ]
      : []),
    ...(props.appInfo
      ? [
          {
            icon: D.pin,
            title: '앱 정보',
            sub: '판 · 업데이트 확인 · 처리방침 · 약관',
            go: props.appInfo,
            testid: 'X1-appinfo',
          },
        ]
      : []),
  ]
  return (
    <Screen id="GM7" title="더보기" tabs right={props.profile && <ProfileMoreButton onClick={props.profile} />}>
      <PersonChips all />
      {!app.everyone && (
        <>
          <p className="section">{name} 것 · 사람 탭에 따라 바뀜</p>
          <Rows rows={forPerson} />
        </>
      )}
      <p className="section">모두 같이 · 내 폰 설정</p>
      <Rows rows={common} />
      <p className="section">앱</p>
      <Rows rows={apps} />
      <Tabs on="X1" go={props.tab} />
    </Screen>
  )
}

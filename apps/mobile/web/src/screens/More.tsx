import { useSupportState } from './Help'
import { nameOf, useApp, useRows } from '../app/context'
import { Badge, Screen, Tabs, useTestId, type Tab } from '../ui/kit'
import { PersonChips } from './PersonChips'
import { keepLabel } from './ChatKeep'
import { useNotices } from './News'
import { ProfileFace, ProfileMoreButton, useProfileFacts, type ProfileFacts } from './Profile'

function MoreIcon(props: { d: string }) {
  return <Badge d={props.d} />
}
/** X1 더보기(B4 v4.75: 연결 · 기록과 진료 · 알림과 기록 설정 · 앱 설정 · 도움과 정보). '내 정보'는 맨 위 프로필 줄 → X7p */
export function More(props: {
  tab: (t: Tab) => void
  /** X7p 프로필(명세 v4.24) */
  profile?: () => void
  lifeTime: () => void
  places: () => void
  records: () => void
  invite: () => void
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
  return (
    <Screen id="X1" title="더보기" tabs>
      <PersonChips />
      {/* B4 v4.75(희성님 12/26 15:08 GPT 묶음) · '연결'(15:49): 줄 하나 = 이름 + 오른쪽 지금 값 */}
      <p className="section">연결</p>
      <div className="group x1">
        {props.profile && facts && <ProfileRow facts={facts} onClick={props.profile} />}
        <Line
          icon={D.people}
          title="가족 · 연결 관리"
          value={facts ? (facts.count ? `${facts.count}명` : '초대하기') : ''}
          testid="X1-family"
          go={props.invite}
        />
      </div>
      <p className="section">기록과 진료</p>
      <div className="group x1">
        <Line icon={D.calendar} title="지난 기록" value="하루 · 기간별" go={props.records} />
        <Line icon={D.paper} title="진료 관리" value="일정 · 진료 카드" go={props.visit} />
      </div>
      <p className="section">알림과 기록 설정</p>
      <div className="group x1">
        <Line icon={D.bell} title="알림" go={props.alarm} />
        <Line icon={D.clock} title="약 먹는 시간" go={props.lifeTime} />
        <Line icon={D.person} title="아픈 곳 목록 설정" go={props.places} />
      </div>
      <p className="section">앱 설정</p>
      <div className="group x1">
        <Line icon={D.text} title="화면과 잠금" go={props.display} />
        {/* X16 대화 보관 기간(B4) */}
        {props.chat && (
          <Line icon={D.chat} title="대화 보관 기간" value={keepLabel()} testid="X1-chat" go={props.chat} />
        )}
      </div>
      <p className="section">도움과 정보</p>
      <div className="group x1">
        {/* X17 공지(B6): 안 읽은 수 알약 */}
        {props.notices && (
          <Line
            icon={D.horn}
            title="공지"
            tag={news.unread > 0 ? `새 글 ${news.unread}` : undefined}
            tagId="X1-notices-new"
            testid="X1-notices"
            go={props.notices}
          />
        )}
        {/* 도움·문의(v0.82 X10): 원격 스위치 support가 켜졌을 때만 */}
        {support.on && props.help && (
          <Line
            icon={D.ask}
            title="도움·문의"
            tag={support.newAnswers > 0 ? `답 ${support.newAnswers}` : undefined}
            tagId="X1-help-new"
            testid="X1-help"
            go={props.help}
          />
        )}
        {/* FR-PLT-009 앱 추천하기(X15) */}
        {props.recommend && <Line icon={D.share} title="앱 추천하기" testid="X1-recommend" go={props.recommend} />}
        {/* FR-PLT-005 앱 정보(X14): 늘 보임 */}
        {props.appInfo && <Line icon={D.pin} title="앱 정보" testid="X1-appinfo" go={props.appInfo} />}
      </div>
      <Tabs on="X1" go={props.tab} />
    </Screen>
  )
}

/**
 * X18 설정(B4 v4.103 · 명세 v4.98, 희성님 12/27): 홈 톱니바퀴. 줄마다 더보기의 같은 줄과 똑같이 움직인다.
 * 챙기는 폰(2명 이상)에서 다른 사람 것을 보는 중이면 더보기(GM7)처럼 그 사람 알림, 아이 폰은 화면 줄 없음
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
  const kid = other && app.persons.find((p) => p.id === app.person)?.phone_kind === 'child'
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
        <Line icon={D.person} title="아픈 곳 목록 설정" testid="X18-places" go={props.places} />
      </div>
      <p className="section">앱 설정</p>
      <div className="group x1">
        {!kid && <Line icon={D.text} title="화면과 잠금" testid="X18-display" go={props.display} />}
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
  icon: string
  title: string
  value?: string
  tag?: string
  tagId?: string
  testid?: string
  go: () => void
}) {
  return (
    <button className="list-row" data-testid={props.testid} onClick={props.go}>
      <MoreIcon d={props.icon} />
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

type Row3 = { icon: string; title: string; sub: string; go: () => void; testid?: string; tag?: string }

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

const D = {
  calendar: 'M5 5h14v14H5zM5 9h14M9 3v4M15 3v4',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5l3 2',
  text: 'M4 18L9 6l5 12M6 14h6M15 18l3-7 3 7M16 16h4',
  chat: 'M5 5h14v10H9l-4 4z',
  horn: 'M4 10v4h3l5 4V6L7 10zM16 9a4 4 0 0 1 0 6',
  ask: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01',
  share:
    'M18 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM6 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM18 15a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM8 11l8-4M8 13l8 4',
  paper: 'M5 5h14v14H5zM9 9h6M9 13h6M9 17h3',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  gear: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1',
  people:
    'M8 8m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M3 19c0-3 2.2-5 5-5s5 2 5 5M16.5 9.5m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M13 19c.3-2.4 1.8-4 3.5-4s3.2 1.6 3.5 4',
  info: 'M5 4h11l3 3v13H5zM9 11h6M9 15h6',
  person: 'M12 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM6 20c0-3.3 2.7-6 6-6s6 2.7 6 6',
  pin: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 11v6M12 7.5v.5',
}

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
  const kindOf = app.persons.find((p) => p.id === app.person)?.phone_kind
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
    // D-B6-05: 다른 사람 탭이면 그 사람 폰의 글자 크기 · 크게 보기(아이 폰은 K 화면이라 없음)
    ...(mine || kindOf !== 'child'
      ? [
          {
            icon: D.gear,
            title: '화면',
            sub: mine ? '크게 보기 · 글씨 크기' : `크게 보기 · 글씨 크기(${name} 폰)`,
            go: props.display,
            testid: 'GM7-display',
          },
        ]
      : []),
    // 명세 v4.24 GM7: '함께 보는 가족' → '연결 관리'(X7L)
    { icon: D.people, title: '연결 관리', sub: familySub, go: props.invite, testid: 'GM7-connections' },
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
      sub: '소리 · 조용한 시간 · 배터리 제한',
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
    { icon: D.person, title: '아픈 곳 목록 설정', sub: '중요 증상 · 보이기', go: props.places },
    { icon: D.paper, title: '약 먹는 시간', sub: '아침 식전 · 아침 · 점심 · 저녁 · 자기 전', go: props.lifeTime },
    ...(props.chat
      ? [
          {
            icon: 'M5 5h14v10H9l-4 4z',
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
            icon: D.people,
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
            icon: 'M4 10v4h3l5 4V6L7 10zM16 9a4 4 0 0 1 0 6',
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
            icon: D.pin,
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

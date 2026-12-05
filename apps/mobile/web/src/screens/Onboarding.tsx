import { useRef, useState, type ReactNode } from 'react'
import cheer from '../assets/yeonami/cheer.webp'
import { useApp } from '../app/context'
import { NeedNetwork, StepError, why, type PersonInput } from '../data/people'
import { Badge, Chips, Choice, ICONS, Next, Question, Screen } from '../ui/kit'
import { OVERSEAS, SENSITIVE, type ConsentRow } from '../data/consentText'
import { InviteAccept } from './Family'

/**
 * 첫 실행(B5 묶음 2): O00 → O03 → (보호자: OGN) → OP1 → OP2 → (14세 미만: OP4) → OP5a → (보호자: 내 호칭) → 끝
 * 약 등록(OM*)·알림 허락(O08·O09)·초대(OP11·OF1)는 끝난 뒤 대화방 안내(C11)에서 이어 한다.
 */
type Step = 'O00' | 'O01' | 'O02' | 'O03' | 'OGN' | 'OP1' | 'OP2' | 'OP4' | 'OP5a' | 'ME' | 'OG2'

const THIS_YEAR = new Date().getFullYear()

export function Onboarding(props: { onDone: () => void; link?: string | null }) {
  const app = useApp()
  const created = useRef<string | null>(null)
  const [step, setStep] = useState<Step>(props.link ? 'OG2' : 'O00')
  const [role, setRole] = useState<'patient' | 'guardian' | 'invited'>('patient')
  const [who, setWho] = useState<'child' | 'parent' | 'other'>('child')
  const [name, setName] = useState('')
  const [year, setYear] = useState(THIS_YEAR - 30)
  const [legal, setLegal] = useState(false)
  const [relation, setRelation] = useState<string | null>(null)
  const [agree, setAgree] = useState({ sensitive: false, overseas: false })
  const [myName, setMyName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [practice, setPractice] = useState<{ place: string; level: number; saved: boolean }>({
    place: '',
    level: 0,
    saved: false,
  })

  const isOther = role === 'guardian'
  const under14 = THIS_YEAR - year < 14
  // 누구를 챙기는지 고르면 태어난 해 시작값도 그 나이대로(아이 10세 · 어르신 75세 · 그 밖 30세). 다음 화면에서 고친다
  const pick = (w: typeof who) => {
    setWho(w)
    setYear(THIS_YEAR - (w === 'child' ? 10 : w === 'parent' ? 75 : 30))
  }
  const total = 4

  async function finish(share: boolean, guardianName?: string) {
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
        me = await app.people.createMe({
          display_name: guardianName!,
          birth_year: null,
          relation: 'self',
          phone_kind: 'own',
        })
        app.setMe(me)
        // 다시 눌렀을 때 같은 사람을 또 만들지 않게(앞 시도에서 만들어졌으면 그 id)
        target = created.current ?? (await app.people.createOther(person))
        created.current = target
      } else {
        me = await app.people.createMe(person)
        app.setMe(me)
        target = me
      }
      const kinds = ['share', 'sensitive', 'overseas', ...(under14 ? ['legal_rep'] : [])]
      await app.people.consent(target, me, kinds, share).catch((e) => {
        throw new StepError('동의 저장', e)
      })
      app.setPerson(target)
      app.bump()
      props.onDone()
    } catch (e) {
      setError(
        e instanceof NeedNetwork
          ? '인터넷에 연결되면 다시 눌러 주세요'
          : `저장하지 못했어요. 다시 눌러 주세요 (${e instanceof StepError ? e.message : why(e)})`,
      )
    } finally {
      setBusy(false)
    }
  }

  switch (step) {
    case 'O00':
      return (
        <Screen footer={<Next label="시작하기" onClick={() => setStep('O03')} />}>
          <div className="welcome">
            <img className="welcome-pic" src={cheer} alt="" aria-hidden />
            <p className="q">
              약은 꼬박꼬박,
              <br />몸 상태는 바로바로.
            </p>
            <p className="why">매일 곁에서, 늘 함께</p>
            <p className="sub">가입 없이 시작해요 · 가족과 나눌지는 직접 정해요</p>
            <button className="btn text" onClick={() => setStep('O01')}>
              다나가 하는 일 먼저 보기
            </button>
          </div>
        </Screen>
      )
    case 'O01':
      return (
        <Screen
          title="다나가 하는 일"
          progress={[1, 2]}
          right={
            <button className="btn text" onClick={() => setStep('O03')}>
              건너뛰기
            </button>
          }
          footer={<Next onClick={() => setStep('O02')} />}
        >
          <Question q="다나는 이 세 가지를 같이 해요" />
          <div className="list-row">
            <Badge d={ICONS.bell} />
            <span className="grow">
              <strong>약 먹을 시간을 알려 줘요</strong>
              <small>알림에서 바로 '먹었어요'를 눌러요</small>
            </span>
          </div>
          <div className="list-row">
            <Badge d={ICONS.family} />
            <span className="grow">
              <strong>가족과 같이 봐요</strong>
              <small>먹었는지, 몸은 어떤지 가족 폰에도 보여요</small>
            </span>
          </div>
          <div className="list-row">
            <Badge d={ICONS.calendar} />
            <span className="grow">
              <strong>기록이 남아요</strong>
              <small>누른 것과 적은 것이 쌓여 진료 때 한 장이 돼요</small>
            </span>
          </div>
        </Screen>
      )
    case 'O02':
      return (
        <Screen
          title="직접 해보기"
          progress={[2, 2]}
          right={
            <button className="btn text" onClick={() => setStep('O03')}>
              건너뛰기
            </button>
          }
          footer={<Next onClick={() => setStep('O03')} />}
        >
          <Question
            q="두 번만 누르면 기록이 끝나요"
            why="불편한 곳 하나, 아픈 정도 하나만 골라 보세요. 연습이라 기록에는 남기지 않아요."
          />
          <Chips
            options={['머리가 아파요', '어지러워요', '속이 메스꺼워요', '피곤해요'].map((v) => ({
              value: v,
              label: v,
            }))}
            value={practice.place}
            onChange={(place) => setPractice({ ...practice, place, saved: false })}
          />
          <p className="sub">얼마나 아파요?</p>
          <Chips
            options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))}
            value={practice.level}
            onChange={(level) => setPractice({ ...practice, level, saved: false })}
          />
          <button
            className="btn answer"
            disabled={!practice.place || !practice.level}
            onClick={() => setPractice({ ...practice, saved: true })}
          >
            저장하기
          </button>
          {practice.saved && <p className="notice">잘했어요. 이렇게 두 번이면 끝나요(연습이라 남지 않아요)</p>}
        </Screen>
      )
    case 'O03':
      return (
        <Screen
          title="시작하기"
          footer={
            <Next
              onClick={() => {
                if (role === 'guardian') pick(who)
                setStep(role === 'patient' ? 'OP1' : role === 'guardian' ? 'OGN' : 'OG2')
              }}
            />
          }
        >
          <Question q="누구로 시작할까요?" why="고른 쪽에 맞춰 다음 질문이 달라져요. 나중에 바꿀 수 있어요." />
          <Choice
            on={role === 'patient'}
            icon={ICONS.pill}
            title="환자예요"
            sub="내 약과 몸 상태를 이 폰에 적어요"
            onClick={() => setRole('patient')}
          />
          <Choice
            on={role === 'guardian'}
            icon={ICONS.family}
            title="보호자예요"
            sub="가족의 기록을 같이 보고 챙겨요"
            onClick={() => setRole('guardian')}
          />
          <Choice
            on={role === 'invited'}
            icon={ICONS.link}
            title="초대를 받았어요"
            sub="가족 폰에 보이는 6자리 코드로 이어요"
            onClick={() => setRole('invited')}
          />
        </Screen>
      )
    case 'OG2':
      return <InviteAccept needName link={props.link} onBack={() => setStep('O03')} onDone={() => props.onDone()} />
    case 'OGN':
      return (
        <Screen
          title="가족 등록"
          onBack={() => setStep('O03')}
          progress={[1, total]}
          footer={<Next onClick={() => setStep('OP1')} />}
        >
          <Question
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
      return (
        <Screen
          title={isOther ? '챙길 가족' : '나에 대해'}
          onBack={() => setStep(isOther ? 'OGN' : 'O03')}
          progress={[1, total]}
          footer={<Next disabled={!name.trim()} onClick={() => setStep('OP2')} />}
        >
          <Question
            q={isOther ? '챙길 가족을 뭐라고 부를까요?' : '뭐라고 불러 드릴까요?'}
            why="가족 화면과 알림에 이 이름이 보여요. 부르는 이름만 받아요."
          />
          <input
            className="field"
            aria-label="부르는 이름"
            value={name}
            maxLength={20}
            onChange={(e) => setName(e.target.value)}
          />
          <p className="sub">별명도 좋아요. 잠금 화면 알림에는 이름이 나오지 않아요.</p>
        </Screen>
      )
    case 'OP2':
      return (
        <Screen
          title={isOther ? '챙길 가족' : '나에 대해'}
          onBack={() => setStep('OP1')}
          progress={[1, total]}
          footer={<Next onClick={() => setStep(under14 ? 'OP4' : 'OP5a')} />}
        >
          <Question
            q={`${name}${isOther ? '는' : '님은'} 언제 태어났어요?`}
            why="나이에 맞춰 글씨와 화면을 맞춰 드려요. 태어난 해만 받아요."
          />
          <div className="row" style={{ justifyContent: 'center' }}>
            <span className="big-time" aria-live="polite">
              {year}
            </span>
            <span>년 · {THIS_YEAR - year}세</span>
          </div>
          <div className="chips" style={{ justifyContent: 'center' }}>
            {[-10, -1, 1, 10].map((d) => (
              <button
                key={d}
                className="chip"
                onClick={() => setYear((y) => Math.min(THIS_YEAR, Math.max(1900, y + d)))}
              >
                {d > 0 ? `+${d}` : `−${-d}`}
              </button>
            ))}
          </div>
          {(THIS_YEAR - year <= 13 || THIS_YEAR - year >= 65) && (
            <p className="notice">한 단계씩 천천히 보여 드릴게요</p>
          )}
        </Screen>
      )
    case 'OP4':
      return (
        <Screen
          title="법정대리인"
          onBack={() => setStep('OP2')}
          progress={[2, total]}
          footer={<Next label="확인했어요" disabled={!legal || !relation} onClick={() => setStep('OP5a')} />}
        >
          <Question
            q="만 14세 미만은 부모님 확인이 필요해요"
            why="건강 기록은 민감한 정보라서, 법정대리인이 대신 동의해야 해요."
          />
          <button
            className={legal ? 'agree all on' : 'agree all'}
            aria-pressed={legal}
            onClick={() => setLegal((v) => !v)}
          >
            <Check on={legal} />
            저는 {name}의 법정대리인(부모·후견인)이에요
          </button>
          <p className="sub">{name}와의 관계</p>
          <Chips
            options={['엄마', '아빠', '후견인', '기타'].map((v) => ({ value: v, label: v }))}
            value={relation}
            onChange={(v) => setRelation(v)}
          />
        </Screen>
      )
    case 'OP5a': {
      const all = agree.sensitive && agree.overseas
      return (
        <Screen
          title="가족과 같이 보기"
          onBack={() => setStep(under14 ? 'OP4' : 'OP2')}
          progress={[3, total]}
          footer={
            <div style={{ display: 'grid', gap: 8 }}>
              <Next
                label={isOther ? '동의하고 다음' : busy ? '저장 중…' : '동의하고 시작하기'}
                disabled={!all || busy}
                onClick={() => (isOther ? setStep('ME') : finish(true))}
              />
              {!isOther && (
                <button className="btn" disabled={busy} onClick={() => finish(false)}>
                  혼자만 볼게요
                </button>
              )}
            </div>
          }
        >
          <Question q="동의가 필요해요" why="법으로 받아야 하는 동의예요. 하나씩 펼쳐서 읽을 수 있어요." />
          <button
            className={all ? 'agree all on' : 'agree all'}
            aria-pressed={all}
            onClick={() => setAgree({ sensitive: !all, overseas: !all })}
          >
            <Check on={all} />
            모두 동의해요
          </button>
          <div className="group">
            <AgreeItem
              on={agree.sensitive}
              title="① 건강 정보(민감 정보) 수집·이용 · 필수"
              onClick={() => setAgree((a) => ({ ...a, sensitive: !a.sensitive }))}
            >
              <p>{SENSITIVE.lead}</p>
              <ConsentTable rows={SENSITIVE.rows} />
              <p>{SENSITIVE.note}</p>
            </AgreeItem>
            <AgreeItem
              on={agree.overseas}
              title="② 기록 보관 서버(국외) 이전 · 필수"
              onClick={() => setAgree((a) => ({ ...a, overseas: !a.overseas }))}
            >
              <p>{OVERSEAS.lead}</p>
              <ConsentTable rows={OVERSEAS.rows} />
            </AgreeItem>
          </div>
          <p className="sub">동의는 더보기 › 내 정보에서 언제든 거둘 수 있어요</p>
          {error && <p className="notice">{error}</p>}
        </Screen>
      )
    }
    case 'ME':
      return (
        <Screen
          title="나에 대해"
          onBack={() => setStep('OP5a')}
          progress={[4, total]}
          footer={
            <Next
              label={busy ? '저장 중…' : '시작하기'}
              disabled={!myName.trim() || busy}
              onClick={() => finish(true, myName.trim())}
            />
          }
        >
          <Question q={`${name}는 나를 뭐라고 부르나요?`} why="알림과 기록에 '엄마가 대신'처럼 이 말로 보여요." />
          <Chips
            options={['엄마', '아빠', '할머니', '할아버지'].map((v) => ({ value: v, label: v }))}
            value={myName}
            onChange={setMyName}
          />
          <input
            className="field"
            aria-label="부르는 말"
            value={myName}
            maxLength={20}
            onChange={(e) => setMyName(e.target.value)}
          />
          {error && <p className="notice">{error}</p>}
        </Screen>
      )
  }
}

function Check(props: { on: boolean }) {
  return (
    <span className={props.on ? 'check on' : 'check'} aria-hidden>
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5 12l5 5 9-10" />
      </svg>
    </span>
  )
}

/** 동의 한 줄: 누르면 체크, '자세히'로 문구를 펼친다 */
function AgreeItem(props: { on: boolean; title: string; onClick: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="agree-item">
      <div className="row">
        <button className="agree grow" aria-pressed={props.on} onClick={props.onClick}>
          <Check on={props.on} />
          <span className="grow">{props.title}</span>
        </button>
        <button className="btn text" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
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

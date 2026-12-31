import { useState } from 'react'
import { nowDate } from '../../app/clock'
import { CmError, errorText } from '../../data/community/api'
import {
  joinGroup,
  LIVED,
  saveProfile,
  SHOWN,
  type Entry,
  type MyProfile,
  type Profile,
  type ShownKey,
} from '../../data/community/groups'
import { CONSENT_VERSION } from '../../data/community/texts'
import { useMyConds } from '../../data/community/useGroups'
import {
  ANIMALS,
  Avatar,
  CLOTHS,
  DEFAULT_AVATAR,
  GROUNDS,
  HAIRS,
  MOODS,
  readAvatar,
  SKINS,
  type AvatarValue,
} from '../../ui/community/Avatar'
import { CmIcon } from '../../ui/community/icons'
import { CmHead, FootButtons, Note, NoticeCard, ProfileCard, type CmPerson } from '../../ui/community/parts'
import { DayLine, JoinCard } from '../../ui/community/talk'
import { Chips, Screen } from '../../ui/kit'
import { PickFoot } from './ConditionPick'

export const SHOWN_LABEL: Record<ShownKey, string> = {
  condition: '자세한 병 이름',
  stage: '치료 단계',
  since: '진단 받은 지',
  age: '나이대',
}
const HINT: Record<ShownKey, string> = {
  condition: '예: 병 이름',
  stage: '예: 입원 준비',
  since: '예: 2년쯤',
  age: '예: 40대',
}
const NAME_MIN = 2
const NAME_MAX = 10
const INTRO_MAX = 40

/** 켰지만 비워 둔 칸은 안 보내는 것과 같다 */
export function factsOf(p: Pick<Profile, 'shown'>): [string, string][] {
  return SHOWN.flatMap((k) => (p.shown[k]?.trim() ? [[SHOWN_LABEL[k], p.shown[k]!.trim()] as [string, string]] : []))
}

/**
 * 내 소개(APP-CM3: CM3 → CM3c · CM3p). 처음 들어갈 때(entry)와 방 서랍에서 고칠 때(entry 없음)가 함께 쓴다.
 * '보여요'로 켠 칸만 서버로 간다.
 */
export function Intro(props: {
  entry?: Entry
  mine: MyProfile
  onBack: () => void
  /** 들어왔거나(처음) 저장했음(고치기) */
  joined: () => void
  /** 서버가 문구 판이 바뀌었다고 하면 앞 화면을 다시 받는다 */
  refresh?: () => Promise<void>
}) {
  const { entry, mine } = props
  const conds = useMyConds().conds
  const teen = mine.band === 'teen'
  const [step, setStep] = useState<'write' | 'look' | 'preview'>(entry?.profile ? 'preview' : 'write')
  const [draft, setDraft] = useState<Profile>(() => ({
    nickname: mine.profile?.nickname ?? '',
    avatar: mine.profile?.avatar ? readAvatar(mine.profile.avatar) : DEFAULT_AVATAR,
    intro: mine.profile?.intro ?? '',
    shown: mine.profile?.shown ?? {},
    lived: mine.profile?.lived ?? [],
  }))
  const [why, setWhy] = useState<{ at: 'name' | 'all'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const name = draft.nickname.trim()
  const needIntro = mine.need >= 3 && !draft.intro.trim()
  const lack =
    name.length < NAME_MIN ? '모임에서 쓸 이름을 두 글자부터 적어 주세요' : needIntro ? '한 줄 소개를 적어 주세요' : ''
  const avatar = readAvatar(draft.avatar)
  const person: CmPerson = { nickname: name, role: mine.role, avatar, age: teen ? mine.age : null }
  const put = (next: Partial<Profile>) => {
    setDraft((d) => ({ ...d, ...next }))
    setWhy(null)
  }

  async function finish() {
    if (busy) return
    setBusy(true)
    try {
      await saveProfile({ ...draft, nickname: name, intro: draft.intro.trim(), avatar })
      if (entry) await joinGroup(entry.group.id, CONSENT_VERSION)
      props.joined()
    } catch (e) {
      const code = e instanceof CmError ? e.code : ''
      if (code === 'CMU0021') {
        await props.refresh?.()
        props.onBack()
        return
      }
      const isName = ['CMU0009', 'CMU0010', 'CMU0011'].includes(code)
      setWhy({ at: isName ? 'name' : 'all', text: errorText(e) })
      if (isName || code === 'CMU0012') setStep('write')
    } finally {
      setBusy(false)
    }
  }

  if (step === 'look')
    return (
      <Look value={avatar} onBack={() => setStep('write')} onDone={(v) => (put({ avatar: v }), setStep('write'))} />
    )
  if (step === 'preview') {
    const hidden = SHOWN.filter((k) => !draft.shown[k]?.trim() && !(teen && k === 'age')).map((k) => SHOWN_LABEL[k])
    const day = nowDate()
    return (
      <Screen
        id="CM3p"
        head={<CmHead title="이렇게 소개돼요" sub="들어가기 전에 한 번 봐요" onBack={() => setStep('write')} />}
        bottom={
          <FootButtons
            side={{ label: '고치기', onClick: () => setStep('write') }}
            main={{ label: entry ? '이대로 들어가기' : '이대로 저장하기', off: busy, onClick: () => void finish() }}
          />
        }
      >
        {why && <NoticeCard alert>{why.text}</NoticeCard>}
        {entry && (
          <>
            <Head title="들어갈 때" sub="대화방에 이렇게 한 번 올라가요" />
            <div className="cm-card flat">
              <DayLine>
                오늘 {day.getMonth() + 1}월 {day.getDate()}일
              </DayLine>
              <JoinCard person={person} intro={draft.intro.trim()} />
            </div>
          </>
        )}
        <Head title="내 이름을 누르면" sub="모임 사람들이 이렇게 봐요" />
        <ProfileCard person={person} intro={draft.intro.trim()} facts={factsOf(draft)} />
        <Note icon="lock">
          {hidden.length > 0 && (
            <>
              {hidden.join(' · ')}는 안 보여요
              <br />
            </>
          )}
          약 · 기록 · 진짜 이름 · 사진도 안 보여요
        </Note>
      </Screen>
    )
  }
  return (
    <Screen
      id="CM3"
      head={
        <CmHead title="내 소개" sub={entry ? '처음 한 번 · 나중에 고칠 수 있어요' : undefined} onBack={props.onBack} />
      }
      bottom={
        <PickFoot
          label="미리 보기"
          missing={Boolean(lack)}
          why={lack}
          focus={name.length < NAME_MIN ? 'cm-name' : 'cm-intro'}
          onClick={() => setStep('preview')}
        />
      }
    >
      {why?.at === 'all' && <NoticeCard alert>{why.text}</NoticeCard>}
      <Head title="꼭 쓰는 칸" sub="들어갈 때 모두에게 보여요" />
      <section className="cm-card">
        <div className="cm-me-row">
          <button
            className="cm-face-edit"
            aria-label="캐릭터 꾸미기"
            data-testid="CM3-face"
            onClick={() => setStep('look')}
          >
            <Avatar value={avatar} size={60} />
            <i>
              <CmIcon name="pencil" size={14} />
            </i>
          </button>
          <label className="cm-field">
            모임에서 쓸 이름
            <input
              id="cm-name"
              autoFocus={Boolean(entry) && !draft.nickname}
              data-testid="CM3-name"
              maxLength={NAME_MAX}
              autoComplete="off"
              value={draft.nickname}
              aria-invalid={why?.at === 'name' || undefined}
              aria-describedby={why?.at === 'name' ? 'cm-name-why' : undefined}
              onChange={(e) => put({ nickname: e.target.value })}
            />
          </label>
        </div>
        {why?.at === 'name' && (
          <p className="cm-why-line" role="alert" id="cm-name-why">
            {why.text}
          </p>
        )}
        <div className="cm-iam">
          <span>나는</span>
          {teen ? (
            <b>{mine.age}살</b>
          ) : (
            (['patient', 'family'] as const).map((r) => (
              <span key={r} className={r === mine.role ? 'cm-choice on' : 'cm-choice'} aria-hidden={r !== mine.role}>
                {r === 'patient' ? '환자' : '가족'}
              </span>
            ))
          )}
        </div>
        <label className="cm-field">
          한 줄 소개{mine.need < 3 && ' · 안 적어도 돼요'}
          <input
            id="cm-intro"
            data-testid="CM3-intro"
            maxLength={INTRO_MAX}
            autoComplete="off"
            value={draft.intro}
            onChange={(e) => put({ intro: e.target.value })}
          />
        </label>
      </section>
      <Head title="골라서 보여 주는 칸" sub="보여 줄 칸만 적어요" />
      <section className="cm-card lines">
        {SHOWN.filter((k) => !(teen && k === 'age')).map((k) => {
          const on = draft.shown[k] !== undefined
          const set = (v: string | undefined) => {
            const shown = { ...draft.shown }
            if (v === undefined) delete shown[k]
            else shown[k] = v
            put({ shown })
          }
          return (
            <div className="cm-show" key={k}>
              <div className="cm-grow">
                <small>{SHOWN_LABEL[k]}</small>
                {on ? (
                  <input
                    aria-label={SHOWN_LABEL[k]}
                    data-testid={`CM3-${k}`}
                    maxLength={INTRO_MAX}
                    placeholder={HINT[k]}
                    value={draft.shown[k]}
                    onChange={(e) => set(e.target.value)}
                  />
                ) : (
                  <span>적지 않아도 돼요</span>
                )}
              </div>
              <div className="cm-onoff" role="radiogroup" aria-label={`${SHOWN_LABEL[k]} 보이기`}>
                <button
                  className={on ? 'cm-choice on' : 'cm-choice'}
                  role="radio"
                  aria-checked={on}
                  data-testid={`CM3-${k}-on`}
                  // 병 이름은 이미 고른 것을 넣어 두고 고칠 수 있게 한다
                  onClick={() => !on && set(k === 'condition' ? (conds[0]?.name ?? '') : '')}
                >
                  보여요
                </button>
                <button
                  className={on ? 'cm-choice' : 'cm-choice on'}
                  role="radio"
                  aria-checked={!on}
                  data-testid={`CM3-${k}-off`}
                  onClick={() => set(undefined)}
                >
                  안 보여요
                </button>
              </div>
            </div>
          )
        })}
        {mine.lived_on && (
          <div className="cm-lived">
            <small>겪어 본 일 · 여러 개 골라도 돼요</small>
            <Chips
              className="cm-chips"
              name="lived"
              options={LIVED.map(([value, label]) => ({ value, label }))}
              value={draft.lived}
              onChange={(v) =>
                put({ lived: draft.lived.includes(v) ? draft.lived.filter((x) => x !== v) : [...draft.lived, v] })
              }
            />
            <small>고르면 먼저 겪은 분을 찾는 부탁이 가끔 와요</small>
          </div>
        )}
      </section>
      <Note icon="lock">
        약 · 기록 · 진짜 이름 · 사진은 보이지 않아요
        <br />이 이름과 캐릭터는 내가 들어간 모든 모임에서 같이 써요
      </Note>
    </Screen>
  )
}

function Head(props: { title: string; sub: string }) {
  return (
    <h2 className="cm-sub-head">
      {props.title} <small>{props.sub}</small>
    </h2>
  )
}

/** 고른 값 이름(화면 읽기) */
const NAMES: Record<string, string> = {
  bear: '곰',
  rabbit: '토끼',
  cat: '고양이',
  dog: '강아지',
  fox: '여우',
  panda: '판다',
  short: '짧은 머리',
  long: '긴 머리',
  tie: '묶은 머리',
  none: '머리카락 없음',
  beanie: '모자',
  scarf: '두건',
  smile: '웃음',
  calm: '차분',
  wink: '윙크',
  sad: '속상함',
  green: '초록',
  blue: '파랑',
  orange: '주황',
  mustard: '겨자',
  purple: '보라',
  brown: '밤색',
  peach: '살구',
  sky: '하늘',
  sage: '연두',
  cream: '크림',
  lilac: '연보라',
  white: '하양',
}

/** 캐릭터 꾸미기(CM3c). 고른 값만 저장하고 그림은 폰이 그린다 */
function Look(props: { value: AvatarValue; onBack: () => void; onDone: (v: AvatarValue) => void }) {
  const [v, setV] = useState(props.value)
  const set = (more: object) => setV((a) => readAvatar({ ...a, ...more }))
  const rows: [string, string, readonly string[], 'face' | 'color'][] =
    v.kind === 'person'
      ? [
          ['머리 모양', 'hair', HAIRS, 'face'],
          ['피부색', 'skin', SKINS, 'color'],
          ['표정', 'mood', MOODS, 'face'],
          ['옷 색', 'cloth', CLOTHS, 'color'],
          ['바탕색', 'ground', GROUNDS, 'color'],
        ]
      : [
          ['동물', 'animal', ANIMALS, 'face'],
          ['표정', 'mood', MOODS, 'face'],
          ['바탕색', 'ground', GROUNDS, 'color'],
        ]
  const kind = (k: 'animal' | 'person') => () =>
    k !== v.kind && setV(readAvatar({ kind: k, mood: v.mood, ground: v.ground }))
  return (
    <Screen
      id="CM3c"
      head={<CmHead title="캐릭터 꾸미기" sub="사진 대신 보이는 그림이에요" onBack={props.onBack} />}
      bottom={<FootButtons main={{ label: '이 캐릭터로 하기', onClick: () => props.onDone(v) }} />}
    >
      <div className="cm-look">
        <Avatar value={v} size={104} label="지금 고른 캐릭터" />
      </div>
      <div className="cm-seg" role="tablist">
        {(['animal', 'person'] as const).map((k) => (
          <button key={k} role="tab" aria-selected={v.kind === k} data-testid={`CM3c-${k}`} onClick={kind(k)}>
            {k === 'animal' ? '동물' : '사람'}
          </button>
        ))}
      </div>
      {rows.map(([label, key, values, how]) => (
        <div key={key} role="radiogroup" aria-label={label}>
          <p className="cm-look-label">{label}</p>
          <div className="cm-look-row">
            {values.map((x, i) => (
              <button
                key={x}
                role="radio"
                aria-checked={(v as Record<string, string>)[key] === x}
                aria-label={NAMES[x] ?? `${label} ${i + 1}`}
                data-testid={`CM3c-${key}-${x}`}
                onClick={() => set({ [key]: x })}
              >
                {how === 'face' ? (
                  <Avatar value={readAvatar({ ...v, [key]: x, ground: 'white' })} size={40} />
                ) : (
                  <i data-color={x} />
                )}
              </button>
            ))}
          </div>
        </div>
      ))}
    </Screen>
  )
}

import { useState } from 'react'
import { askForName, bandOf, groupOf, groupsOf, type ConditionList, type CondItem } from '../../data/conditionList'
import { findConditions, findKey, sameCondition, type Hit } from '../../data/conditionFind'
import type { CondNote, Stage } from '../../data/personConditions'
import { useBack } from '../../ui/back'
import { CmHead, NoticeCard, SearchBox, SectionLabel } from '../../ui/community/parts'
import { CmIcon } from '../../ui/community/icons'
import { Chips, Screen, Sheet, useTestId } from '../../ui/kit'
import { PickFoot } from './ConditionPick'

/** 한 번에 보이는 이름 수. 더 있으면 조금 더 적게 한다 */
const SHOW = 20
const UNSURE = ''

/** 병 이름 찾기(OP7s). 찾은 것이 없거나 '여기에 없어요'를 누르면 같은 칸 아래에 목록에 없는 이름(OP7n)을 보인다 */
export function ConditionFind(props: {
  list: ConditionList
  birthYear: number | null
  /** 묶음에서 열었으면 그 묶음의 병을 먼저 찾고, 없으면 모두에서 찾는다 */
  within?: string[]
  onBack: () => void
  onItem: (item: CondItem) => void
  onTyped: (name: string, note: CondNote) => void
}) {
  const { list } = props
  const [typed, setTyped] = useState('')
  const [chosen, setChosen] = useState<CondItem | null>(null)
  const [skip, setSkip] = useState(false)
  const [near, setNear] = useState<string | null>(null)
  const [send, setSend] = useState(false)
  const [same, setSame] = useState<CondItem | null>(null)
  const name = typed.trim().replace(/\s+/g, ' ')
  const inside = props.within ? findConditions(list, typed, props.within) : []
  const hits = inside.length ? inside : findConditions(list, typed)
  // 한 글자나 초성만 적은 동안은 아직 '없는 이름'이라고 하지 않는다
  const none = skip || (hits.length === 0 && findKey(name).replace(/[ㄱ-ㅣ]/g, '').length >= 2)
  const pick = chosen && hits.some((h) => h.item === chosen) ? chosen : null

  useBack(() => {
    back()
    return true
  })
  function back() {
    if (skip) setSkip(false)
    else props.onBack()
  }
  function keepTyped() {
    if (send) void askForName(name, near || null)
    props.onTyped(name, near ? { group: near } : {})
  }

  return (
    <Screen
      id={none ? 'OP7n' : 'OP7s'}
      head={
        <CmHead title="병 이름 찾기" sub={none ? '목록에 없는 이름이에요' : '맞는 이름을 골라 주세요'} onBack={back} />
      }
      bottom={
        none ? (
          <PickFoot
            key="none"
            label="이 이름으로 하기"
            missing={!name}
            why="병 이름을 적어 주세요"
            focus="cond-find"
            onClick={() => {
              const match = sameCondition(list, name)
              if (match) setSame(match)
              else keepTyped()
            }}
          />
        ) : (
          <PickFoot
            key="find"
            label="이 병으로 하기"
            missing={!pick}
            why={hits.length ? '맞는 이름을 하나 골라 주세요' : '병 이름을 적어 주세요'}
            focus={hits.length ? 'cond-hits' : 'cond-find'}
            onClick={() => pick && props.onItem(pick)}
          />
        )
      }
    >
      <SearchBox
        id="cond-find"
        label="병 이름 · 줄임말 · 초성으로 찾기"
        value={typed}
        autoFocus
        max={40}
        clear
        onChange={(v) => {
          setTyped(v)
          setSkip(false)
        }}
      />
      {none ? (
        <NotListed
          list={list}
          birthYear={props.birthYear}
          near={near}
          onNear={setNear}
          send={send}
          onSend={() => setSend((v) => !v)}
        />
      ) : (
        <Found
          list={list}
          birthYear={props.birthYear}
          hits={hits}
          pick={pick}
          onPick={setChosen}
          onNone={name ? () => setSkip(true) : undefined}
        />
      )}
      {same && (
        <Sheet title={`${same.name}로 이어 드릴까요?`} onClose={() => setSame(null)}>
          <p className="sub">목록에 있는 이름과 같아요</p>
          <button className="btn primary" data-testid="OP7n-same" onClick={() => props.onItem(same)}>
            네, 이어 주세요
          </button>
          <button className="btn text" data-testid="OP7n-keep" onClick={keepTyped}>
            적은 그대로 둘게요
          </button>
        </Sheet>
      )}
    </Screen>
  )
}

function Found(props: {
  list: ConditionList
  birthYear: number | null
  hits: Hit[]
  pick: CondItem | null
  onPick: (c: CondItem) => void
  /** '여기에 없어요'(적은 것이 있을 때만) */
  onNone?: () => void
}) {
  const id = useTestId('hit')
  const none = useTestId('none')
  const band = bandOf(props.list, props.birthYear)
  const about = (h: Hit) =>
    [groupOf(props.list, band, h.item.id)?.name, h.via && `다른 이름 ${h.via}`].filter(Boolean).join(' · ')
  return (
    <>
      {props.hits.length > 0 && (
        <>
          <SectionLabel>이 가운데 있나요? {props.hits.length}개</SectionLabel>
          <div className="cm-rows" id="cond-hits" role="radiogroup" aria-label="찾은 병 이름">
            {props.hits.slice(0, SHOW).map((h) => (
              <button
                key={h.item.id || h.item.name}
                className="cm-row slim"
                role="radio"
                aria-checked={h.item === props.pick}
                data-testid={id}
                onClick={() => props.onPick(h.item)}
              >
                <span className="cm-radio" aria-hidden />
                <span className="cm-grow">
                  <b>{h.item.name}</b>
                  {about(h) && <small>{about(h)}</small>}
                </span>
              </button>
            ))}
          </div>
          {props.hits.length > SHOW && <p className="cm-note">조금 더 적으면 좁혀져요</p>}
          <p className="cm-note">어느 것인지 모르면 진단서나 약 봉투의 병 이름을 봐 주세요</p>
        </>
      )}
      {props.onNone && (
        <button className="cm-link" data-testid={none} onClick={props.onNone}>
          여기에 없어요 · 적은 대로 둘게요
        </button>
      )}
    </>
  )
}

function NotListed(props: {
  list: ConditionList
  birthYear: number | null
  near: string | null
  onNear: (id: string) => void
  send: boolean
  onSend: () => void
}) {
  const id = useTestId('send')
  const groups = groupsOf(props.list, bandOf(props.list, props.birthYear)).filter((g) => g.name !== '여러 병을 함께')
  return (
    <>
      <NoticeCard>
        <b>적은 그대로 넣어 둘게요</b>
        <p>약 알림과 기록은 똑같이 쓸 수 있어요</p>
      </NoticeCard>
      {groups.length > 0 && (
        <>
          <div>
            <p className="cm-ask">어느 쪽에 가까운가요?</p>
            <p className="cm-note">고르면 비슷한 사람들의 모임을 보여 드려요 · 안 골라도 돼요</p>
          </div>
          <Chips
            className="cm-chips roomy"
            options={[
              ...groups.map((g) => ({ value: g.id, label: g.name })),
              { value: UNSURE, label: '잘 모르겠어요' },
            ]}
            value={props.near}
            onChange={props.onNear}
          />
        </>
      )}
      <button className="cm-pick" role="checkbox" aria-checked={props.send} data-testid={id} onClick={props.onSend}>
        <span className="cm-box" aria-hidden>
          {props.send && <CmIcon name="check" size={14} />}
        </span>
        <span className="cm-grow">
          이 이름을 목록에 넣어 달라고 보내기
          <small>이름만 보내요 · 누가 보냈는지는 남기지 않아요</small>
        </span>
      </button>
    </>
  )
}

const STAGES: [Stage, string, string?][] = [
  ['inpatient', '입원 치료 중이에요'],
  ['monthly', '통원 치료 중이에요', '한 달에 한 번 이상'],
  ['seldom', '통원 치료 중이에요', '한 달에 한 번보다 뜸하게'],
  ['done', '치료를 마쳤어요'],
]

/** 지금 어떤 때인가요(OP7q). 답은 이 폰에만 둔다 */
export function StageAsk(props: { name: string; onBack: () => void; onDone: (stage: Stage | null) => void }) {
  const [stage, setStage] = useState<Stage | null>(null)
  useBack(() => {
    props.onBack()
    return true
  })
  return (
    <Screen
      id="OP7q"
      head={<CmHead title={props.name} sub="하나만 더 여쭐게요" onBack={props.onBack} />}
      bottom={
        <PickFoot
          label="다음"
          missing={!stage}
          why="하나를 골라 주세요"
          focus="cond-stage"
          onClick={() => props.onDone(stage)}
        />
      }
    >
      <StageBody stage={stage} onStage={setStage} onSkip={() => props.onDone(null)} />
    </Screen>
  )
}

function StageBody(props: { stage: Stage | null; onStage: (s: Stage) => void; onSkip: () => void }) {
  const id = useTestId('stage')
  const skip = useTestId('skip')
  return (
    <>
      <p className="cm-ask big">지금 어떤 때인가요?</p>
      <div className="cm-stages" id="cond-stage" role="radiogroup" aria-label="지금 어떤 때인가요?">
        {STAGES.map(([code, label, often]) => (
          <button
            key={code}
            className="cm-stage"
            role="radio"
            aria-checked={props.stage === code}
            data-testid={`${id}-${code}`}
            onClick={() => props.onStage(code)}
          >
            <span className="cm-radio" aria-hidden />
            <span className="cm-grow">
              {label}
              {often && <small>{often}</small>}
            </span>
          </button>
        ))}
      </div>
      <button className="cm-link" data-testid={skip} onClick={props.onSkip}>
        말하고 싶지 않아요
      </button>
      <p className="cm-note">맞는 모임을 보여 드리는 데만 써요 · 이 폰에만 보관해요</p>
    </>
  )
}

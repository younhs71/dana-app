import { useState, type ReactNode } from 'react'
import {
  asksStage,
  bandOf,
  groupsOf,
  useConditionList,
  type ConditionList,
  type CondItem,
} from '../../data/conditionList'
import { findKey } from '../../data/conditionFind'
import { isSame, noteKey, type Cond, type CondNote, type CondNotes, type Stage } from '../../data/personConditions'
import { useBack } from '../../ui/back'
import { CmIcon } from '../../ui/community/icons'
import { CmHead, Note, RowCard, SectionLabel } from '../../ui/community/parts'
import { Chips, Screen, useGuide, useTestId } from '../../ui/kit'
import { ConditionFind, StageAsk } from './ConditionFind'
import { CIcon } from '../../ui/colorIcons'

/**
 * 병 고르기(APP-OP7s · OP7q · CMD1 · CMD2, 와이어프레임 B4 v4.110). 처음 시작(OP7)과 내 정보(X7h → CMD1)가 함께 쓴다.
 * 찾기와 고르기는 폰 안에서만 하고, '목록에 넣어 달라고 보내기'를 켠 이름만 서버로 간다.
 */
export type Picked = { conds: Cond[]; notes: CondNotes }

/** 어디를 열었나: 이름 찾기 / 묶음 하나 */
export type PickAt = { find: true } | { group: string }

type From = {
  list: ConditionList
  /** 고르는 묶음의 나이대를 정한다 */
  birthYear: number | null
}

/** 찾기 칸처럼 보이는 버튼(누르면 OP7s) */
function SearchButton(props: { label: string; onClick: () => void }) {
  const id = useTestId('search')
  return (
    <button className="cm-search" data-testid={id} onClick={props.onClick}>
      <CIcon name="search" className="cic-26" />
      <span>{props.label}</span>
    </button>
  )
}

const FIRST = 5

/** 찾기 칸 · 고른 병 · 큰 묶음(OP7과 CMD1의 본문) */
export function ConditionHome(
  props: From & {
    ready: boolean
    picked: Cond[]
    /** 새로 고른 병의 처음 진단받은 해(처음 시작은 다음 화면에서 고친다) */
    newYear: number | null
    onChange: (next: Cond[]) => void
    open: (at: PickAt) => void
  },
) {
  const { list, picked } = props
  const [all, setAll] = useState(false)
  const id = useTestId('group')
  const more = useTestId('more')
  const off = useTestId('picked')
  const band = bandOf(list, props.birthYear)
  const groups = groupsOf(list, band)
  const rest = groups.length > FIRST + 1 && !all ? groups.slice(FIRST) : []
  const drop = (c: Cond) => props.onChange(picked.filter((x) => x !== c))
  return (
    <>
      <SearchButton label="병 이름 · 줄임말 · 초성으로 찾기" onClick={() => props.open({ find: true })} />
      {picked.length > 0 && (
        <div className="chips cm-chips" id="cond-picked">
          {picked.map((c) => (
            <button
              key={noteKey(c)}
              className="chip on"
              aria-label={`${c.name} 빼기`}
              data-testid={off}
              onClick={() => drop(c)}
            >
              {c.name} ×
            </button>
          ))}
        </div>
      )}
      {groups.length > 0 ? (
        <>
          <SectionLabel>{band === 'kid' ? '아이 · 청소년 묶음에서 고르기' : '묶음에서 고르기'}</SectionLabel>
          <RowCard>
            {(rest.length ? groups.slice(0, FIRST) : groups).map((g) => (
              <button key={g.id} className="cm-row slim" data-testid={id} onClick={() => props.open({ group: g.id })}>
                <span className="cm-grow">
                  <b>{g.name}</b>
                  <small>병 이름 {g.conditions.length}개</small>
                </span>
                <span className="cm-chevron" aria-hidden>
                  ›
                </span>
              </button>
            ))}
            {rest.length > 0 && (
              <button className="cm-row slim" data-testid={more} onClick={() => setAll(true)}>
                <span className="cm-grow">
                  <b>묶음 더 보기</b>
                  <small>{rest.map((g) => g.name).join(', ')}</small>
                </span>
                <span className="cm-chevron" aria-hidden>
                  ›
                </span>
              </button>
            )}
          </RowCard>
        </>
      ) : (
        // 목록을 한 번도 못 받음: 흔한 이름과 직접 적기만
        <>
          {!props.ready && <p className="cm-note">연결되면 목록이 보여요</p>}
          <Chips
            className="cm-chips"
            options={list.conditions.slice(0, 12).map((c) => ({ value: c.name, label: c.name }))}
            value={picked.map((c) => c.name)}
            onChange={(name) => {
              const was = picked.find((c) => c.name === name)
              if (was) drop(was)
              else props.onChange([...picked, { name, year: props.newYear }])
            }}
          />
        </>
      )}
    </>
  )
}

/** 맨 아래 버튼 줄. 고른 것이 없어도 켜 두고, 누르면 빠진 것을 알려 준다(명세 v4.107) */
export function PickFoot(props: {
  label: string
  onClick: () => void
  missing: boolean
  why: string
  focus?: string
  side?: { label: string; onClick: () => void }
}) {
  const next = useTestId('next')
  const side = useTestId('side')
  const guide = useGuide(props.missing, props.why, props.focus, true)
  return (
    <div className="cm-foot">
      {guide.note}
      <div className="btn-row">
        {props.side && (
          <button className="btn" data-testid={side} onClick={props.side.onClick}>
            {props.side.label}
          </button>
        )}
        <button
          className="btn primary"
          data-testid={next}
          {...guide.button}
          onClick={() => {
            if (!guide.blocked()) props.onClick()
          }}
        >
          {props.label}
        </button>
      </div>
    </div>
  )
}

const others = (c: CondItem) => (c.aliases.length ? `다른 이름 ${c.aliases.slice(0, 3).join(' · ')}` : '')

type StepProps = From &
  Picked & {
    at: PickAt
    /** 새로 고른 병의 처음 진단받은 해 */
    newYear: number | null
    onDone: (next: Picked) => void
    onClose: () => void
  }

/** CMD1 병 고르기 · 큰 묶음(내 정보 X7h에서). 이미 적은 병은 그대로 두고 새로 고른 것만 칩으로 보인다 */
export function ConditionAdd(
  props: { birthYear: number | null; conds: Cond[]; notes: CondNotes } & {
    onDone: (next: Picked) => Promise<void>
    onClose: () => void
  },
) {
  const { list, ready } = useConditionList()
  const [now, setNow] = useState<Picked>({ conds: props.conds, notes: props.notes })
  const [at, setAt] = useState<PickAt | null>(null)
  const fresh = now.conds.filter((c) => !props.conds.includes(c))
  const kept = now.conds.filter((c) => props.conds.includes(c))
  if (at)
    return (
      <ConditionSteps
        list={list}
        birthYear={props.birthYear}
        {...now}
        at={at}
        newYear={null}
        onClose={() => setAt(null)}
        onDone={(next) => {
          setNow(next)
          setAt(null)
        }}
      />
    )
  return (
    <AddHome
      onBack={props.onClose}
      missing={fresh.length === 0 && kept.length === props.conds.length}
      onDone={() => props.onDone(now)}
    >
      <ConditionHome
        list={list}
        ready={ready}
        birthYear={props.birthYear}
        picked={fresh}
        newYear={null}
        onChange={(next) => setNow((n) => ({ ...n, conds: [...kept, ...next] }))}
        open={setAt}
      />
      <Note icon="lock">
        병 이름은 잠가서 보관해요. 운영팀 화면에는 나오지 않아요
        <br />
        아이 · 어른 · 어르신에 따라 묶음이 달라져요
      </Note>
    </AddHome>
  )
}

function AddHome(props: { onBack: () => void; missing: boolean; onDone: () => Promise<void>; children: ReactNode }) {
  useBack(() => {
    props.onBack()
    return true
  })
  return (
    <Screen
      id="CMD1"
      head={<CmHead title="어떤 병으로 약을 먹나요" sub="고르지 않아도 돼요" onBack={props.onBack} />}
      bottom={
        <PickFoot
          label="다음"
          missing={props.missing}
          why="병을 하나 골라 주세요"
          onClick={() => void props.onDone()}
          side={{ label: '건너뛰기', onClick: props.onBack }}
        />
      }
    >
      {props.children}
    </Screen>
  )
}

/** 묶음 안 병 이름(CMD2) → 찾기(OP7s) → 목록에 없는 이름(OP7n) → 치료 상황(OP7q) */
export function ConditionSteps(props: StepProps) {
  const { list } = props
  const band = bandOf(list, props.birthYear)
  const at = 'group' in props.at ? props.at.group : ''
  const group = list.groups.find((g) => g.id === at)
  // 묶음에서 누른 병(아직 정하기 전). 이미 고른 병은 체크된 채 열린다
  const [before] = useState<CondItem[]>(() =>
    list.conditions.filter((x) => group?.conditions.includes(x.id) && has(props.conds, x)),
  )
  const [draft, setDraft] = useState(before)
  const [finding, setFinding] = useState(!group)
  /** 정한 병 가운데 치료 상황을 아직 안 물은 것 */
  const [asking, setAsking] = useState<{ queue: Cond[]; next: Picked } | null>(null)

  function has(conds: Cond[], item: CondItem) {
    return conds.some((c) => isSame(list, c, item))
  }

  /** 묶음에서 누른 것과 찾은 것(또는 적은 이름)을 함께 정한다 */
  function commit(found: { item?: CondItem; typed?: { name: string; note: CondNote } }) {
    // 이 묶음에서 체크를 푼 병은 뺀다
    const gone = before.filter((x) => !draft.includes(x))
    const conds = props.conds.filter((c) => !gone.some((x) => isSame(list, c, x)))
    const notes = { ...props.notes }
    const fresh: Cond[] = []
    for (const item of found.item ? [...draft, found.item] : draft) {
      if (has([...conds, ...fresh], item)) continue
      fresh.push({ name: item.name, year: props.newYear, ...(item.id ? { id: item.id } : {}) })
    }
    const typed = found.typed
    if (typed && ![...conds, ...fresh].some((c) => findKey(c.name) === findKey(typed.name))) {
      const c = { name: typed.name, year: props.newYear }
      fresh.push(c)
      if (typed.note.group) notes[noteKey(c)] = typed.note
    }
    const next = { conds: [...conds, ...fresh], notes }
    const queue = fresh.filter((c) => c.id && asksStage(list, band, c.id))
    if (queue.length) setAsking({ queue, next })
    else props.onDone(next)
  }

  if (asking) {
    const c = asking.queue[0]
    const go = (stage: Stage | null) => {
      const notes = stage ? { ...asking.next.notes, [noteKey(c)]: { stage } } : asking.next.notes
      const next = { ...asking.next, notes }
      if (asking.queue.length > 1) setAsking({ queue: asking.queue.slice(1), next })
      else props.onDone(next)
    }
    return <StageAsk key={noteKey(c)} name={c.name} onBack={() => setAsking(null)} onDone={go} />
  }
  if (finding)
    return (
      <ConditionFind
        list={list}
        birthYear={props.birthYear}
        within={group?.conditions}
        onBack={() => (group ? setFinding(false) : props.onClose())}
        onItem={(item) => commit({ item })}
        onTyped={(name, note) => commit({ typed: { name, note } })}
      />
    )
  return (
    <GroupPick
      title={group?.name ?? ''}
      items={(group?.conditions ?? []).flatMap((x) => list.conditions.find((c) => c.id === x) ?? [])}
      on={draft}
      empty={draft.length + before.length === 0}
      onToggle={(item) => setDraft((d) => (d.includes(item) ? d.filter((x) => x !== item) : [...d, item]))}
      onFind={() => setFinding(true)}
      onBack={props.onClose}
      onDone={() => commit({})}
    />
  )
}

function GroupPick(props: {
  title: string
  items: CondItem[]
  on: CondItem[]
  empty: boolean
  onToggle: (item: CondItem) => void
  onFind: () => void
  onBack: () => void
  onDone: () => void
}) {
  useBack(() => {
    props.onBack()
    return true
  })
  return (
    <Screen
      id="CMD2"
      head={<CmHead title={props.title} sub="여러 개 고를 수 있어요" onBack={props.onBack} />}
      bottom={
        <PickFoot
          label="이 병으로 하기"
          missing={props.empty}
          why="병을 하나 골라 주세요"
          focus="cond-names"
          onClick={props.onDone}
        />
      }
    >
      <GroupBody {...props} />
    </Screen>
  )
}

function GroupBody(props: {
  items: CondItem[]
  on: CondItem[]
  onToggle: (item: CondItem) => void
  onFind: () => void
}) {
  const id = useTestId('name')
  const none = useTestId('none')
  return (
    <>
      <SearchButton label="이 묶음에서 찾기" onClick={props.onFind} />
      <div className="cm-rows" id="cond-names">
        {props.items.map((c) => (
          <button
            key={c.id}
            className="cm-row slim"
            role="checkbox"
            aria-checked={props.on.includes(c)}
            data-testid={id}
            onClick={() => props.onToggle(c)}
          >
            <span className="cm-box" aria-hidden>
              {props.on.includes(c) && <CmIcon name="check" size={14} />}
            </span>
            <span className="cm-grow">
              <b>{c.name}</b>
              {others(c) && <small>{others(c)}</small>}
            </span>
          </button>
        ))}
      </div>
      <button className="cm-link" data-testid={none} onClick={props.onFind}>
        여기에 없어요 · 이름으로 찾기
      </button>
    </>
  )
}

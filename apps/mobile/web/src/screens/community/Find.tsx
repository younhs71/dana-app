import { useState } from 'react'
import { errorText } from '../../data/community/api'
import { findConditions } from '../../data/conditionFind'
import { findGroups } from '../../data/community/groupPick'
import type { CmGroup } from '../../data/community/groups'
import { useGroups, useMyConds } from '../../data/community/useGroups'
import {
  CmHead,
  countLine,
  FootButtons,
  GroupRow,
  NoticeCard,
  RowCard,
  SearchBox,
  SectionLabel,
} from '../../ui/community/parts'
import { Screen, Sheet } from '../../ui/kit'
import { pageOf, stateLine, useWant, waitingLine } from './ChatGroups'
import type { CmPage } from './pages'

const kindLine = (g: CmGroup) => (g.kind === 'patient' ? '환자끼리' : g.kind === 'family' ? '환자와 가족' : '14~19살')

/** CM1 모임 찾기 · CM1f 꽉 찬 모임(APP-CM1). 찾기는 받아 둔 병 목록으로 폰 안에서만 한다 */
export function FindGroups(props: { onBack: () => void; open: (page: CmPage) => void }) {
  const { list, failed, reload } = useGroups()
  const mine = useMyConds()
  const [word, setWord] = useState('')
  const [full, setFull] = useState<CmGroup | null>(null)
  const want = useWant(reload)
  const found = word.trim() ? findConditions(mine.list, word).map((h) => h.item.id) : null
  const at = list ? findGroups(list, mine, found) : { near: [], other: [] }
  const tap = (g: CmGroup) => {
    if (g.status === 'ready') return void want.toggle(g)
    if (!g.mine && g.full) return setFull(g)
    props.open(pageOf(g))
  }
  const rows = (groups: CmGroup[]) => (
    <RowCard>
      {groups.map((g) => (
        <GroupRow
          key={g.id}
          name={g.name}
          group={g}
          sub={
            g.status === 'ready'
              ? waitingLine(g, '아직 안 열렸어요')
              : (stateLine(g) ?? `${kindLine(g)} · ${countLine(g.members, g.now)}`)
          }
          state={
            g.status === 'ready' ? (g.want.mine ? 'wanted' : 'want') : g.mine ? 'joined' : g.full ? 'full' : 'open'
          }
          onClick={() => tap(g)}
        />
      ))}
    </RowCard>
  )
  return (
    <Screen
      id="CM1"
      head={<CmHead title="모임 찾기" onBack={props.onBack} />}
      bottom={
        list && (
          <div className="cm-foot">
            <button className="cm-row boxed" data-testid="CM1-ask" onClick={() => props.open({ at: 'ask' })}>
              <span className="cm-mark">＋</span>
              <span className="cm-grow">
                <b>내 병 모임이 없나요?</b>
                <small>요청하면 운영팀이 열어요</small>
              </span>
              <span className="cm-go">요청하기 ›</span>
            </button>
          </div>
        )
      }
    >
      <SearchBox label="병 이름 · 다른 이름 · 줄임말로 찾기" value={word} onChange={setWord} max={40} clear />
      {failed !== null && (
        <>
          <NoticeCard alert>{errorText(failed)}</NoticeCard>
          <button className="btn" data-testid="CM1-retry" onClick={() => void reload()}>
            다시 해 보기
          </button>
        </>
      )}
      {want.why && <NoticeCard alert>{want.why}</NoticeCard>}
      {at.near.length > 0 && (
        <>
          <SectionLabel>내 병 모임</SectionLabel>
          {rows(at.near)}
        </>
      )}
      {at.other.length > 0 && (
        <>
          <SectionLabel>다른 모임</SectionLabel>
          {rows(at.other)}
        </>
      )}
      {list && !at.near.length && !at.other.length && (
        <p className="cm-empty">{found ? '찾는 모임이 아직 없어요' : '아직 열린 모임이 없어요'}</p>
      )}
      {full && (
        <Sheet title="" label="대화방이 꽉 찼어요" screenId="CM1f" className="cm-sheet" onClose={() => setFull(null)}>
          <p className="cm-ask big">
            {full.name}
            <br />
            대화방이 지금 꽉 찼어요
          </p>
          <NoticeCard>
            <b>경험 나눔</b>은 바로 볼 수 있어요
            <br />새 대화방이 열리면 알려 드려요
            <p>
              기다리는 사람 {full.waiting}명 · {list?.wait_open_max}명이 되면 열려요
            </p>
          </NoticeCard>
          <FootButtons
            plain
            side={{ label: '그만두기', onClick: () => setFull(null) }}
            main={{ label: '들어가서 기다리기', onClick: () => props.open(pageOf(full)) }}
          />
        </Sheet>
      )}
    </Screen>
  )
}

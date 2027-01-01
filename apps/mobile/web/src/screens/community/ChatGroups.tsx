import { useState } from 'react'
import { shortWhen } from '../../app/time'
import { todayIso } from '../../data/store'
import { errorText } from '../../data/community/api'
import { chatGroups } from '../../data/community/groupPick'
import { setWant, type CmGroup } from '../../data/community/groups'
import { roomName } from '../../data/community/local'
import { useGroups, useMyConds } from '../../data/community/useGroups'
import { Chevron, countLine, GroupRow, NoticeCard } from '../../ui/community/parts'
import { IconTile } from '../../ui/colorIcons'
import { TestScope } from '../../ui/kit'
import type { CmPage } from './pages'

/** 멈춘 · 내보내진 모임도 줄은 남는다. 누르면 그 까닭이 보인다(CM11 · CM11b) */
export const stateLine = (g: CmGroup) =>
  g.mine?.status === 'muted'
    ? '글쓰기가 멈췄어요'
    : g.mine?.status === 'removed' || g.mine?.status === 'banned'
      ? '지금은 들어갈 수 없어요'
      : g.mine && !g.mine.seated
        ? '대화방 자리를 기다리고 있어요'
        : null

/** 모임 줄을 누르면 가는 곳 */
export function pageOf(g: CmGroup): CmPage {
  if (g.mine) return { at: g.mine.status === 'active' ? 'room' : 'held', id: g.id }
  return { at: 'entry', id: g.id }
}

/** 안 열린 모임의 [알림 받기]: 그 자리에서 켜고 끈다. 모임 번호만 서버로 간다 */
export function useWant(reload: () => Promise<void>) {
  const [why, setWhy] = useState('')
  const toggle = async (g: CmGroup) => {
    try {
      await setWant(g.id, !g.want.mine)
      setWhy('')
      await reload()
    } catch (e) {
      setWhy(errorText(e))
    }
  }
  return { why, toggle }
}

export const waitingLine = (g: CmGroup, close: string) => `${close} · ${g.want.count}명이 기다려요`

/** 대화 목록 아래의 모임 묶음(APP-C7, C7c · C7n · C7ct). 모임이 닫혀 있으면 ChatList가 그리지 않는다 */
export function ChatGroups(props: { open: (page: CmPage) => void }) {
  const { list, failed, reload } = useGroups()
  const mine = useMyConds()
  const want = useWant(reload)
  if (failed)
    return (
      <TestScope id="C7c">
        <div className="cm-list">
          <div className="cm-list-head">
            <h2>내 병 모임</h2>
          </div>
          <div className="cm-list-note">
            <NoticeCard>{errorText(failed)}</NoticeCard>
            <button className="btn" data-testid="C7c-retry" onClick={() => void reload()}>
              다시 해 보기
            </button>
          </div>
        </div>
      </TestScope>
    )
  if (!list || !list.band) return null
  const { everyone, joined, picks } = chatGroups(list, mine)
  const teen = list.band === 'teen'
  const none = mine.conds.length === 0
  return (
    <TestScope id={teen ? 'C7ct' : none ? 'C7n' : 'C7c'}>
      <div className="cm-list">
        <div className="cm-list-head">
          <h2>{everyone ? (teen ? '또래 방 · 내 병 모임' : '모두의 방 · 내 병 모임') : '내 병 모임'}</h2>
        </div>
        {everyone && (
          <GroupRow
            name={roomName(everyone)}
            group={everyone}
            at={shortWhen(everyone.mine?.last_at, todayIso())}
            unread={everyone.mine?.unread}
            sub={stateLine(everyone) ?? `${teen ? '14~19살 · ' : ''}${countLine(everyone.members, everyone.now)}`}
            why={
              everyone.mine
                ? undefined
                : teen
                  ? '또래끼리만 이야기해요 · 어른은 없어요'
                  : '누구나 이야기해요 · 병을 안 골라도 돼요'
            }
            state={everyone.mine ? 'open' : 'join'}
            onClick={() => props.open(pageOf(everyone))}
          />
        )}
        {joined.map((g) => (
          <GroupRow
            key={g.id}
            name={roomName(g)}
            group={g}
            at={shortWhen(g.mine?.last_at, todayIso())}
            unread={g.mine?.unread}
            sub={stateLine(g) ?? countLine(g.members, g.now)}
            state="open"
            onClick={() => props.open(pageOf(g))}
          />
        ))}
        {picks.map(({ group: g, why }) =>
          g.status === 'ready' ? (
            <GroupRow
              key={g.id}
              name={g.name}
              group={g}
              sub={waitingLine(g, '아직 열리지 않았어요')}
              why={why}
              state={g.want.mine ? 'wanted' : 'want'}
              onClick={() => void want.toggle(g)}
            />
          ) : (
            <GroupRow
              key={g.id}
              name={g.name}
              group={g}
              sub={countLine(g.members, g.now)}
              why={why}
              state="join"
              onClick={() => props.open(pageOf(g))}
            />
          ),
        )}
        {want.why && (
          <div className="cm-list-note">
            <NoticeCard alert>{want.why}</NoticeCard>
          </div>
        )}
        {none ? (
          <button className="cm-row" data-testid="C7n-pick" onClick={() => props.open({ at: 'conds' })}>
            <span className="cm-mark dashed">＋</span>
            <span className="cm-grow">
              <b>같은 병 사람들과 이야기해요</b>
              <small>병을 고르면 내 병 모임이 보여요</small>
            </span>
            <span className="cm-go">병 고르기 ›</span>
          </button>
        ) : (
          <button className="cm-row" data-testid="C7c-find" onClick={() => props.open({ at: 'find' })}>
            <IconTile name="search" />
            <span className="cm-grow">
              <b>다른 모임 찾기</b>
              <small>다른 묶음의 모임도 볼 수 있어요</small>
            </span>
            <Chevron />
          </button>
        )}
      </div>
    </TestScope>
  )
}

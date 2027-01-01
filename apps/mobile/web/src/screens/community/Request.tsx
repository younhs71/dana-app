import { useEffect, useState } from 'react'
import { errorText } from '../../data/community/api'
import { boardGroupFor } from '../../data/community/groupPick'
import { dropRequest, loadRequests, sendRequest, type GroupRequest } from '../../data/community/groups'
import { useGroups, useMyConds } from '../../data/community/useGroups'
import { sameCondition } from '../../data/conditionFind'
import { CmHead, countLine, GroupRow, Note, NoticeCard, RowCard, SectionLabel } from '../../ui/community/parts'
import { Screen, useFocusWhen } from '../../ui/kit'
import { pageOf } from './ChatGroups'
import { PickFoot } from './ConditionPick'
import type { CmNav } from './pages'

/** 한 병만의 모임 요청하기(APP-CM1r: CM1r → CM1w). 적은 병 이름은 여기서 [요청 보내기]를 누를 때만 서버로 간다 */
export function RequestGroup(props: CmNav & { toList: () => void }) {
  const mine = useMyConds()
  const { list } = useGroups()
  const [typed, setTyped] = useState<string | null>(null)
  const [nickname, setNickname] = useState('')
  const [asked, setAsked] = useState<GroupRequest[] | null>(null)
  const [sent, setSent] = useState<string | null>(null)
  const [why, setWhy] = useState('')
  const name = (typed ?? mine.conds[0]?.name ?? '').trim()
  const item = sameCondition(mine.list, name)
  const nameOf = (r: GroupRequest) =>
    r.typed_name || (mine.list.conditions.find((c) => c.id === r.condition_id)?.name ?? '고른 병')
  useEffect(() => {
    loadRequests()
      .then((r) => setAsked(r.requests))
      .catch((e) => setWhy(errorText(e)))
  }, [])
  const needName = list !== null && !list.profile
  // 병 이름을 먼저 넣어 둔 때만 첫 빈칸(모임에서 쓸 이름)으로. 적는 중에는 옮기지 않는다
  useFocusWhen('cm-ask-nick', needName && typed === null && Boolean(name) && !nickname)
  const lack =
    name.length < 2
      ? '병 이름을 적어 주세요'
      : needName && nickname.trim().length < 2
        ? '모임에서 쓸 이름을 적어 주세요'
        : ''
  const near = list && boardGroupFor(list, mine, name)

  async function send() {
    setWhy('')
    try {
      const r = await sendRequest({
        ...(item?.id ? { condition_id: item.id } : { typed_name: name }),
        ...(needName ? { nickname: nickname.trim() } : {}),
      })
      setAsked(r.requests)
      setSent(name)
    } catch (e) {
      setWhy(errorText(e))
    }
  }
  async function drop(r: GroupRequest) {
    try {
      await dropRequest(r.id)
      setAsked((a) => a?.filter((x) => x.id !== r.id) ?? null)
      if (sent === nameOf(r)) props.onBack()
    } catch (e) {
      setWhy(errorText(e))
    }
  }
  const nearCard = near && (
    <RowCard>
      <GroupRow
        name={sent ? near.name : '기다리는 동안'}
        group={near}
        sub={sent ? countLine(near.members, near.now) : `${near.name}에서 이야기할 수 있어요`}
        state="join"
        onClick={() => props.open(pageOf(near))}
      />
    </RowCard>
  )

  const mineNow = asked?.find((r) => nameOf(r) === sent)
  if (sent)
    return (
      <Screen
        id="CM1w"
        head={<CmHead title="모임 요청" onBack={props.onBack} />}
        bottom={
          <div className="cm-foot">
            <button className="btn" data-testid="CM1w-list" onClick={props.toList}>
              대화 목록으로
            </button>
          </div>
        }
      >
        <section className="cm-card">
          <p className="cm-ask big">
            {sent} 모임을
            <br />
            요청했어요
          </p>
          <NoticeCard>
            지금 <b>{mineNow?.waiting ?? 1}명</b>이 기다리고 있어요
          </NoticeCard>
          <p className="cm-note">운영팀이 보고 모임을 열면 알림으로 알려 드려요.</p>
          {mineNow && (
            <button className="cm-link" data-testid="CM1w-drop" onClick={() => void drop(mineNow)}>
              요청 거두기
            </button>
          )}
        </section>
        {why && <NoticeCard alert>{why}</NoticeCard>}
        {nearCard}
        <Note>요청은 대화 탭 › 다른 모임 찾기 › 요청하기에서 거둘 수 있어요</Note>
      </Screen>
    )
  return (
    <Screen
      id="CM1r"
      head={<CmHead title="모임 요청하기" sub="운영팀이 보고 열어요" onBack={props.onBack} />}
      bottom={
        <PickFoot
          label="요청 보내기"
          missing={Boolean(lack)}
          why={lack}
          focus={name.length < 2 ? 'cm-ask-name' : 'cm-ask-nick'}
          onClick={() => void send()}
        />
      }
    >
      {why && <NoticeCard alert>{why}</NoticeCard>}
      <label className="cm-field">
        어떤 병 모임인가요
        <input
          id="cm-ask-name"
          autoFocus={!name}
          data-testid="CM1r-name"
          maxLength={60}
          autoComplete="off"
          value={typed ?? mine.conds[0]?.name ?? ''}
          onChange={(e) => setTyped(e.target.value)}
        />
        {mine.conds.length > 0 && <small>내가 적어 둔 병 이름을 먼저 넣어 뒀어요. 고쳐도 돼요</small>}
      </label>
      {needName && (
        <label className="cm-field">
          모임에서 쓸 이름
          <input
            id="cm-ask-nick"
            data-testid="CM1r-nickname"
            maxLength={10}
            autoComplete="off"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
          />
        </label>
      )}
      <NoticeCard>
        모임이 열리면 알려 드려요.
        <br />
        요청에는 병 이름과 모임에서 쓸 이름만 운영팀에 전해져요.
      </NoticeCard>
      {nearCard}
      {!!asked?.length && (
        <>
          <SectionLabel>보낸 요청</SectionLabel>
          <RowCard>
            {asked.map((r) => (
              <div className="cm-row slim" key={r.id}>
                <span className="cm-grow">
                  <b>{nameOf(r)}</b>
                  <small>{r.status === 'opened' ? '모임이 열렸어요' : `${r.waiting}명이 기다려요`}</small>
                </span>
                <button className="cm-link" data-testid="CM1r-drop" onClick={() => void drop(r)}>
                  거두기
                </button>
              </div>
            ))}
          </RowCard>
        </>
      )}
    </Screen>
  )
}

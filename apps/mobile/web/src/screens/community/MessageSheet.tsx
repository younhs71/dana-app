import { useEffect, useState } from 'react'
import { now } from '../../app/clock'
import { errorText } from '../../data/community/api'
import {
  askPost,
  hidePerson,
  loadPerson,
  loadReacted,
  saveMessage,
  type RoomMessage,
  type RoomPerson,
  type RoomState,
} from '../../data/community/room'
import { CmIcon } from '../../ui/community/icons'
import { ActionRow, FootButtons, NoticeCard, PersonRow, ProfileCard } from '../../ui/community/parts'
import { ReactionPicker, REACTIONS, type ReactionId } from '../../ui/community/talk'
import { Chips, Sheet, TestScope } from '../../ui/kit'
import { personOf } from './Flow'
import { factsOf } from './Intro'

/** 시트 안에서 한 일의 결과: 되면 닫고, 안 되면 그 자리에 까닭 */
function useDo(close: () => void) {
  const [why, setWhy] = useState('')
  const run = (fn: () => Promise<unknown>) => async () => {
    try {
      await fn()
      close()
    } catch (e) {
      setWhy(errorText(e))
    }
  }
  return { run, note: why ? <NoticeCard alert>{why}</NoticeCard> : null }
}

/** 말을 길게 눌렀을 때(APP-CM9 남의 말 · CM9me 내 말). 운영팀 말에는 공감 · 답글 · 저장 · 진료 때 물어보기만 */
export function MessageSheet(props: {
  groupId: string
  m: RoomMessage
  who?: RoomPerson
  state: RoomState
  /** 쓸 수 있나(멈춤 · 읽기만이면 저장과 가리기만) */
  canWrite: boolean
  onClose: () => void
  reply: () => void
  edit: () => void
  reacted: () => void
  /** 진료 때 물어보기를 쓸 수 있는 폰에서만 */
  askVisit?: () => void
  /** 내 말을 경험글로 옮긴다 */
  write: () => void
  asked: () => void
  report: () => void
  /** 내보내기 추천 */
  vote: () => void
}) {
  const { m, who, state, onClose, canWrite } = props
  const { run, note } = useDo(onClose)
  const [sure, setSure] = useState(false)
  const total = Object.values(m.reactions).reduce((a, b) => a + (b ?? 0), 0)
  const minutes = state.room?.edit_min ?? 0
  const canEdit = m.kind !== 'sticker' && now() - new Date(m.at).getTime() < minutes * 60_000
  if (who?.me)
    return (
      <TestScope id="CM9me">
        <Sheet className="cm-sheet" title={sure ? '이 말을 지울까요?' : ''} label="내 말" onClose={onClose}>
          {note}
          {sure ? (
            <>
              <p className="cm-plain">모두에게서 지워지고 되돌릴 수 없어요</p>
              <FootButtons
                plain
                side={{ label: '그만두기', onClick: onClose }}
                main={{ label: '지우기', onClick: run(() => state.remove(m.id)) }}
              />
            </>
          ) : (
            <div>
              {canWrite && <ActionRow icon="reply" name="reply" title="답글 달기" onClick={props.reply} />}
              {canWrite && m.kind !== 'sticker' && (
                <ActionRow
                  icon="up"
                  name="write"
                  title="경험글로 남기기"
                  sub="경험 나눔에 오래 남아요"
                  onClick={props.write}
                />
              )}
              {total > 0 && (
                <ActionRow
                  icon="heart"
                  name="reacted"
                  title="공감한 사람 보기"
                  sub={`${total}명`}
                  onClick={props.reacted}
                />
              )}
              {canWrite && canEdit && (
                <ActionRow
                  icon="pencil"
                  name="edit"
                  title="고치기"
                  sub={`보낸 지 ${minutes}분 안에만`}
                  onClick={props.edit}
                />
              )}
              <ActionRow
                icon="trash"
                name="remove"
                title="지우기"
                sub="모두에게서 지워져요"
                onClick={() => setSure(true)}
              />
            </div>
          )}
        </Sheet>
      </TestScope>
    )
  return (
    <TestScope id="CM9">
      <Sheet className="cm-sheet" title="" label="이 말에 할 수 있는 것" onClose={onClose}>
        {note}
        {canWrite && <ReactionPicker value={m.mine} onPick={(code) => void run(() => state.react(m.id, code))()} />}
        <div>
          {canWrite && (
            <ActionRow icon="reply" name="reply" title="답글 달기" sub="원래 말이 위에 붙어요" onClick={props.reply} />
          )}
          {props.askVisit && m.kind !== 'sticker' && (
            <ActionRow
              icon="fileplus"
              name="visit"
              title="진료 때 물어보기"
              sub="의사에게 물어볼 것에 담아요 · 모임에는 안 보여요"
              onClick={props.askVisit}
            />
          )}
          <ActionRow
            icon="bookmark"
            name="save"
            title={m.saved ? '저장 빼기' : '저장하기'}
            sub={m.saved ? undefined : '내 저장함에 모여요'}
            onClick={run(async () => {
              await saveMessage(props.groupId, m.id, !m.saved)
              await state.reload()
            })}
          />
          {who && !who.left && canWrite && m.kind !== 'sticker' && (
            <ActionRow
              icon="up"
              name="ask"
              title="글로 남겨 주세요"
              sub={`${who.nickname} 님에게 부탁해요`}
              onClick={run(async () => {
                await askPost(props.groupId, m.id)
                props.asked()
              })}
            />
          )}
          {who && (
            <>
              <ActionRow icon="flag" name="report" title="신고하기" sub="운영팀만 봐요" onClick={props.report} />
              <ActionRow
                icon="hide"
                name="hide"
                title="이 사람 가리기"
                sub="나에게만 안 보여요"
                onClick={run(async () => {
                  await hidePerson(props.groupId, who.id, true)
                  await state.reload()
                })}
              />
              {canWrite && !who.left && <ActionRow icon="out" name="vote" title="내보내기 추천" onClick={props.vote} />}
            </>
          )}
        </div>
      </Sheet>
    </TestScope>
  )
}

/** 공감한 사람(APP-CM9r). 가린 사람은 숫자에만 든다 */
export function ReactedSheet(props: {
  groupId: string
  messageId: string
  onClose: () => void
  onPerson: (ref: string) => void
}) {
  const [got, setGot] = useState<Awaited<ReturnType<typeof loadReacted>> | null>(null)
  const [why, setWhy] = useState('')
  const [only, setOnly] = useState<ReactionId | 'all'>('all')
  useEffect(() => {
    loadReacted(props.groupId, props.messageId).then(setGot, (e: unknown) => setWhy(errorText(e)))
  }, [props.groupId, props.messageId])
  const total = Object.values(got?.counts ?? {}).reduce((a, b) => a + (b ?? 0), 0)
  return (
    <TestScope id="CM9r">
      <Sheet className="cm-sheet" title={got ? `공감한 사람 ${total}명` : '공감한 사람'} onClose={props.onClose}>
        {why && <NoticeCard alert>{why}</NoticeCard>}
        {got && (
          <>
            <Chips
              className="cm-chips"
              options={[
                { value: 'all' as const, label: `모두 ${total}` },
                ...REACTIONS.filter((r) => got.counts[r.id]).map((r) => ({
                  value: r.id,
                  label: (
                    <span aria-label={`${r.label} ${got.counts[r.id]}명`}>
                      <CmIcon name={r.icon} size={14} /> {got.counts[r.id]}
                    </span>
                  ),
                })),
              ]}
              value={only}
              onChange={setOnly}
            />
            <div>
              {got.people
                .filter((p) => only === 'all' || p.code === only)
                .map((p) => (
                  <PersonRow
                    key={p.id}
                    person={personOf(p)}
                    me={p.me}
                    right={<CmIcon name={REACTIONS.find((r) => r.id === p.code)!.icon} size={18} />}
                    onClick={() => props.onPerson(p.id)}
                  />
                ))}
            </div>
          </>
        )}
      </Sheet>
    </TestScope>
  )
}

/** 사람 소개(APP-CM4c). '보여요'로 켠 칸만 온다 */
export function PersonSheet(props: {
  groupId: string
  personId: string
  onClose: () => void
  /** 가리기를 바꾼 뒤 */
  changed: () => Promise<void>
  editMine: () => void
  /** 글쓰기를 멈추는 추천 수 */
  votes: number
  report: () => void
  /** 추천할 수 있을 때만 */
  vote?: (p: RoomPerson) => void
}) {
  const [p, setP] = useState<RoomPerson | null>(null)
  const [failed, setFailed] = useState('')
  const { run, note } = useDo(props.onClose)
  useEffect(() => {
    loadPerson(props.groupId, props.personId).then(setP, (e: unknown) => setFailed(errorText(e)))
  }, [props.groupId, props.personId])
  return (
    <TestScope id="CM4c">
      <Sheet className="cm-sheet cm-person-sheet" title="" label="사람 소개" onClose={props.onClose}>
        {failed && <NoticeCard alert>{failed}</NoticeCard>}
        {note}
        {p && (
          <>
            <ProfileCard person={personOf(p)} intro={p.intro} facts={factsOf({ shown: p.shown ?? {} })} left={p.left} />
            <div>
              {p.me ? (
                <ActionRow name="edit" title="내 이름과 소개 고치기" chevron onClick={props.editMine} />
              ) : (
                <>
                  <ActionRow name="report" title="신고하기" sub="운영팀만 봐요" onClick={props.report} />
                  <ActionRow
                    name="hide"
                    title={p.hidden ? '다시 보기' : '이 사람 가리기'}
                    sub={p.hidden ? '이 사람의 말이 다시 보여요' : '나에게만 안 보여요. 다시 누르면 보여요'}
                    onClick={run(async () => {
                      await hidePerson(props.groupId, p.id, !p.hidden)
                      await props.changed()
                    })}
                  />
                  {props.vote && !p.left && (
                    <ActionRow
                      name="vote"
                      title="내보내기 추천"
                      sub={`${props.votes}명이 추천하면 글쓰기가 멈춰요`}
                      onClick={() => props.vote!(p)}
                    />
                  )}
                </>
              )}
            </div>
          </>
        )}
      </Sheet>
    </TestScope>
  )
}

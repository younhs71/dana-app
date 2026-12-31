import { useEffect, useRef, useState } from 'react'
import { errorText } from '../../data/community/api'
import {
  CELL_MAX,
  CELLS,
  editPost,
  EMPTY,
  keepDraft,
  keptDraft,
  namesHospital,
  TITLE_MAX,
  TOPICS,
  writePost,
  type Draft,
  type PostFull,
} from '../../data/community/posts'
import { loadProfile } from '../../data/community/groups'
import { newId } from '../../data/store'
import { CmHead, NoticeCard } from '../../ui/community/parts'
import { Chips, Screen } from '../../ui/kit'
import { PickFoot } from './ConditionPick'

/** 새 글(빈 값) · 대화에서 옮기는 글(from = 내가 쓴 말) · 고치기(edit) */
export type Writing = { from?: { id: string; text: string }; edit?: PostFull }

const pick = (p: PostFull): Draft => ({
  title: p.title,
  situation: p.situation,
  tried: p.tried,
  outcome: p.outcome,
  again: p.again,
  topic: p.topic,
  audience: p.audience,
})

/** 겪은 이야기 쓰기(APP-CM12w)와 경험글로 남기기(APP-CM12). 쓰다 만 글은 이 폰에만 남는다 */
export function WritePost(props: { gid: string; writing: Writing; onBack: () => void; posted: (p: PostFull) => void }) {
  const { from, edit } = props.writing
  const src = from?.id ?? null
  const id = from ? 'CM12' : 'CM12w'
  const [postId] = useState(() => edit?.id ?? newId())
  const [d, setD] = useState<Draft>(() =>
    edit ? pick(edit) : (keptDraft(src) ?? { ...EMPTY, tried: from?.text ?? '' }),
  )
  const [why, setWhy] = useState('')
  const [asked, setAsked] = useState(false)
  const [busy, setBusy] = useState(false)
  // 알림은 긴 화면의 맨 아래에 있어 보이는 곳까지 데려간다
  const told = useRef<HTMLDivElement>(null)
  useEffect(() => void told.current?.scrollIntoView?.({ block: 'center' }), [asked, why])
  // '누가 볼까요'는 환자에게만 보이는 칸
  const [patient, setPatient] = useState(edit?.role === 'patient')
  useEffect(() => {
    if (edit) return
    loadProfile().then(
      (p) => setPatient(p.role === 'patient'),
      () => undefined,
    )
  }, [edit])
  const put = (next: Partial<Draft>) => {
    const now = { ...d, ...next }
    setD(now)
    setWhy('')
    setAsked(false)
    if (!edit) keepDraft(src, now)
  }
  const empty = CELLS.slice(0, 3).find((c) => !d[c.id].trim())
  const lack = !d.title.trim()
    ? '제목을 적어 주세요'
    : empty
      ? `'${empty.label}' 칸을 적어 주세요`
      : !d.topic
        ? '주제를 하나 골라 주세요'
        : ''
  async function submit() {
    if (busy) return
    const all = [d.title, ...CELLS.map((c) => d[c.id])].join('\n')
    if (!asked && namesHospital(all)) return setAsked(true)
    setBusy(true)
    try {
      const p = edit ? await editPost(props.gid, edit.id, d) : await writePost(props.gid, postId, d, src)
      if (!edit) keepDraft(src, null)
      props.posted(p)
    } catch (e) {
      setWhy(errorText(e))
      setBusy(false)
    }
  }
  return (
    <Screen
      id={id}
      head={
        <CmHead
          title={edit ? '겪은 이야기 고치기' : from ? '경험글로 남기기' : '겪은 이야기 쓰기'}
          sub={from ? '내가 쓴 말만 가져왔어요' : '네 칸을 채우면 글이 돼요'}
          onBack={props.onBack}
        />
      }
      bottom={
        <PickFoot
          label={asked ? '그대로 올리기' : edit ? '고쳐서 올리기' : '올리기'}
          missing={Boolean(lack)}
          why={lack}
          focus={!d.title.trim() ? 'cm-w-title' : empty ? `cm-w-${empty.id}` : 'cm-w-topic'}
          onClick={() => void submit()}
        />
      }
    >
      <label className="cm-cell">
        제목
        <input
          id="cm-w-title"
          autoFocus={!d.title}
          className="cm-text"
          data-testid={`${id}-title`}
          maxLength={TITLE_MAX}
          autoComplete="off"
          placeholder="한 줄로 적어 주세요"
          value={d.title}
          onChange={(e) => put({ title: e.target.value })}
        />
      </label>
      {CELLS.map((c) => (
        <label key={c.id} className="cm-cell">
          {c.label}
          <textarea
            id={`cm-w-${c.id}`}
            className="cm-text cm-grows"
            data-testid={`${id}-${c.id}`}
            rows={1}
            maxLength={CELL_MAX}
            placeholder={c.hint}
            value={d[c.id]}
            onChange={(e) => put({ [c.id]: e.target.value })}
          />
        </label>
      ))}
      <h2 className="cm-sub-head">주제 하나 고르기</h2>
      <Chips
        id="cm-w-topic"
        name="topic"
        className="cm-chips"
        options={TOPICS.map((t) => ({ value: t.id, label: t.short }))}
        value={d.topic}
        onChange={(topic) => put({ topic })}
      />
      {patient && (
        <>
          <h2 className="cm-sub-head">누가 볼까요</h2>
          <Chips
            name="who"
            className="cm-chips"
            options={[
              { value: 'all' as const, label: '모임 사람 모두' },
              { value: 'patient' as const, label: '환자끼리만' },
            ]}
            value={d.audience}
            onChange={(audience) => put({ audience })}
          />
        </>
      )}
      {asked ? (
        <div ref={told}>
          <NoticeCard alert>
            <b>병원 이름이 들어 있어요</b> · 지우고 올릴까요?
          </NoticeCard>
        </div>
      ) : (
        <p className="cm-plain">묶음 · 환자인지 가족인지는 다나가 붙여요 · 약 이름과 용량은 적지 않아요</p>
      )}
      {why && (
        <div ref={told}>
          <NoticeCard alert>{why}</NoticeCard>
        </div>
      )}
    </Screen>
  )
}

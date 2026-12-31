import { useState } from 'react'
import { newId } from '../../data/store'
import { CM_CATS, getSupport, MAX_BODY, type Ticket } from '../../data/support'
import { CmIcon } from '../../ui/community/icons'
import { CmHead, Note, NoticeCard } from '../../ui/community/parts'
import { Chips, Screen, useFocusWhen } from '../../ui/kit'
import { PickFoot } from './ConditionPick'

export type TeamCat = (typeof CM_CATS)[number]['id']

/** 운영팀에 묻기(APP-CM8q). 지금 있는 묻고 답하기에 모임 이름을 붙여 보낸다 */
export function AskTeam(props: {
  group: { id: string; name: string }
  cat: TeamCat | null
  onBack: () => void
  sent: (t: Ticket) => void
}) {
  const [cat, setCat] = useState(props.cat)
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [why, setWhy] = useState('')
  useFocusWhen('cm-team-body', cat !== null && !body)
  const lack = !cat ? '무엇에 대한 것인지 골라 주세요' : !body.trim() ? '물을 말을 적어 주세요' : ''
  async function send() {
    if (busy) return
    setBusy(true)
    try {
      props.sent(
        await getSupport().create({
          id: newId(),
          message_id: newId(),
          kind: 'question',
          category: cat!,
          body: body.trim(),
          cm_group_id: props.group.id,
        }),
      )
    } catch {
      setWhy('보내지 못했어요. 내용을 줄이고 다시 눌러 주세요')
      setBusy(false)
    }
  }
  return (
    <Screen
      id="CM8q"
      head={<CmHead title="운영팀에 묻기" sub="운영팀만 봐요" onBack={props.onBack} />}
      bottom={
        <PickFoot
          label="운영팀에 보내기"
          missing={Boolean(lack)}
          why={lack}
          focus={cat ? 'cm-team-body' : 'cm-team-cat'}
          onClick={() => void send()}
        />
      }
    >
      <div className="cm-row person card-line">
        <span className="cm-mark small">
          <CmIcon name="people" size={22} />
        </span>
        <span className="cm-grow">
          <small>어느 모임에서 묻나요</small>
          <b>{props.group.name}</b>
        </span>
      </div>
      <Chips
        id="cm-team-cat"
        className="cm-chips"
        options={CM_CATS.map((c) => ({ value: c.id, label: c.label }))}
        value={cat}
        onChange={setCat}
      />
      <label className="cm-field">
        물을 말
        <textarea
          id="cm-team-body"
          data-testid="CM8q-body"
          maxLength={MAX_BODY}
          placeholder="무엇이 궁금한지 적어 주세요"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      {why && <NoticeCard alert>{why}</NoticeCard>}
      <Note>
        모임 이름과 내 모임 이름이 같이 전해져요
        <br />
        답은 더보기 › 묻고 답하기에 와요
      </Note>
    </Screen>
  )
}

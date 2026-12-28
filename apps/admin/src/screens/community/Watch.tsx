import { useEffect, useState } from 'react'
import {
  getWatch,
  okRoom,
  passOn,
  pauseRoom,
  readRoom,
  sayRoom,
  seenCheck,
  type RoomWords,
  type Watch as All,
} from '../../api/communityOps'
import { mdhm } from '../../data/format'
import { Reason } from '../../shell/Reason'
import { SortTable } from '../../shell/SortTable'
import { Frame, Line, Stats } from './Frame'
import { Said } from './Said'
import { list, useAct, useLoad } from './shared'

const STATE = { urgent: '급함', look: '살펴보기', quiet: '조용함' } as const
const TONE = { urgent: 'a-chip is-bad', look: 'a-chip', quiet: 'a-chip is-ok' } as const
const SYSTEM: Record<string, string> = { join: '님이 들어왔어요', rename: '(으)로 이름을 바꿨어요' }

/** 대화 보기. 여는 것부터 접속 기록에 남아 단추를 눌러야 열린다 */
function Words({ id, go }: { id: string; go: (to: string) => void }) {
  const [words, setWords] = useState<RoomWords | null>(null)
  const [text, setText] = useState('')
  const [reason, setReason] = useState('')
  const [pick, setPick] = useState<string | null>(null)
  const say = useAct<RoomWords>(setWords)
  const more = useAct<RoomWords>((r) =>
    setWords((old) => (old ? { ...r, room: old.room, messages: [...r.messages, ...old.messages] } : r)),
  )
  const pass = useAct<{ case_id: string }>((r) => go(`/community/cases/${r.case_id}`))
  if (!words)
    return (
      <>
        <button
          type="button"
          className="a-btn-dark a-btn-pad"
          disabled={more.busy}
          onClick={() => more.act(() => readRoom(id), '')}
        >
          대화 보기
        </button>
        <span className="a-note">누가 언제 열었는지 접속 기록에 남아요</span>
        <Said msg="" error={more.error} />
      </>
    )
  return (
    <>
      {words.more && (
        <button
          type="button"
          className="a-btn-outline a-btn-pad"
          disabled={more.busy}
          onClick={() => more.act(() => readRoom(id, words.messages[0].seq), '')}
        >
          앞의 대화 더 보기
        </button>
      )}
      <ol className="a-line-list" aria-label="대화">
        {words.messages.map((m) => (
          <li key={m.id} className="a-msg" data-author={m.kind === 'operator' ? 'operator' : undefined}>
            <span className="a-msg-meta">
              {m.kind === 'operator' ? '다나 운영팀' : m.nickname || '나간 사람'} · {mdhm(m.at)}
              {m.folded && ' · 접음'}
            </span>
            <span>
              {m.gone
                ? '지운 말'
                : m.kind === 'sticker'
                  ? '이모티콘'
                  : m.kind === 'system'
                    ? (SYSTEM[m.text] ?? m.text)
                    : m.text}
            </span>
            {!m.gone && m.nickname && m.kind !== 'system' && m.kind !== 'operator' && (
              <span>
                <button
                  type="button"
                  className="a-link a-link-btn"
                  aria-pressed={pick === m.id}
                  onClick={() => setPick(pick === m.id ? null : m.id)}
                >
                  검토로 넘기기
                </button>
              </span>
            )}
            {pick === m.id && (
              <>
                <Reason value={reason} set={setReason} chips={['살펴볼 말', '판매가 의심됨', '다툼']} />
                <button
                  type="button"
                  className="a-btn-dark a-btn-pad"
                  disabled={pass.busy || !reason.trim()}
                  onClick={() => pass.act(() => passOn(id, m.id, reason), '')}
                >
                  이 말을 검토로
                </button>
                <Said msg="" error={pass.error} />
              </>
            )}
          </li>
        ))}
        {words.messages.length === 0 && <li className="a-empty">아직 대화가 없어요</li>}
      </ol>
      <label className="a-field">
        &lsquo;다나 운영팀&rsquo; 이름으로 한마디
        <textarea
          className="a-textarea a-textarea-sm"
          maxLength={500}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <button
        type="button"
        className="a-btn-dark a-btn-pad"
        disabled={say.busy || !text.trim()}
        onClick={async () => {
          if (await say.act(() => sayRoom(id, text.trim()), '보냈어요.')) setText('')
        }}
      >
        보내기
      </button>
      <Said msg={say.msg} error={say.error} />
    </>
  )
}

/** ADM-CMA2 살펴보기(관리자 와이어프레임 ⑯-2). 글의 내용은 '대화 보기'를 눌러야만 온다 */
export function Watch({ room, go }: { room: string | null; go: (to: string) => void }) {
  const { data, set, failed, load } = useLoad(getWatch)
  const { busy, msg, error, act } = useAct<All>(set)
  const [reason, setReason] = useState('')
  useEffect(() => {
    const t = window.setInterval(load, 60_000)
    return () => window.clearInterval(t)
  }, [load])
  const now = data?.rooms.find((r) => r.id === room)
  const paused = now?.status === 'paused'
  return (
    <Frame path="/community/watch" note="신호가 온 대화방부터 봐요" go={go} failed={failed}>
      {data && (
        <Stats
          items={[
            ['대화방', data.rooms.length],
            [
              '급함',
              data.rooms.filter((r) => r.state === 'urgent').length,
              data.rooms.some((r) => r.state === 'urgent'),
            ],
            ['살펴볼 사람', data.people.length, data.people.length > 0],
            ['오늘 걸러진 말', data.rooms.reduce((n, r) => n + r.blocked, 0)],
          ]}
        />
      )}
      <div className="a-cols">
        <section className="a-panel a-col a-col-wide" aria-label="대화방">
          <SortTable
            rows={data?.rooms}
            cols={[
              { label: '대화방', by: (r) => `${r.group} ${r.no}` },
              { label: '사람', by: (r) => r.people },
              { label: '오늘 말', by: (r) => r.messages },
              { label: '걸러진 말', by: (r) => r.blocked },
              { label: '신고', by: (r) => r.reports },
              { label: '상태', by: (r) => ['urgent', 'look', 'quiet'].indexOf(r.state) },
            ]}
            status={(r) => STATE[r.state]}
            empty="열린 대화방이 없어요"
            emptyClass="a-empty"
          >
            {(r, _i, no) => (
              <tr key={r.id} aria-selected={r.id === room}>
                {no}
                <td>
                  <button
                    type="button"
                    className="a-link a-link-btn"
                    onClick={() => go(`/community/watch/${encodeURIComponent(r.id)}`)}
                  >
                    {r.group} · {r.no}
                  </button>
                  {r.band === 'teen' && <span className="a-note"> 또래</span>}
                  {r.status === 'paused' && <span className="a-note"> 잠깐 멈춤</span>}
                </td>
                <td>{r.people}</td>
                <td>{r.messages}</td>
                <td>{r.blocked}</td>
                <td>{r.reports}</td>
                <td>
                  <span className={TONE[r.state]}>{STATE[r.state]}</span>
                </td>
              </tr>
            )}
          </SortTable>
          <h2 className="a-h2">살펴볼 사람</h2>
          {data?.people.length === 0 && <span className="a-note">지난 7일에 살펴볼 사람이 없어요</span>}
          <ul className="a-line-list">
            {data?.people.map((p) => (
              <Line
                key={`${p.nickname}-${p.alias}`}
                title={`${p.nickname}${p.alias ? ` · ${p.alias}` : ''}`}
                sub={[p.group, list(p.kinds)].filter(Boolean).join(' · ')}
              />
            ))}
          </ul>
          {!!data?.checks.length && (
            <>
              <h2 className="a-h2">자동 점검 보고</h2>
              <ul className="a-line-list">
                {data.checks.map((c) => {
                  const r = data.rooms.find((x) => x.id === c.room_id)
                  return (
                    <Line
                      key={c.id}
                      title={`${r ? `${r.group} ${r.no}` : '닫은 대화방'} · ${mdhm(c.from)}~${mdhm(c.to)}`}
                      sub={`${c.summary} · ${c.worry ? `걱정되는 말 ${c.worry}개` : '걱정되는 말 없음'}`}
                    >
                      <button
                        type="button"
                        className="a-btn-outline a-btn-pad"
                        disabled={busy}
                        onClick={() => act(() => seenCheck(c.id), '본 것으로 했어요.')}
                      >
                        봤어요
                      </button>
                    </Line>
                  )
                })}
              </ul>
            </>
          )}
          {!now && <Said msg={msg} error={error} />}
          {data && !data.autocheck && (
            <span className="a-note">자동 점검(하루 4번)은 꺼 두었어요. 숫자와 신호만 봐요</span>
          )}
        </section>
        <section className="a-panel a-col" aria-label="고른 대화방">
          {now ? (
            <>
              <h2 className="a-h2">
                {now.group} · 대화방 {now.no}
              </h2>
              <Reason value={reason} set={setReason} chips={['다툼', '판매 글', '풀렸어요']} />
              <div className="a-btns">
                <button
                  type="button"
                  className="a-btn-outline a-btn-pad"
                  disabled={busy || !reason.trim()}
                  onClick={async () => {
                    const said = paused ? '다시 열었어요.' : '모두 읽기만 할 수 있어요.'
                    if (await act(() => pauseRoom(now.id, !paused, reason), said)) setReason('')
                  }}
                >
                  {paused ? '대화방 다시 열기' : '대화방 잠깐 멈춤'}
                </button>
                <button
                  type="button"
                  className="a-btn-outline a-btn-pad"
                  disabled={busy}
                  onClick={() => act(() => okRoom(now.id), '본 것으로 했어요. 새 신호가 오면 다시 떠요.')}
                >
                  문제 없음
                </button>
              </div>
              <Said msg={msg} error={error} />
              <Words key={now.id} id={now.id} go={go} />
            </>
          ) : (
            <span className="a-note">왼쪽에서 대화방을 골라 주세요</span>
          )}
        </section>
      </div>
    </Frame>
  )
}

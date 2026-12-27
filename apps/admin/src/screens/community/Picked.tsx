import { useCallback, useState } from 'react'
import { foldPost, getPosts, pickPosts, type OpsPost, type Posts } from '../../api/communityOps'
import { md } from '../../data/format'
import { Reason } from '../../shell/Reason'
import { SortTable } from '../../shell/SortTable'
import { Frame, Line } from './Frame'
import { Said } from './Said'
import { TOPIC, useAct, useLoad } from './shared'

/** ADM-CMA6 고른 글(관리자 와이어프레임 ⑯-6). 큰 묶음마다 정한 수까지 경험 나눔 맨 위에 보인다 */
export function Picked({ go }: { go: (to: string) => void }) {
  const [board, setBoard] = useState('')
  const [topic, setTopic] = useState('')
  const { data, failed, load } = useLoad(useCallback(() => getPosts(board, topic), [board, topic]))
  const { busy, msg, error, act, clear } = useAct<Posts>(load)
  const [now, setNow] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const one = data?.posts.find((p) => p.id === now)
  const top = (id: string) =>
    (data?.posts ?? []).filter((p) => p.board_id === id && p.picked !== null).sort((a, b) => a.picked! - b.picked!)
  const mine = one ? top(one.board_id) : []
  const put = (p: OpsPost, ids: string[], said: string) => act(() => pickPosts(p.board_id, ids), said)
  return (
    <Frame path="/community/picked" note="도움이 된 글을 맨 위에 올려요" go={go} failed={failed}>
      <div className="a-filters">
        <select className="a-select" aria-label="큰 묶음" value={board} onChange={(e) => setBoard(e.target.value)}>
          <option value="">모든 묶음</option>
          {data?.boards.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <select className="a-select" aria-label="주제" value={topic} onChange={(e) => setTopic(e.target.value)}>
          <option value="">모든 주제</option>
          {Object.entries(TOPIC).map(([k, w]) => (
            <option key={k} value={k}>
              {w}
            </option>
          ))}
        </select>
        <span className="a-note">글을 연 것은 접속 기록에 남아요</span>
      </div>
      <Said msg={msg} error={error} />
      <div className="a-cols">
        <section className="a-panel a-col" aria-label="글">
          <SortTable
            rows={data?.posts}
            cols={[
              { label: '맨 위', by: (p) => p.picked },
              { label: '큰 묶음', by: (p) => p.board },
              { label: '제목', by: (p) => p.title },
              { label: '도움', by: (p) => p.helped },
              { label: '나도', by: (p) => p.tried },
              { label: '댓글', by: (p) => p.comments },
              { label: '쓴 날', by: (p) => p.at },
            ]}
            empty="아직 글이 없어요"
            emptyClass="a-empty"
          >
            {(p, _i, no) => (
              <tr key={p.id} aria-selected={p.id === now}>
                {no}
                <td>{p.picked ?? '—'}</td>
                <td>{p.board}</td>
                <td>
                  <button
                    type="button"
                    className="a-link a-link-btn"
                    onClick={() => {
                      clear()
                      setNow(p.id)
                    }}
                  >
                    {p.title}
                  </button>
                  {p.folded && <span className="a-chip is-bad">가림</span>}
                </td>
                <td>{p.helped}</td>
                <td>{p.tried}</td>
                <td>{p.comments}</td>
                <td>{md(p.at)}</td>
              </tr>
            )}
          </SortTable>
        </section>
        <section className="a-panel a-col" aria-label="고른 글">
          {one && data ? (
            <>
              <h2 className="a-h2">{one.title}</h2>
              <span className="a-note">
                {[one.board, TOPIC[one.topic], one.nickname, one.patients_only && '환자끼리']
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <p className="a-pre">{one.text}</p>
              <div className="a-btns">
                {one.picked === null ? (
                  <button
                    type="button"
                    className="a-btn-dark a-btn-pad"
                    disabled={busy || one.folded || mine.length >= data.picked_max}
                    onClick={() => put(one, [...mine.map((p) => p.id), one.id], '맨 위에 올렸어요.')}
                  >
                    맨 위에 올리기
                  </button>
                ) : (
                  <button
                    type="button"
                    className="a-btn-outline a-btn-pad"
                    disabled={busy}
                    onClick={() =>
                      put(
                        one,
                        mine.filter((p) => p.id !== one.id).map((p) => p.id),
                        '맨 위에서 뺐어요.',
                      )
                    }
                  >
                    맨 위에서 빼기
                  </button>
                )}
              </div>
              {one.picked === null && mine.length >= data.picked_max && (
                <span className="a-note">큰 묶음마다 {data.picked_max}개까지예요. 하나를 빼면 올릴 수 있어요</span>
              )}
              <h3 className="a-h2-sm">{one.board} 맨 위 차례</h3>
              <ol className="a-line-list">
                {mine.map((p, i) => (
                  <Line key={p.id} title={p.title}>
                    <button
                      type="button"
                      className="a-link a-link-btn"
                      aria-label={`${p.title} 위로`}
                      disabled={busy || i === 0}
                      onClick={() => {
                        const ids = mine.map((x) => x.id)
                        ids.splice(i - 1, 2, ids[i], ids[i - 1])
                        void put(p, ids, '차례를 바꿨어요.')
                      }}
                    >
                      위로
                    </button>
                  </Line>
                ))}
                {mine.length === 0 && <li className="a-note">아직 고른 글이 없어요</li>}
              </ol>
              <Reason value={reason} set={setReason} chips={['개인정보', '광고', '다시 보임']} />
              <button
                type="button"
                className="a-btn-outline a-btn-pad"
                disabled={busy || !reason.trim()}
                onClick={async () => {
                  const said = one.folded ? '다시 보여요.' : '가렸어요. 다른 사람에게 안 보여요.'
                  if (await act(() => foldPost(one.id, !one.folded, reason), said)) setReason('')
                }}
              >
                {one.folded ? '다시 보이기' : '이 글 가리기'}
              </button>
            </>
          ) : (
            <span className="a-note">왼쪽에서 글을 골라 주세요</span>
          )}
        </section>
      </div>
    </Frame>
  )
}

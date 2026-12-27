import { useEffect, useState } from 'react'
import {
  decideCase,
  getCases,
  readCase,
  type Cases as All,
  type CaseState,
  type CaseView,
  type Decide,
} from '../../api/communityOps'
import { md, mdhm } from '../../data/format'
import { Reason } from '../../shell/Reason'
import { SortTable } from '../../shell/SortTable'
import { Frame, Stats } from './Frame'
import { Said } from './Said'
import { REASON, useAct, useLoad } from './shared'

const STATE: Record<CaseState, string> = {
  muted: '쓰기 멈춤',
  waiting: '검토 대기',
  none: '잘못 없음',
  hide: '글만 가림',
  remove: '내보냄',
  ban: '다시 못 들어옴',
  done: '처리함',
}
const KIND: Record<string, string> = {
  message: '말',
  post: '글',
  comment: '댓글',
  person: '사람',
  group: '모임 전체',
}
const BAN = { sell: '판매', fraud: '사기', drug: '약 거래', child: '아이에게 접근' } as const
const isOpen = (s: CaseState) => s === 'muted' || s === 'waiting'

function Judge({ c, act, busy }: { c: CaseView; act: ReturnType<typeof useAct<All>>['act']; busy: boolean }) {
  const [result, setResult] = useState<Decide['result'] | null>(null)
  const [shown, setShown] = useState(c.reason ?? '')
  const [ban, setBan] = useState<Decide['ban']>(null)
  const [reason, setReason] = useState('')
  const about = c.alias !== null || c.said.length > 0
  const options: { value: Decide['result']; label: string; said: string }[] = [
    { value: 'none', label: c.state === 'muted' ? '멈춤 풀기' : '잘못 없음', said: '풀었어요. 접힌 말도 다시 보여요.' },
    ...(about
      ? ([
          { value: 'hide', label: '글만 가리기', said: '신고된 말만 가렸어요.' },
          { value: 'remove', label: `내보내기 · ${c.return_days}일`, said: '내보냈어요.' },
          { value: 'ban', label: '다시 못 들어오게', said: '모든 모임에 다시 못 들어와요.' },
        ] as const)
      : []),
  ]
  const now = options.find((o) => o.value === result)
  const tells = result === 'remove' || result === 'ban'
  return (
    <>
      <fieldset className="a-pick">
        <legend>어떻게 할까요?</legend>
        {options.map((o) => (
          <label key={o.value}>
            <input type="radio" name="result" checked={result === o.value} onChange={() => setResult(o.value)} />{' '}
            {o.label}
          </label>
        ))}
      </fieldset>
      {result === 'none' && c.voters.count > 0 && (
        <p className="a-warnbox">이 사람을 추천한 {c.voters.count}명은 한동안 추천을 못 해요.</p>
      )}
      {result === 'ban' && (
        <fieldset className="a-pick">
          <legend>확인한 것 (이 네 가지일 때만)</legend>
          {Object.entries(BAN).map(([k, w]) => (
            <label key={k}>
              <input type="radio" name="ban" checked={ban === k} onChange={() => setBan(k as Decide['ban'])} /> {w}
            </label>
          ))}
        </fieldset>
      )}
      {tells && (
        <label className="a-field">
          본인에게 보이는 까닭
          <select className="a-select" value={shown} onChange={(e) => setShown(e.target.value)}>
            <option value="">고르기</option>
            {Object.entries(REASON).map(([k, w]) => (
              <option key={k} value={k}>
                {w}
              </option>
            ))}
          </select>
        </label>
      )}
      {now && (
        <>
          <Reason value={reason} set={setReason} />
          <span className="a-note">여기 적은 이유는 감사 이력에만 남고 본인에게는 안 보여요</span>
          <button
            type="button"
            className="a-btn-dark a-btn-pad"
            disabled={busy || !reason.trim() || (tells && !shown) || (result === 'ban' && !ban)}
            onClick={() =>
              act(
                () =>
                  decideCase(c.id, {
                    result: now.value,
                    shown: tells ? shown : null,
                    ban: result === 'ban' ? ban : null,
                    reason,
                  }),
                now.said,
              )
            }
          >
            {now.label}
          </button>
        </>
      )}
    </>
  )
}

/** ADM-CMA1 신고 · 추천 검토(관리자 와이어프레임 ⑯-3). 저절로 내보내는 것은 없다: 늘 여기서 사람이 정한다 */
export function Cases({ id, go }: { id: string | null; go: (to: string) => void }) {
  const { data, set, failed } = useLoad(getCases)
  const [one, setOne] = useState<CaseView | null>(null)
  const [turn, setTurn] = useState(0)
  const [lost, setLost] = useState(false)
  const { busy, msg, error, act } = useAct<All>((r) => {
    set(r)
    setTurn((n) => n + 1)
  })
  useEffect(() => {
    if (!id) return
    let on = true
    setOne(null)
    readCase(id).then(
      (r) => {
        if (!on) return
        setOne(r)
        setLost(false)
      },
      () => on && setLost(true),
    )
    return () => {
      on = false
    }
  }, [id, turn])
  return (
    <Frame path="/community/cases" note="내보내기는 늘 사람이 정해요" go={go} failed={failed || lost}>
      {data && (
        <Stats
          items={[
            ['열린 모임', data.opened],
            ['모임 열기 요청', data.asked, data.asked > 0],
            ['검토 대기', data.items.filter((c) => isOpen(c.state)).length, data.items.some((c) => isOpen(c.state))],
            ['오늘 새 글 · 댓글 · 말', `${data.new.posts} · ${data.new.comments} · ${data.new.messages}`],
          ]}
        />
      )}
      <Said msg={msg} error={error} />
      <div className="a-cols">
        <section className="a-panel a-col a-col-wide" aria-label="검토할 것">
          <SortTable
            rows={data?.items}
            cols={[
              { label: '시각', by: (c) => c.at },
              { label: '모임', by: (c) => c.group },
              { label: '대상(모임 이름)', by: (c) => c.nickname },
              { label: '까닭', by: (c) => REASON[c.reason ?? ''] },
              { label: '신고', by: (c) => c.reports },
              { label: '추천', by: (c) => c.votes },
              { label: '상태', by: (c) => STATE[c.state] },
            ]}
            status={(c) => STATE[c.state]}
            empty="검토할 것이 없어요"
            emptyClass="a-empty"
          >
            {(c, _i, no) => (
              <tr key={c.id} aria-selected={c.id === id}>
                {no}
                <td>{mdhm(c.at)}</td>
                <td>{c.group}</td>
                <td>
                  <button
                    type="button"
                    className="a-link a-link-btn"
                    onClick={() => go(`/community/cases/${encodeURIComponent(c.id)}`)}
                  >
                    {c.nickname || '나간 사람'}
                    {c.alias && ` · ${c.alias}`}
                  </button>
                </td>
                <td>{REASON[c.reason ?? ''] ?? '—'}</td>
                <td>{c.reports}</td>
                <td>
                  {c.votes} / {data?.votes_max}
                </td>
                <td>
                  <span className={c.state === 'muted' ? 'a-chip is-bad' : isOpen(c.state) ? 'a-chip' : 'a-chip is-ok'}>
                    {STATE[c.state]}
                  </span>
                </td>
              </tr>
            )}
          </SortTable>
        </section>
        <section className="a-panel a-col" aria-label="고른 건">
          {one ? (
            <>
              <h2 className="a-h2">
                {one.nickname || '나간 사람'}
                {one.alias && ` · ${one.alias}`}
              </h2>
              <span className="a-note">
                {[
                  one.group,
                  one.days !== null && `들어온 지 ${one.days}일`,
                  one.past.length
                    ? `지난 처분 ${one.past.map((p) => `${STATE[p.result as CaseState]}(${md(p.at)})`).join(', ')}`
                    : '지난 처분 없음',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {one.said.map((s, i) => (
                <div key={s.id} className="a-msg">
                  <span>{s.text}</span>
                  <span className="a-msg-meta">
                    신고된 {KIND[s.kind]} {one.said.length}개 중 {i + 1}번째 · {mdhm(s.at)}
                    {s.room_id && (
                      <>
                        {' · '}
                        <button
                          type="button"
                          className="a-link a-link-btn"
                          onClick={() => go(`/community/watch/${encodeURIComponent(s.room_id!)}`)}
                        >
                          그 대화방 보기
                        </button>
                      </>
                    )}
                  </span>
                </div>
              ))}
              <div className="a-warnbox">
                신고:{' '}
                {one.reports.map((r) => `${KIND[r.kind]} ${REASON[r.reason] ?? r.reason} ${r.count}명`).join(' · ') ||
                  '없음'}
                <br />
                추천한 {one.voters.count}명 · 들어온 지 7일 넘은 사람 {one.voters.week}명
                <br />
                같은 사람들이 묶여 추천한 적: {one.voters.together ? `${one.voters.together}건` : '없음'}
                <br />내 이야기: {one.story || '아직 안 보냄'}
              </div>
              {isOpen(one.state) ? (
                <Judge key={`${one.id}-${turn}`} c={one} act={act} busy={busy} />
              ) : (
                <span className="a-note">
                  {STATE[one.state]}
                  {one.result_reason && ` · 본인에게 보인 까닭 ${REASON[one.result_reason] ?? one.result_reason}`}
                </span>
              )}
            </>
          ) : (
            <span className="a-note">
              {id ? '받는 중이에요' : '왼쪽에서 건을 골라 주세요. 연 것은 접속 기록에 남아요'}
            </span>
          )}
        </section>
      </div>
    </Frame>
  )
}

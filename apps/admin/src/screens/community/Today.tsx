import { useState } from 'react'
import { cancelStage, getToday, setStage, type Today as Sheet, type StageNo } from '../../api/communityOps'
import { md, mdhm, num } from '../../data/format'
import { Reason } from '../../shell/Reason'
import { Frame, Line } from './Frame'
import { Said } from './Said'
import { list, useAct, useLoad } from './shared'

const STAGES: { no: StageNo; name: string; sub: string }[] = [
  { no: 1, name: '파일럿', sub: '모두의 방만 · 느슨한 규칙' },
  { no: 2, name: '열린 시범', sub: '모두의 방 + 병 모임 · 규칙 한 단계 조임' },
  { no: 3, name: '정식', sub: '병 모임 중심 · 규칙 모두 켬' },
]
const rate = ([n, all]: [number, number]) => (all ? `${Math.round((n / all) * 100)}% (${n}/${all})` : '아직 없음')

function Stage({ data, act, busy }: { data: Sheet; act: ReturnType<typeof useAct<Sheet>>['act']; busy: boolean }) {
  const { now, pending, notice_days } = data.stage
  const [to, setTo] = useState<StageNo | null>(null)
  const [reason, setReason] = useState('')
  const [legal, setLegal] = useState(false)
  const up = to !== null && to > now
  const run = async (job: () => Promise<Sheet>, said: string) => {
    if (!(await act(job, said))) return
    setTo(null)
    setReason('')
    setLegal(false)
  }
  return (
    <section className="a-panel" aria-label="지금 단계">
      <h2 className="a-h2-sm">
        지금 단계 · 가입자 {num(data.joined)}명 / 기준 {num(data.joined_max)}명
      </h2>
      <div className="a-radios">
        {STAGES.map((s) => (
          <div key={s.no} className={s.no === now ? 'a-step-card is-on' : 'a-step-card'}>
            <span>{s.no}단계</span>
            <b>{s.name}</b>
            <span>{s.sub}</span>
          </div>
        ))}
      </div>
      {pending ? (
        <>
          <p className="a-warnbox">
            {mdhm(pending.at)}에 {pending.to}단계로 올라가요. 대화방 맨 위에 안내가 나가고 있어요. 까닭:{' '}
            {pending.reason}
          </p>
          <Reason value={reason} set={setReason} row />
          <div className="a-btns">
            <button
              type="button"
              className="a-btn-outline a-btn-pad"
              disabled={busy || !reason.trim()}
              onClick={() => run(() => cancelStage(reason), '올리기를 그만뒀어요. 안내도 내려갔어요.')}
            >
              올리기 그만두기
            </button>
          </div>
        </>
      ) : (
        <div className="a-btns">
          <span className="a-note a-grow">
            단계를 올리면 규칙이 한꺼번에 바뀌고, 사람들에게 {notice_days}일 전에 안내가 나가요. 저절로 오르지 않아요
          </span>
          {now > 1 && (
            <button type="button" className="a-btn-outline a-btn-pad" onClick={() => setTo((now - 1) as StageNo)}>
              {now - 1}단계로 내리기
            </button>
          )}
          {now < 3 && (
            <button type="button" className="a-btn-outline a-btn-pad" onClick={() => setTo((now + 1) as StageNo)}>
              {now + 1}단계로 올리기
            </button>
          )}
        </div>
      )}
      {to !== null && !pending && (
        <>
          {up ? (
            <label className="a-warnbox">
              <input type="checkbox" checked={legal} onChange={(e) => setLegal(e.target.checked)} /> 법률 검토를
              마쳤어요
            </label>
          ) : (
            <p className="a-warnbox">내리기는 바로 바뀌어요.</p>
          )}
          <Reason value={reason} set={setReason} />
          <div className="a-btns">
            <button
              type="button"
              className="a-btn-dark a-btn-pad"
              disabled={busy || !reason.trim() || (up && !legal)}
              onClick={() =>
                run(
                  () => setStage(to, reason, legal),
                  up ? `안내를 내보냈어요. ${notice_days}일 뒤에 바뀌어요.` : '바꿨어요.',
                )
              }
            >
              {to}단계로 {up ? '올리기' : '내리기'}
            </button>
            <button type="button" className="a-btn-outline a-btn-pad" onClick={() => setTo(null)}>
              그대로 두기
            </button>
          </div>
        </>
      )}
    </section>
  )
}

/** ADM-CMAH 모임 운영 한 장(관리자 와이어프레임 v4.4 ⑯-0). 말의 내용은 없고 숫자만 있다 */
export function Today({ go }: { go: (to: string) => void }) {
  const { data, set, failed } = useLoad(getToday)
  const { busy, msg, error, act } = useAct<Sheet>(set)
  const to = (label: string, path: string, dark = false) => (
    <button type="button" className={`${dark ? 'a-btn-dark' : 'a-btn-outline'} a-btn-pad`} onClick={() => go(path)}>
      {label}
    </button>
  )
  const signals = Object.values(data?.signals ?? {}).reduce((a, b) => a + b, 0)
  return (
    <Frame path="/community/today" note="오늘 볼 것만 한 장에" go={go} failed={failed}>
      {data && (
        <>
          <Stage data={data} act={act} busy={busy} />
          <Said msg={msg} error={error} />
          <div className="a-cols">
            <section className="a-panel a-col" aria-label="오늘 볼 것">
              <h2 className="a-h2-sm">오늘 볼 것</h2>
              <ul className="a-line-list">
                <Line title={`살펴볼 신호 ${signals}건`} sub={list(data.signals) || '없어요'}>
                  {to('살펴보기', '/community/watch', signals > 0)}
                </Line>
                <Line title={`신고 · 추천 ${data.cases.open}건`} sub={`글쓰기가 멈춘 사람 ${data.cases.muted}명`}>
                  {to('검토', '/community/cases', data.cases.open > 0)}
                </Line>
                {data.recheck > 0 && (
                  <Line title={`다시 확인할 공식 글 ${data.recheck}개`} sub="확인한 지 오래됐어요">
                    {to('안내', '/community/notices')}
                  </Line>
                )}
                {data.hellos.map((h) => (
                  <Line
                    key={`${h.room_id}-${h.seq}`}
                    title={`${h.nickname} 님의 첫 말에 답이 없어요`}
                    sub={`${h.group} · ${mdhm(h.at)}`}
                  >
                    {to('한마디', `/community/watch/${h.room_id}`)}
                  </Line>
                ))}
              </ul>
            </section>
            <section className="a-panel a-col" aria-label="열 때가 된 모임">
              <h2 className="a-h2-sm">열 때가 된 모임</h2>
              {data.wants.length === 0 && <span className="a-note">알림 받기를 켠 사람이 아직 없어요</span>}
              <ul className="a-line-list">
                {data.wants.map((w) => (
                  <Line key={w.group_id} title={w.name} sub={`알림 받기 ${w.count}명 · 기준 ${data.want_max}명`}>
                    {to('열기', '/community/groups', w.ripe)}
                  </Line>
                ))}
              </ul>
            </section>
          </div>
          <section className="a-panel" aria-label="목록에 넣을지 볼 이름">
            <h2 className="a-h2-sm">목록에 넣을지 볼 이름</h2>
            {data.names.length === 0 && <span className="a-note">넣어 달라고 온 이름이 없어요</span>}
            <ul className="a-line-list">
              {data.names.map((n) => (
                <Line
                  key={n.key}
                  title={n.name}
                  sub={[`${n.count}명이 보냈어요`, n.near && `가까운 묶음 ${n.near}`, `기준 ${data.name_max}명`]
                    .filter(Boolean)
                    .join(' · ')}
                >
                  {to('찾는 말로 잇기', '/community/stickers')}
                  {to('병 목록에 넣기', '/community', n.ripe)}
                </Line>
              ))}
            </ul>
          </section>
          <section className="a-panel" aria-label="어제 하루 요약">
            <h2 className="a-h2-sm">어제 하루 요약</h2>
            <span className="a-note">서버가 센 숫자예요. 말의 내용은 간추리지 않아요</span>
            <table className="a-table">
              <thead>
                <tr>
                  <th>대화방</th>
                  <th>말</th>
                  <th>말한 사람</th>
                  <th>걸러진 말</th>
                  <th>급한 낱말</th>
                </tr>
              </thead>
              <tbody>
                {data.yesterday.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {r.group} · {r.no}
                    </td>
                    <td>{r.messages}</td>
                    <td>{r.people}</td>
                    <td>{r.blocked}</td>
                    <td>{r.urgent ? <span className="a-chip is-bad">있음</span> : '없음'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="a-panel" aria-label="모임이 살아 있나">
            <h2 className="a-h2-sm">모임이 살아 있나</h2>
            <dl className="a-facts">
              <dt>들어온 첫 주에 말한 사람</dt>
              <dd>{rate(data.week.spoke)}</dd>
              <dt>답을 받은 오늘의 질문(지난 7일)</dt>
              <dd>{rate(data.week.answered)}</dd>
              <dt>한 주 뒤에도 다시 온 사람</dt>
              <dd>{rate(data.week.back)}</dd>
            </dl>
            <span className="a-note">{md(new Date().toISOString())} 기준 · 들어온 지 1주에서 5주 된 사람만 세요</span>
          </section>
        </>
      )}
    </Frame>
  )
}

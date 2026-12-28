import { useState } from 'react'
import {
  addRoom,
  getGroups,
  openRequest,
  setGroup,
  setRoom,
  type GroupRoom,
  type Groups as All,
  type OpsGroup,
} from '../../api/communityOps'
import { md } from '../../data/format'
import { Reason } from '../../shell/Reason'
import { SortTable } from '../../shell/SortTable'
import { Frame, Stats } from './Frame'
import { Said } from './Said'
import { useAct, useLoad } from './shared'

const STATE = { ready: '준비', open: '열림', closed: '닫음' } as const
type Act = ReturnType<typeof useAct<All>>['act']

/** 비면 단계가 정한 한도, 0은 제한 없음 */
const limit = (n: number | null) => (n === null ? '단계가 정함' : n === 0 ? '제한 없음' : `${n}명`)
const read = (v: string) => (v.trim() === '' ? null : Number(v))

function RoomLimit({ room, act, busy }: { room: GroupRoom; act: Act; busy: boolean }) {
  const [active, setActive] = useState(String(room.active_max ?? ''))
  const [total, setTotal] = useState(String(room.total_max ?? ''))
  const [reason, setReason] = useState('')
  return (
    <details>
      <summary>
        대화방 {room.no} · {room.people}명 · 30일 안에 온 {room.active}명{room.status === 'paused' && ' · 잠깐 멈춤'}
      </summary>
      <span className="a-note">
        한도: 30일 안에 온 사람 {limit(room.active_max)} · 모두 {limit(room.total_max)}
      </span>
      <div className="a-btns">
        <label className="a-field">
          30일 안에 온 사람 한도
          <input
            className="a-input a-input-num"
            type="number"
            min={0}
            max={300}
            value={active}
            onChange={(e) => setActive(e.target.value)}
          />
        </label>
        <label className="a-field">
          모두 한도
          <input
            className="a-input a-input-num"
            type="number"
            min={0}
            max={1000}
            value={total}
            onChange={(e) => setTotal(e.target.value)}
          />
        </label>
      </div>
      <span className="a-note">비우면 단계가 정한 한도, 0은 제한 없음</span>
      <Reason value={reason} set={setReason} />
      <button
        type="button"
        className="a-btn-outline a-btn-pad"
        disabled={busy || !reason.trim()}
        onClick={() =>
          act(() => setRoom(room.id, { active_max: read(active), total_max: read(total), reason }), '바꿨어요.')
        }
      >
        한도 바꾸기
      </button>
    </details>
  )
}

function GroupEdit({ g, act, busy }: { g: OpsGroup; act: Act; busy: boolean }) {
  const [reason, setReason] = useState('')
  const isOpen = g.status === 'open'
  const run = async (job: () => Promise<All>, said: string) => {
    if (await act(job, said)) setReason('')
  }
  return (
    <>
      <h2 className="a-h2">{g.name}</h2>
      <span className="a-note">
        {STATE[g.status]} · {g.members}명 · 지금 {g.now}명 · 기다림 {g.waiting}명
        {g.status === 'ready' && ` · 알림 받기 ${g.want}명`}
      </span>
      {g.rooms.map((r) => (
        <RoomLimit key={`${r.id}-${r.active_max}-${r.total_max}`} room={r} act={act} busy={busy} />
      ))}
      <p className="a-warnbox">
        {isOpen
          ? '닫으면 새로 못 들어오고, 들어와 있던 사람은 읽기만 해요. 말과 글은 그대로 남아요.'
          : '모임 스위치가 꺼져 있는 동안에는 시험 가구에만 보여요.'}
      </p>
      <Reason value={reason} set={setReason} chips={['시험 가구로 확인', '시범 모임', '사람이 늘어서']} />
      <div className="a-btns">
        <button
          type="button"
          className={isOpen ? 'a-btn-outline a-btn-pad' : 'a-btn-dark a-btn-pad'}
          disabled={busy || !reason.trim()}
          onClick={() => run(() => setGroup(g.id, !isOpen, reason), isOpen ? '닫았어요.' : '열었어요.')}
        >
          모임 {isOpen ? '닫기' : '열기'}
        </button>
        {isOpen && (
          <button
            type="button"
            className="a-btn-outline a-btn-pad"
            disabled={busy || !reason.trim()}
            onClick={() => run(() => addRoom(g.id, reason), '대화방을 하나 더 열었어요.')}
          >
            대화방 하나 더
          </button>
        )}
      </div>
    </>
  )
}

/** ADM-CMA5 모임 · 열기 요청(관리자 와이어프레임 ⑯-1) */
export function Groups({ go }: { go: (to: string) => void }) {
  const { data, set, failed } = useLoad(getGroups)
  const { busy, msg, error, act, clear } = useAct<All>(set)
  const [picked, setPicked] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const now = data?.groups.find((g) => g.id === picked)
  const open = data?.groups.filter((g) => g.status === 'open') ?? []
  return (
    <Frame path="/community/groups" note="모임을 열고 닫고, 대화방 자리를 봐요" go={go} failed={failed}>
      {data && (
        <Stats
          items={[
            ['열린 모임', open.length],
            ['들어와 있는 사람', open.reduce((n, g) => n + g.members, 0)],
            ['자리 기다림', open.reduce((n, g) => n + g.waiting, 0), open.some((g) => g.waiting > 0)],
            ['열기 요청', data.requests.length, data.requests.length > 0],
          ]}
        />
      )}
      <Said msg={msg} error={error} />
      <div className="a-cols">
        <section className="a-panel a-col a-col-wide" aria-label="모임">
          <SortTable
            rows={data?.groups}
            cols={[
              { label: '모임', by: (g) => g.name },
              { label: '사람', by: (g) => g.members },
              { label: '대화방', by: (g) => g.rooms.length },
              { label: '기다림', by: (g) => (g.status === 'ready' ? g.want : g.waiting) },
              { label: '상태', by: (g) => STATE[g.status] },
            ]}
            status={(g) => STATE[g.status]}
            empty="아직 모임이 없어요. 병 목록의 '모임이 보일 병'에서 만들어요"
            emptyClass="a-empty"
          >
            {(g, _i, no) => (
              <tr key={g.id} aria-selected={g.id === picked}>
                {no}
                <td>
                  <button
                    type="button"
                    className="a-link a-link-btn"
                    onClick={() => {
                      clear()
                      setPicked(g.id)
                    }}
                  >
                    {g.name}
                  </button>
                </td>
                <td>{g.members}</td>
                <td>{g.rooms.length}</td>
                <td>{g.status === 'ready' ? `알림 받기 ${g.want}` : g.waiting}</td>
                <td>{STATE[g.status]}</td>
              </tr>
            )}
          </SortTable>
          <h2 className="a-h2">모임 열기 요청</h2>
          <span className="a-note">
            요청받은 병 하나만의 환우 모임과 환우 가족 모임을 열어요. 큰 묶음 모임은 그대로예요
          </span>
          {data && data.requests.length > 0 && <Reason value={reason} set={setReason} chips={['요청이 많음']} row />}
          <SortTable
            rows={data?.requests}
            cols={[
              { label: '병', by: (r) => r.name },
              { label: '환자', by: (r) => r.patients },
              { label: '가족', by: (r) => r.families },
              { label: '첫 요청', by: (r) => r.first },
              { label: '열기' },
            ]}
            empty="기다리는 요청이 없어요"
            emptyClass="a-empty"
          >
            {(r, _i, no) => (
              <tr key={r.condition_id}>
                {no}
                <td>{r.name}</td>
                <td>{r.patients}</td>
                <td>{r.families}</td>
                <td>{md(r.first)}</td>
                <td>
                  <button
                    type="button"
                    className="a-link a-link-btn"
                    aria-label={`${r.name} 모임 열기`}
                    disabled={busy || !reason.trim()}
                    onClick={async () => {
                      if (await act(() => openRequest(r.condition_id, reason), '두 모임을 열었어요.')) setReason('')
                    }}
                  >
                    열기
                  </button>
                </td>
              </tr>
            )}
          </SortTable>
        </section>
        <section className="a-panel a-col" aria-label="고른 모임">
          {now ? (
            <GroupEdit key={now.id} g={now} act={act} busy={busy} />
          ) : (
            <span className="a-note">왼쪽에서 모임을 골라 주세요</span>
          )}
        </section>
      </div>
    </Frame>
  )
}

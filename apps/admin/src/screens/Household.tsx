import { useCallback, useEffect, useState } from 'react'
import {
  findHouseholds,
  getHousehold,
  revokeDevice,
  type DeviceRow,
  type HouseholdItem,
  type HouseholdView,
} from '../api/a3'
import { AdminApiError } from '../api/client'
import { hm, mdhm, nameOf } from '../data/format'
import { Link } from '../shell/Link'
import { Reason } from '../shell/Reason'
import { SortTable, time } from '../shell/SortTable'

/** 약 알림이 울릴 수 있는 폰인가: 알림 주소 · 알림 허락 · 정확한 시각 · 다음 알림 예약(폰이 알려 준 값) */
function alarmWord(d: DeviceRow): { ok: boolean | null; text: string } {
  const a = d.alarm
  if (d.revoked || !a) return { ok: null, text: '—' }
  if (d.moving_until) return { ok: null, text: `옮기는 중 · 기한 ${mdhm(d.moving_until)}` }
  if (!a.at) return { ok: null, text: a.push ? '주소 있음 · 나머지 미확인(옛 앱)' : '주소 없음 · 나머지 미확인(옛 앱)' }
  const off = [
    a.push ? '' : '주소 없음',
    a.notify ? '' : '알림 꺼짐',
    a.exact ? '' : '정확한 시각 꺼짐',
    a.next === false ? '예약 안 됨' : '',
  ].filter(Boolean)
  const text = off.length ? off.join(' · ') : a.next === null ? '정상 · 걸 약 없음' : '정상 · 다음 알림 예약됨'
  return { ok: off.length === 0, text }
}

/** 찾기 칸(가구 ID · 기기 ID · 문의번호). 엔터로 찾고, 하나면 바로 그 가구로 간다 */
function Search({ initial, go }: { initial: string; go: (to: string) => void }) {
  const [q, setQ] = useState(initial)
  const [note, setNote] = useState('')
  const find = () => {
    const t = q.trim()
    if (!t) return go('/family')
    findHouseholds(t)
      .then((r) => {
        if (r.items.length === 1) go(`/family/${r.items[0].household}`)
        else if (r.items.length === 0) setNote('찾지 못했어요')
        else go(`/family?q=${encodeURIComponent(t)}`)
      })
      .catch(() => setNote('찾지 못했어요'))
  }
  return (
    <form
      className="a-find"
      onSubmit={(e) => {
        e.preventDefault()
        find()
      }}
    >
      <label className="a-field a-field-row a-find-label">
        찾기
        <input
          className="a-input a-find-input"
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setNote('')
          }}
        />
      </label>
      <span>{note || '가구 ID · 기기 ID · 문의번호로 찾아요 (이름·전화번호로는 못 찾아요)'}</span>
    </form>
  )
}

/** /family — 가구 목록(찾기 결과). 와이어프레임에 없는 시작 화면(메뉴에서 바로 올 때), 끊긴 가구 먼저 */
export function Households({ q, go }: { q: string; go: (to: string) => void }) {
  const [items, setItems] = useState<HouseholdItem[] | null>(null)
  useEffect(() => {
    findHouseholds(q)
      .then((r) => setItems(r.items))
      .catch(() => setItems([]))
  }, [q])
  return (
    <>
      <header className="a-head-col">
        <div className="a-title-row">
          <h1 className="a-h1">가족 · 기기</h1>
          <span className="a-sub">가명 가구 ID만 보여요 · 가족용</span>
        </div>
        <Search initial={q} go={go} />
      </header>
      <section className="a-panel a-panel-8" aria-label="가구">
        <h2 className="a-h2">{q ? `찾은 가구 · ${q}` : '가구'}</h2>
        <SortTable
          rows={items}
          cols={[
            { label: '가구', by: (h) => h.household },
            { label: '사람', by: (h) => h.people_count },
            { label: '기기', by: (h) => h.device_count },
            { label: '마지막 요청', by: (h) => time(h.last_seen_at) },
            { label: '상태', by: (h) => h.lagging },
            { label: '' },
          ]}
          status={(h) => (h.lagging ? '받아 가지 않음' : '정상')}
          empty="가구가 없어요"
        >
          {(h, _i, no) => (
            <tr key={h.household} className={h.lagging ? 'is-bad-row' : undefined}>
              {no}
              <td className="a-mono">{h.household}</td>
              <td>{h.people_count}</td>
              <td>{h.device_count}</td>
              <td>{mdhm(h.last_seen_at)}</td>
              <td className={h.lagging ? 'a-res is-fail' : undefined}>{h.lagging ? '받아 가지 않음' : '정상'}</td>
              <td>
                <Link className="a-btn a-btn-link" to={`/family/${h.household}`} go={go}>
                  열기 ›
                </Link>
              </td>
            </tr>
          )}
        </SortTable>
      </section>
    </>
  )
}

function pushWord(d: DeviceRow): string {
  if (d.pushes.length === 0) return '—'
  return d.pushes.map((p) => `${hm(p.at)} ${p.ok ? '접수' : '실패'}`).join(' · ')
}

/** ADM-F1-1 가구 연결 상태(관리자 와이어프레임 v4.2 ①-1) */
export function Household({ alias, go }: { alias: string; go: (to: string) => void }) {
  const [h, setH] = useState<HouseholdView | null>(null)
  const [failed, setFailed] = useState(false)
  const [revoking, setRevoking] = useState<DeviceRow | null>(null)

  const load = useCallback(() => {
    getHousehold(alias)
      .then(setH)
      .catch(() => setFailed(true))
  }, [alias])
  useEffect(() => {
    load()
  }, [load])

  if (!h)
    return (
      <header className="a-head-col">
        <Link className="a-back" to="/family" go={go}>
          ‹ 가족 · 기기
        </Link>
        <h1 className="a-h1">가구 {alias}</h1>
        {failed && <span className="a-sub">가구를 찾지 못했어요</span>}
        <Search initial={alias} go={go} />
      </header>
    )

  const b = h.banner
  return (
    <>
      <header className="a-head-col">
        <Link className="a-back" to="/" go={go}>
          ‹ 상태판
        </Link>
        <div className="a-title-row">
          <h1 className="a-h1">가구 {h.household}</h1>
          <span className="a-sub">
            가명 가구 ID · 사람 {h.people_count} · 기기 {h.device_count} · 가족용
          </span>
        </div>
        <Search key={h.household} initial={h.household} go={go} />
      </header>
      {b ? (
        <div className="a-alert" role="status">
          <span className="a-alert-text">
            <b className="a-alert-strong">
              {b.role_word} {b.device}가 {hm(b.pulled_at)} 뒤로 서버 변경을 받아 가지 않았어요.
            </b>{' '}
            그 사이 보호자가 {hm(b.closed_at)}에 대신 적어 닫힌 물음{b.seq ? `(순번 seq ${b.seq})` : ''}이 아직 이 폰에
            없어요.
          </span>
          <Link className="a-btn-outline a-alert-btn" to={`/family/${h.household}/transfers`} go={go}>
            옮기기 이력 · 수동 옮기기 ›
          </Link>
          <Link
            className="a-btn-primary a-alert-btn"
            to={`/history/events/${encodeURIComponent(b.event_id)}?from=household`}
            go={go}
          >
            사건 따라가기 ›
          </Link>
        </div>
      ) : (
        <div className="a-alert is-calm" role="status">
          <span className="a-alert-text">이 가구 기기들은 서버 변경을 제때 받아 가고 있어요.</span>
          <Link className="a-btn-outline a-alert-btn" to={`/family/${h.household}/transfers`} go={go}>
            옮기기 이력 · 수동 옮기기 ›
          </Link>
        </div>
      )}
      <section className="a-panel a-panel-8" aria-label="사람과 권한">
        <h2 className="a-h2">사람과 권한</h2>
        <SortTable
          rows={h.people}
          cols={[
            { label: '사람 ID', by: (p) => p.person },
            { label: '역할', by: (p) => p.role_word },
            { label: '관계 코드', by: (p) => p.relation },
            { label: '관계', by: (p) => nameOf(p.relation_word, p.relation) },
            { label: '대신 적기 권한(care_link)', by: (p) => p.permission },
            { label: '공유 동의', by: (p) => p.consent },
            { label: '가입', by: (p) => p.account },
          ]}
          status={(p) => p.consent}
        >
          {(p, _i, no) => (
            <tr key={p.person}>
              {no}
              <td className="a-mono">{p.person}</td>
              <td>{p.role_word}</td>
              <td className="a-mono">{p.relation ?? '—'}</td>
              <td>{nameOf(p.relation_word, p.relation)}</td>
              <td>{p.permission}</td>
              <td>{p.consent}</td>
              <td>{p.account ?? '가입 전'}</td>
            </tr>
          )}
        </SortTable>
        <span className="a-note">
          이름·병 이름은 암호화돼 있어 여기서 보이지 않아요. 가족 권한과 운영 권한은 따로예요.
        </span>
      </section>
      <section className="a-panel a-panel-8" aria-label="기기">
        <h2 className="a-h2">기기</h2>
        <SortTable
          rows={h.devices}
          cols={[
            { label: '기기', by: (d) => d.device },
            { label: '역할', by: (d) => d.role_word },
            { label: '판 코드', by: (d) => d.app_version },
            { label: '앱 · 화면 판', by: (d) => nameOf(d.app_word, d.app_version) },
            { label: '마지막 요청', by: (d) => time(d.last_seen_at) },
            { label: '마지막으로 받아 감', by: (d) => time(d.last_pull_at) },
            { label: '폰 대기열', by: (d) => (d.revoked ? null : d.queue) },
            { label: '최근 푸시', by: (d) => pushWord(d) },
            { label: '약 알림 상태', by: (d) => alarmWord(d).text },
            { label: '' },
          ]}
          status={(d) => (d.revoked ? '해제됨' : d.lagging ? '받아 가지 않음' : '정상')}
        >
          {(d, _i, no) => (
            <tr key={d.device_id} className={d.lagging ? 'is-bad-row' : d.revoked ? 'is-off-row' : undefined}>
              {no}
              <td className="a-mono">{d.device}</td>
              <td>{[d.role_word, d.model_name].filter(Boolean).join(' · ')}</td>
              <td className="a-mono">{d.app_version ?? '—'}</td>
              <td>{nameOf(d.app_word, d.app_version)}</td>
              <td className={d.lagging ? 'a-res is-fail' : undefined}>{hm(d.last_seen_at)}</td>
              <td className={d.lagging ? 'a-res is-fail' : undefined}>
                {d.last_pull_at ? `${hm(d.last_pull_at)} · 순번(seq) ${d.last_pull_seq ?? '—'}` : '—'}
              </td>
              <td className="a-mute-cell">{d.revoked ? '—' : d.queue}</td>
              <td>{pushWord(d)}</td>
              <td className={alarmWord(d).ok === false ? 'a-res is-fail' : undefined}>{alarmWord(d).text}</td>
              <td>
                {d.revoked ? (
                  <span className="a-mute-cell">
                    해제됨 {mdhm(d.revoked_at)}
                    {d.revoke_word ? ` · ${d.revoke_word}` : ''}
                    {d.handover_done_at ? ` · 남은 기록 올림 ${mdhm(d.handover_done_at)}` : ''}
                  </span>
                ) : d.lagging ? (
                  <Link className="a-btn a-btn-link" to={`/audit/devices/${d.device_id}`} go={go}>
                    조치 ›
                  </Link>
                ) : (
                  <button type="button" className="a-btn-plain a-btn-sm" onClick={() => setRevoking(d)}>
                    접근 해제
                  </button>
                )}
              </td>
            </tr>
          )}
        </SortTable>
        {revoking && (
          <Revoke
            dev={revoking}
            close={() => setRevoking(null)}
            done={() => {
              setRevoking(null)
              load()
            }}
          />
        )}
        <span className="a-note">
          &apos;마지막으로 받아 감&apos;은 폰이 받아 간 서버 순번이에요. 폰 대기열은 폰이 보고하지 않아
          &apos;미확인&apos;(파일럿 전 보고 추가). 접근 해제는 그 기기 토큰과 푸시만 끊고 다른 가족 기기는 그대로예요.
          해제된 앱은 첫 화면 + 한 줄 안내(앱 O00r)로 가요. 이유를 적어야 눌리고 감사에 남아요.
        </span>
      </section>
      <section className="a-panel a-panel-8" aria-label="초대">
        <h2 className="a-h2">초대</h2>
        <SortTable
          rows={h.invites}
          cols={[
            { label: '만든 때', by: (v) => time(v.created_at) },
            { label: '역할', by: (v) => v.role_word },
            { label: '방식', by: (v) => v.method },
            { label: '상태', by: (v) => v.status_word },
            { label: '사용', by: (v) => time(v.used_at) },
          ]}
          status={(v) => v.status_word}
          empty="초대가 없어요"
        >
          {(v, i, no) => (
            <tr key={i}>
              {no}
              <td>{mdhm(v.created_at)}</td>
              <td>{v.role_word}</td>
              <td>{v.method}</td>
              <td>{v.status_word}</td>
              <td>{v.used_at ? `${mdhm(v.used_at)} · ${v.used_device ?? ''}` : '—'}</td>
            </tr>
          )}
        </SortTable>
      </section>
      {h.audit.length > 0 && (
        <section className="a-panel a-panel-8" aria-label="감사 이력">
          <div className="a-panel-head is-base">
            <h2 className="a-h2">감사 이력 · 이 가구</h2>
            <span className="a-note">감사 이력(admin_audit) · 지우거나 고칠 수 없어요</span>
          </div>
          <SortTable
            rows={h.audit}
            cols={[
              { label: '시각', by: (a) => time(a.at) },
              { label: '누가 (권한)', by: (a) => a.who },
              { label: '무엇', by: (a) => a.action_word },
              { label: '대상', by: (a) => a.target_word },
              { label: '이유', by: (a) => a.reason_word },
            ]}
          >
            {(a, i, no) => (
              <tr key={i}>
                {no}
                <td>{mdhm(a.at)}</td>
                <td>
                  {a.who} ({a.role_word})
                </td>
                <td>{a.action_word}</td>
                <td>{a.target_word}</td>
                <td>{a.reason_word}</td>
              </tr>
            )}
          </SortTable>
        </section>
      )}
    </>
  )
}

function Revoke({ dev, close, done }: { dev: DeviceRow; close: () => void; done: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const send = () => {
    setBusy(true)
    revokeDevice(dev.device_id, reason.trim())
      .then(done)
      .catch((e: unknown) => setErr(e instanceof AdminApiError ? e.info.message : '해제하지 못했어요'))
      .finally(() => setBusy(false))
  }
  return (
    <div className="a-act a-confirm" role="dialog" aria-label={`${dev.device} 접근 해제`}>
      <span className="a-act-kicker is-bad">접근 해제 · {dev.device}</span>
      <p className="a-act-desc">
        {dev.role_word} {dev.device}의 토큰과 푸시를 끊어요. 이 폰은 다음 요청에서 첫 화면(O00r)으로 가고, 다른 가족
        기기는 그대로예요.
      </p>
      <Reason value={reason} set={setReason} chips={['분실 · 보호자 문의', '기기 바꿈 · 예전 폰 정리']} />
      <div className="a-btns">
        <button type="button" className="a-btn-danger" disabled={!reason.trim() || busy} onClick={send}>
          접근 해제
        </button>
        <button type="button" className="a-btn-plain a-btn-pad" onClick={close}>
          취소
        </button>
      </div>
      {err && <p className="a-error">{err}</p>}
    </div>
  )
}

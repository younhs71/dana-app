import { useCallback, useEffect, useState } from 'react'
import { getDevice, getEvent, getPull, improve, resync, scenarioReset, type AuditRow, type DeviceView } from '../api/a1'
import { hm, mdhm } from '../data/format'
import { Link } from '../shell/Link'
import { Reason } from '../shell/Reason'
import { SortTable, time } from '../shell/SortTable'

function resultWord(a: AuditRow): string {
  if (a.action === 'event_view') return '기록 내용 열람 없음'
  if (a.action === 'improve_register') return '등록 요청됨'
  if (a.action === 'resync') return a.result === 'ok' ? '접수' : '보내지 못함'
  return a.result === 'ok' ? '적용' : '실패'
}

/** ADM-F1-3 조치와 감사 기록(관리자 와이어프레임 v4.2 ①-3). 정해진 조치 셋만, 이유 필수, 결과까지 감사 */
export function DeviceAction({ id, eventId, go }: { id: string; eventId: string | null; go: (to: string) => void }) {
  const [dev, setDev] = useState<DeviceView | null>(null)
  const [eventAlias, setEventAlias] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(() => {
    getDevice(id, eventId)
      .then(setDev)
      .catch(() => setFailed(true))
  }, [id, eventId])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!eventId) return
    // 사건 가명(약 물음 O-xxxx)만 보이게 — 열람 기록이 한 줄 더 남는다(실행 이력에서 온 것)
    getEvent(eventId, 'history')
      .then((e) => setEventAlias(e.alias_word ?? e.alias))
      .catch(() => setEventAlias(null))
  }, [eventId])

  if (!dev)
    return (
      <header className="a-head">
        <div className="a-head-text">
          <h1 className="a-h1">조치</h1>
          {failed && <span className="a-sub">기기를 찾지 못했어요</span>}
        </div>
      </header>
    )

  return (
    <>
      <header className="a-head-col">
        {eventId && (
          <Link className="a-back" to={`/history/events/${eventId}`} go={go}>
            ‹ 사건 {eventAlias ?? ''}
          </Link>
        )}
        <h1 className="a-h1">
          조치 · {dev.role_word} {dev.device}
        </h1>
        {(dev.model_name || dev.revoked) && (
          <span className="a-sub">
            {[dev.model_name, dev.revoked && `해제됨 ${mdhm(dev.revoked_at ?? null)}`, dev.revoked && dev.revoke_word]
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
        <span className="a-sub">정해진 조치만 할 수 있어요. 이유를 적어야 눌리고, 결과까지 감사 이력에 남아요.</span>
      </header>
      <div className="a-grid3">
        <Resync dev={dev} eventId={eventId} eventAlias={eventAlias} done={load} />
        <Reset dev={dev} done={load} />
        <Improve dev={dev} eventId={eventId} eventAlias={eventAlias} done={load} />
      </div>
      <section className="a-panel a-panel-8" aria-label="감사 이력">
        <div className="a-panel-head is-base">
          <h2 className="a-h2">감사 이력 · 이 기기</h2>
          <span className="a-note">감사 이력(admin_audit) · 지우거나 고칠 수 없어요</span>
        </div>
        <SortTable
          rows={dev.audit}
          cols={[
            { label: '시각', by: (a) => time(a.at) },
            { label: '누가 (권한)', by: (a) => a.who },
            { label: '무엇', by: (a) => a.action_word },
            { label: '대상', by: (a) => a.target_word },
            { label: '이유', by: (a) => a.reason_word },
            { label: '결과', by: (a) => resultWord(a) },
          ]}
          status={(a) => resultWord(a)}
          empty="아직 조치가 없어요"
        >
          {(a, i, no) => (
            <tr key={i}>
              {no}
              <td>{hm(a.at)}</td>
              <td>
                {a.who} ({a.role_word})
              </td>
              <td>{a.action_word}</td>
              <td>{a.target_word}</td>
              <td>{a.reason_word}</td>
              <td
                className={
                  a.action === 'resync' && a.result === 'ok'
                    ? 'a-res is-ok'
                    : a.result === 'fail'
                      ? 'a-res is-fail'
                      : undefined
                }
              >
                {resultWord(a)}
              </td>
            </tr>
          )}
        </SortTable>
        <Link className="a-btn-primary a-cta" to="/studio/retest" go={go}>
          재시험하러 가기 ›
        </Link>
      </section>
    </>
  )
}

function Resync({
  dev,
  eventId,
  eventAlias,
  done,
}: {
  dev: DeviceView
  eventId: string | null
  eventAlias: string | null
  done: () => void
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => {
    if (eventAlias) setReason((r) => r || `닫힌 물음 미반영 · 사건 ${eventAlias}`)
  }, [eventAlias])

  const send = () => {
    setBusy(true)
    resync(dev.device_id, reason.trim(), eventId)
      .then(async (r) => {
        if (!r.ok) {
          setOut({ ok: false, text: `보내지 못했어요 (${r.reason_word}) · 감사 이력에 남았어요` })
          return
        }
        const before = r.last_pull_seq ?? 0
        setOut({ ok: true, text: `${hm(r.at)} 접수 · 받아 가기를 기다려요` })
        // 1분 동안 10초마다: 이 폰이 새 순번을 받아 갔는지
        for (let i = 0; i < 6; i++) {
          await new Promise((res) => setTimeout(res, 10_000))
          const p = await getPull(dev.device_id).catch(() => null)
          if (p && (p.last_pull_seq ?? 0) > before) {
            setOut({
              ok: true,
              text: `${hm(r.at)} 접수 → ${hm(p.last_pull_at)} ${dev.device}가 순번(seq) ${p.last_pull_seq}까지 받아 감`,
            })
            return
          }
        }
        setOut({ ok: true, text: `${hm(r.at)} 접수 · 1분 안에 받아 가지 않았어요` })
      })
      .catch(() => setOut({ ok: false, text: '보내지 못했어요' }))
      .finally(() => {
        setBusy(false)
        done()
      })
  }
  return (
    <section className="a-act is-on">
      <span className="a-act-kicker is-acc">조치 1 · 바로</span>
      <h2 className="a-h2">동기화 신호 다시 보내기</h2>
      <p className="a-act-desc">이 기기에만 푸시(FCM) 신호를 한 번 더 보내요. 기록 내용은 오가지 않아요.</p>
      <Reason value={reason} set={setReason} chips={['닫힌 물음 미반영', '폰이 오래 받아 가지 않음']} />
      <button type="button" className="a-btn-primary" disabled={!reason.trim() || busy || dev.revoked} onClick={send}>
        신호 보내기
      </button>
      {out && (
        <div role="status" className={`a-done${out.ok ? '' : ' is-fail'}`}>
          {out.text}
        </div>
      )}
    </section>
  )
}

function Reset({ dev, done }: { dev: DeviceView; done: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState<string | null>(null)
  const send = () => {
    if (!dev.person_id) return
    setBusy(true)
    scenarioReset(dev.person_id, reason.trim())
      .then((r) => setOut(r.ok ? '풀었어요 · 다음 앱 실행 때 카드가 다시 떠요' : '풀지 못했어요'))
      .catch(() => setOut('풀지 못했어요'))
      .finally(() => {
        setBusy(false)
        done()
      })
  }
  return (
    <section className="a-act">
      <span className="a-act-kicker">조치 2 · 가족에게 안내</span>
      <h2 className="a-h2">배터리 제한 안내 다시 띄우기</h2>
      <p className="a-act-desc">
        이 사람의 배터리 안내(SC12) &apos;같은 일 한 번만&apos; 표시를 풀어, 다음 앱 실행 때 &apos;알림이 늦게 올 수
        있어요&apos; 카드가 다시 떠요.
      </p>
      <Reason value={reason} set={setReason} chips={['푸시(FCM) 접수 후에도 폰이 깨지 않음', '배터리 제한 의심']} />
      <button
        type="button"
        className="a-btn-outline"
        disabled={!reason.trim() || busy || !dev.person_id}
        onClick={send}
      >
        배터리 안내(SC12) 다시 허용
      </button>
      {out && (
        <div role="status" className="a-done">
          {out}
        </div>
      )}
    </section>
  )
}

function Improve({
  dev,
  eventId,
  eventAlias,
  done,
}: {
  dev: DeviceView
  eventId: string | null
  eventAlias: string | null
  done: () => void
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState<string | null>(null)
  const send = () => {
    setBusy(true)
    improve(dev.device_id, reason.trim(), eventId)
      .then((r) =>
        setOut(r.mailed ? '등록 요청했어요 · 운영자 메일 보냄' : '등록 요청했어요 · 감사 이력에 남음(메일 설정 없음)'),
      )
      .catch(() => setOut('등록하지 못했어요'))
      .finally(() => {
        setBusy(false)
        done()
      })
  }
  return (
    <section className="a-act">
      <span className="a-act-kicker">조치 3 · 개발에 넘김</span>
      <h2 className="a-h2">개선 등록 (결함·개선 대장)</h2>
      <p className="a-act-desc">예약 알람이 울리기 직전에 짧게 받아 오기. 서버에서 닫힌 물음이면 울리지 않게.</p>
      <div className="a-act-facts">
        <span>
          구분: <b>개선</b> · 발견: 운영(실행 이력)
        </span>
        <span>
          바뀌는 곳: <b>APK</b> (Kotlin AlarmScheduler)
        </span>
        {eventAlias && <span>사건 ID {eventAlias} · 대장 번호는 개발이 옮길 때 붙여요</span>}
      </div>
      <Reason value={reason} set={setReason} chips={['예약 알람 전 확인 없음', '같은 증상 반복']} />
      <button type="button" className="a-btn-plain" disabled={!reason.trim() || busy} onClick={send}>
        대장에 등록 요청
      </button>
      {out && (
        <div role="status" className="a-done">
          {out}
        </div>
      )}
    </section>
  )
}

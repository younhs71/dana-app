import { useCallback, useEffect, useState } from 'react'
import {
  checkTicket,
  getTransfers,
  getTransferSummary,
  manualStep1,
  transferAct,
  type TransferList,
  type TransferRow,
  type TransferSummary,
} from '../api/a3'
import { AdminApiError } from '../api/client'
import { hm, mdhm, wordOf } from '../data/format'
import { Link } from '../shell/Link'
import { Reason } from '../shell/Reason'
import { SortTable, time } from '../shell/SortTable'

const errWord = (e: unknown, fallback: string) => (e instanceof AdminApiError && e.info.message) || fallback

/** ADM-N6 옮기기 이력 · 수동 옮기기(관리자 와이어프레임 v4.2 ⑥-2 · AQ-06 · D-A4) */
const TRANSFER_WORD: Record<TransferRow['status'], string> = {
  pending: '확인 대기',
  open: '진행 중',
  received: '마치기 전',
  used: '옮김',
  cancelled: '취소',
  failed: '실패',
  expired: '기한 지남',
}

export function Transfers({ alias, go }: { alias: string; go: (to: string) => void }) {
  const [data, setData] = useState<TransferList | null>(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback(() => {
    getTransfers(alias)
      .then(setData)
      .catch(() => setFailed(true))
  }, [alias])
  useEffect(() => {
    load()
  }, [load])

  const pending = data?.items.find((t) => t.method === 'manual' && t.status === 'pending')
  const toReview = data?.items.find((t) => t.method === 'manual' && t.status !== 'pending' && t.review_needed)
  return (
    <>
      <header className="a-head-col">
        <Link className="a-back" to={`/family/${alias}`} go={go}>
          ‹ 가구 {alias}
        </Link>
        <div className="a-title-row">
          <h1 className="a-h1">옮기기 이력 · 수동 옮기기</h1>
          <span className="a-sub">6번 가족·기기 · P0 · 가명</span>
        </div>
        {failed && <span className="a-sub">가구를 찾지 못했어요</span>}
      </header>
      <section className="a-panel a-panel-8" aria-label="옮기기 이력">
        <h2 className="a-h2">옮기기 이력</h2>
        <SortTable
          rows={data?.items}
          cols={[
            { label: '때', by: (t) => time(t.at) },
            { label: '방식', by: (t) => t.method_word },
            { label: '예전 기기', by: (t) => t.from_device },
            { label: '새 기기', by: (t) => t.to_device },
            { label: '결과', by: (t) => t.result },
          ]}
          status={(t) => wordOf(TRANSFER_WORD, t.status)}
          empty="옮긴 적이 없어요"
        >
          {(t, _i, no) => (
            <tr key={t.id}>
              {no}
              <td>{mdhm(t.at)}</td>
              <td>{t.method_word}</td>
              <td>{t.from_device ?? '—'}</td>
              <td>{t.to_device ?? '—'}</td>
              <td className={t.status === 'pending' || t.review_needed ? 'a-res is-partial' : undefined}>
                {t.result}
                {t.review_needed ? ' · 사후 검토 필요' : ''}
              </td>
            </tr>
          )}
        </SortTable>
      </section>
      {data && (
        <div className="a-cols">
          <div className="a-col">
            {pending ? (
              <Step2 t={pending} admins={data.admins} done={load} />
            ) : (
              <Step1 alias={alias} data={data} done={load} />
            )}
            {toReview && <Step2 t={toReview} admins={data.admins} done={load} />}
          </div>
          <section className="a-panel a-side" aria-label="옮긴 뒤 일어나는 일">
            <h2 className="a-h2">옮긴 뒤 일어나는 일</h2>
            <ul className="a-lines-list">
              <li>
                2단계가 끝나면 예전 기기 토큰 · 푸시를 바로 끊어요(해제와 같음) → 예전 폰이 켜지면 첫 화면 + 한 줄(앱
                O00r)
              </li>
              <li>
                6자리 옮기기 번호(한 번만 쓸 수 있어요)를 보호자 문의 답으로 보내요. 번호는 이 화면에도 보이지 않아요
              </li>
              <li>새 폰은 &apos;새 폰으로 옮겨오기&apos;(앱 O03a) 번호 칸에 넣어요. 5번 틀리면 10분 잠금</li>
              <li>새 폰에 같은 사람을 잇고 서버 기록을 받아 가요 · 알람은 새 폰에서 다시 예약</li>
              <li>받으면 문의 답 &apos;옮겼어요&apos; + 앱 상태 &apos;해결됐어요&apos;</li>
              <li>감사 이력: 누가 · 언제 · 왜 · 결과(admin_audit) · 옮기기 이력(transfer)</li>
              <li>보호자가 없으면 운영 메일로 받은 뒤 같은 절차(앱 O03b)</li>
            </ul>
          </section>
        </div>
      )}
      <Summary go={go} />
    </>
  )
}

/** 모든 가구: 방법마다 몇 번 옮겼고 어디서 멈췄나(FR-PLT-030) */
function Summary({ go }: { go: (to: string) => void }) {
  const [sum, setSum] = useState<TransferSummary | null>(null)
  useEffect(() => {
    getTransferSummary()
      .then(setSum)
      .catch(() => setSum(null))
  }, [])
  if (!sum) return null
  return (
    <>
      <section className="a-panel a-panel-8" aria-label="방법별 옮기기">
        <h2 className="a-h2">모든 가구 · 최근 {sum.days}일 · 방법별</h2>
        <SortTable
          rows={sum.methods}
          cols={[
            { label: '방식', by: (m) => m.method_word },
            { label: '옮김', by: (m) => m.done },
            { label: '마치기 전', by: (m) => m.moving },
            { label: '실패', by: (m) => m.failed },
          ]}
          empty="옮긴 적이 없어요"
        >
          {(m, _i, no) => (
            <tr key={m.method}>
              {no}
              <td>{m.method_word}</td>
              <td>{m.done}</td>
              <td>{m.moving}</td>
              <td className={m.failed ? 'a-res is-fail' : undefined}>{m.failed}</td>
            </tr>
          )}
        </SortTable>
      </section>
      <section className="a-panel a-panel-8" aria-label="끝까지 가지 못한 옮기기">
        <h2 className="a-h2">모든 가구 · 끝까지 가지 못한 옮기기</h2>
        <SortTable
          rows={sum.stuck}
          cols={[
            { label: '때', by: (t) => time(t.at) },
            { label: '가구', by: (t) => t.household },
            { label: '방식', by: (t) => t.method_word },
            { label: '멈춘 단계', by: (t) => t.result },
          ]}
          status={(t) => wordOf(TRANSFER_WORD, t.status)}
          empty="멈춘 것이 없어요"
        >
          {(t, _i, no) => (
            <tr key={t.id}>
              {no}
              <td>{mdhm(t.at)}</td>
              <td className="a-mono">
                {t.household ? (
                  <Link className="a-btn-link" to={`/family/${t.household}`} go={go}>
                    {t.household}
                  </Link>
                ) : (
                  '—'
                )}
              </td>
              <td>{t.method_word}</td>
              <td className={t.status === 'failed' ? 'a-res is-fail' : 'a-res is-partial'}>{t.result}</td>
            </tr>
          )}
        </SortTable>
      </section>
    </>
  )
}

function Step1({ alias, data, done }: { alias: string; data: TransferList; done: () => void }) {
  const [ref, setRef] = useState('')
  // D-1226-31: 고르기 칸에 보이는 사람이 곧 고른 값(환자 폰이 없으면 첫 사람)
  const first = data.people.find((p) => p.role_word === '환자 폰') ?? data.people[0]
  const [picked, setPerson] = useState('')
  const person = data.people.some((p) => p.person_id === picked) ? picked : (first?.person_id ?? '')
  const [reason, setReason] = useState('')
  const [chk, setChk] = useState<{ household_ok: boolean; permission_ok: boolean; sender: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    setChk(null)
    const r = ref.trim()
    if (!/^[QR]-/i.test(r) || r.length < 6 || !person) return
    const t = setTimeout(() => {
      checkTicket(alias, r, person)
        .then(setChk)
        .catch(() => setChk(null))
    }, 400)
    return () => clearTimeout(t)
  }, [alias, ref, person])

  const ready = !!chk?.household_ok && !!chk.permission_ok && !!reason.trim() && !busy
  const send = () => {
    setBusy(true)
    setErr('')
    manualStep1(alias, ref.trim(), person, reason.trim())
      .then(done)
      .catch((e: unknown) => setErr(errWord(e, '1단계를 남기지 못했어요')))
      .finally(() => setBusy(false))
  }
  const who = data.people.find((p) => p.person_id === person)
  return (
    <section className="a-panel a-panel-8" aria-label="수동 옮기기">
      <h2 className="a-h2">수동 옮기기 · 예전 폰이 없을 때</h2>
      <label className="a-field">
        문의 번호 (보호자 폰 X12a &apos;가족 연결&apos;로 받음)
        <input className="a-input a-mono" value={ref} onChange={(e) => setRef(e.target.value.toUpperCase())} />
      </label>
      <label className="a-field">
        옮길 사람 · 예전 기기
        <select className="a-select" value={person} onChange={(e) => setPerson(e.target.value)}>
          {data.people.map((p) => (
            <option key={p.person_id} value={p.person_id}>
              {p.person} · {p.role_word} {p.device}
              {p.revoked ? ' (해제됨)' : ''}
            </option>
          ))}
        </select>
      </label>
      <Reason value={reason} set={setReason} chips={['예전 폰 분실 · 보호자 확인 · 문의 답으로 알림']} />
      <ul className="a-checks">
        <li className={chk?.household_ok ? 'is-ok' : undefined}>1 문의 번호와 가구가 맞음</li>
        <li className={chk?.permission_ok ? 'is-ok' : undefined}>
          2 보호자 관리 권한으로 보낸 &apos;가족 연결&apos; 문의{chk?.sender ? ` · ${chk.sender}가 보냄` : ''}
        </li>
        <li>
          3 두 단계 확인{' '}
          {data.admins < 2 ? '(관리자 1명: 10분 뒤 같은 사람이 다시 확인 + 사후 검토)' : '(다른 관리자 승인)'}
        </li>
      </ul>
      <div className="a-btns">
        <button type="button" className="a-btn-primary a-btn-pad" disabled={!ready} onClick={send}>
          1단계 확인 요청
        </button>
      </div>
      {who && !who.revoked && <span className="a-note">2단계가 끝나면 {who.device}는 바로 해제돼요.</span>}
      {err && <p className="a-error">{err}</p>}
    </section>
  )
}

function Step2({ t, admins, done }: { t: TransferRow; admins: number; done: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const review = t.status !== 'pending'
  const act = (what: 'approve' | 'cancel' | 'review') => {
    setBusy(true)
    setErr('')
    transferAct(t.id, what, reason.trim())
      .then(() => {
        setReason('')
        done()
      })
      .catch((e: unknown) => setErr(errWord(e, '하지 못했어요')))
      .finally(() => setBusy(false))
  }
  return (
    <section className="a-panel a-panel-8" aria-label={review ? '사후 검토' : '2단계 확인'}>
      <h2 className="a-h2">{review ? '사후 검토 · 같은 사람이 두 단계를 했어요' : '수동 옮기기 · 2단계 확인'}</h2>
      <dl className="a-facts">
        <dt>문의 번호</dt>
        <dd className="a-mono">{t.ref_ticket}</dd>
        <dt>옮길 사람</dt>
        <dd>{t.person}</dd>
        <dt>예전 기기</dt>
        <dd>{t.from_device ?? '—'}</dd>
        <dt>1단계</dt>
        <dd>
          {t.step1?.by} · {mdhm(t.step1?.at)}
        </dd>
        {t.step2 && (
          <>
            <dt>2단계</dt>
            <dd>
              {t.step2.by} · {mdhm(t.step2.at)}
            </dd>
          </>
        )}
      </dl>
      <ul className="a-checks">
        <li className="is-ok">1 문의 번호와 가구가 맞음</li>
        <li className="is-ok">2 보호자 관리 권한으로 보낸 문의</li>
        <li className={t.step2 ? 'is-ok' : undefined}>
          3 두 단계 확인{' '}
          {admins < 2
            ? `(관리자 1명: ${hm(t.step2_after)} 뒤 같은 사람이 다시 확인 + 사후 검토)`
            : '(다른 관리자 승인)'}
        </li>
      </ul>
      <Reason
        value={reason}
        set={setReason}
        chips={review ? ['사후 검토 · 문의와 맞음'] : ['10분 뒤 다시 확인 · 문의와 맞음', '보호자가 예전 폰 찾음']}
      />
      <div className="a-btns">
        {review ? (
          <button
            type="button"
            className="a-btn-primary a-btn-pad"
            disabled={!reason.trim() || busy}
            onClick={() => act('review')}
          >
            사후 검토 끝
          </button>
        ) : (
          <>
            <button
              type="button"
              className="a-btn-primary a-btn-pad"
              disabled={!reason.trim() || busy}
              onClick={() => act('approve')}
            >
              2단계 승인 · 번호 보내기
            </button>
            <button
              type="button"
              className="a-btn-outline a-btn-pad"
              disabled={!reason.trim() || busy}
              onClick={() => act('cancel')}
            >
              취소
            </button>
          </>
        )}
      </div>
      {err && <p className="a-error">{err}</p>}
    </section>
  )
}

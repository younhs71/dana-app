import { useCallback, useEffect, useState } from 'react'
import {
  cancelTest,
  changePolicy,
  getDeploy,
  getReleases,
  getFix,
  getPreview,
  makeLive,
  publishRelease,
  restoreBundle,
  saveRetest,
  withdrawBundle,
  withdrawRelease,
  type DeployState,
  type FixState,
  type Preview,
  type ReleaseState,
} from '../api/a5'
import { AdminApiError } from '../api/client'
import { getHouseholds, type TestHousehold } from '../api/studio'
import { getTicket, setStage, type Ticket } from '../api/support'
import { md, mdhm, wordOf } from '../data/format'
import { STAGE_WORD, STEPS } from '../data/support'
import { Link } from '../shell/Link'
import { Reason } from '../shell/Reason'
import { useTicketRef } from './DrugMatch'
import { SortTable, time } from '../shell/SortTable'

const errWord = (e: unknown, fallback: string) => (e instanceof AdminApiError && e.info.message) || fallback

/** ADM-F2-4 배포: 판 · 정책 · 스위치 · 복원(와이어프레임 v4.2 ②-4 · IX-10 · IX-13 · 희성님 12/13 A5 제안 3 · 4 · 6) */
export function Deploy({ go }: { go: (to: string) => void }) {
  const [d, setD] = useState<DeployState | null>(null)
  const [f, setF] = useState<FixState | null>(null)
  const [homes, setHomes] = useState<TestHousehold[]>([])
  const [failed, setFailed] = useState(false)
  const load = useCallback(() => {
    Promise.all([getDeploy(), getFix()])
      .then(([a, b]) => {
        setD(a)
        setF(b)
      })
      .catch(() => setFailed(true))
  }, [])
  useEffect(() => {
    load()
    getHouseholds()
      .then((r) => setHomes(r.items))
      .catch(() => undefined)
  }, [load])

  const test = f?.test ?? null
  const live = f?.live ?? null
  const target = test ?? f?.draft ?? null
  const ticket = useTicketRef(target?.ref_ticket ?? live?.ref_ticket)
  const serving = d?.bundles.find((b) => b.version === d.serving)
  const byEtag = (etag: string | null | undefined) => d?.dict.by_etag.find((x) => x.etag === etag)?.devices ?? 0
  const sw = d?.policy.switches.support !== false

  return (
    <>
      <header className="a-head-col">
        <Link className="a-back" to="/drugs/fix" go={go}>
          ‹ 교정표{target ? ` ${target.version}판` : ''}
        </Link>
        <h1 className="a-h1">배포 · 시험 가구 먼저</h1>
        {d && (
          <span className="a-sub">
            지금 전체 판: 화면 묶음 {d.serving ?? '—'}판(w{d.serving ?? '—'}) · 교정표 {d.fix.live}판(v{d.fix.live}) ·
            최소 지원 앱 {d.policy.min_native}판(n{d.policy.min_native}) · 비상 스위치 {d.policy.web_mode_word} · 도움 ·
            문의(support) {sw ? '켬' : '끔'} · 최소 앱 판을 올릴 때는 &apos;이 판 아래 기기 n대 · 가구 n&apos;을 먼저
            보고 이유를 적어요
          </span>
        )}
        {failed && <p className="a-error">배포 상태를 읽지 못했어요</p>}
      </header>
      <section className="a-panel a-panel-8" aria-label="이번 배포">
        <h2 className="a-h2">이번 배포 · 함께 나가는 두 가지</h2>
        <table className="a-table">
          <thead>
            <tr>
              <th>무엇</th>
              <th>판</th>
              <th>바뀌는 것</th>
              <th>호환</th>
              <th>대상</th>
              <th>상태</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>화면 묶음 (OTA)</td>
              <td>{serving ? `${serving.version}판(w${serving.version}) · CI 서명` : '—'}</td>
              <td>CI가 낸 가장 높은 판(거둔 판 빼고)</td>
              <td>{serving ? `브리지 ${serving.min_bridge} 이상 · APK 재배포 없음` : '—'}</td>
              <td>전체 (시험 가구 먼저는 P1)</td>
              <td className="a-res is-ok">{serving ? `적용 ${serving.devices}/${d?.devices.active ?? 0}` : '—'}</td>
            </tr>
            <tr>
              <td>교정표 (데이터)</td>
              <td>
                {test?.version ?? live?.version ?? 0}판(v{test?.version ?? live?.version ?? 0})
              </td>
              <td>
                {test
                  ? `항목 ${test.count}개 (오인식 ${test.misread} · 늘 확인 ${test.check})`
                  : live
                    ? `항목 ${live.count}개`
                    : '교정표 없음'}
              </td>
              <td>옛 판 폰은 모르는 칸을 무시</td>
              <td>{test ? `시험 가구 ${homes.length}` : '전체'}</td>
              <td className="a-res is-ok">
                사전 받음 {byEtag(test ? d?.dict.test_etag : d?.dict.live_etag)}
                {test ? '' : `/${d?.devices.active ?? 0}`}
              </td>
            </tr>
          </tbody>
        </table>
        <div className="a-btns">
          <span className="a-sub">시험 가구:</span>
          {homes.map((h) => (
            <span key={h.label} className="a-pill-line">
              {h.label} · {h.household}
            </span>
          ))}
          {homes.length === 0 && <span className="a-sub">없음(대화 스튜디오 시뮬레이터에서 지정)</span>}
          <span className="a-note a-push-end">화면 묶음 대상 지정은 파일럿 전</span>
        </div>
      </section>
      <div className="a-cols">
        <div className="a-col">
          <Retest f={f} done={load} />
        </div>
        <Next f={f} ticket={ticket} done={load} />
      </div>
      {ticket && <TicketStages id={ticket.id} go={go} />}
      {d && <Policy d={d} done={load} />}
      <Releases />
      {d && <Bundles d={d} done={load} />}
    </>
  )
}

/** 재시험 · 같은 사진: 시험 가구 폰에서 같은 봉투를 다시 찍은 결과를 적는다(판정 · 짧은 메모만) */
function Retest({ f, done }: { f: FixState | null; done: () => void }) {
  const s = f?.test ?? f?.live ?? null
  const [result, setResult] = useState<'pass' | 'fail'>('pass')
  const [note, setNote] = useState('')
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const r = s?.retest
  return (
    <section className="a-panel" aria-label="재시험">
      <h2 className="a-h2">재시험 · 같은 사진{s ? ` (교정표 ${s.version}판)` : ''}</h2>
      {r ? (
        <ul className="a-checks">
          <li className={r.result === 'pass' ? 'is-ok' : 'is-bad'}>
            판정: {r.result === 'pass' ? '통과' : '실패'} · {mdhm(r.at)}
          </li>
          {r.note && <li>{r.note}</li>}
        </ul>
      ) : (
        <span className="a-sub">
          시험 가구 폰에서 같은 봉투를 다시 찍고 MN32 노란 카드 · 저장된 품목을 확인해 적어요. 약 이름 · 사진은 적지
          않아요.
        </span>
      )}
      {s && (
        <>
          <div className="a-btns">
            <label className="a-field a-field-row">
              <input type="radio" name="retest" checked={result === 'pass'} onChange={() => setResult('pass')} /> 통과
            </label>
            <label className="a-field a-field-row">
              <input type="radio" name="retest" checked={result === 'fail'} onChange={() => setResult('fail')} /> 실패
            </label>
            <input
              className="a-input a-grow"
              aria-label="메모"
              placeholder="예: 확인 필요가 붙고 세 함량 중 고르게 함"
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <Reason value={reason} set={setReason} row chips={['같은 봉투 재시험', '합성 묶음 회귀']} />
          <button
            type="button"
            className="a-btn"
            disabled={!reason.trim()}
            onClick={() =>
              saveRetest(s.version, result, note, reason)
                .then(() => {
                  setErr(null)
                  done()
                })
                .catch((e) => setErr(errWord(e, '적지 못했어요')))
            }
          >
            재시험 결과 적기
          </button>
        </>
      )}
      {err && <p className="a-error">{err}</p>}
    </section>
  )
}

/** 다음: 전체 가구에 적용 · 이전 판으로 복원 · 시험 판 거두기 · 문의 종료(모두 이유 필수 · 감사) */
function Next({
  f,
  ticket,
  done,
}: {
  f: FixState | null
  ticket: { ref: string; id: string } | null
  done: () => void
}) {
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const test = f?.test ?? null
  const live = f?.live ?? null
  const prev = f?.history.find((h) => h.status === 'old' && (!live || h.version < live.version)) ?? null
  const act = (p: Promise<unknown>, word: string) =>
    p
      .then(() => {
        setMsg(word)
        setErr(null)
        setReason('')
        done()
      })
      .catch((e) => setErr(errWord(e, '하지 못했어요')))
  const back = live ? (prev?.version ?? 0) : null
  return (
    <section className="a-panel a-next" aria-label="다음 조치">
      <h2 className="a-h2">다음</h2>
      <Reason value={reason} set={setReason} chips={['재시험 통과', '재시험 실패', '오류 신고 해결']} />
      <button
        type="button"
        className="a-btn-primary"
        disabled={!test || !reason.trim()}
        onClick={() =>
          test && act(makeLive(test.version, reason), `교정표 ${test.version}판을 전체 가구에 적용했어요.`)
        }
      >
        전체 가구에 적용
      </button>
      {test ? (
        <button
          type="button"
          className="a-btn-plain"
          disabled={!reason.trim()}
          onClick={() => act(cancelTest(reason), `시험 판(${test.version}판)을 거둬 초안으로 돌렸어요.`)}
        >
          시험 판 거두기 (시험 가구도 {live?.version ?? 0}판으로)
        </button>
      ) : (
        <button
          type="button"
          className="a-btn-plain"
          disabled={back === null || !reason.trim()}
          onClick={() => back !== null && act(makeLive(back, reason), `교정표를 ${back}판으로 복원했어요.`)}
        >
          이전 판으로 복원 (교정표 {back ?? '—'}판)
        </button>
      )}
      <button
        type="button"
        className="a-btn-ok"
        disabled={!ticket || !reason.trim()}
        onClick={() => ticket && act(setStage(ticket.id, 'closed'), `문의 ${ticket.ref}을 종료했어요.`)}
      >
        문의 {ticket?.ref ?? '—'} 종료
      </button>
      <span className="a-note">
        종료하면 사용자에게 상태가 가고 첨부 본문 · 사진은 1년 보관, 읽은 값 공유분은 바로 지워져요. 화면 묶음은 폰이
        낮은 판으로 내려가지 않아 &apos;복원&apos;은 아래 묶음 표의 거둬들이기로 해요.
      </span>
      {msg && (
        <p className="a-done" role="status">
          {msg}
        </p>
      )}
      {err && <p className="a-error">{err}</p>}
    </section>
  )
}

/** 근거 문의의 처리 단계(오류 신고 7칸, 누르기는 문의함에서) */
function TicketStages({ id, go }: { id: string; go: (to: string) => void }) {
  const [t, setT] = useState<Ticket | null>(null)
  useEffect(() => {
    getTicket(id)
      .then(setT)
      .catch(() => undefined)
  }, [id])
  if (!t) return null
  const steps = STEPS[t.kind]
  const at = Math.max(0, (steps as readonly string[]).indexOf(t.stage))
  return (
    <div className="a-btns" aria-label="문의 처리 단계">
      <div className="a-stages a-grow" role="list">
        {steps.map((s, i) => (
          <span key={s} role="listitem" className="a-stage" data-state={i < at ? 'done' : i === at ? 'now' : 'todo'}>
            {STAGE_WORD[s]}
          </span>
        ))}
      </div>
      <Link className="a-link" to={`/support/${id}`} go={go}>
        문의 {t.ref_no} ›
      </Link>
    </div>
  )
}

/** 정책: 최소 지원 앱 판(미리 보기 · IX-10) · 비상 스위치 · 기능 스위치. 바꾸기는 이유 필수 · 감사 */
function Policy({ d, done }: { d: DeployState; done: () => void }) {
  const [min, setMin] = useState(d.policy.min_native)
  const [mode, setMode] = useState(d.policy.web_mode)
  const [support, setSupport] = useState(d.policy.switches.support !== false)
  const [botTime, setBotTime] = useState(d.policy.switches.bot_time !== false)
  const [elder, setElder] = useState(d.policy.switches.elder_ui === true)
  // 서버가 이 스위치를 알 때만 줄을 보인다
  const pickKnown = d.policy.switches.place_pick !== undefined
  const [pick, setPick] = useState(d.policy.switches.place_pick === true)
  const roomKnown = d.policy.switches.report_room !== undefined
  const [room, setRoom] = useState(d.policy.switches.report_room === true)
  const [pv, setPv] = useState<Preview | null>(null)
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const raising = min > d.policy.min_native
  const changed =
    min !== d.policy.min_native ||
    mode !== d.policy.web_mode ||
    support !== (d.policy.switches.support !== false) ||
    botTime !== (d.policy.switches.bot_time !== false) ||
    elder !== (d.policy.switches.elder_ui === true) ||
    pick !== (d.policy.switches.place_pick === true) ||
    room !== (d.policy.switches.report_room === true)
  useEffect(() => {
    if (!raising) return
    let live = true
    getPreview(min)
      .then((p) => live && setPv(p))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [min, raising])
  const preview = raising && pv?.min_native === min ? pv : null
  return (
    <section className="a-panel" aria-label="정책 · 스위치">
      <h2 className="a-h2">정책 · 스위치</h2>
      <div className="a-btns">
        <label className="a-field a-field-row">
          최소 지원 앱 판(n)
          <input
            className="a-input a-input-num"
            type="number"
            min={1}
            value={min}
            onChange={(e) => setMin(Math.max(1, Number(e.target.value) || 1))}
          />
        </label>
        <label className="a-field a-field-row">
          비상 스위치
          <select className="a-select" value={mode} onChange={(e) => setMode(e.target.value as 'AUTO' | 'BUILTIN')}>
            <option value="AUTO">자동(AUTO) · 받은 화면 묶음</option>
            <option value="BUILTIN">내장만(BUILTIN) · APK 안 화면</option>
          </select>
        </label>
        <label className="a-field a-field-row">
          <input type="checkbox" checked={support} onChange={(e) => setSupport(e.target.checked)} />
          도움·문의(support) 켬 — 끄면 앱 도움 · 문의(X10) 줄을 숨김
        </label>
        <label className="a-field a-field-row">
          <input type="checkbox" checked={botTime} onChange={(e) => setBotTime(e.target.checked)} />
          여남이 말풍선 시각(bot_time) 켬 — 끄면 대화방 여남이 말에 보낸 시각을 숨김
        </label>
        <label className="a-field a-field-row">
          <input type="checkbox" checked={elder} onChange={(e) => setElder(e.target.checked)} />
          어르신 화면(elder_ui) 켬 — 크게 보기를 켠 환자 본인 폰이 어르신 화면으로 바뀜. 두 폰 시험이 끝난 뒤 켜기
        </label>
        {pickKnown && (
          <label className="a-field a-field-row">
            <input type="checkbox" checked={pick} onChange={(e) => setPick(e.target.checked)} />
            아픈 곳 고르기(place_pick) 켬 — 처음 적을 때 병과 약에 맞춘 목록을 보이고, 대화방에서 자주 아픈 곳 등록을
            권함
          </label>
        )}
        {roomKnown && (
          <label className="a-field a-field-row">
            <input type="checkbox" checked={room} onChange={(e) => setRoom(e.target.checked)} />
            오류 접수 방(report_room) 켬 — 앱 대화 목록에 사진 · 문서와 함께 오류를 적는 방(C13)을 보임. 시험 가구는
            꺼져 있어도 보임
          </label>
        )}
      </div>
      {raising && (
        <p className="a-warnbox" role="status">
          {min}판으로 올리면 이 판 아래 기기 {preview?.devices ?? '…'}대 · 가구 {preview?.households ?? '…'}가 업데이트
          안내(X14a)를 받아요.
          {preview?.items.length
            ? ` ${preview.items.map((x) => `${x.device}(${x.household ?? '—'} · 앱 ${x.native}판)`).join(', ')}`
            : ''}
        </p>
      )}
      {mode === 'BUILTIN' && d.policy.web_mode !== 'BUILTIN' && (
        <p className="a-warnbox">
          내장만(BUILTIN)으로 바꾸면 모든 폰이 받은 화면 묶음 대신 APK 안 화면을 써요(비상용).
        </p>
      )}
      <Reason value={reason} set={setReason} row chips={['브리지 판 올림', '화면 묶음 장애', '문의 몰림']} />
      <button
        type="button"
        className="a-btn"
        disabled={!changed || !reason.trim() || (raising && !preview)}
        onClick={() =>
          changePolicy({
            ...(min !== d.policy.min_native ? { min_native: min } : {}),
            ...(mode !== d.policy.web_mode ? { web_mode: mode } : {}),
            ...(support !== (d.policy.switches.support !== false) ||
            botTime !== (d.policy.switches.bot_time !== false) ||
            elder !== (d.policy.switches.elder_ui === true) ||
            pick !== (d.policy.switches.place_pick === true) ||
            room !== (d.policy.switches.report_room === true)
              ? {
                  switches: {
                    support,
                    bot_time: botTime,
                    elder_ui: elder,
                    ...(pickKnown ? { place_pick: pick } : {}),
                    ...(roomKnown ? { report_room: room } : {}),
                  },
                }
              : {}),
            reason,
          })
            .then((r) => {
              setMsg(`바꿨어요: ${r.changed.join(', ')}`)
              setErr(null)
              setReason('')
              done()
            })
            .catch((e) => setErr(errWord(e, '바꾸지 못했어요')))
        }
      >
        정책 바꾸기
      </button>
      {msg && (
        <p className="a-done" role="status">
          {msg}
        </p>
      )}
      {err && <p className="a-error">{err}</p>}
    </section>
  )
}

/** 화면 묶음 · 기기별 적용 결과 · 거둬들이기(폰은 낮은 판으로 내려가지 않음 → 아직 안 받은 폰에만 효과) */
function Bundles({ d, done }: { d: DeployState; done: () => void }) {
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const act = (p: Promise<unknown>) =>
    p
      .then(() => {
        setErr(null)
        setReason('')
        done()
      })
      .catch((e) => setErr(errWord(e, '하지 못했어요')))
  return (
    <section className="a-panel" aria-label="화면 묶음">
      <div className="a-panel-head">
        <h2 className="a-h2">화면 묶음 · 기기별 적용</h2>
        <span className="a-note">
          최근 {d.devices.active_days}일에 온 폰 {d.devices.active}대 · 앱 판:{' '}
          {d.devices.by_native.map((x) => `${x.version}판(n${x.version}) ${x.devices}대`).join(' · ') || '—'}
          {d.devices.unknown ? ` · 판 모름 ${d.devices.unknown}대` : ''}
        </span>
      </div>
      <SortTable
        rows={d.bundles}
        cols={[
          { label: '판', by: (b) => b.version },
          { label: '호환', by: (b) => b.min_bridge },
          { label: '낸 날', by: (b) => time(b.created_at) },
          { label: '이 판 쓰는 폰', by: (b) => b.devices },
          { label: '상태', by: (b) => (b.withdrawn_at ? 2 : b.version === d.serving ? 0 : 1) },
          { label: <span className="a-sr">조치</span> },
        ]}
        status={(b) => (b.withdrawn_at ? '거둠' : b.version === d.serving ? '지금 주는 판' : '지난 판')}
        empty="CI가 낸 화면 묶음이 없어요(APK 안 화면을 씀)"
      >
        {(b, _i, no) => (
          <tr key={b.version} aria-selected={b.version === d.serving}>
            {no}
            <td>
              {b.version}판(w{b.version})
            </td>
            <td>브리지 {b.min_bridge} 이상</td>
            <td>{md(b.created_at)}</td>
            <td>{b.devices}대</td>
            <td className={b.withdrawn_at ? 'a-res is-fail' : b.version === d.serving ? 'a-res is-ok' : undefined}>
              {b.withdrawn_at ? `거둠 ${md(b.withdrawn_at)}` : b.version === d.serving ? '지금 주는 판' : '지난 판'}
            </td>
            <td>
              {b.withdrawn_at ? (
                <button
                  type="button"
                  className="a-btn a-btn-sm"
                  disabled={!reason.trim()}
                  onClick={() => act(restoreBundle(b.version, reason))}
                >
                  다시 주기
                </button>
              ) : (
                <button
                  type="button"
                  className="a-btn a-btn-sm"
                  disabled={!reason.trim()}
                  onClick={() => act(withdrawBundle(b.version, reason))}
                >
                  거둬들이기
                </button>
              )}
            </td>
          </tr>
        )}
      </SortTable>
      <Reason value={reason} set={setReason} row chips={['화면 깨짐', '고침 확인']} />
      <span className="a-note">
        거둔 판은 아직 안 받은 폰에 주지 않아요. 이미 받은 폰을 되돌리려면 비상 스위치 &apos;내장만(BUILTIN)&apos;나 CI
        새 판을 써요. 폰이 거둔 판을 보고 스스로 앞 판으로 가는 것은 다음 APK 때(개선).
      </span>
      {err && <p className="a-error">{err}</p>}
    </section>
  )
}

const STATUS_WORD = { pending: '대기', live: '공개', withdrawn: '중지' } as const
const mb = (n: number) => `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}MB`

/** APK 판(자체배포 설계서 v4.1 5장 · DST-07): CI가 올린 대기 판을 공개 · 중지. 다운로드 페이지는 공개 판 중 가장 높은 것 */
function Releases() {
  const [s, setS] = useState<ReleaseState | null>(null)
  const [failed, setFailed] = useState(false)
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    getReleases()
      .then(setS)
      .catch(() => setFailed(true))
  }, [])
  const act = (p: Promise<ReleaseState>, word: string) =>
    p
      .then((r) => {
        setS(r)
        setMsg(word)
        setErr(null)
        setReason('')
        setNotes('')
      })
      .catch((e) => setErr(errWord(e, '하지 못했어요')))
  return (
    <section className="a-panel" aria-label="APK 판">
      <div className="a-panel-head">
        <h2 className="a-h2">APK 판 · 앱 받는 곳(/download)</h2>
        <span className="a-note">
          지금 받는 곳에 나오는 판: {s?.serving ? `${s.serving}판` : '없음(준비 중 화면)'} · 공개 · 중지는 이유 필수 ·
          감사
        </span>
      </div>
      {failed && <p className="a-error">APK 판을 읽지 못했어요</p>}
      <SortTable
        rows={s?.items}
        cols={[
          { label: '판', by: (r) => r.version_code },
          { label: '크기', by: (r) => r.size },
          { label: '커밋', by: (r) => r.git_sha },
          { label: '상태', by: (r) => wordOf(STATUS_WORD, r.status) },
          { label: '받은 수', by: (r) => r.download_count },
          { label: '올린 때', by: (r) => time(r.created_at) },
          { label: <span className="a-sr">조치</span> },
        ]}
        status={(r) => wordOf(STATUS_WORD, r.status)}
        empty="CI가 올린 APK 판이 없어요"
      >
        {(r, _i, no) => (
          <tr key={r.version_code} aria-selected={r.version_code === s?.serving}>
            {no}
            <td>
              {r.version_name} ({r.version_code}판 · n{r.version_code})
            </td>
            <td>{mb(r.size)}</td>
            <td>{r.git_sha}</td>
            <td
              className={r.status === 'live' ? 'a-res is-ok' : r.status === 'withdrawn' ? 'a-res is-fail' : undefined}
            >
              {wordOf(STATUS_WORD, r.status)}
              {r.version_code === s?.serving ? ' · 지금 주는 판' : ''}
            </td>
            <td>{r.download_count}</td>
            <td>{md(r.created_at)}</td>
            <td>
              {r.status === 'live' ? (
                <button
                  type="button"
                  className="a-btn a-btn-sm"
                  disabled={!reason.trim()}
                  onClick={() => act(withdrawRelease(r.version_code, reason), `${r.version_name}을 중지했어요.`)}
                >
                  중지
                </button>
              ) : (
                <button
                  type="button"
                  className="a-btn a-btn-sm"
                  disabled={!reason.trim()}
                  onClick={() =>
                    act(
                      publishRelease(r.version_code, reason, notes.trim() ? notes : undefined),
                      `${r.version_name}을 공개했어요.`,
                    )
                  }
                >
                  공개
                </button>
              )}
            </td>
          </tr>
        )}
      </SortTable>
      <label className="a-field">
        이번 판에서 바뀐 것(공개할 때, 3줄 이하 · 받는 곳에 그대로 보임)
        <textarea
          className="a-input"
          rows={3}
          maxLength={600}
          value={notes}
          placeholder="예: 약 등록 화면을 고쳤어요"
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>
      <Reason value={reason} set={setReason} row chips={['가족 공개', '설치 오류', '시험 통과']} />
      {s?.suggest_min_native && (
        <p className="a-warnbox" role="status">
          공개 판({s.suggest_min_native}판)이 최소 지원 앱 판({s.min_native}판)보다 높아요. 옛 판 폰에 업데이트를 꼭
          받게 하려면 위 &apos;정책 · 스위치&apos;에서 최소 지원 앱 판도 올릴까요? (자동으로 올리지 않아요)
        </p>
      )}
      {msg && (
        <p className="a-done" role="status">
          {msg}
        </p>
      )}
      {err && <p className="a-error">{err}</p>}
    </section>
  )
}

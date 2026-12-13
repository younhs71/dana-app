import { useEffect, useState } from 'react'
import { getConfig, setCredit, type ConfigView } from '../../api/a6'
import { AdminApiError } from '../../api/client'
import { mdhm } from '../../data/format'
import { Head } from '../Head'

const todaySeoul = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)

/**
 * ADM-N11 코드 · 설정값(조회 P0 · 편집 P1) — 관리자 와이어프레임 v4.2 ⑪.
 * 위 '운영 값'은 크레딧 잔액 손 입력(A1에서 미룸, A6 제안 2): 넣으면 감사에 남고 상태판 비용 카드에 바로 보인다.
 */
export function Config({ go }: { go: (to: string) => void }) {
  const [data, setData] = useState<ConfigView | null>(null)
  const [amount, setAmount] = useState('')
  const [on, setOn] = useState(todaySeoul)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    getConfig()
      .then(setData)
      .catch(() => setError('설정값을 받지 못했어요'))
  }, [])

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const r = await setCredit({ amount: Number(amount), on, reason: `포털 잔액 ${on} 값` })
      setData((d) => (d ? { ...d, credit: r.credit, credit_by: r.credit_by } : d))
      setAmount('')
      setMsg('크레딧 잔액을 넣었어요. 상태판 비용 카드에 바로 보여요.')
    } catch (e) {
      setError(e instanceof AdminApiError ? e.info.message : '서버에 닿지 않아요')
    } finally {
      setBusy(false)
    }
  }
  const c = data?.credit
  const amountOk = amount.trim() !== '' && Number.isFinite(Number(amount)) && Number(amount) >= 0
  return (
    <>
      <Head
        back={{ label: '상태판', path: '/' }}
        title="코드 · 설정값"
        note="11번 · 조회 P0 · 편집 P1 · 앱이 서버에서 읽는 전환은 MVP 결함 처리 다음 회차"
        go={go}
      />
      <section className="a-panel" aria-label="운영 값">
        <div className="a-panel-head">
          <h2 className="a-h2">운영 값 · Azure 크레딧 잔액(수동)</h2>
          <span className="a-note">
            {c
              ? `지금 $${c.amount} · 기준일 ${c.on} · ${c.source === 'admin' ? `${data?.credit_by ?? ''} ${mdhm(c.updated_at)} 입력` : '서버 설정값(예비)'}`
              : '아직 넣지 않았어요'}
          </span>
        </div>
        <div className="a-row">
          <label className="a-field a-field-row">
            잔액(USD)
            <input
              className="a-input a-input-short"
              inputMode="decimal"
              value={amount}
              placeholder="예: 87"
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label className="a-field a-field-row">
            기준일
            <input
              className="a-input a-input-short"
              type="date"
              value={on}
              max={todaySeoul()}
              onChange={(e) => setOn(e.target.value)}
            />
          </label>
          <button type="button" className="a-btn-primary a-btn-pad" disabled={busy || !amountOk || !on} onClick={save}>
            넣기
          </button>
          <span className="a-note">
            학생 크레딧 잔액은 API로 안 읽혀요. Azure 포털 값을 옮겨 적어 주세요(감사에 남음).
          </span>
        </div>
        {msg && (
          <p className="a-done" role="status">
            {msg}
          </p>
        )}
        {error && (
          <p className="a-error" role="alert">
            {error}
          </p>
        )}
      </section>
      <section className="a-panel" aria-label="설정값">
        <h2 className="a-h2">설정값 (지금 값)</h2>
        <table className="a-table">
          <thead>
            <tr>
              <th>이름</th>
              <th>지금 값</th>
              <th>가족이 바꿈</th>
              <th>등급</th>
              <th>어디에</th>
            </tr>
          </thead>
          <tbody>
            {data?.settings.map((s) => (
              <tr key={s.key}>
                <td>{s.name}</td>
                <td>{s.value}</td>
                <td>{s.family}</td>
                <td>{s.grade_word}</td>
                <td>{s.where}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="a-btns">
        <button type="button" className="a-btn-outline a-btn-pad" disabled>
          값 바꾸기 요청
        </button>
        <span className="s-tier">P1 · 초안 → 시험 가구 → 승인 → 발행</span>
      </div>
      <section className="a-panel" aria-label="공통 코드">
        <h2 className="a-h2">공통 코드 (저장 값 · 조회)</h2>
        <table className="a-table">
          <thead>
            <tr>
              <th>코드 그룹</th>
              <th>값</th>
            </tr>
          </thead>
          <tbody>
            {data?.codes.map((g) => (
              <tr key={g.group}>
                <td className="a-mono">{g.group}</td>
                <td className="a-mono">{g.values.join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}

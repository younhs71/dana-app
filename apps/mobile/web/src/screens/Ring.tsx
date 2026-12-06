import { useEffect, useState } from 'react'
import { useApp, useRows } from '../app/context'
import { DanaCore } from '../bridge/core'
import {
  AGAIN_MINS,
  againOf,
  appFeatures,
  PRE_MINS,
  preOf,
  ringOf,
  RINGS,
  useLocalPref,
  type Ring,
} from '../data/localPrefs'
import { newId } from '../data/store'
import { Screen } from '../ui/kit'

/** X5 · X5a에서 함께 쓰는 지금 값(울리는 방식 · 미리 알림 분 · 다시 묻기 분, 이 폰에만) */
export function useRingPrefs() {
  const [ring, setRing] = useLocalPref('ring')
  const [pre, setPre] = useLocalPref('pre_min')
  const [again, setAgain] = useLocalPref('again_min')
  return {
    ring: ringOf(ring),
    pre: preOf(pre),
    again: againOf(again),
    setRing: (v: Ring) => setRing(v),
    setPre: (n: number) => setPre(String(n)),
    setAgain: (n: number) => setAgain(String(n)),
  }
}

export const ringLabel = (r: Ring) => RINGS.find((x) => x[0] === r)?.[1] ?? '소리+진동'

/**
 * X5a 울리는 방식 · 간격(FR-NTF-014 · 015). 고르면 바로 저장하고 폰이 앞으로의 알람을 다시 건다.
 * 일하는·학교 시간 조용한 알림 · 중요 증상 규칙은 그대로. 가족 소식 푸시 간격과는 따로.
 */
export function RingSettings(props: { onBack: () => void }) {
  const app = useApp()
  const p = useRingPrefs()
  const ds = useRows('device_setting', {})[0]
  const flag = (v: unknown, dflt: boolean) => (v === undefined || v === null ? dflt : v !== false && v !== 0)
  const preOn = flag(ds?.pre_alarm, false)
  const [channel, setChannel] = useState(false)
  const [note, setNote] = useState('')
  useEffect(() => {
    appFeatures().then((i) => setChannel(Boolean(i?.ring)))
  }, [])
  const setDs = async (row: Record<string, unknown>) => {
    await app.store.write('device_setting', ds ? { id: ds.id, ...row } : { id: newId(), ...row })
    app.bump()
  }
  const done = (t: string) => setNote(`${t} · 앞으로의 알람에 바로 써요`)
  async function pickPre(n: number) {
    if (n === 0) {
      // 끄면 정각 알람은 늘 켬(둘 다 꺼지면 알람이 없어짐)
      await setDs({ pre_alarm: false, on_time: true })
      return done('미리 알림 끔')
    }
    await p.setPre(n)
    if (!preOn) await setDs({ pre_alarm: true })
    done(`${n}분 전에 미리 알려요`)
  }
  const chip = (on: boolean) => (on ? 'chip on' : 'chip')
  return (
    <Screen id="X5a" title="울리는 방식 · 간격" onBack={props.onBack}>
      <p className="section">울리는 방식</p>
      <div className="chips" role="radiogroup" aria-label="울리는 방식">
        {RINGS.map(([v, label]) => (
          <button
            key={v}
            role="radio"
            aria-checked={p.ring === v}
            className={chip(p.ring === v)}
            data-testid={`X5a-ring-${v}`}
            onClick={async () => {
              await p.setRing(v)
              done(label)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="sub">조용한 알림으로 정한 약 · 일하는/학교 시간에는 지금처럼 조용히 알려요</p>
      {channel && (
        <button className="btn text" data-testid="X5a-channel" onClick={() => DanaCore.openChannelSettings()}>
          폰에서 알람 소리 고르기 ›
        </button>
      )}

      <p className="section">미리 알림</p>
      <div className="chips" role="radiogroup" aria-label="미리 알림">
        {[0, ...PRE_MINS].map((n) => {
          const on = n === 0 ? !preOn : preOn && p.pre === n
          return (
            <button
              key={n}
              role="radio"
              aria-checked={on}
              className={chip(on)}
              data-testid={`X5a-pre-${n === 0 ? 'off' : n}`}
              onClick={() => void pickPre(n)}
            >
              {n === 0 ? '끔' : `${n}분 전`}
            </button>
          )
        })}
      </div>
      <p className="sub">약 시간 전에 조용히 한 줄 먼저 알려요</p>

      <p className="section">먹었는지 다시 묻기</p>
      <div className="chips" role="radiogroup" aria-label="다시 묻기">
        {AGAIN_MINS.map((n) => (
          <button
            key={n}
            role="radio"
            aria-checked={p.again === n}
            className={chip(p.again === n)}
            data-testid={`X5a-again-${n}`}
            onClick={async () => {
              await p.setAgain(n)
              done(`${n}분 뒤 다시 물어요`)
            }}
          >
            {n}분 뒤
          </button>
        ))}
      </div>
      <p className="sub">답이 없으면 한 번 더 물어요. 미루면 미룬 시각에 물어요</p>
      {note && (
        <p className="notice" role="status">
          {note}
        </p>
      )}
    </Screen>
  )
}

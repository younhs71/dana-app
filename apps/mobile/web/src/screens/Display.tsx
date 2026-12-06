import { Capacitor } from '@capacitor/core'
import { useEffect, useState } from 'react'
import { DanaCore } from '../bridge/core'
import { Chips, Screen } from '../ui/kit'
import { CHARS, PALS, setLook, useLook, type Motion, type Night } from '../ui/look'
import { getTextSize, setTextSize, type TextSize } from '../ui/textSize'
import { Face } from '../ui/yeonami'

/**
 * X6 화면(이 폰에만): 색 6종 · 캐릭터 4종 · 야간 · 움직임 · 크게 보기 · 글자 크기 · 하단 탭 5칸 · 앱 잠금.
 * 앱 잠금은 처음에 꺼져 있다. 켤 때 한 번 풀어 봐야 켜진다(폰에 화면 잠금이 없으면 켤 수 없음).
 */
export function Display(props: { onBack: () => void }) {
  const look = useLook()
  const [size, setSize] = useState<TextSize>(getTextSize())
  const [lockable, setLockable] = useState(false)
  const [note, setNote] = useState('')
  useEffect(() => {
    if (Capacitor.isNativePlatform())
      DanaCore.appInfo()
        .then((i) => setLockable(Boolean(i.lock)))
        .catch(() => undefined)
  }, [])

  async function toggleLock() {
    setNote('')
    if (look.lock) {
      setLook({ lock: false })
      return
    }
    const r = await DanaCore.unlock().catch(() => ({ ok: false, reason: 'error' }))
    if (r.ok) setLook({ lock: true })
    else
      setNote(
        r.reason === 'none'
          ? '폰에 화면 잠금(지문·패턴·PIN)을 먼저 설정해 주세요'
          : '잠금을 풀지 못해 켜지 않았어요. 다시 눌러 주세요',
      )
  }

  const Switch = (p: { on: boolean; title: string; sub: string; onClick: () => void }) => (
    <button className="choice with-icon" role="switch" aria-checked={p.on} onClick={p.onClick}>
      <span className="grow">
        {p.title}
        <small>{p.sub}</small>
      </span>
      <span className={p.on ? 'switch on' : 'switch'} aria-hidden />
    </button>
  )

  return (
    <Screen id="X6" title="화면" onBack={props.onBack}>
      <p className="section">색</p>
      <div className="swatches" role="radiogroup" aria-label="색">
        {/* I-036: 색 6종 — 동그라미 아래에 이름도 보이게(고른 색만 글자로 보여 한 가지로 보였음) */}
        {PALS.map(([v, label, color]) => (
          <button
            key={v}
            role="radio"
            aria-checked={look.pal === v}
            aria-label={label}
            data-testid={`X6-pal-${v}`}
            className="swatch-item"
            onClick={() => setLook({ pal: v })}
          >
            <span className={look.pal === v ? 'swatch on' : 'swatch'} style={{ background: color }} aria-hidden />
            <small aria-hidden>{label}</small>
          </button>
        ))}
      </div>

      <p className="section">캐릭터</p>
      <div className="row">
        <Face large />
        <Chips
          name="char"
          options={CHARS.map(([value, label]) => ({ value, label }))}
          value={look.char}
          onChange={(char) => setLook({ char })}
        />
      </div>

      <p className="section">야간</p>
      <Chips<Night>
        name="night"
        options={[
          { value: 'off', label: '끔' },
          { value: 'on', label: '켬' },
          { value: 'system', label: '폰 설정 따라' },
        ]}
        value={look.night}
        onChange={(night) => setLook({ night })}
      />

      <p className="section">움직임</p>
      <Chips<Motion | 'auto'>
        name="motion"
        options={[
          { value: 'auto', label: '나이에 맞게' },
          { value: 'calm', label: '차분하게' },
          { value: 'normal', label: '보통' },
          { value: 'lively', label: '신나게' },
        ]}
        value={look.motion ?? 'auto'}
        onChange={(m) => setLook({ motion: m === 'auto' ? null : m })}
      />
      <p className="sub">13세 이하·65세 이상은 처음에 '차분하게'로 골라 둬요. 폰의 '동작 줄이기'를 켜면 멈춰요</p>

      <p className="section">글자</p>
      <Chips
        name="size"
        options={[
          { value: 'small', label: '작게' },
          { value: 'normal', label: '보통' },
          { value: 'large', label: '크게' },
        ]}
        value={size}
        onChange={(v: TextSize) => {
          setTextSize(v)
          setSize(v)
        }}
      />
      <div className="group">
        <Switch
          on={look.large}
          title="크게 보기"
          sub="글자 20 · 버튼을 더 크게. 켜면 위 글자 크기보다 앞서요"
          onClick={() => setLook({ large: !look.large })}
        />
        <Switch
          on={look.tabs5}
          title="아래 탭 5칸"
          sub="진료를 더보기에서 꺼내 아래 탭에 둬요"
          onClick={() => setLook({ tabs5: !look.tabs5 })}
        />
      </div>

      {lockable && (
        <>
          <p className="section">앱 잠금</p>
          <div className="group">
            <Switch
              on={look.lock}
              title="앱을 열 때 잠금"
              sub="지문, 안 되면 폰 화면 잠금(패턴·PIN)으로 열어요. 약 알림은 잠겨 있어도 와요"
              onClick={toggleLock}
            />
          </div>
          {note && <p className="notice">{note}</p>}
        </>
      )}
      <p className="sub">이 화면의 설정은 이 폰에만 적용돼요. 가족은 각자 자기 폰에서 골라요</p>
    </Screen>
  )
}

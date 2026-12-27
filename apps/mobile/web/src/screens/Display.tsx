import { Capacitor } from '@capacitor/core'
import { useEffect, useState, type ReactNode } from 'react'
import { DanaCore } from '../bridge/core'
import { appFeatures, useLocalPref } from '../data/localPrefs'
import { Chips, Screen, Sheet } from '../ui/kit'
import { CHARS, DEFAULT_LOOK, PALS, setLook, useLook, type Motion, type Night } from '../ui/look'
import { getTextSize, setTextSize, type TextSize } from '../ui/textSize'
import { Face } from '../ui/yeonami'
import { nameOf, useApp, useCanWrite, useRows } from '../app/context'
import { newId } from '../data/store'
import { rememberPersonLook } from '../data/personLook'
import { useSetting } from '../data/settings'
import { LineIcon } from '../ui/icons'

/**
 * X6 화면(이 폰에만): 색 6종 · 캐릭터 4종 · 야간 · 움직임 · 크게 보기 · 글자 크기 · 하단 탭 5칸 · 앱 잠금.
 * 앱 잠금은 처음에 꺼져 있다. 켤 때 한 번 풀어 봐야 켜진다(폰에 화면 잠금이 없으면 켤 수 없음).
 */
export function Display(props: { onBack: () => void }) {
  const app = useApp()
  if (app.person && app.me && app.person !== app.me) return <PersonDisplay person={app.person} onBack={props.onBack} />
  return <MyDisplay onBack={props.onBack} />
}

/** 이 폰(본인)이 바꾼 글자 크기 · 크게 보기를 사람 설정에도 써 둔다(보호자 GM7에서 같은 값이 보이게, D-B6-05) */
function useMirrorMine() {
  const app = useApp()
  const ps = useRows('person_setting', app.me ? { person_id: app.me } : null)[0]
  return async (patch: { size?: TextSize; large?: boolean }) => {
    if (!app.me) return
    rememberPersonLook(patch)
    try {
      if (patch.size)
        await app.store.write(
          'person_setting',
          ps ? { id: ps.id, text_size: patch.size } : { id: newId(), person_id: app.me, text_size: patch.size },
        )
      if (patch.large !== undefined) await app.store.write('person', { id: app.me, large_text: patch.large })
    } catch {
      // 서버에 못 써도 이 폰에는 이미 적용됨
    }
  }
}

function MyDisplay(props: { onBack: () => void }) {
  const elderFrom = useSetting('elder_from_age')
  const look = useLook()
  const mirror = useMirrorMine()
  const [size, setSize] = useState<TextSize>(getTextSize())
  const [lockable, setLockable] = useState(false)
  const [note, setNote] = useState('')
  // FR-PLT-004 화면 캡처 막기(이 폰에만, 처음 값은 빌드 설정 — 가족용 · 파일럿은 허용)
  const [capture, setCapture] = useLocalPref('capture_block')
  const captureOn = capture === '1'
  const [reset, setReset] = useState(false)
  const [done, setDone] = useState('')
  async function toggleCapture() {
    const on = !captureOn
    const info = await appFeatures()
    if (info?.secure) await DanaCore.setSecure({ on }).catch(() => undefined)
    await setCapture(on ? '1' : '0')
  }
  // FR-PLT-008 처음 모습으로: 글자 크기 · 색 · 캐릭터 · 움직임 · 밤 · 크게 보기만(잠금 · 캡처 · 기록 · 알림은 그대로)
  function resetLook() {
    setLook({
      pal: DEFAULT_LOOK.pal,
      char: DEFAULT_LOOK.char,
      night: DEFAULT_LOOK.night,
      motion: DEFAULT_LOOK.motion,
      large: DEFAULT_LOOK.large,
    })
    setTextSize('normal')
    setSize('normal')
    void mirror({ size: 'normal', large: DEFAULT_LOOK.large })
    setReset(false)
    setDone('처음 모습으로 되돌렸어요')
  }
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

  const Switch = (p: { on: boolean; title: string; sub: ReactNode; onClick: () => void }) => (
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
      <p className="section">글자</p>
      <Chips
        name="size"
        options={[
          { value: 'small', label: '작게' },
          { value: 'normal', label: '보통' },
          { value: 'large', label: '크게' },
          { value: 'xlarge', label: '아주 크게' },
        ]}
        value={size}
        onChange={(v: TextSize) => {
          setTextSize(v)
          setSize(v)
          void mirror({ size: v })
        }}
      />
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
      <p className="sub">
        13세 이하·{elderFrom}세 이상은 처음에 '차분하게'로 골라 둬요. 폰의 '동작 줄이기'를 켜면 멈춰요
      </p>

      {/* FR-PLT-007 보는 방식: 처음 시작(OP9)에서 고른 값이 기본, 바꾸면 바로 */}
      <p className="section">보는 방식</p>
      <Chips<'all' | 'step'>
        name="view"
        options={[
          { value: 'all', label: '한 화면에 모두' },
          { value: 'step', label: '한 단계씩 천천히' },
        ]}
        value={look.view}
        onChange={(view) => setLook({ view })}
      />
      <p className="sub" data-testid="X6-view-note">
        한 단계씩: 아픈 곳 기록을 곳 → 얼마나 → 언제 하나씩 묻고 글자 · 버튼을 크게 보여요. 약 추가는 원래 한
        단계씩이에요
      </p>

      <div className="group">
        <Switch
          on={look.large}
          title="크게 보기"
          sub="글자와 버튼을 더 크게"
          onClick={() => {
            setLook({ large: !look.large })
            void mirror({ large: !look.large })
          }}
        />
      </div>

      {lockable && (
        <>
          <p className="section">앱 잠금</p>
          <div className="group">
            <Switch
              on={look.lock}
              title="지문으로 잠그기"
              sub={
                <>
                  앱을 열 때 지문을 확인해요 · <LineIcon name="bell" />약 알림은 잠겨도 와요
                </>
              }
              onClick={toggleLock}
            />
          </div>
          {note && <p className="notice">{note}</p>}
        </>
      )}
      <p className="section">화면 캡처</p>
      <div className="group">
        <button
          className="choice with-icon"
          role="switch"
          aria-checked={captureOn}
          data-testid="X6-capture"
          onClick={() => void toggleCapture()}
        >
          <span className="grow">
            화면 캡처 막기
            <small>
              켜면 캡처 · 화면 녹화 · 최근 앱 미리 보기에 다나 화면이 안 보여요. 잠금 화면 위 약 알람은 늘 막아요
            </small>
          </span>
          <span className={captureOn ? 'switch on' : 'switch'} aria-hidden />
        </button>
      </div>
      <p className="sub">이 화면의 설정은 이 폰에만 적용돼요. 가족은 각자 자기 폰에서 골라요</p>
      <button className="btn text" data-testid="X6-reset" onClick={() => setReset(true)}>
        처음 모습으로 되돌리기
      </button>
      {done && (
        <p className="notice" role="status">
          {done}
        </p>
      )}
      {reset && (
        <Sheet title="처음 모습으로 되돌릴까요?" onClose={() => setReset(false)}>
          <p className="sub">
            글자 크기 · 색 · 캐릭터 · 움직임 · 야간 · 크게 보기를 처음 값으로 돌려요. 앱 잠금 · 화면 캡처 · 기록 ·
            알림은 그대로예요
          </p>
          <button className="btn primary" data-testid="X6-reset-yes" onClick={resetLook}>
            되돌리기
          </button>
          <button className="btn text" onClick={() => setReset(false)}>
            그대로 둘게요
          </button>
        </Sheet>
      )}
    </Screen>
  )
}

/**
 * GM7 '화면 · 크게 보기 · 글씨 크기(어머님 폰)'(D-B6-05): 보호자가 그 사람 폰의 글자 크기 · 크게 보기만 정한다.
 * 색 · 캐릭터 · 잠금 · 캡처는 그 폰에만(Q-45). 관리 보호자만 바꾼다.
 */
function PersonDisplay(props: { person: string; onBack: () => void }) {
  const app = useApp()
  const canWrite = useCanWrite(props.person)
  const p = app.persons.find((x) => x.id === props.person)
  const ps = useRows('person_setting', { person_id: props.person })[0]
  const name = nameOf(app.persons, props.person)
  const size: TextSize =
    ps?.text_size === 'small' || ps?.text_size === 'large' || ps?.text_size === 'xlarge' ? ps.text_size : 'normal'
  const large = p?.large_text === true || p?.large_text === 1
  async function setSize(v: TextSize) {
    await app.store.write(
      'person_setting',
      ps ? { id: ps.id, text_size: v } : { id: newId(), person_id: props.person, text_size: v },
    )
    app.bump()
  }
  async function toggleLarge() {
    await app.store.write('person', { id: props.person, large_text: !large })
    app.bump()
  }
  return (
    <Screen id="X6" title="화면" onBack={props.onBack}>
      <p className="section">{name} 폰 · 글자</p>
      <Chips
        name="size"
        options={[
          { value: 'small', label: '작게' },
          { value: 'normal', label: '보통' },
          { value: 'large', label: '크게' },
          { value: 'xlarge', label: '아주 크게' },
        ]}
        value={size}
        onChange={(v: TextSize) => canWrite && void setSize(v)}
      />
      <div className="group">
        <button
          className="choice with-icon"
          role="switch"
          aria-checked={large}
          data-testid="X6-person-large"
          disabled={!canWrite}
          onClick={toggleLarge}
        >
          <span className="grow">
            크게 보기
            <small>글자와 버튼을 더 크게</small>
          </span>
          <span className={large ? 'switch on' : 'switch'} aria-hidden />
        </button>
      </div>
      <p className="field-hint">
        {canWrite
          ? `${name} 폰에 적용돼요 · 색 · 잠금 같은 다른 화면 설정은 ${name} 폰에서 바꿔요`
          : '보기만 하는 가족은 바꿀 수 없어요'}
      </p>
    </Screen>
  )
}

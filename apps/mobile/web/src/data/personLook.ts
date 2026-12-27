import { useEffect } from 'react'
import { useApp, useRows } from '../app/context'
import { setLook } from '../ui/look'
import { asTextSize, setTextSize } from '../ui/textSize'
import { applyLarge, patientPhone, type LargePatch } from '../app/elder'
import { elderUiOn } from '../app/switches'
import { newId, type Store } from './store'

/**
 * D-B6-05 · GM7 '화면(어머님 폰)': 보호자가 사람 설정으로 바꾼 글자 크기(person_setting.text_size)와
 * 크게 보기(person.large_text)를 그 사람 폰에 적용한다. 색 · 잠금 · 캡처 같은 나머지 X6은 그대로 이 폰에만.
 *
 * 서버 값이 '마지막으로 본 값'과 달라졌을 때만 적용한다 — 처음 열 때는 기억만 해 이 폰에서 이미 고른 값을 덮지 않는다.
 * 이 폰(본인)이 X6에서 바꾸면 같은 값을 사람 설정에도 써 두므로(rememberPersonLook) 다시 적용되지 않는다.
 */
const SEEN = 'dana.personLookSeen'

type Seen = { size: string | null; large: boolean | null }

function readSeen(): Seen | null {
  try {
    const v = localStorage.getItem(SEEN)
    return v ? (JSON.parse(v) as Seen) : null
  } catch {
    return null
  }
}

function writeSeen(v: Seen) {
  try {
    localStorage.setItem(SEEN, JSON.stringify(v))
  } catch {
    // 저장이 안 되면 다음에 한 번 더 적용될 뿐
  }
}

const bool = (v: unknown): boolean | null => (v === undefined || v === null ? null : v !== false && v !== 0)

/** 이 폰(본인)이 X6에서 바꾼 값을 '본 값'으로 기억(다음 동기화 때 다시 적용하지 않게) */
export function rememberPersonLook(patch: Partial<Seen>) {
  writeSeen({ ...(readSeen() ?? { size: null, large: null }), ...patch })
}

/**
 * 이 폰(본인)이 바꾼 글자 크기 · 크게 보기를 사람 설정에도 써 둔다(보호자 GM7에서 같은 값이 보이게, D-B6-05).
 * 어르신 화면을 켤 때는 전체 화면 알람도 같은 줄에(X5에서 따로 끌 수 있음)
 */
export function saveMyLook(store: Store, me: string, patch: Partial<LargePatch>): Promise<void> {
  const { size, large } = patch
  rememberPersonLook({ ...(size ? { size } : {}), ...(large === undefined ? {} : { large }) })
  // 차례대로 적는다: 잇달아 누르면 설정 줄이 둘 생겨 앞에 고른 크기로 되돌아갔다
  saving = saving.then(() => writeMyLook(store, me, patch))
  return saving
}

let saving: Promise<void> = Promise.resolve()

async function writeMyLook(store: Store, me: string, patch: Partial<LargePatch>): Promise<void> {
  const { size, large, fullscreen } = patch
  try {
    if (size || fullscreen) {
      const row = (await store.select('person_setting', { person_id: me }))[0]
      await store.write('person_setting', {
        ...(row ? { id: row.id } : { id: newId(), person_id: me }),
        ...(size ? { text_size: size } : {}),
        ...(fullscreen ? { fullscreen_alarm: true } : {}),
      })
    }
    if (large !== undefined) await store.write('person', { id: me, large_text: large })
  } catch {
    // 서버에 못 써도 이 폰에는 이미 적용됨
  }
}

export function usePersonLook() {
  const app = useApp()
  const mine = app.everybody.find((p) => p.id === app.me)
  const ps = useRows('person_setting', app.me ? { person_id: app.me } : null)[0]
  const nowSize = asTextSize(ps?.text_size)
  const nowLarge = bool(mine?.large_text)
  useEffect(() => {
    if (!mine) return
    const seen = readSeen()
    const next = { size: nowSize, large: nowLarge }
    if (!seen) return writeSeen(next)
    if (nowSize && nowSize !== seen.size) setTextSize(nowSize)
    if (nowLarge !== null && nowLarge !== seen.large) {
      // 가족이 대신 켜고 끈 것도 고른 것으로 본다(E0를 다시 묻지 않음)
      if (elderUiOn() && patientPhone(mine, app.guardianPhone)) applyLarge(nowLarge)
      else setLook({ large: nowLarge })
    }
    if (nowSize !== seen.size || nowLarge !== seen.large) writeSeen(next)
  }, [mine, nowSize, nowLarge, app.guardianPhone])
}

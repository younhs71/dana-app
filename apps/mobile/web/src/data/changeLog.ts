/**
 * 진단 기록(R-1220-04 · 희성님 12/20 09:25 '재현 없이 기록만 보고도 원인을 알 수 있게').
 * 약 시각 · 일정 · 생활 시간이 바뀔 때마다 '언제 · 어느 화면 · 어떤 입력으로(휠 · ±분 · 칩 …) · 이전 값 → 새 값'을
 * 이 폰에만 최근 60건 남기고, 오류 신고(X13)를 보낼 때 '함께 보낼 정보'에 붙인다.
 * - 건강 글 · 약 이름 · 사람 이름 · 메모는 넣지 않는다: 값은 시각(HH:MM) · 칸 이름(morning 등) · 날짜 · 숫자만.
 * - 줄 id는 앞 8자만(같은 줄인지 가려 볼 만큼).
 * - 화면 저장소(localStorage)에 둔다 — 앱을 고쳐 깔아도 남고, 서버로는 신고할 때만 간다.
 */

export interface ChangeEntry {
  /** 언제(ISO, 폰 시각) */
  at: string
  /** 어느 화면(MN321a · M7 · MN7 · X1L · TP1 …) */
  screen: string
  /** 무엇이(표.칸, 예: dose_schedule.fixed_time · life_time.at_time · draft.time) */
  what: string
  /** 어느 줄(id 앞 8자 · 칸 이름) */
  row?: string
  from?: string | null
  to?: string | null
  /** 어떤 입력으로 이 값이 됐는지(시각 고르기 시트에서 누른 차례, 예: 'open 21:00 > hour 12 > ok') */
  via?: string
  /** 화면 판 */
  web?: string
}

const KEY = 'dana.diag.changes'
const MAX = 60
/** 시각 고르기 시트 한 번 동안 누른 차례(열기 → 휠 · ±분 → 정하기). 정해지면 다음 기록에 붙고 비운다 */
let steps: string[] = []

const SAFE = /^[\w:.\-+ >=·→]*$/

function clean(v: unknown, n = 40): string | null {
  if (v === null || v === undefined) return null
  const s = String(v).slice(0, n)
  return SAFE.test(s) ? s : '?'
}

export function readChanges(): ChangeEntry[] {
  try {
    const raw = globalThis.localStorage?.getItem(KEY)
    const list = raw ? (JSON.parse(raw) as ChangeEntry[]) : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

/** 시각 고르기에서 누른 것 하나(열기 · 휠 · ±분 · 정하기 · 닫기) */
export function noteStep(step: string) {
  steps.push(clean(step) ?? '?')
  if (steps.length > 20) steps = steps.slice(-20)
}

/** 시트를 열 때 지난 차례를 비우고 시작 값부터 */
export function startSteps(screen: string, value: string) {
  steps = []
  noteStep(`${screen} open ${value}`)
}

/** 마지막 시각 고르기 차례(정하기까지)를 꺼내고 비운다 */
export function takeSteps(): string | undefined {
  if (steps.length === 0) return undefined
  const v = steps.join(' > ')
  steps = []
  return v
}

/** 바뀐 값 하나를 남긴다. 값이 같으면 남기지 않는다 */
export function logChange(e: Omit<ChangeEntry, 'at' | 'via'> & { via?: string }) {
  if ((e.from ?? null) === (e.to ?? null)) return
  const entry: ChangeEntry = {
    at: new Date().toISOString(),
    screen: clean(e.screen) ?? '?',
    what: clean(e.what) ?? '?',
    ...(e.row ? { row: clean(String(e.row).slice(0, 8)) ?? '?' } : {}),
    from: clean(e.from, 120),
    to: clean(e.to, 120),
    ...(e.via ? { via: String(e.via).slice(0, 300) } : {}),
    ...(e.web ? { web: clean(e.web) ?? undefined } : {}),
  }
  try {
    const list = [...readChanges(), entry].slice(-MAX)
    globalThis.localStorage?.setItem(KEY, JSON.stringify(list))
  } catch {
    // 저장소가 꽉 찼거나 막혀도 앱 동작은 그대로
  }
}

/** 오류 신고에 붙일 최근 기록(가장 최근 n건) */
export function recentChanges(n = 30): ChangeEntry[] {
  return readChanges().slice(-n)
}

/** 시험용 */
export function clearChanges() {
  steps = []
  try {
    globalThis.localStorage?.removeItem(KEY)
  } catch {
    // 무시
  }
}

// ── 지금 화면(Screen · Sheet가 알려 줌) ──

const screens: string[] = []
/** 화면 · 시트가 열릴 때 이름을 올리고, 닫힐 때 그 이름을 뺀다(돌려주는 함수) */
export function enterScreen(id: string | undefined): () => void {
  if (!id) return () => undefined
  screens.push(id)
  return () => {
    const i = screens.lastIndexOf(id)
    if (i >= 0) screens.splice(i, 1)
  }
}
export const currentScreen = () => screens[screens.length - 1] ?? '?'

// ── 저장소 쓰기 감시 ──

/** 남길 표와 칸(이름 · 메모 · 양 같은 건강 정보 칸은 빼고, 시각 · 칸 · 날짜 · 반복만) */
const WATCH: Record<string, string[]> = {
  dose_schedule: [
    'slot',
    'fixed_time',
    'starts_date',
    'ends_date',
    'repeat_kind',
    'repeat_n',
    'repeat_day_from',
    'repeat_day_to',
    'deleted_at',
  ],
  life_time: ['slot', 'at_time', 'weekend_time', 'deleted_at'],
  schedule_item: ['schedule_id', 'starts_date', 'ends_date', 'deleted_at'],
  med_bundle: ['status', 'starts_date', 'deleted_at'],
  med_pause: ['starts_date', 'ends_date', 'deleted_at'],
  med_pause_time: ['slot', 'fixed_time', 'starts_date', 'ends_date', 'deleted_at'],
}

type Writer = {
  select(
    table: string,
    where?: Record<string, unknown>,
    orderBy?: string,
    limit?: number,
  ): Promise<Record<string, unknown>[]>
  write(table: string, row: Record<string, unknown>, opts?: { delete?: boolean }): Promise<string>
}

const short = (v: unknown) => (v === null || v === undefined ? null : String(v).slice(0, 10))
const timeish = (k: string, v: unknown) =>
  v === null || v === undefined ? null : k.endsWith('_time') ? String(v).slice(0, 5) : short(v)

/**
 * 약 일정 · 생활 시간 줄을 쓸 때 바뀐 칸을 진단 기록에 남긴다(쓰기 자체는 그대로).
 * 새 줄이면 'new', 고친 줄이면 칸마다 이전 → 새 값. 기록이 실패해도 쓰기는 막지 않는다.
 */
export function withChangeLog<S extends Writer>(store: S, web: string): S {
  return new Proxy(store, {
    get(target, prop, recv) {
      const v = Reflect.get(target, prop, recv)
      if (prop !== 'write' || typeof v !== 'function') return v
      return async (table: string, row: Record<string, unknown>, opts?: { delete?: boolean }) => {
        const watch = WATCH[table]
        let before: Record<string, unknown> | undefined
        if (watch && row.id)
          before = await target
            .select(table, { id: row.id }, undefined, 1)
            .then((r) => r[0])
            .catch(() => undefined)
        const id = await (v as Writer['write']).call(target, table, row, opts)
        if (watch)
          try {
            const screen = currentScreen()
            const rowId = String(row.id ?? id).slice(0, 8)
            if (opts?.delete) logChange({ screen, what: `${table}.delete`, row: rowId, from: 'row', to: null, web })
            else if (!before) {
              const to = watch
                .filter((k) => row[k] !== undefined && row[k] !== null)
                .map((k) => `${k}=${timeish(k, row[k])}`)
                .join(' ')
              logChange({ screen, what: `${table}.new`, row: rowId, from: null, to: to || 'new', web })
            } else
              for (const k of watch)
                if (k in row && timeish(k, row[k]) !== timeish(k, before[k]))
                  logChange({
                    screen,
                    what: `${table}.${k}`,
                    row: rowId,
                    from: timeish(k, before[k]),
                    to: timeish(k, row[k]),
                    web,
                  })
          } catch {
            // 기록 실패는 무시
          }
        return id
      }
    },
  })
}

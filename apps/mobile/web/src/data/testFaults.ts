import type { Store } from './store'

/**
 * 시험 훅(v0.37 5-1, UT-OP5a-17/18): 시험 빌드(VITE_TEST_CLOCK=1)에서만 폰 사본 쓰기의 한 단계를 실패시킨다.
 *   window.__danaFailWrite('person', 1)      → 다음 person 쓰기 한 번 실패(병 이름 저장)
 *   window.__danaFailWrite('medication', 1)  → 다음 약 쓰기 한 번 실패(약 저장)
 *   window.__danaFailWrite()                 → 모두 지움
 * 정식 · 가족용 빌드에는 붙지 않는다.
 */
const fails = new Map<string, number>()

export function failWrite(table?: string, times = 1) {
  if (!table) return fails.clear()
  fails.set(table, Math.max(0, Math.min(20, times)))
}

export function withWriteFaults(store: Store): Store {
  if (import.meta.env.VITE_TEST_CLOCK !== '1') return store
  if (typeof window !== 'undefined')
    (window as unknown as { __danaFailWrite: typeof failWrite }).__danaFailWrite = failWrite
  return new Proxy(store, {
    get(target, prop, recv) {
      const v = Reflect.get(target, prop, recv)
      if (prop !== 'write' || typeof v !== 'function') return v
      return (table: string, ...rest: unknown[]) => {
        const left = fails.get(table) ?? 0
        if (left > 0) {
          fails.set(table, left - 1)
          return Promise.reject(new Error(`시험용 쓰기 실패(${table})`))
        }
        return (v as (...a: unknown[]) => unknown).call(target, table, ...rest)
      }
    },
  })
}

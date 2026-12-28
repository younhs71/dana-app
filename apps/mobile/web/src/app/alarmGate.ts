/**
 * 약 알람 화면이 먼저 뜨게(D-1226-87): 앱이 앞으로 오면 뒤 화면의 카드들이 한꺼번에 다시 읽고 다시 그려,
 * 약이 많은 느린 폰에서는 알람 화면이 그 사이에 끼어 십여 초를 기다렸다.
 * → 알람으로 열렸는지 묻는 동안, 알람이면 그 화면이 뜰 때까지 뒤 화면의 읽기를 세워 둔다. 쓰기 · 알람 화면의 읽기는 세우지 않는다
 */
const MAX_MS = 5_000

let asking = 0
let rung = false
let gate: Promise<void> | null = null
let open = () => {}

/** 뒤 화면의 읽기가 기다릴 것(세우지 않은 때는 null) */
export const alarmGate = () => gate

/** 알람으로 열렸는지 묻는 동안 세운다. 알람이 아니면 답을 받자마자, 무엇이 잘못돼도 [MAX_MS] 뒤에는 푼다 */
export function holdBehind(asked: Promise<string | null>): void {
  asking += 1
  if (!gate) {
    rung = false
    gate = new Promise((done) => {
      const timer = setTimeout(() => releaseBehind(), MAX_MS)
      open = () => {
        clearTimeout(timer)
        done()
      }
    })
  }
  void asked
    .catch(() => null)
    .then((id) => {
      asking -= 1
      if (id) rung = true
      if (!asking && !rung) releaseBehind()
    })
}

/** 알람 화면이 떴거나 닫혔다 */
export function releaseBehind(): void {
  gate = null
  open()
}

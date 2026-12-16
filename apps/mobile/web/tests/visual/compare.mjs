// CI-01 ④ 화면 캡처 비교: capture.mjs가 찍은 그림을 기준 그림(tests/visual/baseline/{화면ID}.png)과 픽셀로 비교한다.
// 기준: 바뀐 픽셀이 화면의 0.5%를 넘으면 실패(개발지시문 v4.0 D-5 ④).
// 기준 그림은 희성님이 B4 v4.2와 나란히 보고 승인한 앱 캡처만 넣는다(D-6). 기준 그림을 바꾸는 PR 본문에는 승인 날짜를 적는다.
// 기준 그림이 아직 없는 화면은 '기준 없음'으로 알리고 실패로 치지 않는다(묶음마다 승인 뒤 더함).
//
// 쓰는 법: node tests/visual/compare.mjs [캡처 폴더=tests/visual/out] [기준 폴더=tests/visual/baseline]
//   차이 그림은 {캡처 폴더}/diff/{화면ID}.png 로 남긴다(CI 산출물로 올림).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'

export const LIMIT = 0.005

/** 두 PNG의 바뀐 픽셀 비율(크기가 다르면 1) */
export function diffRatio(a, b, out) {
  if (a.width !== b.width || a.height !== b.height) return 1
  const diff = out ? new PNG({ width: a.width, height: a.height }) : null
  const n = pixelmatch(a.data, b.data, diff?.data ?? null, a.width, a.height, { threshold: 0.1 })
  if (diff && n > 0) writeFileSync(out, PNG.sync.write(diff))
  return n / (a.width * a.height)
}

function main() {
  const shots = process.argv[2] ?? 'tests/visual/out'
  const size = process.env.VISUAL_SIZE
  const base =
    process.argv[3] ?? (size && size !== '390x844' ? `tests/visual/baseline-${size}` : 'tests/visual/baseline')
  const diffDir = join(shots, 'diff')
  mkdirSync(diffDir, { recursive: true })
  const read = (p) => PNG.sync.read(readFileSync(p))
  const ids = readdirSync(shots)
    .filter((f) => f.endsWith('.png'))
    .map((f) => f.slice(0, -4))
    .sort()
  const bad = []
  const none = []
  let same = 0
  for (const id of ids) {
    const b = join(base, `${id}.png`)
    if (!existsSync(b)) {
      none.push(id)
      continue
    }
    const r = diffRatio(read(join(shots, `${id}.png`)), read(b), join(diffDir, `${id}.png`))
    if (r > LIMIT) bad.push(`${id} ${(r * 100).toFixed(2)}%`)
    else same++
  }
  // 기준 그림은 있는데 이번에 찍지 못한 화면도 실패(길이 끊겨 화면이 빠진 것)
  const lost = existsSync(base)
    ? readdirSync(base)
        .filter((f) => f.endsWith('.png'))
        .map((f) => f.slice(0, -4))
        .filter((id) => !ids.includes(id))
    : []
  console.log(`화면 비교: 통과 ${same} · 차이 넘음 ${bad.length} · 기준 없음 ${none.length} · 캡처 빠짐 ${lost.length}`)
  if (none.length) console.log(`기준 없음(승인 전): ${none.join(' ')}`)
  if (bad.length) console.error(`차이 0.5% 넘음: ${bad.join(', ')}`)
  if (lost.length) console.error(`기준 그림은 있는데 캡처가 없음: ${lost.join(' ')}`)
  process.exit(bad.length || lost.length ? 1 : 0)
}

if (import.meta.url === `file://${process.argv[1]}`) main()

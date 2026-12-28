/**
 * MN1c 찍기 전 화면 살피기(D-1226-93). 글자를 읽어 보는 것이 아니라, 너무 어둡지 않은지와 글자처럼 또렷한 줄이 있는지만 본다.
 * - dark: 조금 더 밝게 · clear: 글자가 잘 보임 · null: 아직 모름(빈 벽 · 흐림) — 아무 말도 하지 않는다
 */
export type Sight = 'dark' | 'clear' | null

/** 살필 때 줄인 너비 */
const WIDTH = 320
/** 평균 밝기(0~255)가 이보다 낮으면 어둡다 */
const DARK = 50
/** 옆 점과의 밝기 차이가 이만큼이면 또렷한 가장자리 */
const EDGE = 28
/** 글자가 있는 종이는 가장자리가 화면의 이만큼은 된다 */
const EDGE_SHARE = 0.015

/** RGBA 점들에서 판단한다 */
export function sightOf(px: ArrayLike<number>, width: number): Sight {
  const n = Math.floor(px.length / 4)
  if (!n || !width) return null
  let sum = 0
  let edges = 0
  let before = 0
  for (let i = 0; i < n; i++) {
    const light = px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11
    sum += light
    if (i % width && Math.abs(light - before) >= EDGE) edges++
    before = light
  }
  if (sum / n < DARK) return 'dark'
  return edges / n >= EDGE_SHARE ? 'clear' : null
}

/** 지금 카메라에 보이는 것을 살핀다. 아직 영상이 없으면 null */
export function lookAt(video: HTMLVideoElement, canvas: HTMLCanvasElement): Sight {
  if (!video.videoWidth) return null
  const h = Math.round((WIDTH * video.videoHeight) / video.videoWidth)
  canvas.width = WIDTH
  canvas.height = h
  try {
    const c = canvas.getContext('2d', { willReadFrequently: true })
    if (!c) return null
    c.drawImage(video, 0, 0, WIDTH, h)
    return sightOf(c.getImageData(0, 0, WIDTH, h).data, WIDTH)
  } catch {
    return null
  }
}

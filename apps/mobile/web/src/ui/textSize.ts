/** 글자 크기(이 폰에만): 작게 · 보통 · 크게(115%) · 아주 크게(130%) · 150%(어르신 화면 X6f에서만). 앱을 열 때 바로 적용한다 */
export type TextSize = 'small' | 'normal' | 'large' | 'xlarge' | 'xxlarge'
const SIZES: readonly TextSize[] = ['small', 'normal', 'large', 'xlarge', 'xxlarge']
const KEY = 'dana.textSize'

/** 저장된 값(이 폰 · 사람 설정)이 아는 크기일 때만 */
export const asTextSize = (v: unknown): TextSize | null => SIZES.find((s) => s === v) ?? null

export function getTextSize(): TextSize {
  try {
    return asTextSize(localStorage.getItem(KEY)) ?? 'normal'
  } catch {
    return 'normal'
  }
}

export function applyTextSize(size: TextSize = getTextSize()) {
  if (size === 'normal') delete document.documentElement.dataset.size
  else document.documentElement.dataset.size = size
}

export function setTextSize(size: TextSize) {
  try {
    localStorage.setItem(KEY, size)
  } catch {
    // 저장 못 해도 지금 화면에는 적용
  }
  applyTextSize(size)
}

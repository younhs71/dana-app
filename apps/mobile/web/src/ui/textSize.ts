/** 글자 크기(이 폰에만): 작게 · 보통 · 크게. 폰 저장소에 두고 앱을 열 때 바로 적용한다 */
export type TextSize = 'small' | 'normal' | 'large' | 'xlarge'
const KEY = 'dana.textSize'

export function getTextSize(): TextSize {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'small' || v === 'large' || v === 'xlarge' ? v : 'normal'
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

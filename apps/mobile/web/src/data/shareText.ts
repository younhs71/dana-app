import { DanaCore } from '../bridge/core'
import { appFeatures } from './localPrefs'

/**
 * 글을 폰 공유 창으로(받는 앱은 사람이 고름).
 * 안드로이드 WebView에는 navigator.share가 없어서, 앱 안(appInfo().shareText)은 브리지로 연다(12/19 '링크 보내기' 안 뜸 결함).
 * to: 'kakaotalk'이면 새 APK는 카카오톡을 바로 연다(카카오톡이 없거나 옛 APK면 공유 창 그대로).
 * 브라우저는 navigator.share, 그것도 없으면 복사. 돌려줌: 'shared' · 'copied' · 'failed'
 */
export async function shareText(text: string, to?: 'kakaotalk'): Promise<'shared' | 'copied' | 'failed'> {
  const info = await appFeatures()
  if (info?.shareText) {
    return DanaCore.shareText({ text, ...(to ? { to } : {}) }).then(
      () => 'shared' as const,
      () => 'failed' as const,
    )
  }
  if (typeof navigator.share === 'function') {
    // 사람이 공유 창을 닫은 것(AbortError)도 실패가 아니다
    return navigator.share({ text }).then(
      () => 'shared' as const,
      (e: unknown) => ((e as { name?: string })?.name === 'AbortError' ? ('shared' as const) : ('failed' as const)),
    )
  }
  try {
    await navigator.clipboard.writeText(text)
    return 'copied'
  } catch {
    return 'failed'
  }
}

/**
 * 아이폰 자리 맞춤(APP-IOS-11 · 12, 명세 v4.124 2.1). 아이폰 껍데기 안에서만 켜지고, 안드로이드와 웹은 그대로다.
 * - viewport-fit=cover: 시계 · 카메라 자리와 홈 가로줄 높이(env safe-area)를 화면이 알게 한다. 여백은 ios.css
 * - maximum-scale=1: 16px보다 작은 입력칸을 눌러도 화면이 저절로 커지지 않게 한다(글자 크기는 그대로)
 */
type Shell = { webkit?: { messageHandlers?: { bridge?: unknown } } }

export function isIosShell(win: Window = window): boolean {
  return !!(win as unknown as Shell).webkit?.messageHandlers?.bridge
}

export function fitIos(win: Window = window): void {
  if (!isIosShell(win)) return
  win.document.documentElement.classList.add('ios')
  win.document
    .querySelector('meta[name="viewport"]')
    ?.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1, viewport-fit=cover')
}

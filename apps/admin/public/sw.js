// 다나 운영(관리자 웹 앱) 서비스 워커 — 오류 신고 자동 처리 설계안 v4.0 6절.
// 서버는 내용 없는 푸시만 보낸다. 받으면 열린 질문을 관리자 API에서 읽어(Cloudflare 로그인 쿠키) 번호만 띄운다.
// 화면 파일은 캐시하지 않는다(늘 서버의 최신 화면) — 설치 조건용 fetch 처리기만 둔다.

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', () => {})

async function openQuestions() {
  try {
    const r = await fetch('/admin/api/auto/questions', { credentials: 'same-origin' })
    if (!r.ok) return []
    const body = await r.json()
    return (body.items || []).filter((q) => q.status === 'open')
  } catch {
    return []
  }
}

/** 모임에서 지금 봐야 할 것: 급한 낱말이나 글쓰기가 멈춘 사람. 말의 내용은 알림에 싣지 않는다 */
async function communityCalls() {
  try {
    const r = await fetch('/admin/api/community/watch', { credentials: 'same-origin' })
    if (!r.ok) return 0
    const body = await r.json()
    return (body.rooms || []).filter((x) => x.state === 'urgent').length
  } catch {
    return 0
  }
}

self.addEventListener('push', (e) => {
  e.waitUntil(
    Promise.all([openQuestions(), communityCalls()]).then(async ([open, rooms]) => {
      if (rooms) {
        await self.registration.showNotification('모임을 살펴봐 주세요', {
          body: `급한 신호가 있는 대화방 ${rooms}곳`,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          tag: 'dana-community',
          renotify: true,
          data: { url: '/community/today' },
        })
        if (!open.length) return
      }
      const first = open[0]
      const title = first ? `❓ 결정 필요: 오류 신고 ${first.ref_no || ''}`.trim() : '다나 운영 알림'
      const body = first
        ? open.length > 1
          ? `${first.title} 외 ${open.length - 1}건`
          : first.title
        : '관리자 웹에서 확인해 주세요'
      return self.registration.showNotification(title, {
        body,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: 'dana-auto',
        renotify: true,
        data: { url: '/support/auto' },
      })
    }),
  )
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = (e.notification.data && e.notification.data.url) || '/support/auto'
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) {
          c.navigate(url)
          return c.focus()
        }
      }
      return self.clients.openWindow(url)
    }),
  )
})

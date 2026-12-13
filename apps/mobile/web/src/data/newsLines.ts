/**
 * 보호자 소식(S7 · S5n · N3, 와이어프레임 B4 v4.5)은 알림 두 줄: 큰 글 한 줄 + 작은 줄(시각 · 어디서).
 * 서버(alerts.py · guardian.py)가 chat_message.body에 '첫 줄\n둘째 줄'로 남긴다. 옛 소식은 한 줄뿐.
 * 목록 · 알약처럼 한 줄만 쓰는 곳은 첫 줄만 쓴다.
 */
export function newsLines(body: unknown): [string, string] {
  const [main, ...rest] = String(body ?? '').split('\n')
  return [main, rest.join(' ').trim()]
}

export const newsTitle = (body: unknown) => newsLines(body)[0]

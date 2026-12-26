import { inviteUrl } from './invites'
import { shareText } from './shareText'

/** 카카오톡에 가는 글(G1). 병 이름 · 약 이름은 넣지 않는다 */
export const inviteText = (name: string, childPhone = false) =>
  childPhone ? `${name} 폰에서 이 링크를 눌러요` : `${name}의 약을 같이 봐요. 아래를 눌러 주세요`

/**
 * 초대 링크를 카카오톡으로 보낸다(카카오톡이 없거나 옛 APK면 폰 공유 창). 받을 사람은 보내는 사람이 직접 고른다(친구 목록 없음).
 * 창이 떴으면 빈 글, 못 띄웠으면 화면에 보일 안내 한 줄.
 */
export async function sendInviteLink(token: string, text: string): Promise<string> {
  const r = await shareText(`${text}\n${inviteUrl(token)}`, 'kakaotalk')
  if (r === 'copied') return '링크를 복사했어요. 보낼 곳에 붙여 넣어 주세요'
  if (r === 'failed') return '링크를 보내지 못했어요. QR을 보여 주거나 코드를 알려 주세요'
  return ''
}

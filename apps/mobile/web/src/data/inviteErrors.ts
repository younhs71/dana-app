import { fillText } from './settings'

export const INVITE_ERRORS: Record<string, string> = {
  FAM0002: '이 폰은 이미 다나를 쓰고 있어요. 아이 · 환자 폰 초대는 그 사람 폰에서 열어 주세요',
  FAM0003: '없거나 이미 쓴 초대예요',
  FAM0004: '초대 기한이 지났어요. 새 코드를 받아 주세요',
  FAM0005: '코드를 너무 많이 틀렸어요. {code_minutes}분 뒤에 다시 해 주세요',
  FAM0006: '부르는 이름을 적어 주세요',
  // 설계 v4.1 R-08 · R-02
  FAM0010: '환자 동의가 필요해서 연결되지 않아요 · 환자 폰 더보기 › 프로필 › 동의에서 동의하면 연결돼요',
  FAM0011: '이 폰은 이미 다른 역할로 쓰고 있어요',
  // IDN-4 Google 주소 초대
  FAM0012: '가족과 연결하려면 가입해 주세요',
  FAM0013: '오늘은 초대를 더 보낼 수 없어요 · 하루 {invite_daily}번까지예요',
  FAM0014: '내 Google 주소예요 · 가족(보호자)의 주소를 적어 주세요',
  FAM0015: 'Google 주소를 다시 확인해 주세요',
  FAM0016: '앱 화면이 옛 판이에요 · 다나를 껐다 켠 뒤 다시 해 주세요',
  FAM0018: '아이 폰은 안드로이드에서 쓸 수 있어요',
  FAM0019: '가족(보호자) 초대는 환자 본인 폰에서 해 주세요',
}

/** 문구의 {code_minutes} 같은 자리표시자는 만들 때 설정값으로 채운다(만든 쪽이 템플릿을 넘겨도 화면엔 숫자가 보임) */
export class InviteError extends Error {
  constructor(
    message: string,
    /** 서버 코드(FAM…). 화면이 길을 바꿔야 할 때만 본다 */
    readonly code = '',
  ) {
    super(fillText(message))
  }
}

type Body = { code?: string; role?: string; cared_name?: string } | null | undefined

/** 서버가 준 초대 오류 코드 → 안내 한 줄. 모르는 코드면 null */
export function inviteError(data: unknown): InviteError | null {
  const d = data as Body
  const code = d?.code ?? ''
  if (code === 'IDN0002') return new InviteError('이 계정에 다른 다나 기록이 있어요', code)
  // 역할 충돌(R-02): 이미 챙기는 사람이 있으면 그 이름, 아니면 '이미 ○○ 폰이에요'
  if (code === 'FAM0011' && d?.cared_name)
    return new InviteError(`이미 ${d.cared_name} 님을 챙기고 있어요 · 이 초대로 연결하지 않아요`, code)
  if (code === 'FAM0011' && d?.role)
    return new InviteError(`이 폰은 이미 ${d.role} 폰이에요 · 이 초대로 연결하지 않아요`, code)
  const text = INVITE_ERRORS[code]
  return text ? new InviteError(text, code) : null
}

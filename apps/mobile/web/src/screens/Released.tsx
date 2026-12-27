import { useState } from 'react'
import emblem from '../assets/intro/O10_emblem@2x.png'
import { dayTime } from '../app/time'
import type { Released } from '../data/revoked'
import { Next, Screen } from '../ui/kit'
import { AlbumAsk, AlbumRows, useAlbumLeft } from './ReleasedAlbum'

/** 까닭별 큰 글자 · 아래 글(명세 v4.106 '이전 폰이 서버에 닿을 때') */
const OFF = '약 알람도 꺼졌어요.'
const MOVED = ['다른 폰에서 이어 쓰고 있어요', '기록은 새 폰에 있고, 약 알람도 새 폰에서 울려요.']
const WORDS: Record<string, string[]> = {
  account: MOVED,
  transfer: MOVED,
  guardian: ['보호자가 기록을 지웠어요', OFF],
  idle: ['오랫동안 쓰지 않아 기록이 지워졌어요', OFF],
  admin: ['운영팀이 이 폰의 연결을 풀었어요', `${OFF} 궁금한 것은 도움 · 문의로 알려 주세요.`],
}
const UNKNOWN = ['이 폰은 로그아웃됐어요', OFF]

/** O00r 풀린 폰: 까닭 · 때 · 새 폰. 다른 폰에서 탈퇴한 것(erase)은 O00e가 맡는다 */
export function ReleasedPhone(props: { why: Released; onDone: () => void | Promise<unknown> }) {
  const { why } = props
  const [q, body] = WORDS[why.reason ?? ''] ?? UNKNOWN
  const moved = why.reason === 'account' || why.reason === 'transfer'
  const { left, read } = useAlbumLeft()
  const [ask, setAsk] = useState<'finish' | 'delete' | null>(null)
  // [확인]: 새 폰으로 옮겼는데 앨범을 아직 안 보냈으면 한 번 알린다(O00rs)
  const done = async () => {
    const now = moved ? await read() : null
    if (now && !now.sent) setAsk('finish')
    else await props.onDone()
  }
  const when = [why.at ? dayTime(why.at) : '', moved ? why.new_phone : ''].filter(Boolean).join(' · ')
  return (
    <Screen className="intro" title="" footer={<Next label="확인" onClick={done} />}>
      <div className="released-head">
        <img src={emblem} alt="" aria-hidden />
        <p className="q big">{q}</p>
      </div>
      {when && (
        <p className="why lead" data-testid="O00r-when">
          {when}
        </p>
      )}
      <p className="why lead" data-testid="O00r-note">
        {body}
      </p>
      {left && <AlbumRows count={left.count} moved={moved} onDelete={() => setAsk('delete')} />}
      <p className="notice-box">이 폰에서 더 쓰지 않으면 다나 앱을 삭제해 주세요.</p>
      {why.reason === 'account' && (
        <p className="notice-box" data-testid="O00r-password">
          내가 한 일이 아니면{' '}
          {why.provider === 'kakao' ? '카카오' : why.provider === 'google' ? 'Google' : '가입한 계정의'} 비밀번호를 바꿔
          주세요.
        </p>
      )}
      {ask && left && (
        <AlbumAsk
          why={ask}
          left={left}
          moved={moved}
          onClose={() => {
            setAsk(null)
            void read()
          }}
          onFinish={() => void props.onDone()}
          onDeleted={() => {
            setAsk(null)
            void read()
          }}
        />
      )}
    </Screen>
  )
}

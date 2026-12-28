import { useEffect, useRef, useState } from 'react'
import { dayTime } from '../app/time'
import type { Released } from '../data/revoked'
import { BigHead } from '../ui/intro'
import { Next, Screen, TestScope } from '../ui/kit'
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
/** O00t: 이전 폰에서 옮기기 화면(X7t)을 켜 둔 채 새 폰이 마쳤다 */
const FINISHED = ['옮기기가 끝났어요', '약 알림은 이제 새 폰에서 울려요. 이 폰의 다나 정보는 모두 지웠어요.']
const UNKNOWN = ['이 폰은 로그아웃됐어요', OFF]

/** O00r 풀린 폰: 까닭 · 때 · 새 폰. 다른 폰에서 탈퇴한 것(erase)은 O00e가 맡는다 */
export function ReleasedPhone(props: { why: Released; onDone: () => void | Promise<unknown> }) {
  const { why } = props
  const moved = why.reason === 'account' || why.reason === 'transfer'
  const watched = moved && why.watching
  const [q, body] = watched ? FINISHED : (WORDS[why.reason ?? ''] ?? UNKNOWN)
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
      <BigHead q={q} />
      {when && !watched && (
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

/** O00x 하루 안에 [옮기기 마치기]를 누르지 않은 새 폰: 받은 것만 지웠고 이전 폰은 그대로다(명세 v4.116) */
export function MoveExpired(props: { onAgain: () => void; onStart: () => void }) {
  return (
    <TestScope id="O00x">
      <Screen
        className="intro"
        title=""
        footer={
          <>
            <Next label="다시 옮기기" onClick={props.onAgain} />
            <button className="link" data-testid="O00x-start" onClick={props.onStart}>
              처음으로 돌아가기
            </button>
          </>
        }
      >
        <BigHead q={'옮기기를 마치지 않아\n이 폰의 기록을 지웠어요'} />
        <p className="why lead">이전 폰은 그대로예요. 약 알람도 이전 폰에서 울려요.</p>
      </Screen>
    </TestScope>
  )
}

/** 옮기는 중에 이전 폰에서 '아니요'를 눌러 멈춘 새 폰: 따로 화면을 두지 않고 번호 넣는 화면(O03a)으로 보낸다 */
export function MoveRefused({ onSeen }: { onSeen: () => void }) {
  const go = useRef(onSeen)
  useEffect(() => void go.current(), [])
  return null
}

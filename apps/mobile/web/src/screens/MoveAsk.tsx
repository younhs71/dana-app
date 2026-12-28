import { useCallback, useEffect, useRef, useState } from 'react'
import { arrive } from '../app/arrive'
import { useApp } from '../app/context'
import { josa } from '../app/josa'
import { rememberedMe } from '../app/myself'
import { daySpoken } from '../app/time'
import { askAnswered, isAnswered, setMoveWait, useAskSignal } from '../data/moving'
import { failMessage } from '../data/people'
import { MOVE_REFUSED, TRANSFER_ERRORS, TransferError, type MoveAsk } from '../data/transfers'
import { BigHead } from '../ui/intro'
import { Next, Screen, TestScope } from '../ui/kit'

/** 가족이 새 폰을 연결해 줄 때 이전 폰에서 허락받기(명세 v4.116): 새 폰 O03w · 이전 폰 O00q */

const EVERY_MS = 5_000

/** 화면을 보고 있는 동안 되풀이해 묻는다(바로 한 번 → 5초마다). 앞 물음이 끝나기 전에는 겹쳐 묻지 않는다 */
export function usePoll(look: () => Promise<unknown>, on = true, every = EVERY_MS): void {
  const latest = useRef(look)
  useEffect(() => {
    latest.current = look
  })
  useEffect(() => {
    if (!on) return
    let busy = false
    const tick = () => {
      if (busy || document.visibilityState === 'hidden') return
      busy = true
      void latest
        .current()
        .catch(() => undefined) // 못 닿으면 다음 차례에 다시
        .finally(() => (busy = false))
    }
    tick()
    const t = setInterval(tick, every)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [on, every])
}

/** O03w 새 폰: 이전 폰이 [옮기기]를 누를 때까지 기다린다. 그 전에는 이름도 기록도 보이지 않는다 */
export function MoveWait(props: { id: string; onStop: (why: string) => void; onDone: () => void }) {
  const app = useApp()
  const { moves } = app.transfers
  const over = useRef(false)
  const stop = (why: string) => {
    over.current = true
    setMoveWait(null)
    props.onStop(why)
  }
  usePoll(async () => {
    if (over.current) return
    try {
      const state = await moves.wait(props.id)
      if (over.current || state === 'waiting' || state === 'open') return
      if (state === 'refused') return stop(MOVE_REFUSED)
      if (state === 'expired') return stop(TRANSFER_ERRORS.DEV0004)
      let out
      if (state === 'allowed') out = await moves.take(props.id)
      else {
        // 받았는데 답이 끊긴 것: 서버는 이미 이 폰을 그 사람으로 이었다
        await app.store.sync()
        const me = rememberedMe()
        if (!me) return
        out = { person_id: me, role: '', moving: state === 'received' }
      }
      over.current = true
      setMoveWait(null)
      await arrive(app, out)
      props.onDone()
    } catch (e) {
      if (e instanceof TransferError) stop(TRANSFER_ERRORS[e.code] ?? TRANSFER_ERRORS.DEV0004)
    }
  })
  return (
    <TestScope id="O03w">
      <Screen
        className="intro"
        title=""
        footer={
          <button
            className="link"
            data-testid="O03w-stop"
            onClick={() => {
              void moves.quit(props.id).catch(() => undefined)
              stop('')
            }}
          >
            그만두기
          </button>
        }
      >
        <BigHead q={'이전 폰에서\n[옮기기]를 눌러 주세요'} />
        <p className="why lead">이전 폰의 다나에 물어봤어요. 누르면 바로 연결돼요.</p>
      </Screen>
    </TestScope>
  )
}

/** 이 이전 폰이 답할 것이 있으면 그 내용(O00q) */
export function useMoveAsk(): [MoveAsk | null, () => void] {
  const { moves } = useApp().transfers
  const [ask, setAsk] = useState<MoveAsk | null>(null)
  const look = useCallback(() => {
    void moves
      .ask()
      .then((a) => setAsk(a && !isAnswered(a.id) ? a : null))
      .catch(() => undefined)
  }, [moves])
  useAskSignal(look)
  return [
    ask,
    () => {
      if (ask) askAnswered(ask.id)
      setAsk(null)
    },
  ]
}

/** O00q 이전 폰: 누가, 어느 폰으로 옮기는지 보이고 묻는다. [옮기기]를 눌러도 새 폰이 마칠 때까지 이 폰은 그대로다 */
export function MoveQuestion(props: { ask: MoveAsk; onDone: () => void }) {
  const { moves } = useApp().transfers
  const { ask } = props
  const [err, setErr] = useState('')
  const answer = async (allow: boolean) => {
    setErr('')
    try {
      await moves.answer(ask.id, allow)
    } catch (e) {
      // 그새 기한이 지났거나 새 폰이 그만둠: 답할 것이 없다
      if (!(e instanceof TransferError)) return setErr(failMessage(e))
    }
    props.onDone()
  }
  const where = [ask.phone, ask.at ? daySpoken(ask.at) : ''].filter(Boolean).join(' · ')
  return (
    <TestScope id="O00q">
      <Screen
        className="intro"
        title=""
        footer={
          <>
            <Next label="옮기기" onClick={() => answer(true)} />
            <button className="link" data-testid="O00q-no" onClick={() => void answer(false)}>
              아니요, 이 폰을 계속 쓸게요
            </button>
          </>
        }
      >
        <BigHead q="새 폰으로 옮길까요?" />
        <p className="why lead" data-testid="O00q-by">
          {josa(ask.by, '가')} 새 폰을 연결하고 있어요.
        </p>
        {where && <p className="why lead">{where}</p>}
        <p className="notice-box">내가 새 폰을 쓰는 것이 아니면 옮기지 마세요. 새 폰에서 내 기록이 모두 보여요.</p>
        {err && (
          <p className="notice" role="alert">
            {err}
          </p>
        )}
      </Screen>
    </TestScope>
  )
}

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { settle } from '../app/arrive'
import { useApp } from '../app/context'
import { waitFor, waiting } from '../app/inviteWait'
import type { Incoming, Ended } from '../data/addressInvites'
import { InviteError } from '../data/invites'
import { AckSheet, endText, InviteNotice, Received, useInbox, WaitConfirm } from './Invited'

/**
 * 이미 다나를 쓰는 폰의 초대(묶음 IDN-4): 앱을 열거나 돌아올 때 받은 초대가 있으면 OGA, 내가 보낸 초대를 상대가 수락했으면
 * ACK를 한 번 띄운다. 닫으면 이번에 켠 동안은 다시 띄우지 않는다(연결 관리 X7L에는 남아 있다).
 * tab = 탭 화면, room = 대화방(폰 알림을 눌러 열었을 때 look()으로 한 번만 띄운다).
 */
export function useInviteDesk(at: 'tab' | 'room' | null): {
  page: ReactNode
  sheet: ReactNode
  /** 링크 · 코드로 받은 초대(OGL)를 수락함 → 기다리는 화면 */
  accepted: (inv: Incoming) => void
  /** 폰 알림을 눌러 들어옴: 답할 초대가 있으면 대화방 위에도 띄운다(닫아 둔 것도 다시, D-1226-18) */
  look: () => void
  /** 내 마지막 확인을 기다리는 초대들(대화방 소식 줄의 '확인하기') */
  confirms: string[]
} {
  const app = useApp()
  const { box, reload } = useInbox()
  const [closed, setClosed] = useState<string[]>([])
  const [offers, setOffers] = useState<Incoming[] | null>(null)
  const [wait, setWait] = useState<Incoming | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [asked, setAsked] = useState(false)
  const active = at === 'tab' || (at === 'room' && asked)
  const close = (...ids: string[]) => {
    setAsked(false)
    setClosed((c) => [...c, ...ids])
  }
  const look = () =>
    void reload().then((b) => {
      if (!b || !(b.incoming.length || b.sent.some((x) => x.state === 'confirm'))) return
      setClosed([])
      setAsked(true)
    })
  const now = useRef(app)
  now.current = app

  useEffect(() => {
    if (!active) return
    const fresh = box.incoming.filter((x) => !closed.includes(x.invite_id))
    setOffers((o) => o ?? (fresh.length ? fresh : null))
  }, [active, box, closed])

  async function finish(p: Ended) {
    waitFor(null)
    setWait(null)
    if (p.state === 'linked') await settle(now.current, p.me, p.person_id)
    setNotice(endText(p))
  }
  const end = useRef(finish)
  end.current = finish
  // 수락해 둔 초대가 그새 이어졌는지 · 취소됐는지
  const { address } = app.invites
  useEffect(() => {
    const id = waiting()?.id ?? box.waiting[0]?.invite_id
    if (!id || wait) return
    if (!waiting()) waitFor({ id, intro: false })
    let live = true
    address
      .state(id)
      .then((p) => {
        if (live && p.state !== 'waiting') void end.current(p)
      })
      // 없어진 초대면 그만 묻는다
      .catch((e) => e instanceof InviteError && waitFor(null))
    return () => {
      live = false
    }
  }, [box, wait, address])

  const accepted = (inv: Incoming) => {
    waitFor({ id: inv.invite_id, intro: false })
    setWait(inv)
  }
  const done = () => {
    close(...(offers ?? []).map((x) => x.invite_id))
    setOffers(null)
  }
  const page = wait ? (
    <WaitConfirm id={wait.invite_id} from={wait.from} onLater={() => setWait(null)} onEnd={(p) => void finish(p)} />
  ) : (
    offers && (
      <Received
        invites={offers}
        agreed
        onBack={done}
        onNone={done}
        onAccepted={(inv) => {
          done()
          accepted(inv)
        }}
      />
    )
  )
  const ack = active && !page && box.sent.find((x) => x.state === 'confirm' && !closed.includes(x.invite_id))
  const sheet = notice ? (
    <InviteNotice text={notice} onClose={() => setNotice(null)} />
  ) : (
    ack && (
      <AckSheet
        key={ack.invite_id}
        sent={ack}
        popped
        onClose={() => close(ack.invite_id)}
        onDone={(r) => {
          close(ack.invite_id)
          if (r) void settle(app, r.me, r.person_id)
          void reload()
        }}
      />
    )
  )
  const confirms = box.sent.filter((x) => x.state === 'confirm').map((x) => x.invite_id)
  return { page, sheet, accepted, look, confirms }
}

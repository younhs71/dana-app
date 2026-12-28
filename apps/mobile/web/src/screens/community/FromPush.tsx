import { useEffect, useState } from 'react'
import { errorText } from '../../data/community/api'
import { loadPush, type PushTo } from '../../data/community/push'
import { CmHead, NoticeCard } from '../../ui/community/parts'
import { Screen } from '../../ui/kit'
import type { CmNav } from './pages'
import { PeerNotice } from './PeerNotice'
import { Experience } from './Posts'
import { useVisitAsk } from './useVisitAsk'

/** 모임 알림을 눌러 열었을 때(APP-CMN-COM-4). 번호로 갈 곳을 물어 그 화면으로 바꾼다 */
export function FromPush(props: CmNav & { id: string }) {
  const { id, swap } = props
  const [to, setTo] = useState<PushTo | null>(null)
  const [why, setWhy] = useState('')
  const visitAsk = useVisitAsk()
  useEffect(() => {
    let live = true
    loadPush(id).then(
      (got) => {
        if (!live) return
        if (got.to === 'room') swap({ at: 'room', id: got.group.id, say: got.ref ?? undefined })
        else if (got.to === 'entry' || got.to === 'held') swap({ at: got.to, id: got.group.id })
        else if (got.to === 'lived') swap({ at: 'lived', id: got.ref! })
        else setTo(got)
      },
      (e: unknown) => live && setWhy(errorText(e)),
    )
    return () => {
      live = false
    }
    // swap은 화면을 쌓을 때마다 새로 만들어진다. 한 번만 묻는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  if (to?.to === 'post')
    return <Experience group={to.group} start={{ at: 'post', id: to.ref! }} visitAsk={visitAsk} onBack={props.onBack} />
  if (to?.peer) return <PeerNotice news={to.peer} group={to.group} onBack={props.onBack} />
  return (
    <Screen id="CM4" head={<CmHead title="모임" onBack={props.onBack} />}>
      {why && <NoticeCard alert>{why}</NoticeCard>}
    </Screen>
  )
}

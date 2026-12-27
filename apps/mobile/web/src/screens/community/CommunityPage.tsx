import { useApp } from '../../app/context'
import { EntryScreen } from './Entry'
import { FindGroups } from './Find'
import { FromPush } from './FromPush'
import { Held } from './Guard'
import { LivedAnswer } from './Lived'
import { MyConditions } from './MyConditions'
import type { CmNav, CmPage } from './pages'
import { RequestGroup } from './Request'
import { Room } from './Room'

/** 모임 화면 고르기(APP-CMN-COM-3) */
export function CommunityPage(props: CmNav & { page: CmPage; toList: () => void }) {
  const app = useApp()
  const { page, onBack, open, swap } = props
  switch (page.at) {
    case 'conds': {
      const who = app.persons[0]
      return who ? <MyConditions person={who} canEdit pick onBack={onBack} /> : null
    }
    case 'find':
      return <FindGroups onBack={onBack} open={open} />
    case 'ask':
      return <RequestGroup onBack={onBack} open={open} swap={swap} toList={props.toList} />
    case 'entry':
      return <EntryScreen id={page.id} onBack={onBack} joined={() => swap({ at: 'room', id: page.id })} />
    case 'room':
      return <Room id={page.id} say={page.say} onBack={onBack} open={open} swap={swap} />
    case 'held':
      return <Held id={page.id} onBack={onBack} open={open} swap={swap} />
    case 'push':
      return <FromPush id={page.id} onBack={onBack} open={open} swap={swap} />
    case 'lived':
      return <LivedAnswer id={page.id} onBack={onBack} open={open} swap={swap} />
  }
}

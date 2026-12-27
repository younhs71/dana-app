import { useState } from 'react'
import { josa } from '../../app/josa'
import { monthDay } from '../../data/community/api'
import type { PeerNews } from '../../data/community/push'
import { TEEN_PROMISES } from '../../data/community/texts'
import { CmHead, FootButtons } from '../../ui/community/parts'
import { Screen, Sheet } from '../../ui/kit'
import { Experience } from './Posts'

/** 보호자 폰 · 또래 방에 들어갔어요(APP-CMT3). 모임 이름과 들어간 날만 보이고, 막거나 나가게 하는 단추는 없다 */
export function PeerNotice(props: { news: PeerNews; group: { id: string; name: string }; onBack: () => void }) {
  const { news, group, onBack } = props
  const [rule, setRule] = useState(false)
  const [ask, setAsk] = useState(false)
  if (ask)
    return (
      <Experience group={group} start={{ at: 'team', cat: 'cm_hard' }} visitAsk={false} onBack={() => setAsk(false)} />
    )
  return (
    <Screen
      id="CMT3"
      head={<CmHead title={`${news.name} 소식`} sub="보호자 폰에 오는 알림" onBack={onBack} />}
      bottom={<FootButtons main={{ label: '알겠어요', onClick: onBack }} />}
    >
      <section className="cm-card tight">
        <h2>
          {josa(news.name, '가')} {group.name}에 들어갔어요
        </h2>
        <p className="cm-plain">14살부터 19살까지만 들어오는 방이에요. 어른은 들어올 수 없고 운영팀이 살펴봐요.</p>
        <p className="cm-plain">{monthDay(news.date)}에 들어갔어요</p>
      </section>
      <section className="cm-card tight">
        <h2>보호자가 볼 수 있는 것</h2>
        <p className="cm-plain">
          들어간 모임 이름 · 들어간 날
          <br />
          대화 내용은 볼 수 없어요
        </p>
      </section>
      <button className="cm-link" data-testid="CMT3-rule" onClick={() => setRule(true)}>
        또래 모임 약속 읽어 보기
      </button>
      <button className="cm-link" data-testid="CMT3-ask" onClick={() => setAsk(true)}>
        걱정되는 일이 있으면 운영팀에 알리기
      </button>
      {rule && (
        <Sheet className="cm-sheet" title="또래 모임 약속" onClose={() => setRule(false)} closeX>
          <ol className="cm-promises">
            {TEEN_PROMISES.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ol>
        </Sheet>
      )}
    </Screen>
  )
}

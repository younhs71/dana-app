import { useEffect, useState, type ReactNode } from 'react'
import { localDay } from '../../app/time'
import { errorText } from '../../data/community/api'
import { loadNotice, type Notice } from '../../data/community/posts'
import { CmHead, FootButtons, NoticeCard } from '../../ui/community/parts'
import { Screen } from '../../ui/kit'
import { dayWords } from './Flow'

const HEAD: Record<Notice['place'], [string, string]> = {
  digest: ['모아 보기', '다나 운영팀이 정리한 글'],
  room: ['공지', '다나 운영팀이 알려요'],
  share: ['공지', '다나 운영팀이 알려요'],
  rule: ['모임 약속', '다나 운영팀이 알려요'],
  guide: ['공식 글', '믿을 만한 곳의 글을 이어 드려요'],
}

/** 운영팀 글 한 장(APP-CME3): 모아 보기 · 공지 · 모임 약속 · 공식 글이 같은 틀 */
export function NoticeView(props: {
  gid: string
  id: string
  onBack: () => void
  posts: (item: Notice['items'][number]) => void
  guide: (id: string) => void
  visit?: (seen: string) => void
  fix: () => void
  note?: ReactNode
}) {
  const { gid, id, visit } = props
  const [n, setN] = useState<Notice | null>(null)
  const [why, setWhy] = useState('')
  useEffect(() => {
    let live = true
    loadNotice(gid, id).then(
      (got) => live && setN(got),
      (e: unknown) => live && setWhy(errorText(e)),
    )
    return () => {
      live = false
    }
  }, [gid, id])
  const [title, sub] = n ? HEAD[n.place] : ['', '']
  // 공지와 약속에는 진료 때 물어보기와 고칠 점 알리기가 없다
  const info = n?.place === 'digest' || n?.place === 'guide'
  const edited = n && `${dayWords(localDay(n.at))} 고침`
  return (
    <Screen
      id="CME3"
      head={<CmHead title={title} sub={sub} onBack={props.onBack} />}
      bottom={info && visit && <FootButtons main={{ label: '진료 때 물어보기', onClick: () => visit(n.title) }} />}
    >
      {props.note}
      {why && <NoticeCard alert>{why}</NoticeCard>}
      {n && (
        <>
          <h2 className="cm-post-title">{n.title}</h2>
          <p className="cm-plain">{n.place === 'digest' ? `겪은 이야기 ${n.posts}편 · ${edited}` : edited}</p>
          {n.body && <p className="cm-body">{n.body}</p>}
          {n.items.map((i) => (
            <section key={i.id} className="cm-card tight">
              <h2>{i.title}</h2>
              <p className="cm-plain">{i.body}</p>
              {i.posts > 0 && (
                <button className="cm-link small" data-testid="CME3-posts" onClick={() => props.posts(i)}>
                  겪은 이야기 {i.posts}편 보기
                </button>
              )}
            </section>
          ))}
          {n.place === 'digest' && (
            <NoticeCard>
              겪은 사람들의 이야기예요. 약과 치료는 의사와 상의해요.
              {n.guide && (
                <button className="cm-link small" data-testid="CME3-guide" onClick={() => props.guide(n.guide!.id)}>
                  공식 글 보기 · {n.guide.source}
                </button>
              )}
            </NoticeCard>
          )}
          {n.link && (
            <a className="btn" href={n.link} target="_blank" rel="noreferrer" data-testid="CME3-link">
              원래 글 열기
            </a>
          )}
          {n.source && (
            <p className="cm-plain">
              출처 {n.source}
              {n.checked && ` · ${dayWords(n.checked)} 확인`}
            </p>
          )}
          {info && (
            <button className="cm-link" data-testid="CME3-fix" onClick={props.fix}>
              고칠 점 알리기
            </button>
          )}
        </>
      )}
    </Screen>
  )
}

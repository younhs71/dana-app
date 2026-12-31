import { useCallback, useEffect, useState } from 'react'
import { nowDate } from '../../app/clock'
import { useApp } from '../../app/context'
import { isIosShell } from '../../ui/ios'
import { errorText, monthDay } from '../../data/community/api'
import { loadEntry, loadProfile, type Entry, type EntryCheck, type MyProfile } from '../../data/community/groups'
import { CONSENT_LINES, CONSENT_ROWS, PROMISES } from '../../data/community/texts'
import { ConsentTable } from '../../ui/ConsentTable'
import { CheckRow, CmHead, countLine, FootButtons, Note, NoticeCard } from '../../ui/community/parts'
import { CmIcon } from '../../ui/community/icons'
import { Screen, Sheet } from '../../ui/kit'
import { YearSheet } from '../../ui/TimeSheet'
import { AccountSheet } from '../Account'
import { Intro } from './Intro'

type Row = { title: string; sub?: string; action?: string }
function rowOf(c: EntryCheck): Row {
  switch (c.key) {
    case 'account': {
      const by = isIosShell() ? 'Apple · Google · 카카오' : 'Google · 카카오'
      return c.ok
        ? { title: `${by}로 가입함` }
        : { title: `${by}로 가입해요`, sub: '가입을 마치면 이 화면으로 돌아와요', action: '가입하기' }
    }
    case 'adult':
      return c.need_birth_year
        ? { title: '태어난 해를 알려 주세요', sub: '어른인지 확인할 때만 써요', action: '적기' }
        : { title: '어른이에요', sub: '태어난 해로 확인' }
    case 'teen':
      return { title: '14살부터 19살이에요', sub: '태어난 해로 확인' }
    case 'linked':
      return { title: '보호자와 이어져 있어요', sub: c.ok ? undefined : '더보기 › 가족에서 이을 수 있어요' }
    case 'days':
      return c.ok
        ? { title: `가입한 지 ${c.days}일 지남` }
        : {
            title: `가입한 지 ${c.days}일이 지나야 해요`,
            sub: c.date ? `${monthDay(c.date)}부터 들어올 수 있어요` : `가입하면 ${c.days}일 뒤에 들어올 수 있어요`,
          }
  }
}

/** 들어가기 전에(APP-CM2 · CMG1): 조건은 서버가 판단하고, 동의는 모임마다 받는다. 다음은 내 소개(CM3) */
export function EntryScreen(props: { id: string; onBack: () => void; joined: () => void }) {
  const app = useApp()
  const [entry, setEntry] = useState<Entry | null>(null)
  const [mine, setMine] = useState<MyProfile | null>(null)
  const [failed, setFailed] = useState('')
  const [agree, setAgree] = useState(false)
  const [terms, setTerms] = useState(false)
  const [fix, setFix] = useState<'account' | 'year' | null>(null)
  const [intro, setIntro] = useState(false)
  const load = useCallback(async () => {
    try {
      const [e, p] = await Promise.all([loadEntry(props.id), loadProfile()])
      setEntry(e)
      setMine(p)
      setFailed('')
    } catch (e) {
      setFailed(errorText(e))
    }
  }, [props.id])
  useEffect(() => void load(), [load])

  if (intro && entry && mine)
    return <Intro entry={entry} mine={mine} onBack={() => setIntro(false)} joined={props.joined} refresh={load} />
  const bad = entry?.checks.filter((c) => !c.ok) ?? []
  const scope = !entry ? 'CM2' : entry.group.band === 'teen' ? 'CMT1' : entry.group.kind === 'all' ? 'CMG1' : 'CM2'
  return (
    <Screen
      id={scope}
      head={
        <CmHead
          title={entry?.group.name ?? '모임'}
          sub={
            entry
              ? `${entry.group.band === 'teen' ? '14~19살 · ' : ''}${countLine(entry.members, entry.now)}`
              : undefined
          }
          onBack={props.onBack}
        />
      }
      bottom={
        <FootButtons
          main={{ label: '동의하고 소개 쓰기', off: !entry?.ready || !agree, onClick: () => setIntro(true) }}
        />
      }
    >
      {failed && (
        <>
          <NoticeCard alert>{failed}</NoticeCard>
          <button className="btn" data-testid={`${scope}-retry`} onClick={() => void load()}>
            다시 해 보기
          </button>
        </>
      )}
      {entry && (
        <>
          <section className="cm-card">
            <h2>
              {bad.length === 0
                ? '들어갈 수 있어요'
                : bad.length === 1 && rowOf(bad[0]).action
                  ? '하나만 더 하면 들어가요'
                  : '아직 들어갈 수 없어요'}
            </h2>
            <ul className="cm-checks">
              {entry.checks.map((c) => {
                const row = rowOf(c)
                return (
                  <CheckRow
                    key={c.key}
                    ok={c.ok}
                    title={row.title}
                    sub={row.sub}
                    action={
                      row.action
                        ? { label: row.action, onClick: () => setFix(c.key === 'account' ? 'account' : 'year') }
                        : undefined
                    }
                  />
                )
              })}
            </ul>
          </section>
          {bad.some((c) => c.key === 'account') && (
            <Note>
              모임은 가입한 사람끼리 이야기해요.
              <br />
              가입해도 지금까지 쓴 약 · 기록은 그대로예요.
            </Note>
          )}
          <section className={entry.ready ? 'cm-card' : 'cm-card dim'}>
            <h2>모임 약속</h2>
            <ol className="cm-promises">
              {PROMISES(entry).map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ol>
          </section>
          {entry.ready && (
            <section className="cm-notice cm-consent">
              <button
                className="cm-pick"
                role="checkbox"
                aria-checked={agree}
                data-testid={`${scope}-agree`}
                onClick={() => setAgree((v) => !v)}
              >
                <span className="cm-box">{agree && <CmIcon name="check" size={14} />}</span>
                <span className="cm-grow">
                  <b>약속을 지키고 아래에 동의해요</b>
                </span>
              </button>
              <button className="cm-terms" data-testid={`${scope}-terms`} onClick={() => setTerms(true)}>
                [문구]
              </button>
              <ul>
                {CONSENT_LINES(entry).map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {terms && entry && (
        <Sheet title="모임 동의 문구" onClose={() => setTerms(false)} closeX>
          <ConsentTable rows={CONSENT_ROWS(entry)} />
        </Sheet>
      )}
      {fix === 'account' && (
        <AccountSheet
          why="keep"
          onClose={() => setFix(null)}
          onJoined={() => {
            setFix(null)
            void load()
          }}
          onSwitched={() => {
            setFix(null)
            props.onBack()
          }}
        />
      )}
      {fix === 'year' && (
        <YearSheet
          value={nowDate().getFullYear() - 50}
          max={nowDate().getFullYear()}
          onClose={() => setFix(null)}
          onPick={async (year) => {
            setFix(null)
            await app.store.write('person', { id: app.me!, birth_year: year })
            await app.store.sync().catch(() => false) // 조건은 서버가 보므로 올린 뒤에 다시 받는다
            app.bump()
            await load()
          }}
        />
      )}
    </Screen>
  )
}

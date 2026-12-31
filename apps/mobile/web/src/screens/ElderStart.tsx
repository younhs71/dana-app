import { isIosShell } from '../ui/ios'
import { useLayoutEffect, useState } from 'react'
import hello from '../assets/yeonami/hello.webp'
import type { ElderAnswer } from '../app/elder'
import { useSetting } from '../data/settings'
import { Screen } from '../ui/kit'
import { applyTextSize } from '../ui/textSize'

/**
 * E0 화면 크기 고르기(명세 v4.97): 고른 크기로 이 화면을 바로 보여 준다. 누르기 전에는 아무것도 저장하지 않는다.
 * 가입 중(태어난 해 바로 뒤) · 가족이 등록해 초대받은 폰 · 전부터 크게 보기를 켠 폰에서 한 번
 */
export function ElderStart(props: { onPick: (v: ElderAnswer) => void; onBack?: () => void }) {
  const [pick, setPick] = useState<ElderAnswer>('large')
  const from = useSetting('elder_from_age')
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.elder = ''
    applyTextSize(pick === 'large' ? 'xlarge' : 'normal')
    return () => {
      delete root.dataset.elder
      applyTextSize()
    }
  }, [pick])
  const option = (v: ElderAnswer, label: string) => (
    <button
      role="radio"
      aria-checked={pick === v}
      className={pick === v ? 'eld-pick on' : 'eld-pick'}
      data-testid={`E0-${v}`}
      onClick={() => setPick(v)}
    >
      <i aria-hidden />
      {label}
    </button>
  )
  return (
    <Screen
      id="E0"
      className="elder"
      title={isIosShell() ? '글자 크기' : '화면 크기'}
      onBack={props.onBack}
      footer={
        <button className="btn primary" data-testid="E0-start" onClick={() => props.onPick(pick)}>
          이 크기로 시작하기
        </button>
      }
    >
      <div className="eld-hello">
        <h2>
          이 글씨가
          <br />잘 보이세요?
        </h2>
        <img src={hello} alt="" />
      </div>
      <div className="eld-card eld-preview">
        <small>미리 보기</small>
        <b>아침 약</b>
        <p>
          <span className="eld-ok" aria-hidden>
            ✓
          </span>
          오전 8:41에 드셨어요
        </p>
      </div>
      <div className="eld-picks" role="radiogroup" aria-label={isIosShell() ? '글자 크기' : '화면 크기'}>
        {option('large', '크게 보기')}
        {option('normal', '보통 크기')}
      </div>
      <p className="eld-hint">{from}세 이상이면 크게 보기가 미리 골라져요 · 더보기에서 바꿀 수 있어요</p>
    </Screen>
  )
}

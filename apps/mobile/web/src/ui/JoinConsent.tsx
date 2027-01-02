import { useEffect, useState } from 'react'
import appleLogo from '../assets/apple_logo.svg'
import googleG from '../assets/google_g.svg'
import kakaoTalk from '../assets/kakao_talk.svg'
import { useApp } from '../app/context'
import type { Provider } from '../data/account'
import { ACCOUNT, OVERSEAS, SENSITIVE } from '../data/consentText'
import { ConsentTable } from './ConsentTable'
import { LineIcon } from './icons'
import { AgreeBox } from './AgreeBox'
import { Next, useGuide } from './kit'

/**
 * 가입하는 자리의 동의 한 줄(B4 v4.42~ · 동의문구 v4.2 ⓪). 미리 체크하지 않는다.
 * health: 환자 회원 가입(OP5a)은 ⓪ · ① 건강 정보 · ② 국외 보관을 한 줄로 받는다.
 */
export function JoinConsent(props: { on: boolean; onToggle: () => void; health?: boolean }) {
  return (
    <AgreeBox
      id="join-agree"
      on={props.on}
      onToggle={props.onToggle}
      testid="agree"
      title={props.health ? '건강 정보 수집 · 서버 보관 동의' : '개인정보 수집 · 서버 보관 동의'}
    >
      <p>{ACCOUNT.lead}</p>
      <ConsentTable rows={ACCOUNT.rows} />
      {props.health && (
        <>
          <p>{SENSITIVE.lead}</p>
          <ConsentTable rows={SENSITIVE.rows} />
          <p>{SENSITIVE.note}</p>
          <p>{OVERSEAS.lead}</p>
          <ConsentTable rows={OVERSEAS.rows} />
        </>
      )}
    </AgreeBox>
  )
}

/** 동의 줄 아래 안심 글 한 줄(워딩 기준: 이것 하나만) */
export function OnceNote(props: { text?: string }) {
  const kakao = useKakao()
  const apple = useApple()
  const google = useGoogle()
  const by = google
    ? `${kakao && apple ? '카카오나 Apple, ' : apple ? 'Apple이나 ' : '카카오나 '}Google로`
    : kakao && apple
      ? '카카오나 Apple로'
      : apple
        ? 'Apple로'
        : '카카오로'
  return (
    <p className="why once">
      <LineIcon name="lock" />
      {props.text ?? (kakao || apple ? `${by} 한 번만 확인해요` : 'Google 계정으로 한 번만 확인해요')}
    </p>
  )
}

/** 이 폰에서 카카오 로그인을 쓸 수 있는지(앱 키가 든 새 APK). 알기 전에는 거짓 */
export const useKakao = () => useHas('kakao')
/** Apple 로그인을 쓸 수 있는지(애플 등록 뒤의 아이폰 앱) */
export const useApple = () => useHas('apple')
/** Google 버튼을 보일지. 앱이 못 쓴다고 하고 대신할 카카오 · Apple이 있을 때만 숨긴다(D-0102-04) */
export function useGoogle(): boolean {
  const google = useHas('google', true)
  const other = [useKakao(), useApple()].includes(true)
  return google || !other
}

function useHas(which: 'kakao' | 'apple' | 'google', first = false): boolean {
  const { account } = useApp()
  const [on, setOn] = useState(first)
  useEffect(() => {
    let live = true
    void account[which]()
      .then((v) => live && setOn(v))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [account, which])
  return on
}

/**
 * 가입 버튼 묶음(B4 v4.62): [카카오 로그인] 위, [Google로 가입하기] 아래. 카카오가 없는 폰은 전처럼 Google 하나.
 * 아이폰(애플 등록 뒤)은 그 사이에 검은 [Apple로 가입하기](명세 v4.137, 심사 규칙 4.8).
 * 카카오 버튼의 색 · 말풍선 · 글은 카카오 디자인 가이드대로('노랑 = 확인할 값'의 하나뿐인 예외).
 */
export function SignUpButtons(props: {
  agreed: boolean
  /** 꺼진 까닭과 데려갈 칸(없으면 동의 줄) */
  why?: string
  focus?: string
  testid?: string
  onPick: (provider: Provider) => Promise<unknown>
}) {
  const kakao = useKakao()
  const apple = useApple()
  const google = useGoogle()
  const why = props.why ?? '동의를 눌러 주세요'
  const guide = useGuide(!props.agreed || Boolean(props.why), why, props.focus ?? 'join-agree')
  return (
    <>
      {guide.note}
      {kakao && (
        <Next
          testid="kakao"
          className="btn kakao"
          icon={<img src={kakaoTalk} alt="" aria-hidden />}
          label="카카오 로그인"
          guide={guide}
          onClick={() => props.onPick('kakao')}
        />
      )}
      {apple && (
        <Next
          testid="apple"
          className="btn apple"
          icon={<img src={appleLogo} alt="" aria-hidden />}
          label="Apple로 가입하기"
          guide={guide}
          onClick={() => props.onPick('apple')}
        />
      )}
      {google && (
        <Next
          testid={props.testid ?? 'google'}
          className="btn google"
          icon={<img src={googleG} alt="" aria-hidden />}
          label={kakao || apple ? 'Google로 가입하기' : '동의하고 Google로 가입하기'}
          guide={guide}
          onClick={() => props.onPick('google')}
        />
      )}
    </>
  )
}

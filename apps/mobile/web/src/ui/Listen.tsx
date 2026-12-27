import { Capacitor } from '@capacitor/core'
import { useEffect, useState } from 'react'
import { DanaCore } from '../bridge/core'

/** 글을 소리로 읽기: 폰 음성 기능이 있으면 그것, 없는 APK · 브라우저는 웹 음성 */
export function useSpeak(): (text: string) => void {
  const [tts, setTts] = useState(false)
  useEffect(() => {
    if (Capacitor.isNativePlatform())
      DanaCore.appInfo()
        .then((i) => setTts(Boolean((i as { tts?: boolean }).tts)))
        .catch(() => undefined)
  }, [])
  return (text) => {
    if (tts) return void DanaCore.speak({ text }).catch(() => setTts(false))
    const syn = typeof window !== 'undefined' ? window.speechSynthesis : undefined
    if (syn && typeof SpeechSynthesisUtterance !== 'undefined') syn.speak(new SpeechSynthesisUtterance(text))
  }
}

/** 어르신 화면 머리의 [듣기]: 누를 때만 읽는다 */
export function Listen(props: { text: string; testid: string }) {
  const speak = useSpeak()
  // '8:41'은 '8시 41분'으로 읽게
  const say = props.text.replace(/(\d{1,2}):(\d{2})/g, (_, h, m) => (m === '00' ? `${h}시` : `${h}시 ${Number(m)}분`))
  return (
    <button className="listen" data-testid={props.testid} onClick={() => speak(say)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" aria-hidden>
        <path d="M4 9.5h4l5-4v13l-5-4H4zM16.5 8.5c1.5 1.5 1.5 5.5 0 7M19 6c3 3 3 9 0 12" strokeLinecap="round" />
      </svg>
      듣기
    </button>
  )
}

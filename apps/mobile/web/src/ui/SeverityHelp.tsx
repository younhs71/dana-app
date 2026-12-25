import { useState } from 'react'
import pain1 from '../assets/yeonami/pain_step1.webp'
import pain2 from '../assets/yeonami/pain_step2.webp'
import pain3 from '../assets/yeonami/pain_step3.webp'
import { WORD3, WORD5 } from '../app/time'
import { Sheet } from './kit'

/** K6 여남이 얼굴(조금 · 많이 · 아주 많이, 눈물 없음) */
export const PAIN_FACES = [pain1, pain2, pain3]

const ADULT = [
  '신경 쓰이지만 하던 일은 해요',
  '하던 일이 자꾸 끊겨요',
  '하던 일을 하기 힘들어요',
  '누워 있어야 해요',
  '참을 수 없어요',
]
const KID = ['신경 쓰이지만 놀 수 있어요', '놀기 힘들어요', '참기 힘들어요']

/** 'ⓘ 단계 보기' → 단계 설명 창 S1i(어른 5) · K6i(아이 3). 희성님 12/25 */
export function SeverityHelp(props: { kid?: boolean }) {
  const [open, setOpen] = useState(false)
  const rows = props.kid ? KID : ADULT
  const words = props.kid ? [WORD3.c_little, WORD3.c_much, WORD3.c_very] : WORD5
  return (
    <>
      <button type="button" className="sev-link" onClick={() => setOpen(true)}>
        ⓘ 단계 보기
      </button>
      {open && (
        <Sheet title={props.kid ? '얼마나 아파?' : '아픈 정도'} onClose={() => setOpen(false)}>
          <ul className="sev-help" data-testid={props.kid ? 'K6i' : 'S1i'}>
            {rows.map((text, i) => (
              <li key={text}>
                {props.kid ? <img src={PAIN_FACES[i]} alt="" /> : <span className={`sev-mark b${i + 1}`} aria-hidden />}
                <b>
                  {i + 1} {words[i]}
                </b>
                <small>{text}</small>
              </li>
            ))}
          </ul>
          <button type="button" className="btn l primary" onClick={() => setOpen(false)}>
            닫기
          </button>
        </Sheet>
      )}
    </>
  )
}

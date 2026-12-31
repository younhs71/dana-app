import { ICONS } from './kit'
import { LineSvg } from './Attached'

/** 오류 접수 방의 얼굴: 동그라미 안 느낌표(C7 줄 · C13 머리 · 운영팀 말) */
export function ReportFace(props: { large?: boolean }) {
  return (
    <span className={props.large ? 'report-face lg' : 'report-face'} aria-hidden>
      <LineSvg d={ICONS.alert} />
    </span>
  )
}

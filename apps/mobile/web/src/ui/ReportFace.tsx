import { CIcon } from './colorIcons'

/** 오류 접수 방의 얼굴: 물음표 말풍선(C7 줄 · C13 머리 · 운영팀 말, B4 v4.122) */
export function ReportFace(props: { large?: boolean }) {
  return (
    <span className={props.large ? 'report-face lg' : 'report-face'} aria-hidden>
      <CIcon name="help" className={props.large ? 'cic-34' : 'cic-23'} />
    </span>
  )
}

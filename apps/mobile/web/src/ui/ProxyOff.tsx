import { nameOf, useApp } from '../app/context'
import { josa } from '../app/josa'
import { Sheet } from './kit'

/**
 * 환자가 '대신 적기'를 끈 보호자(보기만)가 적는 길로 들어왔을 때(D-1226-28).
 * 적어도 서버가 받지 않으므로 적기 전에 이유와 할 수 있는 일을 알려 준다
 */
export function ProxyOff(props: { onClose: () => void }) {
  const app = useApp()
  const name = nameOf(app.persons, app.person)
  return (
    <Sheet title="대신 적기가 꺼져 있어요" onClose={props.onClose}>
      <p data-testid="proxy-off">
        {name ? `${josa(name, '가')} 대신 적기를 켜면 적을 수 있어요` : '지금은 볼 수만 있어요'}
      </p>
      <p className="sub">기록은 그대로 볼 수 있어요</p>
      <button className="btn primary" onClick={props.onClose}>
        알았어요
      </button>
    </Sheet>
  )
}

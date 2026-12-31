import { Ask } from '../ui/intro'
import { Next, Screen, TestScope } from '../ui/kit'

/** 서버의 답: 아이 폰을 아이폰으로 잇거나 옮기려 함(API-IOS-07) */
export const KID_ON_IPHONE = 'FAM0018'

/**
 * OGi 아이 폰은 아이폰에서 아직(APP-IOS-10, 명세 v4.130). 초대 · 옮기기를 시작하기 전에 멈춘 것이라
 * 쓰던 폰도, 받은 초대와 번호도 그대로다.
 */
export function KidOnIphone(props: { onBack: () => void }) {
  return (
    <TestScope id="OGi">
      <Screen
        className="intro"
        title=""
        onBack={props.onBack}
        footer={<Next label="확인" testid="ok" onClick={props.onBack} />}
      >
        <Ask
          kicker="아이 폰"
          q="아이 폰은 안드로이드에서 쓸 수 있어요"
          why="쓰던 폰과 기록은 그대로예요. 안드로이드 폰이 없으면 보호자 폰에서 대신 적어 주세요."
        />
      </Screen>
    </TestScope>
  )
}

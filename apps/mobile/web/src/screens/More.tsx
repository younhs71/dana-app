import { useSupportState } from './Help'
import { Badge, Screen, Tabs, type Tab } from '../ui/kit'
import { PersonChips } from './PersonChips'
import { keepLabel } from './ChatKeep'
import { useNotices } from './News'

function MoreIcon(props: { d: string }) {
  return <Badge d={props.d} />
}
/** X1 더보기 (S2: 알림 권한·생활 시간만. 나머지는 S3·S4) */
export function More(props: {
  tab: (t: Tab) => void
  lifeTime: () => void
  places: () => void
  records: () => void
  invite: () => void
  visit: () => void
  alarm: () => void
  info: () => void
  display: () => void
  help?: () => void
  appInfo?: () => void
  recommend?: () => void
  chat?: () => void
  /** X17 공지 */
  notices?: () => void
}) {
  const support = useSupportState()
  const news = useNotices()
  return (
    <Screen id="X1" title="더보기" tabs>
      <PersonChips />
      <p className="section">기록과 진료</p>
      <div className="group">
        <button className="list-row" onClick={props.visit}>
          <MoreIcon d="M5 5h14v14H5zM9 9h6M9 13h6M9 17h3" />
          <span className="grow">
            <strong>진료</strong>
            <small>다음 진료 · 보여 줄 한 장 · 지난 한 장</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
        <button className="list-row" onClick={props.records}>
          <MoreIcon d="M5 5h14v14H5zM5 9h14M9 3v4M15 3v4" />
          <span className="grow">
            <strong>지난 기록</strong>
            <small>하루 · 아픈 곳 · 약</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
        <button className="list-row" onClick={props.places}>
          <MoreIcon d="M12 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM6 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
          <span className="grow">
            <strong>아픈 곳 목록</strong>
            <small>중요 증상 · 보이기</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
      </div>
      <p className="section">가족과 생활</p>
      <div className="group">
        <button className="list-row" onClick={props.invite}>
          <MoreIcon d="M8 8m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M3 19c0-3 2.2-5 5-5s5 2 5 5M16.5 9.5m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M13 19c.3-2.4 1.8-4 3.5-4s3.2 1.6 3.5 4" />
          <span className="grow">
            <strong>가족</strong>
            <small>같이 보는 가족 · 초대 · 아이 폰 잇기</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
        <button className="list-row" onClick={props.lifeTime}>
          <MoreIcon d="M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5l3 2" />
          <span className="grow">
            <strong>생활 시간</strong>
            <small>아침 식전 · 아침 · 점심 · 저녁 · 자기 전</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
        {/* FR-PLT-009 앱 추천하기(X15): 정해진 소개 글 + 공유, 개인 정보 없음 */}
        {props.recommend && (
          <button className="list-row" data-testid="X1-recommend" onClick={props.recommend}>
            <MoreIcon d="M18 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM6 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM18 15a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM8 11l8-4M8 13l8 4" />
            <span className="grow">
              <strong>앱 추천하기</strong>
              <small>다나를 아는 분께 소개 글 보내기</small>
            </span>
            <span className="chev" aria-hidden>
              ›
            </span>
          </button>
        )}
      </div>
      <p className="section">설정</p>
      <div className="group">
        <button className="list-row" onClick={props.alarm}>
          <MoreIcon d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" />
          <span className="grow">
            <strong>알림</strong>
            <small>울리는 방식 · 미리 알림 · 폰 허락 · 밤 정리</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
        {props.chat && (
          // X16 대화 보관 기간(B4)
          <button className="list-row" data-testid="X1-chat" onClick={props.chat}>
            <MoreIcon d="M5 5h14v10H9l-4 4z" />
            <span className="grow">
              <strong>대화</strong>
              <small>대화 보관 기간 · {keepLabel()}</small>
            </span>
            <span className="chev" aria-hidden>
              ›
            </span>
          </button>
        )}
        <button className="list-row" onClick={props.display}>
          <MoreIcon d="M4 18L9 6l5 12M6 14h6M15 18l3-7 3 7M16 16h4" />
          <span className="grow">
            <strong>화면</strong>
            <small>글자 크기 · 색 · 보는 방식 · 앱 잠금 · 화면 캡처</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
        <button className="list-row" onClick={props.info}>
          <MoreIcon d="M12 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM6 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
          <span className="grow">
            <strong>내 정보</strong>
            <small>부르는 이름 · 급할 때 걸 번호 · 동의 다시 보기</small>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </button>
        {/* X17 공지(B6): 점검 · 새 판 · 약관 바뀜. 안 읽은 수 알약 */}
        {props.notices && (
          <button className="list-row" data-testid="X1-notices" onClick={props.notices}>
            <MoreIcon d="M4 10v4h3l5 4V6L7 10zM16 9a4 4 0 0 1 0 6" />
            <span className="grow">
              <strong>
                공지
                {news.unread > 0 && (
                  <span className="pill on" data-testid="X1-notices-new">
                    {' '}
                    새 글 {news.unread}
                  </span>
                )}
              </strong>
              <small>점검 · 새 판 · 약관 바뀜</small>
            </span>
            <span className="chev" aria-hidden>
              ›
            </span>
          </button>
        )}
        {/* 도움·문의(v0.82 X10): 원격 스위치 support가 켜졌을 때만(파일럿 끔) */}
        {support.on && props.help && (
          <button className="list-row" data-testid="X1-help" onClick={props.help}>
            <MoreIcon d="M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01" />
            <span className="grow">
              <strong>
                도움·문의
                {support.newAnswers > 0 && (
                  <span className="pill on" data-testid="X1-help-new">
                    {' '}
                    답 {support.newAnswers}
                  </span>
                )}
              </strong>
              <small>자주 묻는 질문 · 묻고 답하기 · 오류 신고</small>
            </span>
            <span className="chev" aria-hidden>
              ›
            </span>
          </button>
        )}
        {/* FR-PLT-005 앱 정보(X14): support 스위치와 상관없이 늘 보임(파일럿에도) */}
        {props.appInfo && (
          <button className="list-row" data-testid="X1-appinfo" onClick={props.appInfo}>
            <MoreIcon d="M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 11v6M12 7.5v.5" />
            <span className="grow">
              <strong>앱 정보</strong>
              <small>판 · 업데이트 확인 · 처리방침 · 약관</small>
            </span>
            <span className="chev" aria-hidden>
              ›
            </span>
          </button>
        )}
      </div>
      <Tabs on="X1" go={props.tab} />
    </Screen>
  )
}

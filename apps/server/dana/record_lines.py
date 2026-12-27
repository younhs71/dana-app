"""대화방 기록 줄(화면명세 v4.29 'v4.28 변경' 2·3절, 희성님 12/20 11:52 카드 '건강·약·일정·연결').

사용자가 입력한 건강 · 약 · 일정 · 가족 연결을 대화창 가운데 알약 줄 하나로 남긴다.
- 저장: chat_message.kind = 'recorded_line'(있는 값) + subject_key = 'line:{종류}'(역할 줄은 'line:role:{보호자 id}').
  표 · 폰 스키마는 바꾸지 않는다(실사용 중 — 더하기만, 폰 사본 비우기 없음).
- 대부분은 폰이 쓴다(앱 src/data/recordLines.ts).
  서버가 바꾸는 것(보호자 연결 · 빠짐 · 대신 적기 켬/끔 · 알림 방식)만 여기서.
- 줄 종류 표(P-6 하드코딩 금지): 한글 이름 · 켜짐 · 보호자 폰 노출 · 문구 틀. 관리자 ⑪ 코드 · 설정값 그룹
  'chat_message.line_kind'로 보인다(code_meta). 앱 기본값과 같아야 한다(test_record_lines가 맞춰 봄).
"""

import re
import uuid

from sqlalchemy.orm import Session

from . import rows

# 종류 → (한글 이름, 켜짐, 보호자 폰 노출 all/pair/self, 문구 틀)
LINE_KINDS: dict[str, tuple[str, bool, str, str]] = {
    "dose_fix": ("먹은 시각 · 먹은 약 고침", True, "all", "{무엇} {이전} → {이후} 고침"),
    "prn": ("필요할 때 약", True, "all", "{무엇} · {시각} 기록됨"),
    "no_pain": ("아픈 곳 없음", True, "all", "오늘 아픈 곳 없음 · {시각} 기록됨"),
    "med_add": ("약 등록", True, "all", "{무엇} 등록 · {시각}"),
    "med_edit": ("약 수정", True, "all", "{무엇} {이전} → {이후} · {시각} 바뀜"),
    "med_stop": ("약 중단", True, "all", "{무엇} {이후}부터 그만 먹어요"),
    "med_pause": ("약 쉬기", True, "all", "{무엇} {이후}부터 쉬어요"),
    "med_resume": ("약 다시 시작", True, "all", "{무엇} 다시 먹어요"),
    "life_time": ("생활 시간", True, "all", "{무엇} {이전} → {이후} · 바뀜"),
    "visit": ("진료 일정", True, "all", "{무엇} 진료 일정 {이후}"),
    "link_on": ("보호자 연결", True, "all", "{무엇} 함께해요"),
    "link_off": ("보호자 빠짐", True, "all", "{무엇} 연결이 끊겼어요"),
    "role": ("보호자 역할 · 알림 바꿈", True, "pair", "{무엇}: {이전} → {이후}"),
    "alarm_set": ("알림 방식", True, "self", "알림 방식: {이후}"),
    "past_fix": ("홈에서 어제 것 고침", True, "all", "{무엇} · {시각} 기록됨"),
    "place_set": ("자주 아픈 곳 등록", True, "all", "자주 아픈 곳 등록 · {무엇}"),
}

AUDIENCE_KO = {"all": "환자 · 보호자 폰 모두", "pair": "환자와 그 보호자만", "self": "적은 사람만"}


def text(kind: str, what: str = "", before: str = "", after: str = "", at: str = "") -> str:
    tpl = LINE_KINDS[kind][3]
    out = tpl.replace("{무엇}", what).replace("{이전}", before).replace("{이후}", after).replace("{시각}", at)
    out = re.sub(r"\s+", " ", out.replace("{누가}", ""))
    return re.sub(r"\s·\s*$", "", out).strip()


def post(
    db: Session,
    person_id: str,
    kind: str,
    *,
    actor_person: str | None,
    actor_device: str,
    target: str | None = None,
    **vals: str,
) -> bool:
    """그 사람 방(여남이 방)에 기록 줄 하나. 꺼진 종류 · 방 없음이면 쓰지 않는다(저장 흐름을 막지 않음)"""
    from .alerts import _room

    if not LINE_KINDS[kind][1]:
        return False
    room = _room(db, person_id)
    body = text(kind, **vals)
    if not room or not body:
        return False
    rows.insert(
        db,
        "chat_message",
        {
            "id": str(uuid.uuid4()),
            "person_id": person_id,
            "room_id": room,
            "sender_kind": "system",
            "sender_id": actor_person,
            "kind": "recorded_line",
            "subject_key": f"line:{kind}" + (f":{target}" if target else ""),
            "body": body,
            "quiet": True,
        },
        actor_person=actor_person,
        actor_device=actor_device,
    )
    return True

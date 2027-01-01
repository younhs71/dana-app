"""자주 묻는 질문 처음 글 16개(희성님 2027-01-01 '올려줘').

더하기만: faq_item에 게시한 줄(판 1)을 넣는다. 같은 id가 있으면 건너뛴다(관리자 웹에서 고친 글을 덮지 않음).
그 뒤 고치기 · 내리기는 관리자 웹 자주 묻는 질문에서 한다. 내리기(downgrade)는 글을 남긴다.

Revision ID: 0086
Revises: 0085
"""

from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision = "0086"
down_revision = "0085"
branch_labels = None
depends_on = None

# (id, 분류, 분류 안 순서, 질문, 답). 메뉴 이름은 앱 화면 기준 — 바뀌면 관리자 웹에서 고친다
FAQ = (
    (
        "base-add-med",
        "start",
        1,
        "약은 어떻게 등록하나요?",
        "아래 '약'을 누르고 '＋ 새 약 추가'를 눌러요.\n'카메라로 찍기', '사진첩에서 고르기', '직접 입력' 중에서 골라요.",
    ),
    (
        "base-photo-read",
        "start",
        2,
        "약봉투 사진이 잘 안 읽혀요",
        "밝은 곳에서 글자가 반듯하게 보이도록 다시 찍어 주세요.\n읽은 내용은 꼭 한 번 확인하고 저장해요. 틀린 곳은 눌러서 고치고, 안 되면 '직접 입력'을 골라요.",
    ),
    (
        "base-new-phone",
        "start",
        3,
        "폰을 바꾸면 기록은 어떻게 되나요?",
        "가입해 두었다면 새 폰 처음 화면에서 '기존 사용자이신가요?'를 골라 로그인해요.\n이전 폰이 있으면 이전 폰의 더보기 맨 위의 내 이름 › 폰 바꾸기 · 동기화 › '새 폰으로 옮기기'로도 옮길 수 있어요.\n아픈 곳 사진·동영상은 찍은 폰에만 있어서 옮겨지지 않아요.",
    ),
    (
        "base-alarm-silent",
        "alarm",
        1,
        "약 알림이 안 울려요",
        "더보기 › 알림의 '폰 허락'에서 알림, 정확한 시간에 울리기, 배터리 제한 풀기를 차례로 켜 주세요.\n방해 금지 모드를 쓴다면 다나를 예외로 해 주세요.\n그래도 안 울리면 더보기 › 도움·문의 › 오류 신고로 알려 주세요.",
    ),
    (
        "base-alarm-time",
        "alarm",
        2,
        "약 알림 시각을 바꾸고 싶어요",
        "더보기 › 약 먹는 시간에서 아침·점심·저녁·자기 전 시각을 바꿔요.",
    ),
    (
        "base-alarm-later",
        "alarm",
        3,
        "지금 못 먹을 때는 어떻게 하나요?",
        "약 물음이나 알람에서 '나중에'를 고르고, 언제 다시 알려 드릴지 골라요.\n먹은 뒤에 '먹었어요'를 누르면 돼요.",
    ),
    (
        "base-missed-record",
        "record",
        1,
        "어제 약을 안 적었어요",
        "홈 위쪽 날짜 옆 화살표로 '어제'를 열면 약과 아픈 곳을 적거나 고칠 수 있어요.\n더 지난 날은 더보기 › 지난 기록에서 그 날을 눌러 채워요.",
    ),
    (
        "base-missed-dose",
        "record",
        2,
        "약 시간을 놓쳤는데 지금 먹어도 되나요?",
        "다나는 먹어도 되는지 알려 드리지 않아요. 처방한 병원이나 약국에 물어봐 주세요.",
    ),
    (
        "base-show-doctor",
        "record",
        3,
        "기록을 의사에게 보여 주려면?",
        "더보기 › 진료 관리에서 '보여 줄 한 장'을 열어 진료 때 보여 주세요.",
    ),
    (
        "base-family-invite",
        "family",
        1,
        "가족은 어떻게 초대하나요?",
        "더보기 › 가족 · 연결 › '＋ 가족 초대'를 눌러요.\n초대 링크는 7일 안에 한 번, 6자리 코드는 10분 동안 쓸 수 있어요.\n받는 사람은 안내에 따라 본인 확인을 하면 연결돼요.",
    ),
    (
        "base-family-see",
        "family",
        2,
        "가족에게 무엇이 보이나요?",
        "연결한 가족은 약을 먹었는지, 몸 상태 기록, 대화를 함께 봐요.\n가족이 대신 적으면 누가 적었는지 함께 남아요.",
    ),
    (
        "base-family-notify",
        "family",
        3,
        "가족 알림이 너무 많아요",
        "알림을 받는 가족의 폰에서 더보기 › 알림을 열고, '알림 받기'에서 '약을 안 먹었을 때만', '매번', '안 받음' 중에 골라요.",
    ),
    (
        "base-child-link",
        "child",
        1,
        "아이 폰은 어떻게 연결하나요?",
        "보호자 폰에서 더보기 › 가족 · 연결 › 가족 초대를 열고 아이의 폰을 골라 코드를 만들어요.\n아이 폰 처음 화면에서 '초대를 받았어요'를 누르고 그 코드를 넣거나 QR을 찍어요.",
    ),
    (
        "base-who-sees",
        "privacy",
        1,
        "내 기록은 누가 볼 수 있나요?",
        "나와, 내가 연결한 가족이 봐요.\n'묻고 답하기'와 '오류 신고'에 쓴 글은 가족에게 보이지 않고, 운영팀만 확인해요.",
    ),
    (
        "base-med-photo",
        "privacy",
        2,
        "약봉투 사진도 서버에 저장되나요?",
        "아니요. 약봉투 사진은 폰 안에서 읽고 바로 지워요.\n아픈 곳 사진·동영상도 서버에 올리지 않고 찍은 폰에만 있어요.",
    ),
    (
        "base-delete-all",
        "privacy",
        3,
        "내 기록을 모두 지우려면?",
        "더보기 맨 위의 내 이름 › '앱/프로필 초기화'를 눌러요. 지우면 되살릴 수 없어요.\n남겨 두고 싶으면 먼저 '내 기록 내보내기'를 해 주세요.",
    ),
)


def upgrade() -> None:
    sql = sa.text(
        "INSERT INTO faq_item (id, category, ord, question, answer, published, version, created_at, updated_at) "
        "VALUES (:id, :category, :ord, :question, :answer, :published, 1, :now, :now) ON CONFLICT (id) DO NOTHING"
    ).bindparams(sa.bindparam("now", type_=sa.DateTime(timezone=True)))
    now = datetime.now(UTC)
    for fid, category, ord_, question, answer in FAQ:
        op.execute(
            sql.bindparams(
                id=fid, category=category, ord=ord_, question=question, answer=answer, published=True, now=now
            )
        )


def downgrade() -> None:
    pass

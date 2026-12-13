"""관리자 웹 A5 약 · OCR · 배포(계획서 v4.0 DB-ADM-08, 데이터 사전 v4.11).

- ocr_fix_set: OCR 약 이름 교정표 한 판. status = draft(초안) · test(시험 가구만) · live(전체) · old(지난 판).
  draft · test · live는 각각 많아야 한 줄. ref_ticket은 근거 문의번호(R-)만. 재시험 결과(retest_*)는 판정 · 짧은 메모만.
- ocr_fix_item: 교정표 항목. kind = misread(읽은 글 → 품목, 폰은 '혹시 ○○?' 제안만) · check(그 품목은 늘 확인 필요).
  약 이름 사전(공개 자료) 품목만 가리키고 사람 기록과는 잇지 않는다.
- ocr_eval_run: 같은 시험 자료로 낸 채점 결과(score.mts summary.json의 숫자만). 사진 · 약 이름은 올리지 않는다.
- device.dict_etag · dict_at: 이 폰이 마지막으로 받아 간 약 사전 판(교정표 판 포함)과 때(기기별 적용 결과).
- web_bundle.withdrawn_at: 거둬들인 화면 묶음(아직 안 받은 폰에 주지 않음). 폰은 낮은 판으로 내려가지 않는다.
번호: A3(0040, main 병합) 다음 0041.

Revision ID: 0041
Revises: 0040
"""

import sqlalchemy as sa
from alembic import op

revision = "0041"
down_revision = "0040"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ocr_fix_set",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("ref_ticket", sa.String(16), nullable=True),
        sa.Column("created_by", sa.Uuid(as_uuid=False), sa.ForeignKey("admin_user.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("test_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("live_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("retest_result", sa.String(10), nullable=True),
        sa.Column("retest_note", sa.String(200), nullable=True),
        sa.Column("retest_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("version", name="uq_ocr_fix_set_version"),
        sa.CheckConstraint("status IN ('draft', 'test', 'live', 'old')", name="ck_ocr_fix_set_status"),
        sa.CheckConstraint("retest_result IS NULL OR retest_result IN ('pass', 'fail')", name="ck_ocr_fix_set_retest"),
    )
    op.create_table(
        "ocr_fix_item",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column(
            "set_id", sa.Uuid(as_uuid=False), sa.ForeignKey("ocr_fix_set.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("read_text", sa.String(80), nullable=True),
        sa.Column("item_seq", sa.String(20), nullable=False),
        sa.Column("memo", sa.String(100), nullable=True),
        sa.Column("ord", sa.Integer(), nullable=False, server_default="0"),
        sa.CheckConstraint("kind IN ('misread', 'check')", name="ck_ocr_fix_item_kind"),
        sa.Index("ix_ocr_fix_item_set_id", "set_id"),
    )
    op.create_table(
        "ocr_eval_run",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("fix_version", sa.Integer(), nullable=False),
        sa.Column("dataset", sa.String(40), nullable=False),
        sa.Column("photos", sa.Integer(), nullable=False),
        sa.Column("ref_meds", sa.Integer(), nullable=False),
        sa.Column("name_exact", sa.Float(), nullable=False),
        sa.Column("wrong_match", sa.Integer(), nullable=False),
        sa.Column("needs_check", sa.Integer(), nullable=False),
        sa.Column("sure_ok", sa.Float(), nullable=True),
        sa.Column("fake_matched", sa.Integer(), nullable=False),
        sa.Column("uploaded_by", sa.Uuid(as_uuid=False), sa.ForeignKey("admin_user.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Index("ix_ocr_eval_run_fix_version", "fix_version"),
    )
    with op.batch_alter_table("device") as b:
        b.add_column(sa.Column("dict_etag", sa.String(40), nullable=True))
        b.add_column(sa.Column("dict_at", sa.DateTime(timezone=True), nullable=True))
    with op.batch_alter_table("web_bundle") as b:
        b.add_column(sa.Column("withdrawn_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("web_bundle") as b:
        b.drop_column("withdrawn_at")
    with op.batch_alter_table("device") as b:
        b.drop_column("dict_at")
        b.drop_column("dict_etag")
    op.drop_table("ocr_eval_run")
    op.drop_table("ocr_fix_item")
    op.drop_table("ocr_fix_set")

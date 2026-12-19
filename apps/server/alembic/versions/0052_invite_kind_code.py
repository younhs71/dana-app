"""초대 분리 · 새 폰 옮기기(정의 v4.2 · 명세 v4.21, 희성님 12/20 확정).

- invite.kind: family(가족초대 = 환자-보호자 연결) / general(앱 추천). 일반초대는 `/download?k=g` 링크라
  서버에 줄을 만들지 않으므로 지금 줄은 모두 family. 데이터 사전 4.X의 구분자.
- invite.code: 6자리 코드 암호문(봉투 키, E). G1 웹 페이지(`/i/{토큰}`)가 코드를 같이 보여 주려고 둔다
  (링크가 설치를 거치며 사라지면 그 코드를 OG1 › 6자리 코드에 넣는다). 해시(code_hash)는 그대로 검사에 쓴다.
- transfer.method에 family(M2 가족 도움 — 가족 폰이 10분 번호를 만든다)를 더한다(CHECK 다시 만듦).

Revision ID: 0052
Revises: 0051
"""

import sqlalchemy as sa
from alembic import op

revision = "0052"
down_revision = "0051"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("invite") as b:
        b.add_column(sa.Column("kind", sa.Text(), nullable=False, server_default="family"))
        b.add_column(sa.Column("code", sa.LargeBinary(), nullable=True))
        b.create_check_constraint("ck_invite_kind", "kind IN ('family', 'general')")
    with op.batch_alter_table("transfer") as b:
        b.drop_constraint("ck_transfer_method", type_="check")
        b.create_check_constraint(
            "ck_transfer_method", "method IS NULL OR method IN ('qr', 'code', 'manual', 'family')"
        )


def downgrade() -> None:
    with op.batch_alter_table("transfer") as b:
        b.drop_constraint("ck_transfer_method", type_="check")
        b.create_check_constraint("ck_transfer_method", "method IS NULL OR method IN ('qr', 'code', 'manual')")
    with op.batch_alter_table("invite") as b:
        b.drop_constraint("ck_invite_kind", type_="check")
        b.drop_column("code")
        b.drop_column("kind")

"""스키마 이력. DB 주소는 dana.db와 같은 설정(환경 변수)에서 받는다."""

from alembic import context

from dana import models  # noqa: F401  테이블 등록
from dana.db import Base, engine

with engine().connect() as conn:
    context.configure(connection=conn, target_metadata=Base.metadata, render_as_batch=conn.dialect.name == "sqlite")
    with context.begin_transaction():
        context.run_migrations()

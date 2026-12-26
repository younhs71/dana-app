"""DB 연결. Azure에서는 연결할 때마다 관리 ID로 Entra 토큰을 받아 비밀번호 자리에 넣는다."""

from collections.abc import Iterator
from functools import lru_cache
from typing import Any

from sqlalchemy import Engine, create_engine, event, text
from sqlalchemy.engine import ExceptionContext
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings

# Azure Database for PostgreSQL의 Entra 토큰 범위
_PG_SCOPE = "https://ossrdbms-aad.database.windows.net/.default"


class Base(DeclarativeBase):
    pass


# ── 누가 썼나(공통 4열 created_by · updated_by, 데이터 사전 v4.15 2.3절) ─────────────────────────
# 요청마다 행위자(폰 요청 = 그 폰의 사람 person.id, 관리자 요청 = admin_user.id, 서버 작업 = 없음)를 세션에 두고,
# 세션이 연결을 잡을 때마다 연결 정보에 옮긴다. 표 열의 기본값(actor_default)이 그 값을 읽는다 →
# ORM(add)과 Core(insert · update) 어느 쪽으로 써도 같은 값이 들어간다. 폰이 보낸 값은 쓰지 않는다(R17).
ACTOR_KEY = "dana_actor"


def set_actor(db: Session, actor_id: str | None) -> None:
    """이번 요청의 행위자를 정한다(access.load_actor · 관리자 current_admin이 부른다)."""
    db.info[ACTOR_KEY] = actor_id
    db.connection().info[ACTOR_KEY] = actor_id


def actor_default(ctx) -> str | None:  # noqa: ANN001 — SQLAlchemy 실행 문맥
    return ctx.connection.info.get(ACTOR_KEY)


@event.listens_for(Session, "after_begin")
def _carry_actor(session: Session, _tx, conn) -> None:  # noqa: ANN001
    conn.info[ACTOR_KEY] = session.info.get(ACTOR_KEY)


def url() -> str:
    s = settings()
    if s.database_url:
        return s.database_url
    if not s.db_host or not s.db_user:
        raise RuntimeError("DB 설정이 없습니다(DANA_DATABASE_URL 또는 DANA_DB_HOST·DANA_DB_USER)")
    return f"postgresql+psycopg://{s.db_user}@{s.db_host}:5432/{s.db_name}?sslmode=require"


# Azure 나가는 길은 4분 놀린 TCP 연결을 말없이 버릴 수 있다. 그 연결을 다시 쓰면 pool_pre_ping부터 답이 없어
# 몇 분을 기다릴 수 있다(예방. 12/26 밤 멈춤의 원인은 이것이 아니라 몰린 요청의 서로 막힘이었다 → crowd.py).
# 그래서 4분이 되기 전에 새 연결로 바꾸고, 끊긴 길은 운영체제가 빨리 알게 한다.
POOL_RECYCLE_S = 180
PG_CONNECT = {
    "connect_timeout": 8,
    "keepalives": 1,
    "keepalives_idle": 30,
    "keepalives_interval": 5,
    "keepalives_count": 3,
    "tcp_user_timeout": 10_000,  # ms. 보낸 것에 확인이 없으면 끊는다(폰이 기다리는 20초보다 짧게)
}


def make_engine(**over: Any) -> Engine:
    """연결 규칙(토큰 · 행위자 · RLS 정리)이 붙은 엔진. over로 풀 종류를 바꾼다(지켜보기 기록은 풀 없이)"""
    s = settings()
    u = url()
    kw: dict = {"pool_pre_ping": True}
    if not u.startswith("sqlite"):
        if not over:
            kw.update(pool_size=2, max_overflow=2, pool_recycle=POOL_RECYCLE_S)
        kw["connect_args"] = dict(PG_CONNECT)
    eng = create_engine(u, **(kw | over))
    if s.uses_managed_identity:
        from azure.identity import ManagedIdentityCredential

        cred = ManagedIdentityCredential(client_id=s.azure_client_id)

        @event.listens_for(eng, "do_connect")
        def _token(dialect, conn_rec, cargs, cparams):  # noqa: ANN001
            cparams["password"] = cred.get_token(_PG_SCOPE).token

    @event.listens_for(eng, "checkin")
    def _reset_actor(_dbapi_conn, rec):  # noqa: ANN001
        rec.info.pop(ACTOR_KEY, None)  # 풀로 돌아간 연결에 앞 요청의 행위자가 남지 않게

    if eng.dialect.name == "postgresql":

        @event.listens_for(eng, "checkin")
        def _reset_rls(dbapi_conn, _rec):  # noqa: ANN001
            """풀로 돌아가는 연결의 RLS 세션 값을 지운다(다음 요청에 남지 않게)."""
            try:
                cur = dbapi_conn.cursor()
                cur.execute(
                    "SELECT set_config('dana.person_ids', '', false), set_config('dana.me', '', false), "
                    "set_config('dana.device', '', false), set_config('dana.bypass', '', false)"
                )
                cur.close()
                dbapi_conn.commit()
            except Exception:  # noqa: BLE001, S110  — 끊긴 연결은 풀이 버린다
                pass

    return eng


@lru_cache
def engine() -> Engine:
    eng = make_engine()
    event.listen(eng, "handle_error", _tell_watch)
    return eng


def _tell_watch(ctx: ExceptionContext) -> None:
    from .watch import watch  # 서로 부르는 모듈이라 쓸 때 읽는다

    watch.db_error(ctx)


@lru_cache
def session_factory() -> sessionmaker:
    return sessionmaker(bind=engine(), expire_on_commit=False)


def get_db() -> Iterator[Session]:
    db = session_factory()()
    try:
        yield db
    finally:
        db.close()


def ping() -> bool:
    with engine().connect() as c:
        return c.execute(text("SELECT 1")).scalar() == 1

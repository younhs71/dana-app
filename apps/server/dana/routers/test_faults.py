"""DEC-012 시험 서버 전용 오류 주입: 정한 경로의 다음 n번 요청에 서버 오류(5xx 등)를 돌려준다.

D-006(연결 문제와 서버 오류를 나눠 안내) 같은 화면을 실제 서버 오류로 재현하려고 쓴다.
켜는 법: 시험 서버를 `DANA_TEST_FAULTS=1`로 띄운다. SQLite 시험 서버가 아니면 켜지지 않는다(config.faults_on).

  POST   /test/faults  {"path": "/v1/me/person", "method": "POST", "status": 500, "times": 1}
         delay_ms(0~20000): 늦게 답하기(v0.37 5-2, '보내는 중…' 시험). status 0이면 오류 없이 늦게만
  POST   /test/faults/seed  → 약 사전 · 자주 묻는 질문 시험 데이터(v0.37 5-3, 시험 약 이름만)
  GET    /test/faults  → 걸어 둔 것들
  DELETE /test/faults  → 모두 지움
"""

import asyncio
from dataclasses import asdict, dataclass
from threading import Lock

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import errors, models
from ..db import get_db

router = APIRouter(prefix="/test/faults", tags=["test"])


@dataclass
class Fault:
    path: str
    method: str | None
    status: int
    times: int
    delay_ms: int = 0


_faults: list[Fault] = []
_lock = Lock()


class FaultIn(BaseModel):
    path: str = Field(min_length=1, max_length=200)  # 이 글자로 시작하는 경로
    method: str | None = Field(default=None, max_length=10)  # 비우면 모든 방식
    status: int = Field(default=500, ge=0, le=599)  # 0: 오류 없이 늦게만(delay_ms와 함께)
    times: int = Field(default=1, ge=1, le=100)
    delay_ms: int = Field(default=0, ge=0, le=20_000)


@router.post("", status_code=201)
def add(f: FaultIn) -> dict:
    with _lock:
        if f.status and f.status < 400:
            raise errors.fail(errors.INVALID_REQUEST)
        _faults.append(Fault(f.path, f.method.upper() if f.method else None, f.status, f.times, f.delay_ms))
        return {"faults": [asdict(x) for x in _faults]}


@router.get("")
def list_faults() -> dict:
    with _lock:
        return {"faults": [asdict(x) for x in _faults]}


@router.delete("", status_code=204)
def clear() -> None:
    with _lock:
        _faults.clear()


def take(request: Request) -> tuple[int, JSONResponse | None] | None:
    """이 요청에 걸린 것이 있으면 한 번 쓰고 (늦출 ms, 오류 응답 또는 None)을 돌려준다. 오류 주입 경로 자체는 빼고"""
    path = request.url.path
    if path.startswith("/test/faults"):
        return None
    with _lock:
        for f in _faults:
            if path.startswith(f.path) and (f.method is None or f.method == request.method):
                f.times -= 1
                if f.times <= 0:
                    _faults.remove(f)
                body = errors.body("TEST0500", "시험용 오류 주입(DEC-012)")
                return f.delay_ms, (JSONResponse(body, status_code=f.status) if f.status else None)
    return None


async def apply(request: Request, call_next):  # noqa: ANN001, ANN201
    """미들웨어: 늦추고(delay_ms) 오류를 돌려주거나, 오류 없이 늦게만 원래 처리로"""
    hit = take(request)
    if hit is None:
        return await call_next(request)
    delay, resp = hit
    if delay:
        await asyncio.sleep(delay / 1000)
    return resp if resp is not None else await call_next(request)


# ── 시험 데이터(v0.37 5-3): 약 사전 · 자주 묻는 질문. 시험 약 이름만(실제 약 이름 · 병명 없음)
_DRUGS = [
    ("T000000001", "메파정(시험)", "메파정시험", "ㅁㅍㅈㅅㅎ", "하양", "원형", "MF", "정"),
    ("T000000002", "메다캡슐(시험)", "메다캡슐시험", "ㅁㄷㅋㅅㅅㅎ", "노랑", "장방형", "MD", "캡슐"),
    ("T000000003", "타이정(시험)", "타이정시험", "ㅌㅇㅈㅅㅎ", "하양", "원형", "TY", "정"),
    ("T000000004", "타이시럽(시험)", "타이시럽시험", "ㅌㅇㅅㄹㅅㅎ", None, None, None, "시럽"),
]
_FAQ = [
    (
        "t-start-1",
        "start",
        "다나는 무엇을 하나요?",
        "약 시간에 알려 주고 기록을 가족과 같이 봐요(시험 데이터)",
    ),
    ("t-alarm-1", "alarm", "알람이 늦게 와요", "더보기 › 알림에서 폰 허락과 배터리 제한을 확인해 주세요(시험 데이터)"),
    ("t-record-1", "record", "기록을 고치고 싶어요", "지난 기록에서 그 줄을 누르면 고칠 수 있어요(시험 데이터)"),
    ("t-family-1", "family", "가족을 초대하고 싶어요", "더보기 › 가족 › 가족 초대에서 보낼 수 있어요(시험 데이터)"),
    ("t-child-1", "child", "아이 폰은 어떻게 잇나요?", "가족 초대에서 아이 폰을 고르고 코드를 넣어요(시험 데이터)"),
    (
        "t-privacy-1",
        "privacy",
        "기록은 어디에 두나요?",
        "앱 정보 › 개인정보 처리방침에서 봐요(시험 데이터)",
    ),
]


@router.post("/seed")
def seed(db: Session = Depends(get_db)) -> dict:
    """시험 서버에 약 사전(MD1 자동완성 · MD1b 모양 찾기)과 자주 묻는 질문을 넣는다. 다시 불러도 같음"""
    for seq, name, key, cho, color, shape, mark, form in _DRUGS:
        db.merge(models.DrugItem(item_seq=seq, item_name=name, name_key=key, chosung=cho, canceled=False))
        if form != "시럽":
            db.merge(
                models.DrugPill(
                    item_seq=seq,
                    item_name=name,
                    print_front=mark,
                    print_key=mark or "",
                    shape=shape,
                    color1=color,
                    form_name=form,
                )
            )
    for fid, cat, q, a in _FAQ:
        db.merge(models.FaqItem(id=fid, category=cat, question=q, answer=a, ord=0, published=True))
    db.commit()
    return {"drugs": len(_DRUGS), "faq": len(_FAQ)}

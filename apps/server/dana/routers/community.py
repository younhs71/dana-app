"""같은 병 모임 API(/v1/community). 병 목록만 모두에게 열려 있고, 나머지는 community_actor를 거친다.

회원 표에는 다른 사람 줄도 있어(인원 · 자리 세기) 행 보안 bypass 안에서 읽고, 누구의 줄인지는 여기 코드가 가린다.
답은 저장(commit) 전에 만든다 — 저장하면 연결이 풀로 돌아가 행 보안 값이 지워진다(db._reset_rls).
"""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy.orm import Session

from ..access import Actor, bypass
from ..community import conditions, entry, groups, lived, names, people, profile, stage
from ..community.gate import community_actor
from ..db import get_db
from ..deps import current_device
from ..models import Device

router = APIRouter(prefix="/v1/community", tags=["community"])


@router.get("/conditions")
def condition_list(
    version: str = Query(default="", max_length=16),
    _: Device = Depends(current_device),
    db: Session = Depends(get_db),
) -> dict:
    """병 고르기 목록(CMD1 · CMD2 · OP7). 폰이 가진 판과 같으면 판 번호만 준다.
    찾기는 폰 안에서 한다 — 누가 어떤 병을 찾았는지 서버에 오지 않는다"""
    out = conditions.phone_list(db)
    return {"version": out["version"], "same": True} if version == out["version"] else {**out, "same": False}


class NameIn(BaseModel):
    name: str = Field(max_length=60)
    cond_group_id: uuid.UUID | None = None


@router.post("/names", status_code=204)
def ask_name(body: NameIn, device: Device = Depends(current_device), db: Session = Depends(get_db)) -> None:
    """OP7n '이 이름을 목록에 넣어 달라고 보내기'. 모임이 닫혀 있어도 되고, 누가 보냈는지 남기지 않는다"""
    names.ask(db, device.id, body.name, str(body.cond_group_id) if body.cond_group_id else None)
    db.commit()


@router.get("/groups")
def group_list(actor: Actor = Depends(community_actor), db: Session = Depends(get_db)) -> dict:
    w = people.who(db, actor)
    with bypass(db):
        return groups.listing(db, w)


@router.get("/groups/{gid}/entry")
def read_entry(gid: uuid.UUID, actor: Actor = Depends(community_actor), db: Session = Depends(get_db)) -> dict:
    w = people.who(db, actor)
    with bypass(db):
        return entry.look(db, entry.open_group(db, str(gid), w), w)


class JoinIn(BaseModel):
    consent_version: str = Field(max_length=20)


@router.post("/groups/{gid}/join")
def join(gid: uuid.UUID, body: JoinIn, actor: Actor = Depends(community_actor), db: Session = Depends(get_db)) -> dict:
    w = people.who(db, actor)
    with bypass(db):
        out = entry.join(db, entry.open_group(db, str(gid), w), w, body.consent_version)
        db.flush()
    db.commit()
    return out


class LeaveIn(BaseModel):
    posts: bool = False  # 이 모임에서 쓴 경험글도 지우기
    words: bool = False  # 최근 cm_leave_days일 동안 이 대화방에 쓴 말도 지우기


@router.post("/groups/{gid}/leave", status_code=204)
def leave(
    gid: uuid.UUID,
    body: LeaveIn | None = None,
    actor: Actor = Depends(community_actor),
    db: Session = Depends(get_db),
) -> None:
    w = people.who(db, actor)
    with bypass(db):
        body = body or LeaveIn()
        entry.leave(db, str(gid), w.person_id, posts_too=body.posts, words_too=body.words)
        db.flush()
    db.commit()


def _want(gid: uuid.UUID, on: bool, actor: Actor, db: Session) -> dict:
    w = people.who(db, actor)
    with bypass(db):
        out = groups.want(db, w, str(gid), on)
    db.commit()
    return out


@router.post("/groups/{gid}/want")
def want_group(gid: uuid.UUID, actor: Actor = Depends(community_actor), db: Session = Depends(get_db)) -> dict:
    return _want(gid, True, actor, db)


@router.delete("/groups/{gid}/want")
def unwant_group(gid: uuid.UUID, actor: Actor = Depends(community_actor), db: Session = Depends(get_db)) -> dict:
    return _want(gid, False, actor, db)


@router.get("/profile")
def read_profile(actor: Actor = Depends(community_actor), db: Session = Depends(get_db)) -> dict:
    w = people.who(db, actor)
    p = profile.of(db, w.person_id)
    return {
        "role": w.role,
        "band": w.sees,
        "need": stage.value(db, "cm_profile_need"),
        "age": w.age if w.sees == people.TEEN else None,
        "lived_on": stage.now(db) >= lived.FROM_STAGE,
        "profile": profile.view(db, p) if p is not None else None,
    }


Shown = Annotated[str, StringConstraints(max_length=40)]


class ProfileIn(BaseModel):
    nickname: str = Field(max_length=40)
    avatar: dict[str, str]
    intro: str = Field(default="", max_length=40)
    # '보여요'로 켠 칸만. 빠진 칸은 서버 값을 비운다
    condition: Shown | None = None
    stage: Shown | None = None
    since: Shown | None = None
    age: Shown | None = None
    # 겪어 본 일(2단계부터). 비우면 부탁도 받지 않는다
    lived: list[Literal["admit", "switch", "back", "special"]] = Field(default_factory=list, max_length=4)


@router.put("/profile")
def save_profile(body: ProfileIn, actor: Actor = Depends(community_actor), db: Session = Depends(get_db)) -> dict:
    w = people.who(db, actor)
    people.require_ready(w)
    shown = {k: v for k in profile.SHOWN if (v := getattr(body, k)) is not None}
    with bypass(db):  # 이름 겹침은 다른 사람 줄과 견준다
        p = profile.save(
            db,
            w.person_id,
            name=body.nickname,
            avatar=body.avatar,
            intro=body.intro,
            shown=shown,
            lived_codes=list(body.lived),
        )
        out = {"role": w.role, "profile": profile.view(db, p)}
    db.commit()
    return out


@router.get("/requests")
def my_requests(actor: Actor = Depends(community_actor), db: Session = Depends(get_db)) -> dict:
    w = people.who(db, actor)
    with bypass(db):
        return {"requests": groups.requests(db, w.person_id)}


class RequestIn(BaseModel):
    condition_id: uuid.UUID | None = None
    typed_name: str = Field(default="", max_length=60)
    # 소개가 없는 사람은 모임에서 쓸 이름을 한 번 적는다
    nickname: str | None = Field(default=None, max_length=40)


@router.post("/requests", status_code=201)
def ask_group(body: RequestIn, actor: Actor = Depends(community_actor), db: Session = Depends(get_db)) -> dict:
    w = people.who(db, actor)
    cid = str(body.condition_id) if body.condition_id else None
    with bypass(db):
        groups.ask(db, w, condition_id=cid, typed_name=body.typed_name, nickname=body.nickname)
        out = {"requests": groups.requests(db, w.person_id)}
    db.commit()
    return out


@router.delete("/requests/{rid}", status_code=204)
def withdraw_request(rid: uuid.UUID, actor: Actor = Depends(community_actor), db: Session = Depends(get_db)) -> None:
    w = people.who(db, actor)
    with bypass(db):
        groups.withdraw(db, w.person_id, str(rid))
    db.commit()

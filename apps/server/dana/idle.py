"""오래 안 쓴 기록 지우기(명세 v4.81 · N4i, FR-PLT-022).

그 환자의 기록을 보는 폰(본인 폰 + 이어진 가족 폰) 모두가 idle_days(기본 1년) 동안 다나를 열지 않으면,
idle_notice_days(기본 30일) 전과 7일 전에 폰 알림으로 알린 뒤 앱/프로필 초기화와 같은 방식으로 지운다.
한 폰이라도 열면 처음부터 다시 센다. 챙기는 환자 없이 남은 보호자도 같은 규칙이다(Q-52).

되살릴 수 없는 일이라 **알림이 닿은 것을 확인한 뒤에만** 지운다.
- 몇 달 안 쓴 앱은 안드로이드가 재워 푸시가 가지 않는다. 그래서 보낸 때가 아니라 폰이 알림 글의 순번까지
  받아 간 때(device.last_pull_seq)부터 남은 날을 센다. 닿을 때까지 하루 한 번 신호를 다시 보낸다.
- 끝까지 닿지 않으면 지우지 않고 그대로 둔다(tick 결과의 idle_waiting에 수만 남음).
- 알림 글의 열쇠는 'invite:idle:…'이다. 지금 나가 있는 폰 앱은 본인 방의 소식 가운데 'invite:'로 시작하는 것만
  폰 알림으로 띄운다(NewsNotifier) — 새 APK 없이 본인 폰에도 뜨게 하려고 이 머리말을 쓴다.
"""

from dataclasses import dataclass, field
from datetime import datetime, timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import alerts, erase, knobs, rows
from .models import Device, PersonIdle
from .schema import TABLES

SECOND_DAYS = 7  # 두 번째 알림(설계 안 v4.2가 설정값으로 두지 않은 고정값)
PING_EVERY = timedelta(hours=23)  # 닿을 때까지 하루 한 번
OPEN_EVERY = timedelta(hours=1)  # 연 때는 이보다 자주 고치지 않는다(쓰기 줄이기)
KEY = "invite:idle:"

FIRST = "오랫동안 다나를 쓰지 않으셨어요\n{idle_notice}일 뒤 기록이 지워져요. 계속 쓰려면 다나를 한 번 열어 주세요."
SECOND = f"{SECOND_DAYS}일 뒤 기록이 지워져요\n계속 쓰려면 다나를 한 번 열어 주세요."


def opened(db: Session, device: Device) -> None:
    """사람이 이 폰에서 다나를 열었다(또는 알림에서 답했다)"""
    now = rows.now()
    last = device.last_open_at
    if last is None or now - rows._aware(last) > OPEN_EVERY:
        device.last_open_at = now


@dataclass
class Family:
    """함께 세는 사람들: 환자 한 명과 그 보호자들(보호자만 남았으면 그 보호자)"""

    root: str
    people: list[str] = field(default_factory=list)
    phones: list[Device] = field(default_factory=list)

    def last_open(self) -> datetime | None:
        """이 가족이 마지막으로 다나를 연 때. last_open_at이 없는 폰(옛 화면)은 마지막 접속 때로 본다 —
        저절로 깨어난 때까지 쳐서 실제보다 늦게 잡히므로 일찍 지우는 일은 없다"""
        times = [t for d in self.phones for t in (d.last_open_at or d.last_seen_at, d.created_at) if t is not None]
        return max((rows._aware(t) for t in times), default=None)

    def reached(self, seq: int) -> bool:
        """지금 쓰는 폰 가운데 하나라도 그 순번까지 받아 갔나"""
        return any(d.revoked_at is None and int(d.last_pull_seq or 0) >= seq for d in self.phones)


def _families(db: Session) -> list[Family]:
    """살아 있는 사람을 챙김 관계로 묶는다. 옛 가구(보호자 한 명이 여러 명)도 한 묶음이다"""
    p, cl = TABLES["person"], TABLES["care_link"]
    alive = [str(x) for x in db.scalars(sa.select(p.c.id).where(p.c.deleted_at.is_(None)).order_by(p.c.created_at))]
    root = {pid: pid for pid in alive}

    def find(x: str) -> str:
        while root[x] != x:
            x = root[x]
        return x

    carers = set()
    for person_id, guardian_id in db.execute(
        sa.select(cl.c.person_id, cl.c.guardian_id).where(cl.c.deleted_at.is_(None))
    ):
        a, b = str(person_id), str(guardian_id)
        if a != b and a in root and b in root:
            carers.add(b)
            root[find(b)] = find(a)
    groups: dict[str, list[str]] = {}
    for pid in alive:
        groups.setdefault(find(pid), []).append(pid)
    phones: dict[str, list[Device]] = {}
    for d in db.scalars(sa.select(Device).where(Device.person_id.is_not(None))):
        phones.setdefault(str(d.person_id), []).append(d)
    out = []
    for people in groups.values():
        # 알림 글을 남길 방: 환자 방(가족 폰도 함께 받는다). 보호자만 남았으면 그 보호자 방
        anchor = next((x for x in people if x not in carers), people[0])
        out.append(Family(anchor, people, [d for x in people for d in phones.get(x, [])]))
    return out


def _say(db: Session, fam: Family, stage: int, now: datetime, system_device: str) -> int | None:
    """알림 글 한 줄을 방에 남기고 그 순번을 돌려준다(방이 없으면 None)"""
    # 한 번만 남기는지는 열쇠로 모든 방에서 찾는다(alerts._already) — 사람 id를 꼭 넣는다
    key = f"{KEY}{stage}:{now:%Y%m%d}:{fam.root}"
    body = knobs.fill(db, FIRST if stage == 1 else SECOND)
    alerts._post(db, fam.root, key, body, system_device)
    cm = TABLES["chat_message"]
    seq = db.scalar(sa.select(cm.c.seq).where(cm.c.person_id == fam.root, cm.c.subject_key == key))
    return None if seq is None else int(seq)


def _forget(db: Session, state: PersonIdle, system_device: str) -> None:
    """누가 다나를 열었다: 남긴 알림 글을 거두고 처음부터 다시 센다"""
    cm = TABLES["chat_message"]
    pid = str(state.person_id)
    for m in db.execute(
        sa.select(cm).where(cm.c.person_id == pid, cm.c.subject_key.like(f"{KEY}%"), cm.c.deleted_at.is_(None))
    ).all():
        rows.update(
            db,
            "chat_message",
            str(m.id),
            {"deleted_at": rows.now()},
            version=m.version,
            actor_person=pid,
            actor_device=system_device,
            person_id=pid,
        )
    db.delete(state)


def tick(db: Session, now: datetime | None = None) -> tuple[dict, list[tuple[str, str]]]:
    """주기 작업(bypass 안에서). (결과 수, 커밋 뒤 신호 보낼 폰들)을 돌려준다"""
    now = now or rows.now()
    notice = timedelta(days=knobs.value(db, "idle_notice_days"))
    quiet = timedelta(days=knobs.value(db, "idle_days")) - notice  # 이만큼 안 열면 첫 알림
    states = {str(s.person_id): s for s in db.scalars(sa.select(PersonIdle))}
    ping: set[str] = set()
    out = {"idle_noticed": 0, "idle_waiting": 0, "idle_erased": 0}
    phones: list[tuple[str, str]] = []
    dev = alerts.system_device(db) if states else None
    for fam in _families(db):
        state = next((states[x] for x in fam.people if x in states), None)
        last = fam.last_open()
        if last is None:  # 폰이 하나도 없던 사람: 알릴 길이 없으니 지우지 않는다
            continue
        if now - last < quiet or (state is not None and last > rows._aware(state.first_at)):
            if state is not None:
                _forget(db, state, dev or alerts.system_device(db))
            continue
        dev = dev or alerts.system_device(db)
        if state is None:
            seq = _say(db, fam, 1, now, dev)
            if seq is None:
                continue
            state = PersonIdle(person_id=fam.root, first_at=now, first_seq=seq, last_ping_at=now)
            db.add(state)
            ping |= set(fam.people)
            out["idle_noticed"] += 1
            continue
        if state.first_reached_at is None and fam.reached(state.first_seq):
            state.first_reached_at = now
        due = None if state.first_reached_at is None else rows._aware(state.first_reached_at) + notice
        if due is not None and state.second_at is None and now >= due - timedelta(days=SECOND_DAYS):
            state.second_seq = _say(db, fam, 2, now, dev)
            state.second_at = now
            state.last_ping_at = now
            ping |= set(fam.people)
            out["idle_noticed"] += 1
            continue
        if state.second_seq is not None and state.second_reached_at is None and fam.reached(state.second_seq):
            state.second_reached_at = now
        # 두 알림이 모두 닿았고, 알린 날수가 모두 지났을 때만 지운다
        if (
            due is not None
            and state.second_reached_at is not None
            and now >= max(due, rows._aware(state.second_reached_at) + timedelta(days=SECOND_DAYS))
        ):
            phones += erase.erase_idle(db, fam.people, dev)
            db.delete(state)
            out["idle_erased"] += len(fam.people)
            continue
        waiting = state.first_reached_at is None or (state.second_at is not None and state.second_reached_at is None)
        if waiting:
            out["idle_waiting"] += 1
            if state.last_ping_at is None or now - rows._aware(state.last_ping_at) >= PING_EVERY:
                state.last_ping_at = now
                ping |= set(fam.people)
    if ping:
        phones += alerts.phones_of(db, ping)
    return out, phones

"""주기 작업 진입점(Azure Container Apps Job, 서버 이미지 그대로): python -m dana.jobs tick|drugs

- 서버 앱(dana)을 깨우지 않고 같은 이미지·같은 관리 ID로 DB에 바로 붙어, 내부 주소(/internal/jobs/*)와
  같은 함수를 부른다(routers/jobs.py). 그래서 HTTP로 부를 때와 하는 일이 늘 같다.
- tick: 보호자 알림·30일 파기(라우터에 있는 만큼). 한 번 부르고 끝.
- drugs: 약 목록 이어 받기를 끝날 때까지(할 일이 없거나, 원천 오류이거나, 시간 한도) 되풀이.
  연결 끊김(step 값이 'retry: …')은 조금 쉬고 다시 — 한 실행에 30번까지(표본 2차: 731쪽에 21번).
- 출력은 라우터 응답과 같은 요약(JSON 한 줄)뿐. 키·주소·약 이름·개인 정보는 찍지 않는다.
- 종료 코드: 0 정상(건너뜀 포함), 1 실패(drugs의 뜻밖 오류 포함) → Container Apps가 실행 실패로 기록.
"""

import json
import os
import sys
import time
from collections.abc import Callable

from .db import session_factory

# drugs 한 실행에서 되풀이할 최대 시간(초). 작업의 replicaTimeout보다 짧게(Bicep이 넣는다)
DRUGS_LIMIT_S = float(os.environ.get("DANA_JOB_DRUGS_LIMIT_S", "3000"))
# 연결 끊김으로 다시 도는 횟수 한도와 쉬는 시간(초, 횟수만큼 늘고 30초까지)
DRUGS_MAX_RETRY = 30
DRUGS_RETRY_WAIT_S = 5.0


def _call(fn: Callable) -> dict:
    db = session_factory()()
    try:
        return fn(db)
    finally:
        db.close()


def run_tick() -> dict:
    from .routers import jobs as r

    return _call(r.tick)


def _drugs_done(step: object) -> bool:
    """한 번 더 돌 필요가 없으면 True: 할 일 없음({}), 키 없음, 원천 오류"""
    if not isinstance(step, dict) or not step:
        return True
    if "skipped" in step or "error" in step:
        return True
    return any(isinstance(v, str) and v.startswith("error") for v in step.values())


def _drugs_retry(step: object) -> bool:
    """연결 끊김으로 쉰 원천이 있으면 True"""
    return isinstance(step, dict) and any(isinstance(v, str) and v.startswith("retry") for v in step.values())


def run_drugs(limit_s: float = DRUGS_LIMIT_S, wait_s: float = DRUGS_RETRY_WAIT_S) -> dict:
    from .routers import jobs as r

    batch = getattr(r, "drug_batch", None)
    if batch is None:  # 약 목록 기능이 아직 없는 이미지
        return {"skipped": "no_drugs"}
    from . import history

    t0 = time.monotonic()
    started = history.now()
    token = history.DRUG_SPANS.set({})  # 한 실행 동안 원천별 쪽 범위를 모아 끝에 job_run 한 줄씩(A1)
    rounds, retries, out = 0, 0, {}
    try:
        while True:
            out = _call(batch)
            rounds += 1
            step = out.get("step")
            if _drugs_done(step) or time.monotonic() - t0 >= limit_s:
                break
            if _drugs_retry(step):
                retries += 1
                if retries >= DRUGS_MAX_RETRY:
                    break
                time.sleep(min(30.0, wait_s * retries))
        spans = history.DRUG_SPANS.get() or {}
        if spans:
            _call(lambda db: (history.record_drugs(db, spans, started), db.commit()))
    finally:
        history.DRUG_SPANS.reset(token)
    return {"rounds": rounds, "retries": retries, **out}


JOBS: dict[str, Callable[[], dict]] = {"tick": run_tick, "drugs": run_drugs}


def main(argv: list[str]) -> int:
    if len(argv) != 1 or argv[0] not in JOBS:
        print(f"사용법: python -m dana.jobs {'|'.join(JOBS)}", file=sys.stderr)
        return 2
    try:
        out = JOBS[argv[0]]()
    except Exception as e:  # noqa: BLE001 — 오류 종류만(메시지에 주소가 섞일 수 있음)
        print(json.dumps({"job": argv[0], "error": type(e).__name__}), flush=True)
        return 1
    print(json.dumps({"job": argv[0], **out}, ensure_ascii=False, default=str), flush=True)
    step = out.get("step")
    # 라우터는 배치 오류를 답에 담아 돌려준다 → 여기서 실패로 끝내야 실행 기록이 '성공'으로 남지 않는다
    return 1 if isinstance(step, dict) and "error" in step else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

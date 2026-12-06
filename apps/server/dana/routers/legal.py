"""처리방침 · 약관 문서(FR-PLT-006). 로그인 없이 읽는다(앱 판이 낮아도 — 업데이트 안내 중에도 볼 수 있게)."""

from fastapi import APIRouter

from .. import errors, legal

router = APIRouter(tags=["legal"])


@router.get("/v1/docs/{kind}")
def read_doc(kind: str) -> dict:
    if kind not in legal.KINDS:
        raise errors.fail(errors.NOT_FOUND)
    return legal.load(kind)

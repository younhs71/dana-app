#!/bin/sh
# 컨테이너 시작: 스키마를 최신으로 올린 뒤 API를 띄운다(복제본은 0~1개)
set -e
alembic upgrade head
export DANA_WATCH=1 # 멈춤 · DB 끊김 기록(dana/watch.py)
exec uvicorn dana.main:app --host 0.0.0.0 --port 8000 --proxy-headers --no-access-log

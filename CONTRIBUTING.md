# 다나에 기여하기

1. 규칙은 [개발표준정의서](docs/다나_개발표준정의서_v0.5.md)에 있다. 형식은 도구가 정하므로 손으로 맞추지 않는다.
2. 고치기 전에 아래로 한 번에 검사한다.

```
# 서버
cd apps/server && pip install -r requirements-dev.txt
ruff check . && ruff format --check . && mypy && python -m pytest -q

# 화면
cd apps/mobile/web && npm ci && npm run lint && npx vitest run && npx tsc -b

# 안드로이드 (Android SDK 필요)
cd apps/mobile/android && ./gradlew ktlintCheck testDebugUnitTest
```

3. 자동 정리: `ruff format .` · `npm run format` · `./gradlew ktlintFormat`
4. 브랜치에서 작업하고 PR로 올린다. main에 바로 올리지 않는다. 커밋 메시지는 `종류: 요약` (feat · fix · docs · refactor · test · chore · ci).

package com.yoonmaru.dana.sync

/**
 * 토큰 분실 규칙(IDN-2 · 원인표 C1 · C6, 설계 v4.1 6.5). 순수 함수라 JVM 단위 시험으로 확인한다.
 *
 * '나'는 폰의 기기 토큰(device.person_id)뿐이라, 토큰을 잃으면(401 DEV0002 · 토큰 칸이 비거나 못 읽음) 네이티브가
 * 새 기기를 받는다. 예전에는 그 뒤 받기에서 /v1/me에 사람이 없으니 사본과 안 보낸 기록(outbox)까지 지웠다(C6),
 * 화면은 첫 화면(O00)으로 갔다(C1). 이제는
 *  - 새 기기 토큰은 받되(쓰던 기록 불러오기 /v1/identity/restore가 기기 토큰을 요구) 그 폰을 '새 사람'으로 다루지 않는다:
 *    '분실' 표시(잃은 사람 id)를 남기고 받기 · 보내기를 멈춘다. 사본 · 안 보낸 기록은 그대로, 알람도 그대로.
 *  - 같은 사람으로 돌아오면(Google로 불러오기 · 옮기기) 표시를 지우고 안 보낸 기록을 올린다.
 *  - 다른 사람이 되면 사본은 비우되 예전 사람의 안 보낸 기록은 지우지 않고 '보관'한다(보내지 않음).
 *  - 서버가 풀었다고 말한 폰(DEV0003: 새 폰으로 옮김 · 운영자 해제 · 모두 지우기)은 까닭을 적고 비운다(PhoneWipe) → O00r.
 */
object TokenLoss {
    /** 새 기기를 받기 직전: 이 폰에 사람이 있었고, 서버가 푼 폰이 아니면 '분실'로 적는다 */
    fun markLost(localMe: String?, revoked: Boolean, alreadyLost: String?): String? = when {
        alreadyLost != null -> alreadyLost // 분실 중에 또 잃어도 처음 잃은 사람을 지킨다
        revoked -> null
        else -> localMe
    }

    enum class Action {
        /** 평소대로 보내기 · 받기 */
        RUN,

        /** 사람이 없는 새 폰(처음 설치 · 아직 OGN 전): 할 일 없음 */
        IDLE,

        /** 분실 중: 아무것도 지우지 않고 보내기 · 받기를 멈춘다(화면이 불러오기를 띄울 때까지) */
        HOLD,

        /** 같은 사람으로 돌아옴: 분실 표시를 지우고 평소대로(안 보낸 기록을 올림) */
        RESUME,

        /** 다른 사람이 됨: 사본을 비우되 예전 사람의 안 보낸 기록은 보관 */
        SWITCH,

        /** 서버가 이 폰의 사람을 거둠(해제 · 모두 지우기): 모두 비움 → O00r */
        WIPE
    }

    /**
     * /v1/me 뒤 할 일.
     * @param serverMe 서버가 아는 이 기기의 사람(없으면 null)
     * @param localMe 폰 DB가 기억하는 이 폰의 사람
     * @param lostMe 분실 표시(잃은 사람 id)
     */
    fun afterMe(serverMe: String?, localMe: String?, lostMe: String?): Action = when {
        serverMe == null && lostMe != null -> Action.HOLD
        serverMe == null && localMe != null -> Action.WIPE
        serverMe == null -> Action.IDLE
        lostMe == null && (localMe == null || localMe == serverMe) -> Action.RUN
        lostMe == serverMe -> Action.RESUME
        else -> Action.SWITCH
    }
}

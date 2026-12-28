package com.yoonmaru.dana.sync

import com.yoonmaru.dana.db.DanaDb

/**
 * 새 폰으로 옮기는 중(WDR-2, 명세 v4.106 '옮기기의 순서'). 서버(/v1/me의 moving)가 정하고 폰 DB에 적어 둔다.
 * - 옮기는 중인 새 폰은 받기만 한다: 보내기 · 약 알람 · 곁 알림 없음(약 알람은 이전 폰에서만 울린다).
 * - [옮기기 마치기]를 누르면 먼저 알람을 걸고(arm) 확인한 다음 서버에 알린다. 서버가 마쳤다고 하면 이 표시가 없어진다.
 *   답이 끊겨 마쳤는지 모르는 동안에는 걸어 둔 채로 둔다 — 두 폰이 함께 울리는 편이 아무 폰도 안 울리는 것보다 낫다.
 */
object MoveState {
    private const val META = "moving"
    private const val META_ARMED = "moving_armed"
    private const val META_ASK = "move_ask"

    fun moving(d: DanaDb): Boolean = d.metaGet(META) != null

    /** 서버의 답을 적는다. 사람을 적기 전에 불러야 그 사이 알람이 걸리지 않는다 */
    fun note(d: DanaDb, moving: Boolean, now: Long = System.currentTimeMillis()) {
        val armedAt = d.metaGet(META_ARMED)?.toLongOrNull()
        if (!moving || MoveRules.armedOver(armedAt, now)) d.metaDelete(META_ARMED)
        if (moving == moving(d)) return
        if (moving) d.metaPut(META, "1") else d.metaDelete(META)
    }

    fun arm(d: DanaDb, on: Boolean) {
        if (on) d.metaPut(META_ARMED, System.currentTimeMillis().toString()) else d.metaDelete(META_ARMED)
    }

    /** 이 폰에서 알람을 걸지 않는 때 */
    fun quiet(d: DanaDb): Boolean = moving(d) && d.metaGet(META_ARMED) == null

    /** 이 이전 폰이 답할 물음(없으면 null). 화면이 O00q를 띄운다 */
    fun ask(d: DanaDb): String? = d.metaGet(META_ASK)

    fun noteAsk(d: DanaDb, id: String?) {
        if (id != null) d.metaPut(META_ASK, id) else d.metaDelete(META_ASK)
    }
}

/** 순수 규칙(JVM 시험 대상) */
object MoveRules {
    /** 마치기를 누르고 이만큼 지났는데도 서버가 '아직 옮기는 중'이라고 하면 마치지 못한 것이다 */
    private const val ARMED_MS = 10 * 60_000L

    /** 걸어 둔 알람을 거둘 때인가. 서버의 답을 받았을 때만 묻는다 — 답을 모르면 걸어 둔 채로 둔다 */
    fun armedOver(armedAt: Long?, now: Long): Boolean = armedAt != null && now - armedAt !in 0 until ARMED_MS

    /** 새로 물어 온 허락이면 알린다(N5j). 같은 물음은 한 번만 */
    fun askNew(ask: String?, told: String?, front: Boolean): Boolean = ask != null && ask != told && !front

    /** 폰의 알람 상태를 서버에 다시 알릴 때인가: 바뀌었거나 하루가 지남 */
    fun reportDue(now: String, sent: String?, sentAt: Long?, at: Long): Boolean =
        now != sent || sentAt == null || at - sentAt !in 0 until 86_400_000L
}

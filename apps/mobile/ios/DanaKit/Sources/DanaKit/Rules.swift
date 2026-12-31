import Foundation

/// 순수 규칙. 안드로이드의 같은 이름 파일과 한 벌이고, 시험 표도 같다.

/// 보내기 판단(sync/SendRules.kt)
public enum SendRules {
    /// 서버로 보내는 동안 폰에서 같은 줄을 또 고쳤으면 그새 바뀐 칸만. 보낸 그대로면 nil(보낼 줄을 지운다).
    /// 보낸 뒤에 합쳐진 줄을 그냥 지우면 사람이 마지막에 누른 답이 서버에 안 간다
    public static func later(sentOp: String, sent: String, nowOp: String, now: String) throws -> JSON? {
        if sentOp == nowOp && sent == now { return nil }
        let before = try JSON.parse(sent)
        let after = try JSON.parse(now).object ?? [:]
        let more = after.filter { key, value in before[key] != value || key == "id" || key == "person_id" }
        let changed = more.keys.contains { $0 != "id" && $0 != "person_id" }
        return changed || sentOp != nowOp ? .object(more) : nil
    }
}

/// 토큰 분실(sync/TokenLoss.kt): 토큰을 잃어 새 기기가 된 폰을 '새 사람'으로 다루지 않는다
public enum TokenLoss {
    /// 새 기기를 받기 직전: 이 폰에 사람이 있었고, 서버가 푼 폰이 아니면 '분실'로 적는다
    public static func markLost(localMe: String?, revoked: Bool, alreadyLost: String?) -> String? {
        alreadyLost ?? (revoked ? nil : localMe)
    }

    public enum Action {
        /// 평소대로 보내기 · 받기
        case run
        /// 사람이 없는 새 폰: 할 일 없음
        case idle
        /// 분실 중: 아무것도 지우지 않고 보내기 · 받기를 멈춘다
        case hold
        /// 같은 사람으로 돌아옴: 분실 표시를 지우고 안 보낸 기록을 올림
        case resume
        /// 다른 사람이 됨: 사본을 비우되 예전 사람의 안 보낸 기록은 보관
        case change
        /// 서버가 이 폰의 사람을 거둠: 모두 비움
        case wipe
    }

    public static func afterMe(serverMe: String?, localMe: String?, lostMe: String?) -> Action {
        guard let serverMe else {
            if lostMe != nil { return .hold }
            return localMe != nil ? .wipe : .idle
        }
        if lostMe == nil && (localMe == nil || localMe == serverMe) { return .run }
        return lostMe == serverMe ? .resume : .change
    }
}

/// 풀린 폰(sync/ReleaseRules.kt). 서버의 DEV0003 답: reason · revoked_at · new_phone · upload
public enum ReleaseRules {
    public static func moved(_ reason: String?) -> Bool { reason == "transfer" || reason == "account" }

    /// 화면에 남은 옛 버튼을 이제야 눌렀나: 새 폰으로 옮겨 비웠고 아직 까닭 화면에서 [확인]을 누르지 않은 폰
    public static func tooLate(gone: Bool, reason: String?) -> Bool { gone && moved(reason) }

    public static func why(_ body: String) -> JSON {
        let o = JSON.lenient(body)
        var out: [String: JSON] = ["reason": .string(word(o, "reason") ?? "unknown")]
        for key in ["revoked_at", "new_phone"] {
            if let v = word(o, key) { out[key] = .string(v) }
        }
        return .object(out)
    }

    /// 안 보낸 기록을 올려도 되는가: 서버가 된다고 했고 까닭이 '옮김'일 때만
    public static func mayUpload(_ body: String) -> Bool {
        let o = JSON.lenient(body)
        return o["upload"]?.bool == true && moved(word(o, "reason"))
    }

    public enum Sent { case more, done, retry, refused }

    /// 마지막 올리기의 답. 답이 없으면 status = nil
    public static func afterSend(status: Int?, last: Bool) -> Sent {
        switch status {
        case 200: last ? .done : .more
        case 401: .refused
        default: .retry
        }
    }

    private static func word(_ o: JSON, _ key: String) -> String? {
        guard let v = o[key]?.string, !v.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
        return v
    }
}

/// 옮기는 중인 새 폰(sync/MoveState.kt)
public enum MoveRules {
    /// 마치기를 누르고 이만큼 지났는데도 서버가 '아직 옮기는 중'이라고 하면 마치지 못한 것이다
    private static let armedMs: Int64 = 10 * 60_000

    public static func armedOver(armedAt: Int64?, now: Int64) -> Bool {
        guard let armedAt else { return false }
        return !(0..<armedMs).contains(now - armedAt)
    }
}

/// 네이티브가 부를 수 있는 경로: /v1/ 아래 상대 경로만(net/PathGuard.kt)
public enum PathGuard {
    private static let safe = #"^/v1/[A-Za-z0-9\-._~/%]*(\?[A-Za-z0-9\-._~=&%+,]*)?$"#

    public static func allowed(_ path: String) -> Bool {
        guard !path.contains("\n"), path.range(of: safe, options: .regularExpression) != nil else { return false }
        let p = path.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)[0]
        if p.contains("//") { return false }
        return p.split(separator: "/").allSatisfy { $0 != ".." && $0 != "." && !$0.lowercased().hasPrefix("%2e") }
    }
}

/// 브리지 판(bridge/Bridge.kt · 화면 bridge/level.ts와 같은 수. scripts/check_bridge_level.py가 견준다)
public enum Bridge {
    public static let LEVEL = 5

    /// X-Dana-App: n<앱 판>.w<화면 판>.b<브리지 판>.ios — 앱 판 번호는 안드로이드와 따로 세므로 '.ios'를 붙인다
    public static func header(native: Int, web: Int) -> String { "n\(native).w\(web).b\(LEVEL).ios" }
}

/// 운영자가 바꾸는 설정값 가운데 아이폰이 쓰는 것(Knobs.kt와 같은 열쇠 · 기본값 · 범위)
public struct Knobs: Equatable, Sendable {
    public var laterMinutes = 10
    public var preMins = [5, 10, 15, 30]
    public var againMins = [15, 30, 60]
    public var eveningHour = 20
    public var careHorizonDays = 8
    public var medEndDaysBefore = 3
    public var phoneKeepDays = 90
    public var handoverRetryDays = 7

    static let meta = "knobs"

    public init() {}

    public static func parse(_ settings: String?) -> Knobs {
        let o = JSON.lenient(settings)
        func num(_ key: String, _ range: ClosedRange<Int>, _ fallback: Int) -> Int {
            guard case .int(let v)? = o[key], range.contains(Int(v)) else { return fallback }
            return Int(v)
        }
        func choice(_ key: String, _ range: ClosedRange<Int>, _ count: ClosedRange<Int>, _ fallback: [Int]) -> [Int] {
            guard let raw = o[key]?.array else { return fallback }
            let got = raw.compactMap { v -> Int? in if case .int(let n) = v { Int(n) } else { nil } }
            let ok = got.count == raw.count && count.contains(got.count) && got.allSatisfy(range.contains)
            return ok && Set(got).count == got.count ? got.sorted() : fallback
        }
        var k = Knobs()
        k.preMins = choice("pre_mins_choices", 5...60, 2...6, k.preMins)
        k.againMins = choice("again_mins_choices", 10...120, 2...4, k.againMins)
        k.eveningHour = num("evening_hour", 18...21, k.eveningHour)
        k.careHorizonDays = num("care_horizon_days", 8...14, k.careHorizonDays)
        k.medEndDaysBefore = num("med_end_days_before", 2...7, k.medEndDaysBefore)
        k.laterMinutes = num("later_minutes", 5...30, k.laterMinutes)
        k.phoneKeepDays = num("phone_keep_days", 90...365, k.phoneKeepDays)
        k.handoverRetryDays = num("handover_retry_days", 1...30, k.handoverRetryDays)
        return k
    }

    /// 고른 분이 선택지에서 빠졌으면 가장 가까운 것(같으면 작은 것). 고른 적이 없으면 기본값에서 가장 가까운 것
    static func pick(_ saved: Int?, _ choices: [Int], _ fallback: Int) -> Int {
        let want = saved.flatMap { $0 > 0 ? $0 : nil } ?? fallback
        return choices.min { (abs($0 - want), $0) < (abs($1 - want), $1) } ?? fallback
    }
}

/// 이 폰에만 두는 설정(LocalPrefs.kt). 폰 DB local_meta에 'local.' 열쇠로
public enum LocalPrefs {
    public static let keys: Set<String> = [
        "capture_block", "ring", "pre_min", "again_min", "family_phones", "seen_news", "seen_help", "seen_club", "elder",
        // 아이폰만: ring에 'n'(보통 알림으로), ring_sound에 RingSound 이름
        "ring_sound"
    ]
    public static let maxLength = 4_000
}

/// 초대 링크 https://dana.yoonmaru.com/i/{토큰}으로 열렸을 때의 토큰(DeepLink.kt)
public enum DeepLink {
    public static func token(_ url: URL) -> String? {
        // dana://i/<토큰>: 초대 쪽의 [다나 앱에서 초대 열기](카카오톡 · 사파리 안에서는 https 링크가 앱을 바로 열지 않는다)
        let ours = url.scheme == "dana"
        guard ours || (url.scheme == "https" && url.host == "dana.yoonmaru.com") else { return nil }
        let seg = ((ours ? [url.host ?? ""] : []) + url.path.split(separator: "/").map(String.init))
        guard seg.count == 2, seg[0] == "i",
              seg[1].range(of: "^[A-Za-z0-9_-]{16,128}$", options: .regularExpression) != nil else { return nil }
        return seg[1]
    }
}

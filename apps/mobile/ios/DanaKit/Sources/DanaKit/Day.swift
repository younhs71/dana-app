import Foundation

/// 날짜 · 시각 계산. 폰의 달력 설정(불기 · 이슬람력 등)과 12시간제에 흔들리지 않게 숫자로만 셈한다.
public struct LocalDate: Equatable, Hashable, Comparable, CustomStringConvertible, Sendable {
    /// 1970-01-01부터 센 날
    public let epochDay: Int

    public init(epochDay: Int) { self.epochDay = epochDay }

    public init(_ year: Int, _ month: Int, _ day: Int) {
        // days_from_civil(그레고리력)
        let y = month <= 2 ? year - 1 : year
        let era = (y >= 0 ? y : y - 399) / 400
        let yoe = y - era * 400
        let doy = (153 * (month + (month > 2 ? -3 : 9)) + 2) / 5 + day - 1
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        epochDay = era * 146_097 + doe - 719_468
    }

    /// 'YYYY-MM-DD'. 없는 날(02-30)은 nil
    public init?(_ text: String) {
        let p = text.split(separator: "-", omittingEmptySubsequences: false)
        guard p.count == 3, p[0].count == 4, p[1].count == 2, p[2].count == 2,
              let y = Int(p[0]), let m = Int(p[1]), let d = Int(p[2]) else { return nil }
        self.init(y, m, d)
        guard description == text else { return nil }
    }

    /// 그 시간대에서 [millis]가 든 날
    public init(millis: Int64, zone: TimeZone) {
        let offset = Int64(zone.secondsFromGMT(for: Date(timeIntervalSince1970: Double(millis) / 1000))) * 1000
        epochDay = Int((millis + offset).floorDiv(Clock.dayMs))
    }

    public var civil: (year: Int, month: Int, day: Int) {
        let z = epochDay + 719_468
        let era = (z >= 0 ? z : z - 146_096) / 146_097
        let doe = z - era * 146_097
        let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
        let mp = (5 * doy + 2) / 153
        let month = mp + (mp < 10 ? 3 : -9)
        return (yoe + era * 400 + (month <= 2 ? 1 : 0), month, doy - (153 * mp + 2) / 5 + 1)
    }

    /// 월 = 1 … 일 = 7
    public var weekday: Int { (epochDay + 3).floorMod(7) + 1 }

    public func plus(_ days: Int) -> LocalDate { LocalDate(epochDay: epochDay + days) }

    public static func < (a: LocalDate, b: LocalDate) -> Bool { a.epochDay < b.epochDay }

    public var description: String {
        let c = civil
        return "\(pad(c.year, 4))-\(pad(c.month, 2))-\(pad(c.day, 2))"
    }

    /// 그날 [at]시의 때. 서머타임으로 없는 시각이면 바뀐 만큼 뒤로(안드로이드 java.time과 같다)
    public func millis(at time: LocalTime, zone: TimeZone) -> Int64 {
        let local = Int64(epochDay) * Clock.dayMs + Int64(time.seconds) * 1000
        func offset(_ ms: Int64) -> Int64 {
            Int64(zone.secondsFromGMT(for: Date(timeIntervalSince1970: Double(ms) / 1000))) * 1000
        }
        let before = offset(local - Clock.dayMs)
        let first = local - before
        if offset(first) == before { return first }
        let second = local - offset(first)
        return offset(second) == offset(first) ? second : first
    }
}

public struct LocalTime: Equatable, Hashable, Comparable, Sendable {
    public let seconds: Int

    public init(_ hour: Int, _ minute: Int, _ second: Int = 0) { seconds = hour * 3600 + minute * 60 + second }

    /// 'HH:MM' · 'HH:MM:SS'
    public init?(_ text: String) {
        let p = text.split(separator: ":", omittingEmptySubsequences: false).map { Int($0.prefix(2)) }
        guard p.count == 2 || p.count == 3, let h = p[0], let m = p[1], let s = p.count == 3 ? p[2] : 0,
              0..<24 ~= h, 0..<60 ~= m, 0..<60 ~= s else { return nil }
        self.init(h, m, s)
    }

    public static func < (a: LocalTime, b: LocalTime) -> Bool { a.seconds < b.seconds }
}

public enum Clock {
    public static let dayMs: Int64 = 86_400_000
    public static let seoul = TimeZone(identifier: "Asia/Seoul") ?? TimeZone(secondsFromGMT: 9 * 3600)!

    public static func now() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }

    /// 서버 시각 글 → epoch ms. 밀리초보다 잔 것은 버린다
    public static func millis(_ iso: String) throws -> Int64 {
        let bad = DanaError("시각을 읽을 수 없어요")
        let halves = iso.split(separator: "T", maxSplits: 1)
        guard halves.count == 2, let day = LocalDate(String(halves[0])) else { throw bad }
        var rest = halves[1]
        var offset: Int64 = 0
        if rest.hasSuffix("Z") {
            rest = rest.dropLast()
        } else if let i = rest.lastIndex(where: { $0 == "+" || $0 == "-" }) {
            guard let zone = LocalTime(String(rest[rest.index(after: i)...])) else { throw bad }
            offset = Int64(zone.seconds) * (rest[i] == "-" ? -1000 : 1000)
            rest = rest[..<i]
        } else {
            throw bad
        }
        let parts = rest.split(separator: ".", maxSplits: 1)
        guard let head = parts.first, let time = LocalTime(String(head)) else { throw bad }
        var ms: Int64 = 0
        if parts.count == 2 {
            let digits = parts[1].prefix(3)
            guard parts[1].allSatisfy(\.isNumber), let v = Int64(digits) else { throw bad }
            ms = v * [100, 10, 1][digits.count - 1]
        }
        return Int64(day.epochDay) * dayMs + Int64(time.seconds) * 1000 + ms - offset
    }

    /// epoch ms → '2026-12-05T03:30:00Z'(밀리초가 있으면 '.123Z'). 안드로이드 Instant.toString과 같은 글
    public static func iso(_ ms: Int64) -> String {
        let day = LocalDate(epochDay: Int(ms.floorDiv(dayMs)))
        let left = Int(ms.floorMod(dayMs))
        let s = left / 1000
        let frac = left % 1000 == 0 ? "" : ".\(pad(left % 1000, 3))"
        return "\(day)T\(pad(s / 3600, 2)):\(pad(s / 60 % 60, 2)):\(pad(s % 60, 2))\(frac)Z"
    }
}

func pad(_ n: Int, _ width: Int) -> String {
    let s = String(n)
    return String(repeating: "0", count: max(0, width - s.count)) + s
}

extension BinaryInteger {
    func floorDiv(_ n: Self) -> Self {
        let q = self / n
        return self % n < 0 ? q - 1 : q
    }

    func floorMod(_ n: Self) -> Self {
        let r = self % n
        return r < 0 ? r + n : r
    }
}

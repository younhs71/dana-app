import Foundation
#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif

/// 폰 DB에 넣고 꺼내는 값
public enum SQLValue: Equatable, Sendable {
    case null
    case int(Int64)
    case real(Double)
    case text(String)
}

/// 서버 JSON 값과 폰 SQLite 값 사이의 변환(데이터모델정의서 7.1). 안드로이드 sync/Convert.kt와 같은 규칙.
/// timestamptz ↔ epoch ms, boolean ↔ 0/1, 나머지는 글 그대로.
public enum Convert {
    /// 복용 회차 id = uuid5(네임스페이스, "일정id:YYYY-MM-DD"). 서버 dana/sync.py · 안드로이드와 같은 값(D2)
    private static let doseNamespace = UUID(uuidString: "6b1c1f4e-7a8d-5d0e-9c2b-2f3a4b5c6d7e")!

    public static func occurrenceId(_ scheduleId: String, _ localDate: String) -> String {
        uuid5(doseNamespace, "\(scheduleId):\(localDate)")
    }

    public static func uuid5(_ namespace: UUID, _ name: String) -> String {
        let ns = withUnsafeBytes(of: namespace.uuid) { Data($0) }
        var h = Array(Insecure.SHA1.hash(data: ns + Data(name.utf8)).prefix(16))
        h[6] = (h[6] & 0x0f) | 0x50
        h[8] = (h[8] & 0x3f) | 0x80
        let hex = h.map { hex2($0) }.joined()
        let cut = [0, 8, 12, 16, 20, 32].map { hex.index(hex.startIndex, offsetBy: $0) }
        return zip(cut, cut.dropFirst()).map { String(hex[$0..<$1]) }.joined(separator: "-")
    }

    /// 새 줄 id. 서버 · 안드로이드처럼 소문자
    public static func newId() -> String { UUID().uuidString.lowercased() }

    static func hex2(_ b: UInt8) -> String {
        let digits = Array("0123456789abcdef")
        return String([digits[Int(b >> 4)], digits[Int(b & 15)]])
    }

    private static func whole(_ pg: String) -> Bool { pg == "integer" || pg == "smallint" || pg == "bigint" }

    /// 서버 형식(pg)에 따라 JSON 값 → SQLite에 넣을 값
    public static func toLocal(_ pg: String, _ value: JSON) throws -> SQLValue {
        if value.isNull { return .null }
        if pg == "timestamptz" {
            guard let s = value.string else { throw DanaError("시각이 아닌 값") }
            return .int(try Clock.millis(s))
        }
        if pg == "boolean" { return .int(value == .bool(true) ? 1 : 0) }
        if whole(pg) {
            guard let n = value.int64 else { throw DanaError("숫자가 아닌 값") }
            return .int(n)
        }
        if pg.hasPrefix("numeric") {
            switch value {
            case .int(let n): return .real(Double(n))
            case .double(let n): return .real(n)
            default: throw DanaError("숫자가 아닌 값")
            }
        }
        return .text(value.string ?? value.text)
    }

    /// SQLite 값 → 서버로 보낼 JSON 값(jsonb는 글을 풀어서)
    public static func toServer(_ pg: String, _ value: SQLValue) throws -> JSON {
        let number: Double
        switch value {
        case .null: return .null
        case .int(let n): number = Double(n)
        case .real(let n): number = n
        case .text(let s):
            if pg == "jsonb" { return try JSON.parse(s) }
            if pg == "timestamptz" || pg == "boolean" || whole(pg) || pg.hasPrefix("numeric") {
                throw DanaError("숫자가 아닌 값")
            }
            return .string(s)
        }
        let n: Int64 = if case .int(let v) = value { v } else { Int64(number) }
        if pg == "timestamptz" { return .string(Clock.iso(n)) }
        if pg == "boolean" { return .bool(n != 0) }
        if whole(pg) { return .int(n) }
        if pg.hasPrefix("numeric") { return .double(number) }
        return .string(value == .int(n) ? String(n) : String(number))
    }

    /// 주석을 빼고 ;로 나눈다(schema.sql은 문자열 안에 ;가 없다)
    public static func statements(_ sql: String) -> [String] {
        sql.split(separator: "\n", omittingEmptySubsequences: false)
            .filter { !$0.trimmingCharacters(in: .whitespaces).hasPrefix("--") }
            .joined(separator: "\n")
            .split(separator: ";")
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
    }

    /// 만든 글을 견줄 수 있게: SQLite는 IF NOT EXISTS를 떼고 저장한다
    private static func plain(_ sql: String) -> String {
        sql.replacingOccurrences(of: "IF NOT EXISTS ", with: "")
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            .replacingOccurrences(of: #" ?([(),]) ?"#, with: "$1", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
    }

    /// 'CREATE TABLE 이름(칸, 칸)'의 칸들. 사본 표의 칸 글에는 쉼표 · 괄호가 없다(gen_phone_schema.py)
    private static func cols(_ table: String) -> [String] {
        guard let a = table.firstIndex(of: "("), let b = table.lastIndex(of: ")"), a < b else { return [] }
        return table[table.index(after: a)..<b].split(separator: ",", omittingEmptySubsequences: false).map(String.init)
    }

    /// 폰에 있는 사본 표(stored: 이름 → 만든 글)를 비우지 않고 새 schema.sql로 맞추는 글(ALTER TABLE).
    /// 차이가 '새 표' · '표 끝에 더해진, 비어도 되는 칸'뿐일 때만. 그 밖의 바뀜이나 처음이면 nil — 비우고 다시 받는다.
    public static func additions(
        stored: [String: String], statements: [String], copies: Set<String>
    ) -> [String]? {
        let had = copies.filter { stored[$0] != nil }
        if had.isEmpty { return nil }
        var out: [String] = []
        for s in statements.map(plain) {
            // CREATE [UNIQUE] TABLE 이름(… / INDEX 이름 ON 표(…
            let w = s.split(whereSeparator: { $0 == " " || $0 == "(" }).map(String.init).filter { $0 != "UNIQUE" }
            guard w.count >= 3, w[0] == "CREATE", w[1] == "TABLE" || w[1] == "INDEX" else { continue }
            let name = w[2]
            let table = w[1] == "INDEX" && w.count >= 5 ? w[4] : name
            if !had.contains(table) { continue }
            guard let old = stored[name].map(plain) else { return nil }
            if old == s { continue }
            let was = cols(old)
            let now = cols(s)
            let added = now.dropFirst(was.count)
            if w[1] != "TABLE" || Array(now.prefix(was.count)) != was || added.contains(where: { $0.contains("NOT NULL") }) {
                return nil
            }
            out += added.map { "ALTER TABLE \(name) ADD COLUMN \($0)" }
        }
        return out
    }

    /// schema.sql 첫 줄의 해시. 바뀌면 사본 표를 다시 받는다
    public static func schemaHash(_ sql: String) -> String {
        let first = sql.split(separator: "\n", maxSplits: 1).first.map(String.init) ?? ""
        return (first.components(separatedBy: "schema-hash:").last ?? "").trimmingCharacters(in: .whitespaces)
    }
}

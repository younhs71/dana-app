import Foundation

/// 서버 · 화면과 주고받는 JSON 값. 칸이 없는 것과 null을 구분한다(null = 비우기).
public enum JSON: Equatable, Sendable {
    case null
    case bool(Bool)
    case int(Int64)
    case double(Double)
    case string(String)
    case array([JSON])
    case object([String: JSON])

    public static func parse(_ text: String) throws -> JSON { try parse(Data(text.utf8)) }

    public static func parse(_ data: Data) throws -> JSON {
        try JSONDecoder().decode(JSON.self, from: data)
    }

    /// 읽지 못하면 빈 물건(옛 서버 · 깨진 답)
    public static func lenient(_ text: String?) -> JSON {
        guard let text, let got = try? parse(text), got.object != nil else { return .object([:]) }
        return got
    }

    public var text: String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        guard let data = try? encoder.encode(self) else { return "null" }
        return String(decoding: data, as: UTF8.self)
    }

    public var isNull: Bool { self == .null }
    public var object: [String: JSON]? { if case .object(let v) = self { v } else { nil } }
    public var array: [JSON]? { if case .array(let v) = self { v } else { nil } }
    public var string: String? { if case .string(let v) = self { v } else { nil } }
    public var bool: Bool? { if case .bool(let v) = self { v } else { nil } }
    public var int: Int? { int64.map(Int.init) }
    public var int64: Int64? {
        switch self {
        case .int(let v): v
        case .double(let v): Int64(exactly: v.rounded(.towardZero))
        default: nil
        }
    }

    /// 없으면 nil, null이면 .null. 고쳐 적으면 그 칸만 바뀐다
    public subscript(key: String) -> JSON? {
        get { object?[key] }
        set {
            var o = object ?? [:]
            o[key] = newValue
            self = .object(o)
        }
    }

    /// 없거나 null이면 참(org.json isNull과 같다)
    public func missing(_ key: String) -> Bool { self[key].map(\.isNull) ?? true }

    /// 화면(Capacitor)에 넘길 값
    public var plain: Any {
        switch self {
        case .null: NSNull()
        case .bool(let v): v
        case .int(let v): Int(v)
        case .double(let v): v
        case .string(let v): v
        case .array(let v): v.map(\.plain)
        case .object(let v): v.mapValues(\.plain)
        }
    }
}

extension JSON: Codable {
    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        // 글이 가장 많아 먼저 본다(500줄을 받을 때 헛짚는 횟수를 줄인다)
        if let v = try? c.decode(String.self) {
            self = .string(v)
        } else if c.decodeNil() {
            self = .null
        } else if let v = try? c.decode(Bool.self) {
            self = .bool(v)
        } else if let v = try? c.decode(Int64.self) {
            self = .int(v)
        } else if let v = try? c.decode(Double.self) {
            self = .double(v)
        } else if let v = try? c.decode([String: JSON].self) {
            self = .object(v)
        } else {
            self = .array(try c.decode([JSON].self))
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let v): try c.encode(v)
        case .int(let v): try c.encode(v)
        case .double(let v): try c.encode(v)
        case .string(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        }
    }
}

// nil 글자는 일부러 받지 않는다: 'JSON?'에 적은 nil이 '값 없음'이 아니라 null이 된다
extension JSON: ExpressibleByStringLiteral, ExpressibleByIntegerLiteral, ExpressibleByBooleanLiteral,
    ExpressibleByDictionaryLiteral, ExpressibleByArrayLiteral {
    public init(stringLiteral value: String) { self = .string(value) }
    public init(integerLiteral value: Int64) { self = .int(value) }
    public init(booleanLiteral value: Bool) { self = .bool(value) }
    public init(dictionaryLiteral elements: (String, JSON)...) { self = .object(Dictionary(uniqueKeysWithValues: elements)) }
    public init(arrayLiteral elements: JSON...) { self = .array(elements) }

    /// 값이 없으면 null
    public init(_ value: String?) { self = value.map(JSON.string) ?? .null }
}

public struct DanaError: Error, LocalizedError, Equatable {
    public let message: String
    public init(_ message: String) { self.message = message }
    public var errorDescription: String? { message }
}

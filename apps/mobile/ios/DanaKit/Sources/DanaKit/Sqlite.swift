import Foundation
#if canImport(SQLCipher)
import SQLCipher
#else
import CSQLCipher
#endif

/// 암호화한 SQLite 파일 하나와 연결 하나. 화면 읽기 · 동기화가 서로 다른 줄에서 불러도 잠금 하나로 차례를 지킨다.
public final class Sqlite: @unchecked Sendable {
    public typealias Row = [SQLValue]

    private let lock = NSRecursiveLock()
    private var handle: OpaquePointer?
    private var depth = 0
    private static let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

    /// [key] = 32바이트 열쇠 그대로(글에서 만들어 내지 않으므로 여는 데 시간이 걸리지 않는다)
    public init(path: String, key: Data) throws {
        precondition(key.count == 32)
        let flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX
        guard sqlite3_open_v2(path, &handle, flags, nil) == SQLITE_OK else {
            let e = failure()
            sqlite3_close_v2(handle)
            throw e
        }
        do {
            try run("PRAGMA key = \"x'\(key.map(Convert.hex2).joined())'\"")
            // 암호화가 빠진 SQLite로 묶였으면 기록을 맨글로 적기 전에 멈춘다
            guard let v = try query("PRAGMA cipher_version").first?.first?.text, !v.isEmpty else {
                throw DanaError("암호화를 쓸 수 없어요")
            }
            _ = try query("SELECT count(*) FROM sqlite_master") // 열쇠가 맞는지
            try run("PRAGMA journal_mode = WAL")
            sqlite3_busy_timeout(handle, 5_000)
        } catch {
            sqlite3_close_v2(handle)
            handle = nil
            throw error
        }
    }

    deinit { sqlite3_close_v2(handle) }

    public func query(_ sql: String, _ args: [SQLValue] = []) throws -> [Row] {
        try lock.withLock {
            var stmt: OpaquePointer?
            guard sqlite3_prepare_v2(handle, sql, -1, &stmt, nil) == SQLITE_OK else { throw failure() }
            defer { sqlite3_finalize(stmt) }
            for (i, value) in args.enumerated() {
                let at = Int32(i + 1)
                let code = switch value {
                case .null: sqlite3_bind_null(stmt, at)
                case .int(let v): sqlite3_bind_int64(stmt, at, v)
                case .real(let v): sqlite3_bind_double(stmt, at, v)
                case .text(let v): sqlite3_bind_text(stmt, at, v, Int32(v.utf8.count), Self.transient)
                }
                guard code == SQLITE_OK else { throw failure() }
            }
            var rows: [Row] = []
            while true {
                switch sqlite3_step(stmt) {
                case SQLITE_ROW: rows.append((0..<sqlite3_column_count(stmt)).map { read(stmt, $0) })
                case SQLITE_DONE: return rows
                default: throw failure()
                }
            }
        }
    }

    public func run(_ sql: String, _ args: [SQLValue] = []) throws { _ = try query(sql, args) }

    /// 이름까지 필요한 읽기
    public func named(_ sql: String, _ args: [SQLValue] = []) throws -> [[String: SQLValue]] {
        try lock.withLock {
            var stmt: OpaquePointer?
            guard sqlite3_prepare_v2(handle, sql, -1, &stmt, nil) == SQLITE_OK else { throw failure() }
            let names = (0..<sqlite3_column_count(stmt)).map { String(cString: sqlite3_column_name(stmt, $0)) }
            sqlite3_finalize(stmt)
            return try query(sql, args).map { Dictionary(uniqueKeysWithValues: zip(names, $0)) }
        }
    }

    /// 안에서 던지면 모두 되돌린다. 겹쳐 불러도 가장 바깥에서 한 번만 끝낸다
    public func transaction<T>(_ work: () throws -> T) throws -> T {
        try lock.withLock {
            if depth > 0 { return try work() }
            try run("BEGIN IMMEDIATE")
            depth = 1
            defer { depth = 0 }
            do {
                let out = try work()
                try run("COMMIT")
                return out
            } catch {
                try? run("ROLLBACK")
                throw error
            }
        }
    }

    private func read(_ stmt: OpaquePointer?, _ i: Int32) -> SQLValue {
        switch sqlite3_column_type(stmt, i) {
        case SQLITE_NULL: return .null
        case SQLITE_INTEGER: return .int(sqlite3_column_int64(stmt, i))
        case SQLITE_FLOAT: return .real(sqlite3_column_double(stmt, i))
        default:
            guard let p = sqlite3_column_text(stmt, i) else { return .text("") }
            let bytes = UnsafeBufferPointer(start: p, count: Int(sqlite3_column_bytes(stmt, i)))
            return .text(String(decoding: bytes, as: UTF8.self))
        }
    }

    /// 까닭 번호만. SQL이나 값은 적지 않는다(기록이 새지 않게)
    private func failure() -> DanaError { DanaError("폰 저장 오류 \(sqlite3_extended_errcode(handle))") }
}

extension SQLValue {
    var text: String? { if case .text(let v) = self { v } else { nil } }
    var int: Int64? { if case .int(let v) = self { v } else { nil } }
}

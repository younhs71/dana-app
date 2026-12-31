import Foundation

/// 아픈 곳 사진 · 동영상(IOS-MED-01, 명세 v4.126): 서버에 올리지 않고 앱 안 폴더 하나에만 둔다.
/// 어느 기록의 것인지는 파일 이름에 적는다: 사진 `<사진 id>_<기록 id>.jpg`, 동영상 `<기록 id>_<길이 ms>.mp4`.
/// 그래서 폰 DB를 비워도(새 폰으로 옮김) 남고, 까닭 화면에서 새 폰으로 보낼 수 있다(안드로이드의 '다나' 앨범과 같다).
public struct MediaBox: Sendable {
    public static let maxSeconds = 60

    public let dir: URL
    public init(_ dir: URL) { self.dir = dir }

    /// 설정값(symptom_video_seconds)이 틀리게 와도 1분을 넘지 않는다
    public static func seconds(_ asked: Int?) -> Int { min(max(asked ?? maxSeconds, 1), maxSeconds) }

    private struct Item {
        let url: URL
        let head: String
        let tail: String
        let bytes: Int
    }

    private func items(_ ext: String) -> [Item] {
        let all = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.fileSizeKey])) ?? []
        return all.sorted { $0.path < $1.path }.compactMap { url in
            let part = url.deletingPathExtension().lastPathComponent.split(separator: "_").map(String.init)
            guard url.pathExtension == ext, part.count == 2 else { return nil }
            let bytes = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
            return Item(url: url, head: part[0], tail: part[1], bytes: bytes)
        }
    }

    /// 파일 이름에 들어가는 값은 UUID만
    private func id(_ text: String?) throws -> String {
        guard let text, let id = UUID(uuidString: text) else { throw DanaError("id 필요") }
        return id.uuidString.lowercased()
    }

    // MARK: 사진

    public func keepPhoto(id photo: String?, record: String?, jpeg: Data) throws {
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try jpeg.write(to: dir.appendingPathComponent("\(try id(photo))_\(try id(record)).jpg"), options: .atomic)
    }

    public var photos: JSON {
        ["items": .array(items("jpg").map { ["id": .string($0.head), "recordId": .string($0.tail), "here": true] })]
    }

    public func photo(_ photo: String?) throws -> Data? {
        let want = try id(photo)
        return try items("jpg").first { $0.head == want }.map { try Data(contentsOf: $0.url) }
    }

    public func photos(of record: String?) throws -> [URL] {
        let want = try id(record)
        return items("jpg").filter { $0.tail == want }.map(\.url)
    }

    public func deletePhoto(_ photo: String?) throws {
        let want = try id(photo)
        try delete(items("jpg").filter { $0.head == want })
    }

    // MARK: 동영상(기록마다 하나)

    /// 고르는 중이던 영상을 들여놓는다
    public func keepVideo(_ draft: URL, record: String?, ms: Int) throws {
        let want = try id(record)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try delete(items("mp4").filter { $0.head == want })
        try FileManager.default.moveItem(at: draft, to: dir.appendingPathComponent("\(want)_\(ms).mp4"))
    }

    public var videos: JSON {
        ["items": .array(items("mp4").map {
            ["recordId": .string($0.head), "ms": .int(Int64($0.tail) ?? 0), "bytes": .int(Int64($0.bytes)), "here": true]
        })]
    }

    public func video(of record: String?) throws -> URL? {
        let want = try id(record)
        return items("mp4").first { $0.head == want }?.url
    }

    public func deleteVideo(of record: String?) throws {
        let want = try id(record)
        try delete(items("mp4").filter { $0.head == want })
    }

    // MARK: 모두

    public var all: [URL] { (items("jpg") + items("mp4")).map(\.url) }

    public func stats(sent: Bool) -> JSON {
        let photos = items("jpg")
        let videos = items("mp4")
        return [
            "photos": .int(Int64(photos.count)), "videos": .int(Int64(videos.count)),
            "bytes": .int(Int64((photos + videos).reduce(0) { $0 + $1.bytes })), "sent": .bool(sent)
        ]
    }

    public func deleteAll() throws { try delete(items("jpg") + items("mp4")) }

    private func delete(_ items: [Item]) throws {
        for item in items { try FileManager.default.removeItem(at: item.url) }
    }
}

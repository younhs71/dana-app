#if canImport(Vision)
import CoreGraphics
import Foundation
import ImageIO
import Vision

/// 약봉투 사진 글자 읽기(IOS-OCR-01). 폰 안의 Apple Vision만 쓴다: 사진도 글도 밖으로 보내지 않고, 사진을 저장하지도 않는다.
/// 돌려주는 줄의 모양은 안드로이드 EnvelopeReader.kt와 같다(글 · 자리 x·y·w·h 픽셀 · 기운 각도 a · 확신 c · 몇 번째 읽기 p).
/// 줄 묶기 · 약 이름 고르기는 화면 쪽(envelope.ts)이 한다.
public enum EnvelopeReader {
    public static func read(_ jpeg: Data) throws -> [[String: Any]] {
        guard let source = CGImageSourceCreateWithData(jpeg as CFData, nil),
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { throw CocoaError(.fileReadCorruptFile) }
        return try lines(image).map(\.json)
    }

    /// 사진이 누웠거나 기울었으면 바로 세워 다시 읽는다. 자리는 바로 세운 그림의 것이다(화면은 줄끼리의 자리만 쓴다)
    static func lines(_ image: CGImage) throws -> [ReadLine] {
        var upright = image
        var lines = try look(image, .accurate).map(\.line)
        let lean = EnvelopeNumbers.lean(lines)
        if abs(lean) > 0.7, let straight = stand(image, lean: lean, scale: 1) {
            let again = try look(straight, .accurate).map(\.line)
            // 각도를 잘못 재서 글이 사라졌으면 처음 읽은 것을 쓴다
            if again.count * 2 >= lines.count { (upright, lines) = (straight, again) }
        }
        // 숫자 채우기는 덤: 실패해도 읽은 글은 그대로 돌려준다
        return EnvelopeNumbers.fill(lines, rows: (try? numbers(upright)) ?? [])
    }

    /// 빠른 읽기로 두 번(원래 크기 · 1.5배) 보고 같게 읽은 숫자 칸만
    static func numbers(_ image: CGImage) throws -> [[ReadLine]] {
        let seen = try [1.0, 1.5].map { scale -> [[ReadLine]] in
            guard let big = scale == 1 ? image : stand(image, lean: 0, scale: scale) else { return [] }
            return try look(big, .fast).map { found in
                EnvelopeNumbers.cells(found.words).map { c in
                    ReadLine(c.text, x: c.x / scale, y: c.y / scale, w: c.w / scale, h: c.h / scale, c: c.c)
                }
            }.filter { !$0.isEmpty }
        }
        return EnvelopeNumbers.agreed(seen[0], seen[1])
    }

    private static func look(_ image: CGImage, _ level: VNRequestTextRecognitionLevel) throws -> [(line: ReadLine, words: [ReadLine])] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = level
        // 빠른 읽기는 한글을 모른다
        request.recognitionLanguages = level == .fast ? ["en-US"] : ["ko-KR", "en-US"]
        // 약 이름 · 숫자를 낱말로 고쳐 쓰지 않게
        request.usesLanguageCorrection = false
        try VNImageRequestHandler(cgImage: image).perform([request])
        let (w, h) = (Double(image.width), Double(image.height))
        return (request.results ?? []).compactMap { found in
            guard let best = found.topCandidates(1).first else { return nil }
            // Vision은 왼쪽 아래가 0, 크기는 0~1
            func line(_ text: String, _ box: CGRect) -> ReadLine {
                ReadLine(text, x: box.minX * w, y: (1 - box.maxY) * h, w: box.width * w, h: box.height * h, c: Double(best.confidence))
            }
            var whole = line(best.string, found.boundingBox)
            whole.a = atan2((found.topLeft.y - found.topRight.y) * h, (found.topRight.x - found.topLeft.x) * w) * 180 / .pi
            guard level == .fast else { return (whole, []) }
            let words = best.string.split(separator: " ").compactMap { word in
                (try? best.boundingBox(for: word.startIndex ..< word.endIndex)).map { line(String(word), $0.boundingBox) }
            }
            return (whole, words)
        }
    }

    /// 시계 방향으로 lean도 기운 사진을 바로 세우고 키운 그림
    private static func stand(_ image: CGImage, lean: Double, scale: Double) -> CGImage? {
        let (w, h, r) = (Double(image.width) * scale, Double(image.height) * scale, lean * .pi / 180)
        let (outW, outH) = (abs(w * cos(r)) + abs(h * sin(r)), abs(w * sin(r)) + abs(h * cos(r)))
        guard let c = CGContext(data: nil, width: Int(outW.rounded()), height: Int(outH.rounded()), bitsPerComponent: 8, bytesPerRow: 0,
                                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
        else { return nil }
        c.interpolationQuality = .high
        c.translateBy(x: outW / 2, y: outH / 2)
        c.rotate(by: r)
        c.draw(image, in: CGRect(x: -w / 2, y: -h / 2, width: w, height: h))
        return c.makeImage()
    }
}
#endif

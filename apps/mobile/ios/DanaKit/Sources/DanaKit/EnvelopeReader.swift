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

    static func lines(_ image: CGImage) throws -> [ReadLine] {
        let first = try look(image, .accurate).map(\.line)
        let quarter = EnvelopeNumbers.quarter(first)
        // 숫자 채우기는 덤: 실패해도 첫 읽기는 그대로 돌려준다
        guard let rows = try? numbers(image, quarter: quarter), !rows.isEmpty else { return first }
        let (w, h) = (Double(image.width), Double(image.height))
        // 바로 세운 자리에서 합치고 원래 자리로 되돌린다. 첫 읽기의 각도는 그대로 둔다
        let (upW, upH) = quarter % 2 == 0 ? (w, h) : (h, w)
        let upright = first.map { l in
            var u = EnvelopeNumbers.back(l, quarter: (4 - quarter) % 4, width: upW, height: upH)
            u.a = l.a
            return u
        }
        return EnvelopeNumbers.fill(upright, rows: rows).map { l in
            var o = EnvelopeNumbers.back(l, quarter: quarter, width: w, height: h)
            if upright.contains(l) { o.a = l.a }
            return o
        }
    }

    /// 바로 세운 그림을 빠른 읽기로 두 번(원래 크기 · 1.5배) 보고 같게 읽은 숫자 칸만
    static func numbers(_ image: CGImage, quarter: Int) throws -> [[ReadLine]] {
        let seen = try [1.0, 1.5].map { scale in
            try look(stand(image, quarter: quarter, scale: scale), .fast).map { found in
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

    /// 누운 사진을 바로 세우고 키운 그림
    private static func stand(_ image: CGImage, quarter: Int, scale: Double) throws -> CGImage {
        if quarter == 0, scale == 1 { return image }
        let (w, h) = (Double(image.width) * scale, Double(image.height) * scale)
        let (outW, outH) = quarter % 2 == 0 ? (w, h) : (h, w)
        guard let c = CGContext(data: nil, width: Int(outW), height: Int(outH), bitsPerComponent: 8, bytesPerRow: 0,
                                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
        else { throw CocoaError(.featureUnsupported) }
        c.interpolationQuality = .high
        c.translateBy(x: outW / 2, y: outH / 2)
        c.rotate(by: Double(quarter) * .pi / 2)
        c.draw(image, in: CGRect(x: -w / 2, y: -h / 2, width: w, height: h))
        guard let out = c.makeImage() else { throw CocoaError(.featureUnsupported) }
        return out
    }
}
#endif

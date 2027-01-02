#if canImport(Vision)
import Foundation
import ImageIO
import Vision
import CoreGraphics
import XCTest

/// 원인 찾기용(병합 전에 지움): 가짜 약 그림을 Vision이 어떻게 읽는지 그대로 찍는다
final class ProbeTests: XCTestCase {
    func turned(_ i: CGImage, quarter: Int, scale: Double) -> CGImage {
        let (w, h) = (Double(i.width) * scale, Double(i.height) * scale)
        let side = quarter % 2 != 0
        let c = CGContext(data: nil, width: Int(side ? h : w), height: Int(side ? w : h), bitsPerComponent: 8, bytesPerRow: 0,
                          space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        c.interpolationQuality = .high
        c.translateBy(x: (side ? h : w) / 2, y: (side ? w : h) / 2)
        c.rotate(by: Double(quarter) * .pi / 2)
        c.draw(i, in: CGRect(x: -w / 2, y: -h / 2, width: w, height: h))
        return c.makeImage()!
    }

    func dump(_ tag: String, _ image: CGImage, _ tune: (VNRecognizeTextRequest) -> Void) throws {
        let r = VNRecognizeTextRequest()
        r.recognitionLevel = .accurate
        r.recognitionLanguages = ["ko-KR", "en-US"]
        r.usesLanguageCorrection = false
        tune(r)
        let t = Date()
        try VNImageRequestHandler(cgImage: image).perform([r])
        let (w, h) = (Double(image.width), Double(image.height))
        let p = { (q: CGPoint) in [Int(q.x * w), Int((1 - q.y) * h)] }
        print("PROBE", tag, "start", image.width, image.height, r.revision, String(format: "%.1fs", Date().timeIntervalSince(t)))
        for l in r.results ?? [] {
            guard let b = l.topCandidates(1).first else { continue }
            let words: [[Any]] = b.string.split(separator: " ").compactMap {
                guard let q = try? b.boundingBox(for: $0.startIndex ..< $0.endIndex) else { return nil }
                return [String($0)] + p(q.topLeft) + p(q.bottomRight)
            }
            let box = l.boundingBox
            let o: [String: Any] = ["t": b.string, "c": Double(b.confidence), "box": [Int(box.minX * w), Int((1 - box.maxY) * h), Int(box.width * w), Int(box.height * h)],
                                    "tl": p(l.topLeft), "tr": p(l.topRight), "br": p(l.bottomRight), "bl": p(l.bottomLeft), "w": words]
            print("PROBE", tag, String(data: try JSONSerialization.data(withJSONObject: o, options: .sortedKeys), encoding: .utf8)!)
        }
    }

    func testProbe() throws {
        for name in ["side", "side_persp", "side2", "up", "up_tilt"] {
            let u = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("Probe/\(name).jpg")
            let s = CGImageSourceCreateWithURL(u as CFURL, nil)!
            let i = CGImageSourceCreateImageAtIndex(s, 0, nil)!
            try dump(name + ":now", i) { _ in }
            try dump(name + ":min", i) { $0.minimumTextHeight = 0.005 }
            try dump(name + ":fix", i) { $0.usesLanguageCorrection = true }
            if name.hasPrefix("side") {
                let q = name == "side2" ? -1 : 1
                try dump(name + ":turn", turned(i, quarter: q, scale: 1)) { _ in }
                try dump(name + ":turn2x", turned(i, quarter: q, scale: 2)) { _ in }
            } else { try dump(name + ":2x", turned(i, quarter: 0, scale: 2)) { _ in } }
        }
    }
}
#endif

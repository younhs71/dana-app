#if canImport(Vision)
import Foundation
import ImageIO
import Vision
import CoreGraphics
import XCTest

/// 원인 찾기용(병합 전에 지움): 가짜 약 그림을 Vision이 어떻게 읽는지 그대로 찍는다
final class ProbeTests: XCTestCase {
    struct L { var t: String; var c: Float; var x: Double; var y: Double; var w: Double; var h: Double }

    func say(_ s: String) {
        FileHandle.standardError.write(("PROBE " + s + "\n").data(using: .utf8)!)
        usleep(3000)
    }

    func draw(_ w: Int, _ h: Int, _ f: (CGContext) -> Void) -> CGImage {
        let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                          space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        c.setFillColor(gray: 0.85, alpha: 1); c.fill(CGRect(x: 0, y: 0, width: w, height: h))
        c.interpolationQuality = .high
        f(c)
        return c.makeImage()!
    }

    func turned(_ i: CGImage, quarter: Int) -> CGImage {
        let (w, h) = (Double(i.width), Double(i.height))
        let side = quarter % 2 != 0
        return draw(Int(side ? h : w), Int(side ? w : h)) { c in
            c.translateBy(x: (side ? h : w) / 2, y: (side ? w : h) / 2)
            c.rotate(by: Double(quarter) * .pi / 2)
            c.draw(i, in: CGRect(x: -w / 2, y: -h / 2, width: w, height: h))
        }
    }

    func cut(_ i: CGImage, _ r: CGRect, _ sx: Double, _ sy: Double) -> CGImage {
        let p = i.cropping(to: r)!
        return draw(Int(Double(p.width) * sx), Int(Double(p.height) * sy)) {
            $0.draw(p, in: CGRect(x: 0, y: 0, width: Double(p.width) * sx, height: Double(p.height) * sy))
        }
    }

    func read(_ image: CGImage, fast: Bool = false, langs: [String] = ["ko-KR", "en-US"]) -> [L] {
        let r = VNRecognizeTextRequest()
        r.recognitionLevel = fast ? .fast : .accurate
        r.recognitionLanguages = fast ? ["en-US"] : langs
        r.usesLanguageCorrection = false
        try? VNImageRequestHandler(cgImage: image).perform([r])
        let (w, h) = (Double(image.width), Double(image.height))
        return (r.results ?? []).compactMap { l in
            guard let b = l.topCandidates(1).first else { return nil }
            let q = l.boundingBox
            return L(t: b.string, c: b.confidence, x: q.minX * w, y: (1 - q.maxY) * h, w: q.width * w, h: q.height * h)
        }
    }

    func short(_ ls: [L]) -> String { ls.map { "\($0.t)@\(Int($0.x)),\(Int($0.y)),\(Int($0.w))x\(Int($0.h))c\(Int($0.c * 10))" }.joined(separator: " | ") }

    /// 가로 빈칸을 줄여 붙인 한 줄 그림
    func squeeze(_ i: CGImage, gap: Int) -> CGImage {
        let (w, h) = (i.width, i.height)
        var px = [UInt8](repeating: 0, count: w * h)
        let c = CGContext(data: &px, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0)!
        c.draw(i, in: CGRect(x: 0, y: 0, width: w, height: h))
        var runs: [(Int, Int)] = []
        var start = -1, last = -1
        let tall = h / 6 // 위아래 끝은 옆 줄 글자일 수 있어 뺀다
        let sorted = px.sorted()
        let paper = Int(sorted[sorted.count * 7 / 10]), ink = paper - max(25, (paper - Int(sorted[sorted.count / 100])) / 2)
        for x in 0 ..< w {
            var n = 0
            for y in tall ..< h - tall where Int(px[y * w + x]) < ink { n += 1 }
            if n >= max(2, h / 25) {
                if start < 0 { start = x } else if x - last > gap { runs.append((start, last)); start = x }
                last = x
            }
        }
        if start >= 0 { runs.append((start, last)) }
        let pad = gap / 2
        let total = runs.reduce(gap * 2) { $0 + $1.1 - $1.0 + 1 + pad * 2 }
        return draw(total, h) { c in
            var at = gap
            for r in runs {
                let a = max(0, r.0 - pad), b = min(w, r.1 + 1 + pad)
                c.draw(i.cropping(to: CGRect(x: a, y: 0, width: b - a, height: h))!, in: CGRect(x: at, y: 0, width: b - a, height: h))
                at += b - a
            }
        }
    }

    func stack(_ xs: [CGImage], space: Int) -> CGImage {
        draw(xs.map(\.width).max()! + 40, xs.reduce(20) { $0 + $1.height + space }) { c in
            var y = xs.reduce(20) { $0 + $1.height + space } - 10
            for x in xs { y -= x.height; c.draw(x, in: CGRect(x: 20, y: y, width: x.width, height: x.height)); y -= space }
        }
    }

    func testProbe() async throws {
        for name in ["side", "side_persp", "up", "up_tilt"] {
            let u = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("Probe/\(name).jpg")
            let i = CGImageSourceCreateImageAtIndex(CGImageSourceCreateWithURL(u as CFURL, nil)!, 0, nil)!
            let up = name.hasPrefix("side") ? turned(i, quarter: 1) : i
            let all = read(up)
            let inTable = all.filter { $0.x < 640 && $0.y > 940 }
            say("\(name) plain \(short(inTable))")
            let names = inTable.filter { $0.x < 330 && $0.y > 990 }.sorted { $0.y < $1.y }
            guard let head = inTable.first(where: { $0.t.contains("횟수") }), names.count > 2 else { say("\(name) 머리말 없음"); continue }
            let nums = CGRect(x: head.x - 20, y: head.y - 5, width: head.w + 40, height: names.last!.y + 40 - head.y)
            say("\(name) fastfull \(short(read(up, fast: true).filter { $0.x < 640 && $0.y > 940 }))")
            for s in [1.0, 2, 3, 4] {
                say("\(name) col\(Int(s)) \(short(read(cut(up, nums, s, s))))")
                say("\(name) colfast\(Int(s)) \(short(read(cut(up, nums, s, s), fast: true)))")
            }
            say("\(name) colsq \(short(read(cut(up, nums, 1.5, 3))))")
            var sq: [CGImage] = [], sqn: [CGImage] = []
            for n in names {
                let mid = n.y + n.h / 2
                let row = CGRect(x: n.x - 8, y: mid - 14, width: head.x + head.w + 15 - n.x, height: 28)
                let only = CGRect(x: head.x - 15, y: mid - 14, width: head.w + 30, height: 28)
                say("\(name) strip3 \(short(read(cut(up, row, 3, 3)))) ## num \(short(read(cut(up, only, 3, 3)))) ## fast \(short(read(cut(up, only, 3, 3), fast: true)))")
                let a = squeeze(cut(up, row, 3, 3), gap: 30), b = squeeze(cut(up, only, 3, 3), gap: 20)
                sq.append(a); sqn.append(b)
                say("\(name) squeeze \(short(read(a))) ## num \(short(read(b))) ## en \(short(read(b, langs: ["en-US"])))")
            }
            say("\(name) stack \(short(read(stack(sq, space: 20))))")
            say("\(name) stacknum \(short(read(stack(sqn, space: 20))))")
            if #available(macOS 26.0, *) {
                var r = RecognizeDocumentsRequest()
                r.textRecognitionOptions.recognitionLanguages = [Locale.Language(identifier: "ko-KR")]
                do {
                    for o in try await r.perform(on: up) {
                        say("\(name) doc tables \(o.document.tables.count)")
                        for t in o.document.tables { for row in t.rows { say("\(name) doc row " + row.map { $0.content.text.transcript.replacingOccurrences(of: "\n", with: "/") }.joined(separator: " | ")) } }
                        say("\(name) doc text " + String(o.document.text.transcript.replacingOccurrences(of: "\n", with: "/").prefix(1500)))
                    }
                } catch { say("\(name) doc \(error)") }
            }
        }
    }
}
#endif

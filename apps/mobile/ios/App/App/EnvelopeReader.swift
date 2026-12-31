import ImageIO
import Vision

/// 약봉투 사진 글자 읽기(IOS-OCR-01). 폰 안의 Apple Vision만 쓴다: 사진도 글도 밖으로 보내지 않고, 사진을 저장하지도 않는다.
/// 돌려주는 줄의 모양은 안드로이드 EnvelopeReader.kt와 같다(글 · 자리 x·y·w·h 픽셀 · 기운 각도 a · 확신 c · 몇 번째 읽기 p).
/// 줄 묶기 · 약 이름 고르기는 화면 쪽(envelope.ts)이 한다.
enum EnvelopeReader {
    static func read(_ jpeg: Data) throws -> [[String: Any]] {
        guard let source = CGImageSourceCreateWithData(jpeg as CFData, nil),
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { throw CocoaError(.fileReadCorruptFile) }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["ko-KR", "en-US"]
        // 약 이름 · 숫자를 낱말로 고쳐 쓰지 않게
        request.usesLanguageCorrection = false
        try VNImageRequestHandler(cgImage: image).perform([request])
        let (w, h) = (Double(image.width), Double(image.height))
        return (request.results ?? []).compactMap { line in
            guard let best = line.topCandidates(1).first else { return nil }
            // Vision은 왼쪽 아래가 0, 크기는 0~1
            let box = line.boundingBox
            let lean = atan2((line.topLeft.y - line.topRight.y) * h, (line.topRight.x - line.topLeft.x) * w)
            return [
                "text": best.string, "x": Int(box.minX * w), "y": Int((1 - box.maxY) * h), "w": Int(box.width * w),
                "h": Int(box.height * h), "a": lean * 180 / .pi, "c": Double(best.confidence), "p": 1
            ]
        }
    }
}

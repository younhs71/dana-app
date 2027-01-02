import Foundation

/// 약봉투에서 읽은 글자 한 줄(IOS-OCR-01). 자리는 픽셀이고 왼쪽 위가 0이다
public struct ReadLine: Equatable {
    public var text: String
    public var x, y, w, h: Double
    /// 기운 각도(도). 옆으로 누운 사진은 90 · -90 근처
    public var a: Double
    public var c: Double

    public init(_ text: String, x: Double, y: Double, w: Double, h: Double, a: Double = 0, c: Double = 1) {
        (self.text, self.x, self.y, self.w, self.h, self.a, self.c) = (text, x, y, w, h, a, c)
    }

    /// 안드로이드 EnvelopeReader.kt와 같은 모양
    public var json: [String: Any] {
        ["text": text, "x": Int(x), "y": Int(y), "w": Int(w), "h": Int(h), "a": a, "c": c, "p": 1]
    }
}

/// 표의 숫자 채우기(IOS-OCR-01, D-0102-02). Apple Vision의 정확한 읽기는 이름은 잘 읽지만 표 칸에 따로 선 숫자 한 자
/// ('1' · '3')를 거의 빠뜨린다. 빠른 읽기는 한글을 못 읽는 대신 '1 3 3'을 잘 읽는다 → 글은 정확한 읽기, 숫자 칸은
/// 빠른 읽기에서 가져온다. 둘이 다르게 읽은 숫자는 어느 쪽도 쓰지 않는다(화면이 노란 '추정'으로 묻는다).
public enum EnvelopeNumbers {
    /// 사진이 시계 방향으로 90도씩 몇 번 누웠나(0~3)
    public static func quarter(_ lines: [ReadLine]) -> Int {
        let long = lines.filter { $0.text.count >= 3 }.map(\.a).sorted()
        guard !long.isEmpty else { return 0 }
        return ((Int((long[long.count / 2] / 90).rounded()) % 4) + 4) % 4
    }

    /// 바로 세운 그림의 자리 → 원래 사진의 자리. width · height는 원래 사진 크기
    public static func back(_ l: ReadLine, quarter: Int, width: Double, height: Double) -> ReadLine {
        var o = l
        switch quarter {
        case 1: (o.x, o.y, o.w, o.h, o.a) = (width - l.y - l.h, l.x, l.h, l.w, 90)
        case 2: (o.x, o.y, o.a) = (width - l.x - l.w, height - l.y - l.h, 180)
        case 3: (o.x, o.y, o.w, o.h, o.a) = (l.y, height - l.x - l.w, l.h, l.w, -90)
        default: break
        }
        return o
    }

    /// 빠른 읽기의 낱말 하나 → 표 칸의 숫자. 숫자가 아니면 nil. 1을 l · I로, 0을 O로 읽는 것만 고친다
    public static func number(_ word: String) -> String? {
        let t = String(word.map { "lI|".contains($0) ? "1" : "Oo".contains($0) ? "0" : $0 })
        return t.range(of: #"^(?:0\.\d{1,2}|[1-9]\d{0,2}(?:\.\d{1,2})?)$"#, options: .regularExpression) == nil ? nil : t
    }

    /// 빠른 읽기의 한 줄(낱말들) → 줄 끝에 나란한 숫자 둘 이상. 하나뿐이면 글자를 잘못 본 것일 수 있어 쓰지 않는다
    public static func cells(_ words: [ReadLine]) -> [ReadLine] {
        var out: [ReadLine] = []
        for w in words.reversed() {
            guard let n = number(w.text) else { break }
            var cell = w
            cell.text = n
            out.insert(cell, at: 0)
        }
        return out.count >= 2 && out.contains { $0.text.contains(where: \.isNumber) } ? out : []
    }

    /// 빠른 읽기 두 번(원래 크기 · 키운 것)이 같게 읽은 칸만 남긴다. 한쪽만 읽은 칸은 못 읽은 것으로 둔다
    public static func agreed(_ a: [[ReadLine]], _ b: [[ReadLine]]) -> [[ReadLine]] {
        let other = b.flatMap { $0 }
        return a.map { row in row.filter { c in other.contains { $0.text == c.text && near($0, c) } } }.filter { !$0.isEmpty }
    }

    /// 정확한 읽기의 줄에 숫자 칸을 채운다. 둘 다 바로 세운 자리여야 한다
    public static func fill(_ lines: [ReadLine], rows: [[ReadLine]]) -> [ReadLine] {
        var drop = Set<Int>()
        var add: [ReadLine] = []
        for row in rows {
            let left = row.map(\.x).min()!, right = row.map { $0.x + $0.w }.max()!
            let high = row.map(\.h).max()!, mid = row.map { $0.y + $0.h / 2 }.reduce(0, +) / Double(row.count)
            // 같은 자리에 한글로 읽은 줄이 있으면 숫자가 아니라 그 글자를 잘못 본 것이다
            let over = lines.indices.filter { i in
                let l = lines[i]
                return l.x < right && left < l.x + l.w && l.y < mid + high * 0.3 && mid - high * 0.3 < l.y + l.h
            }
            if over.contains(where: { hangul(lines[$0].text) >= 2 && lines[$0].h < high * 2.2 }) { continue }
            var cells = row
            for i in over {
                let l = lines[i], tall = l.h > high * 1.9
                // 위아래 줄을 세로로 한 조각으로 읽은 것('1그그')은 견줄 수 없으니 버리기만 한다
                if hangul(l.text) >= 2, !(tall && l.text.count <= 4) { continue }
                drop.insert(i)
                if tall { continue }
                let under = cells.indices.filter { cells[$0].x < l.x + l.w && l.x < cells[$0].x + cells[$0].w }
                let mine = l.text.filter(\.isNumber), theirs = under.map { cells[$0].text.filter(\.isNumber) }.joined()
                if mine.isEmpty || under.isEmpty { continue }
                if l.text.contains("."), let n = number(l.text), under.count == 1, Int(mine) == Int(theirs) {
                    cells[under[0]].text = n // 점은 정확한 읽기가 본 쪽을 믿는다('05' · '5' → '0.5')
                } else if !theirs.contains(mine), !mine.contains(theirs) {
                    for k in under.reversed() { cells.remove(at: k) }
                }
            }
            add += cells
        }
        return lines.indices.filter { !drop.contains($0) }.map { lines[$0] } + add
    }

    private static func hangul(_ s: String) -> Int { s.unicodeScalars.filter { (0xAC00 ... 0xD7A3).contains($0.value) }.count }

    private static func near(_ a: ReadLine, _ b: ReadLine) -> Bool {
        let h = max(a.h, b.h)
        return abs(a.x + a.w / 2 - b.x - b.w / 2) < h * 0.6 && abs(a.y + a.h / 2 - b.y - b.h / 2) < h * 0.6
    }
}

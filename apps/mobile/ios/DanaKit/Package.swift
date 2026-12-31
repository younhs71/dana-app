// swift-tools-version: 6.0
// 다나 아이폰 앱의 규칙 · 폰 DB · 동기화(IOS-DB-01 · IOS-SYN-01 · IOS-UPD-01). 화면 · 카메라처럼 아이폰에만 있는 것은 넣지 않는다.
// 그래서 맥이 없어도 리눅스에서 `swift test`로 안드로이드와 같은 시험 표를 돌린다.
import PackageDescription

#if os(Linux)
let outside: [Package.Dependency] = [
    .package(url: "https://github.com/apple/swift-crypto.git", from: "4.0.0")
]
let engine: [Target.Dependency] = ["CSQLCipher", "CZlib", .product(name: "Crypto", package: "swift-crypto")]
let engineTargets: [Target] = [
    .systemLibrary(name: "CSQLCipher", pkgConfig: "sqlcipher", providers: [.apt(["libsqlcipher-dev"])]),
    // 맥 없이 진짜 화면까지 이어 보는 시험 도구(ios/capture/desk.mjs가 켠다). 앱에는 들어가지 않는다
    .executableTarget(name: "DanaDesk", dependencies: ["DanaKit"])
]
#else
let outside: [Package.Dependency] = [
    .package(url: "https://github.com/sqlcipher/SQLCipher.swift.git", exact: "4.19.0")
]
let engine: [Target.Dependency] = ["CZlib", .product(name: "SQLCipher", package: "SQLCipher.swift")]
let engineTargets: [Target] = []
#endif

let package = Package(
    name: "DanaKit",
    platforms: [.iOS("26.1"), .macOS(.v14)],
    products: [.library(name: "DanaKit", targets: ["DanaKit"])],
    dependencies: outside,
    targets: engineTargets + [
        .systemLibrary(name: "CZlib"),
        .target(name: "DanaKit", dependencies: engine),
        .testTarget(name: "DanaKitTests", dependencies: ["DanaKit"])
    ],
    swiftLanguageModes: [.v5]
)

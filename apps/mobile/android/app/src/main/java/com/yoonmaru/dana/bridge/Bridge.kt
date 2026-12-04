package com.yoonmaru.dana.bridge

/**
 * 브리지 판 번호와 판 머리글.
 *
 * LEVEL은 화면(React)이 부를 수 있는 네이티브 기능의 판이다. 플러그인 메서드를 더하거나 바꿀 때만 올린다.
 * 웹 쪽 같은 값: apps/mobile/web/src/bridge/level.ts — CI가 두 값이 같은지 확인한다.
 * 서버 API가 바뀌는 것만으로는 올리지 않는다(DanaGateway는 경로를 가리지 않는 통로).
 */
object Bridge {
    const val LEVEL = 2

    /** X-Dana-App: n<네이티브 판>.w<화면 판>.b<브리지 판> */
    fun header(nativeCode: Int, webVersion: Int): String = "n$nativeCode.w$webVersion.b$LEVEL"
}

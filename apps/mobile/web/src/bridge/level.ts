/**
 * 브리지 판 번호. 화면 묶음은 이 값을 min_bridge로 적어 서버에 올린다.
 *
 * - 화면이 새 네이티브 기능(새 플러그인 메서드)을 쓰기 시작할 때만 올린다.
 *   그러면 CI가 APK를 새로 만들고, 서버는 이 판보다 낮은 브리지의 폰에는 새 묶음을 주지 않는다.
 * - 새 API를 부르는 것만으로는 올리지 않는다(서버 통로는 경로를 가리지 않으므로).
 * - 네이티브 쪽 같은 값: apps/mobile/android/app/src/main/java/com/yoonmaru/dana/bridge/Bridge.kt
 */
export const BRIDGE_LEVEL = 4

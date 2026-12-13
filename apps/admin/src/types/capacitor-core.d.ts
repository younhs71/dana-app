// 관리자 화면은 폰 drugDict.ts를 그대로 가져다 씀(F2-2). 그 파일의 타입 길이 폰 bridge/core.ts까지 이어지는데,
// 관리자 CI에는 폰 의존성(@capacitor/core)이 설치되지 않으므로 쓰는 이름의 타입만 둔다(실행 코드에는 안 들어감).
declare module '@capacitor/core' {
  export function registerPlugin<T>(name: string): T
}

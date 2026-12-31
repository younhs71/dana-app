import { isIosShell } from './ios'

/**
 * 폰마다 다른 말. 잠금 이름과 아픈 곳 사진 · 영상이 놓이는 곳(APP-IOS-04, 명세 v4.126),
 * 초대 보내기 · 새 앱 안내(APP-IOS-06 · 07, 명세 v4.130 — 아이폰은 카카오톡을 바로 여는 길이 없어 공유 창에서 고른다)
 */
const ANDROID = {
  lock: '지문으로 잠그기',
  lockHow: '앱을 열 때 지문을 확인해요',
  lockNone: '폰에 화면 잠금(지문·패턴·PIN)을 먼저 설정해 주세요',
  mediaGone: ' 갤러리에서 지웠을 수 있어요.',
  mediaOnly: "이 폰에만 있어요(갤러리 '다나' 앨범). 서버와 가족 폰에는 없어요.",
  mediaDelete: '이 폰의 갤러리에서도 지워지고 되살릴 수 없어요.',
  albumAt: '갤러리 > 다나',
  albumIn: '갤러리의 다나 앨범',
  albumTitle: '다나 앨범',
  albumFail: '갤러리에서 지워 주세요',
  albumAll: (count: string) => `다나가 저장한 ${count}가 갤러리의 '다나' 앨범에서도 지워지고 되살릴 수 없어요.`,
  albumReset: (n: number) => `이 폰 갤러리 ‘다나’ 앨범의 사진 · 영상 ${n}개도 지우기`,
  albumSendFail: '공유 창을 열지 못했어요. 갤러리의 다나 앨범에서 보내 주세요',
  albumKeep: '다나 앱을 삭제해도 이 폰에는 남지만, 폰을 초기화하면 사라져요.',
  invite: '카카오톡으로 초대',
  sendLink: '카카오톡으로 보내기',
  newApp: '가족 단톡방이나 메일로 받은 새 앱을 설치해 주세요. 기록은 그대로 연결돼요',
  opening: '다나 받는 곳을 열게요',
  inApp: 'APK 안',
}
const IPHONE: typeof ANDROID = {
  lock: 'Face ID로 잠그기',
  lockHow: '앱을 열 때 얼굴을 확인해요',
  lockNone: '폰에 Face ID나 암호를 먼저 설정해 주세요',
  mediaGone: '',
  mediaOnly: '이 폰의 다나 앱 안에만 있어요. 앱을 삭제하면 함께 사라져요. 서버와 가족 폰에는 없어요.',
  mediaDelete: '지우면 되살릴 수 없어요.',
  albumAt: '다나 앱 안',
  albumIn: '다나 앱 안',
  albumTitle: '사진 · 동영상',
  albumFail: '다시 눌러 주세요',
  albumAll: (count) => `다나 앱 안의 ${count}가 지워지고 되살릴 수 없어요.`,
  albumReset: (n) => `다나 앱 안의 사진 · 영상 ${n}개도 지우기`,
  albumSendFail: '공유 창을 열지 못했어요. 다시 눌러 주세요',
  albumKeep: '다나 앱을 삭제하면 함께 사라져요.',
  invite: '가족에게 보내기',
  sendLink: '링크 보내기',
  newApp: 'TestFlight에서 다나를 업데이트해 주세요. 기록은 그대로 연결돼요',
  opening: 'TestFlight에서 다나를 업데이트해 주세요',
  inApp: '앱 안',
}
export const phoneWords = () => (isIosShell() ? IPHONE : ANDROID)

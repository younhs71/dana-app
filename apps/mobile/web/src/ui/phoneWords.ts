import { isIosShell } from './ios'

/** 폰마다 다른 말(APP-IOS-04, 명세 v4.126): 잠금 이름과 아픈 곳 사진 · 영상이 놓이는 곳 */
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
}
export const phoneWords = () => (isIosShell() ? IPHONE : ANDROID)

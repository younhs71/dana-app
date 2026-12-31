import AuthenticationServices
import GoogleSignIn
import KakaoSDKAuth
import KakaoSDKCommon
import KakaoSDKUser
import UIKit

/// 카카오 · Google · Apple 로그인(IOS-ACC-01). ID 토큰만 화면에 넘기고, 검증은 서버가 한다. 이름 · 사진 · 이메일은 요청하지 않는다.
/// 키는 빌드할 때 들어온다(공개 값). 비어 있으면 ready가 false이고 화면은 그 버튼을 숨긴다.
@MainActor
enum Account {
    struct Outcome {
        var idToken: String?
        var reason: String?
        /// Apple만: 연결을 끊을 때 서버가 쓰는 확인 코드(5분, 한 번)
        var code: String?
        var json: [String: Any] { ["idToken": idToken ?? NSNull(), "reason": reason ?? NSNull(), "code": code ?? NSNull()] }

        static let notReady = Outcome(reason: "not_ready")
        static let cancel = Outcome(reason: "cancel")
        static let none = Outcome(reason: "none")
        static let error = Outcome(reason: "error")
    }

    /// 앱을 켤 때 한 번
    static func start() {
        if kakaoReady { KakaoSDK.initSDK(appKey: DanaPhone.info("DanaKakaoKey")) }
        if googleReady {
            // serverClientID를 주어야 토큰의 aud가 서버가 받는 웹 클라이언트가 된다
            GIDSignIn.sharedInstance.configuration = GIDConfiguration(
                clientID: DanaPhone.info("DanaGoogleClientID"), serverClientID: DanaPhone.info("DanaGoogleServerClientID")
            )
        }
    }

    /// 카카오톡 · Google 창에서 돌아온 주소
    static func take(_ url: URL) {
        if kakaoReady && AuthApi.isKakaoTalkLoginUrl(url) {
            _ = AuthController.handleOpenUrl(url: url)
        } else if googleReady {
            _ = GIDSignIn.sharedInstance.handle(url)
        }
    }

    /// 이 폰의 로그인만 지운다. 카카오 · Google 쪽 연결은 그대로라 새 폰의 가입이 끊기지 않는다
    static func forget() {
        if googleReady { GIDSignIn.sharedInstance.signOut() }
        if kakaoReady { UserApi.shared.logout { _ in } }
    }

    // MARK: Google

    static var googleReady: Bool {
        !DanaPhone.info("DanaGoogleClientID").isEmpty && !DanaPhone.info("DanaGoogleServerClientID").isEmpty
    }

    static func google(on host: UIViewController, nonce: String?, done: @escaping (Outcome) -> Void) {
        guard googleReady else { return done(.notReady) }
        GIDSignIn.sharedInstance.signIn(withPresenting: host, hint: nil, additionalScopes: nil, nonce: nonce) { got, error in
            done(outcome(got?.user, error))
        }
    }

    /// 전에 이 앱에서 고른 계정이 있으면 묻지 않고. 없으면 none
    static func googleSilent(done: @escaping (Outcome) -> Void) {
        guard googleReady else { return done(.notReady) }
        guard GIDSignIn.sharedInstance.hasPreviousSignIn() else { return done(.none) }
        GIDSignIn.sharedInstance.restorePreviousSignIn { user, error in done(outcome(user, error)) }
    }

    static func googleForget() {
        if googleReady { GIDSignIn.sharedInstance.signOut() }
    }

    private static func outcome(_ user: GIDGoogleUser?, _ error: Error?) -> Outcome {
        if let id = user?.idToken?.tokenString { return Outcome(idToken: id) }
        guard let error = error as NSError?, error.domain == kGIDSignInErrorDomain else { return .error }
        switch error.code {
        case GIDSignInError.canceled.rawValue: return .cancel
        case GIDSignInError.hasNoAuthInKeychain.rawValue: return .none
        default: return .error
        }
    }

    // MARK: Apple

    /// 애플 등록 뒤 앱에 'Apple로 로그인' 권한을 넣고 켠다
    static var appleReady: Bool { DanaPhone.info("DanaAppleLogin") == "YES" }

    /// 이름 · 메일은 요청하지 않는다. 늘 Face ID나 암호로 다시 확인하므로 연결을 끊기 전 확인에도 같은 창을 쓴다
    static func apple(on window: UIWindow, nonce: String?, done: @escaping (Outcome) -> Void) {
        guard appleReady else { return done(.notReady) }
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.nonce = nonce
        let desk = AppleDesk(window) {
            appleDesk = nil
            done($0)
        }
        appleDesk = desk
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = desk
        controller.presentationContextProvider = desk
        controller.performRequests()
    }

    private static var appleDesk: AppleDesk?

    // MARK: 카카오

    static var kakaoReady: Bool { !DanaPhone.info("DanaKakaoKey").isEmpty }

    /// 카카오톡이 있으면 카카오톡에서, 없으면 카카오계정 창에서
    static func kakao(nonce: String?, done: @escaping (Outcome) -> Void) {
        guard kakaoReady else { return done(.notReady) }
        guard UserApi.isKakaoTalkLoginAvailable() else { return kakaoWeb(nonce: nonce, done: done) }
        UserApi.shared.loginWithKakaoTalk(nonce: nonce) { token, error in
            let got = outcome(token, error)
            // 카카오톡에 로그인하지 않은 폰처럼, 닫은 것이 아닌 실패는 카카오계정 창으로 한 번 더
            if got.reason == "error" { kakaoWeb(nonce: nonce, done: done) } else { done(got) }
        }
    }

    /// 다른 폰의 기록을 이어 쓰기 전: 이미 로그인돼 있어도 비밀번호를 다시 묻는다
    static func kakaoReauth(nonce: String?, done: @escaping (Outcome) -> Void) {
        guard kakaoReady else { return done(.notReady) }
        kakaoWeb(prompts: [.Login], nonce: nonce, done: done)
    }

    private static func kakaoWeb(prompts: [Prompt]? = nil, nonce: String?, done: @escaping (Outcome) -> Void) {
        UserApi.shared.loginWithKakaoAccount(prompts: prompts, loginHint: nil, nonce: nonce) { token, error in
            done(outcome(token, error))
        }
    }

    /// 카카오 쪽 연결도 끊는다. 못 끊어도 다나 쪽은 이미 끊겼으므로 그대로 끝낸다
    static func kakaoUnlink(done: @escaping () -> Void) {
        guard kakaoReady else { return done() }
        UserApi.shared.unlink { _ in done() }
    }

    nonisolated private static func outcome(_ token: OAuthToken?, _ error: Error?) -> Outcome {
        if let id = token?.idToken { return Outcome(idToken: id) }
        switch error as? SdkError {
        case .ClientFailed(reason: .Cancelled, errorMessage: _), .AuthFailed(reason: .AccessDenied, errorInfo: _):
            return Outcome(reason: "cancel")
        default: return Outcome(reason: "error")
        }
    }
}

/// Apple 창의 답을 받는 자리. 창이 떠 있는 동안만 산다
@MainActor
private final class AppleDesk: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    private let window: UIWindow
    private let done: (Account.Outcome) -> Void

    init(_ window: UIWindow, _ done: @escaping (Account.Outcome) -> Void) {
        self.window = window
        self.done = done
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor { window }

    func authorizationController(
        controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization
    ) {
        let got = authorization.credential as? ASAuthorizationAppleIDCredential
        func word(_ data: Data?) -> String? { data.map { String(decoding: $0, as: UTF8.self) } }
        guard let id = word(got?.identityToken) else { return done(.error) }
        done(.init(idToken: id, code: word(got?.authorizationCode)))
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        done((error as? ASAuthorizationError)?.code == .canceled ? .cancel : .error)
    }
}

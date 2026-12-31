import Capacitor
import DanaKit
import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(
        _ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        Account.start()
        DanaPhone.shared.rings.start()
        Wake.start()
        // 푸시 토큰은 앱을 켤 때마다 새로 받는다(IOS-PSH-01). 권한이 없는 빌드에서는 실패로 끝난다
        application.registerForRemoteNotifications()
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        DanaPhone.shared.calls.push(token: token.map { String(format: "%02x", $0) }.joined())
    }

    /// '소식 있음' 신호: 받아 와서 알람과 알림을 고친다
    func application(
        _ application: UIApplication, didReceiveRemoteNotification info: [AnyHashable: Any],
        fetchCompletionHandler done: @escaping (UIBackgroundFetchResult) -> Void
    ) {
        DanaPhone.shared.calls.front(first: false) {
            DanaPhone.shared.calls.rearm { DispatchQueue.main.async { done(.newData) } }
        }
    }

    /// 날이 바뀜 · 시간대 바뀜
    func applicationSignificantTimeChange(_ application: UIApplication) { DanaPhone.shared.calls.rearm() }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var opened = false

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        // 비우다 꺼진 폰: 인터넷이 없어도 예전 기록을 보이기 전에 마저 비운다
        try? DanaPhone.shared.calls.finishWipe()
        options.userActivities.forEach { take($0.webpageURL) }
        options.urlContexts.forEach { open($0.url) }
        window = UIWindow(windowScene: scene)
        window?.rootViewController = DanaViewController()
        window?.makeKeyAndVisible()
    }

    /// 열 때마다 보내기 · 받기 한 바퀴(뒤에서). 화면은 폰 DB를 바로 읽으므로 기다리지 않는다
    func sceneWillEnterForeground(_ scene: UIScene) {
        DanaPhone.shared.front = true
        DanaPhone.shared.calls.front(first: !opened) {}
        opened = true
    }

    /// 방금 적은 기록을 보내는 중이면 끝날 때까지 잠깐 더 돈다
    func sceneDidEnterBackground(_ scene: UIScene) {
        DanaPhone.shared.front = false
        DanaPhone.shared.rings.seen()
        Wake.plan()
        let app = UIApplication.shared
        var task = UIBackgroundTaskIdentifier.invalid
        let end = {
            app.endBackgroundTask(task)
            task = .invalid
        }
        task = app.beginBackgroundTask(expirationHandler: end)
        DanaPhone.shared.calls.settle { DispatchQueue.main.async(execute: end) }
    }

    func scene(_ scene: UIScene, continue activity: NSUserActivity) {
        take(activity.webpageURL)
        DanaPhone.tell("danaLink")
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        contexts.forEach { open($0.url) }
        DanaPhone.tell("danaLink")
    }

    /// 앱을 콕 집어 연 주소: dana://는 초대, 나머지는 카카오톡 · Google에서 돌아온 것
    private func open(_ url: URL) {
        if url.scheme == "dana" { take(url) } else { Account.take(url) }
    }

    /// 초대 링크로 열렸으면 토큰을 들고 있다가 화면이 가져간다(한 번만)
    private func take(_ url: URL?) {
        if let token = url.flatMap(DeepLink.token) { DanaPhone.shared.link = token }
    }
}

final class DanaViewController: CAPBridgeViewController {
    /// Capacitor가 화면 자리를 읽을 때 판을 정리한다: 새 앱이면 앱 안 화면부터, 불량 묶음이면 되돌리기
    override func instanceDescriptor() -> InstanceDescriptor {
        let descriptor = super.instanceDescriptor()
        if let web = DanaPhone.shared.updater.launch(native: DanaPhone.shared.native) { descriptor.appLocation = web }
        return descriptor
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(DanaCorePlugin())
        bridge?.registerPluginInstance(DanaMediaPlugin())
    }
}

import UIKit
import WebKit
import Capacitor

/// The app's only screen: Capacitor's bridge view controller with a few web view
/// defaults changed so the live Hub feels like an app rather than a web page.
class MainViewController: CAPBridgeViewController {

    override func capacitorDidLoad() {
        super.capacitorDidLoad()

        // Registered before the web view loads, so the bridge injects the plugin's
        // proxy at document start and isPluginAvailable('MesaasHubNative') is true.
        bridge?.registerPluginInstance(MesaasHubNativePlugin())

        guard let webView = webView else { return }

        // Long-pressing a link shows Safari's preview with "Open Link" / "Add to
        // Reading List", which takes the user out of the app. Native apps don't do that.
        webView.allowsLinkPreview = false

        // Edge swipe goes back through the Hub's history (React Router pushState
        // entries count), like a navigation controller.
        webView.allowsBackForwardNavigationGestures = true

        // Paint the app's own ground behind the web view so cold starts and
        // overscroll don't flash white in dark mode. Matches the iOS kit's grouped
        // background (#f2f2f7 light, #0a0c0f dark), which the Hub app screens use.
        let hubBackground = UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(red: 0x0a / 255, green: 0x0c / 255, blue: 0x0f / 255, alpha: 1)
                : UIColor(red: 0xf2 / 255, green: 0xf2 / 255, blue: 0xf7 / 255, alpha: 1)
        }
        view.backgroundColor = hubBackground
        webView.backgroundColor = hubBackground
        webView.scrollView.backgroundColor = hubBackground
    }
}

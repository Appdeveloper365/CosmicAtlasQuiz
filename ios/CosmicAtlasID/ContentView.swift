import SwiftUI
import WebKit

/// Full-screen WKWebView hosting the bundled single-file build
/// (cosmic-atlas-id.html). The game is fully offline and touch-ready,
/// so no native bridge is required.
struct ContentView: View {
    var body: some View {
        AtlasWebView()
            .ignoresSafeArea()
            .background(Color.black)
    }
}

struct AtlasWebView: UIViewRepresentable {
    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.preferences.isElementFullscreenEnabled = true

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.backgroundColor = .black
        webView.isOpaque = true

        // CSS env(safe-area-inset-*) owns safe-area layout so the 3D canvas
        // fills edge-to-edge while HUD chrome clears Dynamic Island / home bar.
        webView.scrollView.contentInsetAdjustmentBehavior = .never

        // The game drives its own touch handling (OrbitControls); disable
        // native scrolling/bounce so gestures reach the canvas.
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.alwaysBounceVertical = false
        webView.scrollView.alwaysBounceHorizontal = false
        webView.scrollView.maximumZoomScale = 1
        webView.scrollView.minimumZoomScale = 1

        // Long-press callouts would interfere with tap-to-identify.
        for gesture in webView.gestureRecognizers ?? [] {
            if gesture is UILongPressGestureRecognizer {
                gesture.isEnabled = false
            }
        }

        if let url = Bundle.main.url(forResource: "cosmic-atlas-id", withExtension: "html") {
            context.coordinator.bundleURL = url
            webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        } else {
            let label = UILabel()
            label.text = "cosmic-atlas-id.html missing from bundle"
            label.textColor = .white
            label.textAlignment = .center
            label.backgroundColor = .black
            label.frame = webView.bounds
            label.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            webView.addSubview(label)
        }
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate {
        var bundleURL: URL?

        func webView(_ webView: WKWebView,
                     decidePolicyFor navigationAction: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            if let url = navigationAction.request.url, url.isFileURL || url.scheme == "about" {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
            }
        }

        func webView(_ webView: WKWebView,
                     didFailProvisionalNavigation navigation: WKNavigation!,
                     withError error: Error) {
            NSLog("[CosmicAtlasID] provisional navigation failed: \(error.localizedDescription)")
        }

        func webView(_ webView: WKWebView,
                     didFail navigation: WKNavigation!,
                     withError error: Error) {
            NSLog("[CosmicAtlasID] navigation failed: \(error.localizedDescription)")
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            NSLog("[CosmicAtlasID] WebContent process terminated; reloading bundle.")
            if let url = bundleURL {
                webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
            }
        }
    }
}

#Preview {
    ContentView()
}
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

        // Loading overlay: the bundle is ~1.4 MB with inlined base64 textures,
        // so first paint can take a few seconds. Show a branded splash until
        // the page reports it is ready (see didFinish + COSMIC_READY hook),
        // with a safety timeout so it can never hang forever.
        let overlay = context.coordinator.makeLoadingOverlay()
        overlay.frame = webView.bounds
        overlay.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.addSubview(overlay)
        context.coordinator.loadingOverlay = overlay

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
        weak var loadingOverlay: UIView?

        // Builds the branded splash: starfield-dark backdrop, the ✦ mark,
        // title, and an indeterminate progress bar.
        func makeLoadingOverlay() -> UIView {
            let container = UIView()
            container.backgroundColor = UIColor(red: 0.043, green: 0.051, blue: 0.094, alpha: 1) // #0b0d18
            container.isUserInteractionEnabled = false

            let stack = UIStackView()
            stack.axis = .vertical
            stack.alignment = .center
            stack.spacing = 14
            stack.translatesAutoresizingMaskIntoConstraints = false
            container.addSubview(stack)

            let mark = UILabel()
            mark.text = "✦"
            mark.font = .systemFont(ofSize: 44, weight: .light)
            mark.textColor = UIColor(red: 0.435, green: 0.906, blue: 1.0, alpha: 1) // #6ee7ff

            let title = UILabel()
            title.text = "COSMIC ATLAS ID"
            title.font = .systemFont(ofSize: 20, weight: .semibold)
            title.textColor = .white
            title.textAlignment = .center

            let subtitle = UILabel()
            subtitle.text = "Preparing the atlas…"
            subtitle.font = .systemFont(ofSize: 13, weight: .regular)
            subtitle.textColor = UIColor.white.withAlphaComponent(0.55)
            subtitle.textAlignment = .center

            let spinner = UIActivityIndicatorView(style: .medium)
            spinner.color = UIColor(red: 0.435, green: 0.906, blue: 1.0, alpha: 1)
            spinner.startAnimating()

            stack.addArrangedSubview(mark)
            stack.addArrangedSubview(title)
            stack.addArrangedSubview(subtitle)
            stack.addArrangedSubview(spinner)

            NSLayoutConstraint.activate([
                stack.centerXAnchor.constraint(equalTo: container.centerXAnchor),
                stack.centerYAnchor.constraint(equalTo: container.centerYAnchor),
                stack.leadingAnchor.constraint(greaterThanOrEqualTo: container.leadingAnchor, constant: 32),
                stack.trailingAnchor.constraint(lessThanOrEqualTo: container.trailingAnchor, constant: -32)
            ])

            return container
        }

        // Fades out the splash overlay. Safe to call multiple times.
        func hideLoadingOverlay() {
            guard let overlay = loadingOverlay, overlay.superview != nil else { return }
            loadingOverlay = nil
            UIView.animate(withDuration: 0.35, animations: {
                overlay.alpha = 0
            }, completion: { _ in
                overlay.removeFromSuperview()
            })
        }

        func webView(_ webView: WKWebView,
                     decidePolicyFor navigationAction: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            if let url = navigationAction.request.url, url.isFileURL || url.scheme == "about" {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            // The HTML signals readiness via window.__COSMIC_READY__ (set by
            // game.js once the engine renders its first frame). Poll for it,
            // with a safety timeout so the splash can never hang forever.
            startReadyPolling(webView)
        }

        private var pollCount = 0
        private let maxPolls = 40 // 40 * 0.25s = 10s safety cap

        private func startReadyPolling(_ webView: WKWebView) {
            pollCount = 0
            pollReady(webView)
        }

        private func pollReady(_ webView: WKWebView) {
            pollCount += 1
            webView.evaluateJavaScript("window.__COSMIC_READY__ === true") { [weak self] result, _ in
                guard let self = self else { return }
                if let ready = result as? Bool, ready {
                    DispatchQueue.main.async { self.hideLoadingOverlay() }
                    return
                }
                if self.pollCount >= self.maxPolls {
                    // Safety net: hide anyway so the app is never stuck.
                    DispatchQueue.main.async { self.hideLoadingOverlay() }
                    return
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                    self.pollReady(webView)
                }
            }
        }

        func webView(_ webView: WKWebView,
                     didFailProvisionalNavigation navigation: WKNavigation!,
                     withError error: Error) {
            NSLog("[CosmicAtlasID] provisional navigation failed: \(error.localizedDescription)")
            hideLoadingOverlay()
        }

        func webView(_ webView: WKWebView,
                     didFail navigation: WKNavigation!,
                     withError error: Error) {
            NSLog("[CosmicAtlasID] navigation failed: \(error.localizedDescription)")
            hideLoadingOverlay()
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
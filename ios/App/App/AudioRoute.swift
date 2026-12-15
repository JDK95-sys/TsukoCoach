import AVFoundation
import Capacitor
import UIKit

// Keeps Tsuko's voice on the loudspeaker during a call. WebKit configures its own audio session
// when the page captures the microphone, and on some iPhones that lands on the earpiece. This
// session mixes with WebKit's, so activating it never interrupts the call, and steers the shared
// route back to the speaker whenever iOS puts it on the receiver with nothing else connected.
// Headphones, Bluetooth, CarPlay, AirPlay and wired outputs are the person's choice and are left alone.
@objc(AudioRoutePlugin)
public class AudioRoutePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AudioRoutePlugin"
    public let jsName = "AudioRoute"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "preferSpeaker", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "releaseSpeaker", returnType: CAPPluginReturnPromise),
    ]
    private var observers: [NSObjectProtocol] = []
    private var preferring = false
    // Outputs that must be left alone: the person chose them.
    private let external: [AVAudioSession.Port] = [
        .headphones, .bluetoothA2DP, .bluetoothHFP, .bluetoothLE, .carAudio, .airPlay, .usbAudio, .lineOut, .HDMI,
    ]

    // Called once iOS has granted the microphone, so this never adds a second permission prompt.
    @objc func preferSpeaker(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            do {
                try self.configure()
                self.preferring = true
                self.observe()
                self.steer()
                call.resolve(["outputs": self.outputs()])
            } catch {
                call.reject("The audio session could not be configured", "AUDIO_SESSION", error)
            }
        }
    }

    @objc func releaseSpeaker(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.preferring = false
            self.stopObserving()
            let session = AVAudioSession.sharedInstance()
            try? session.overrideOutputAudioPort(.none)
            try? session.setActive(false, options: [.notifyOthersOnDeactivation])
            call.resolve()
        }
    }

    // playAndRecord is the only category that allows overrideOutputAudioPort and defaultToSpeaker.
    // The videoChat mode adds Bluetooth hands-free routes by itself, so that option is not named here
    // (its Swift name changed in the iOS 26 SDK). mixWithOthers keeps WebKit's session running.
    private func configure() throws {
        let session = AVAudioSession.sharedInstance()
        let options: AVAudioSession.CategoryOptions = [.defaultToSpeaker, .allowBluetoothA2DP, .mixWithOthers]
        try session.setCategory(.playAndRecord, mode: .videoChat, options: options)
        try session.setActive(true)
    }

    // Only when the route is the receiver and nothing external is connected.
    private func steer() {
        guard preferring else { return }
        let session = AVAudioSession.sharedInstance()
        let ports = session.currentRoute.outputs.map { $0.portType }
        guard ports.contains(.builtInReceiver) else { return }
        guard !ports.contains(where: { external.contains($0) }) else { return }
        try? session.overrideOutputAudioPort(.speaker)
    }

    private func observe() {
        guard observers.isEmpty else { return }
        let center = NotificationCenter.default
        let session = AVAudioSession.sharedInstance()
        // The system posts route changes on a secondary thread; the main queue serialises them with the calls above.
        observers.append(center.addObserver(forName: AVAudioSession.routeChangeNotification, object: session, queue: .main) { [weak self] _ in
            self?.steer()
        })
        observers.append(center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: session, queue: .main) { [weak self] _ in
            self?.reapply()
        })
        observers.append(center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.reapply()
        })
    }

    // After a media server reset or a phone call the category and the override are gone.
    private func reapply() {
        guard preferring else { return }
        try? configure()
        steer()
    }

    private func stopObserving() {
        for observer in observers {
            NotificationCenter.default.removeObserver(observer)
        }
        observers = []
    }

    private func outputs() -> [String] {
        return AVAudioSession.sharedInstance().currentRoute.outputs.map { $0.portType.rawValue }
    }
}

// The storyboard and SceneDelegate create this controller instead of CAPBridgeViewController,
// so the plugin is registered before the web app loads.
class TsukoViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(AudioRoutePlugin())
    }
}

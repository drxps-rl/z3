import AppKit
import AVFoundation
import AVKit
import Foundation

/// Plays one audio URL through AVPlayer and hosts the system AirPlay picker.
///
/// The picker is the same one Control Center uses: tick This Mac and any number
/// of HomePods, Apple TVs or other receivers, and they all play together. Zeta's
/// own player keeps the clock and stays audible on this Mac; this player only
/// exists so the extra speakers have something to receive.
///
/// Commands arrive as one JSON object per line on stdin; state goes out as one
/// JSON object per line on stdout.

final class AirPlay: NSObject, AVRoutePickerViewDelegate {
    private let player = AVPlayer()
    private var statusObservation: NSKeyValueObservation?
    private var externalObservation: NSKeyValueObservation?
    private var timeObserver: Any?
    private var endObserver: NSObjectProtocol?
    private var panel: NSPanel?
    private var picker: AVRoutePickerView?
    private var activeURL: String?
    private var loaded = false

    func start() {
        player.allowsExternalPlayback = true
        player.automaticallyWaitsToMinimizeStalling = true

        statusObservation = player.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
            self?.emitState()
        }
        // Zeta's own player is already audible on this Mac. This copy only
        // exists for AirPlay receivers, so keep it silent until one is in use;
        // otherwise opening the picker would play the song twice here.
        externalObservation = player.observe(\.isExternalPlaybackActive, options: [.initial, .new]) { [weak self] player, _ in
            player.isMuted = !player.isExternalPlaybackActive
            self?.emitState()
        }
        timeObserver = player.addPeriodicTimeObserver(
            forInterval: CMTime(seconds: 0.5, preferredTimescale: 600),
            queue: .main
        ) { [weak self] _ in
            self?.emitState()
        }
        endObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: nil,
            queue: .main
        ) { [weak self] note in
            guard let self, let item = note.object as? AVPlayerItem, item == self.player.currentItem else { return }
            self.send(["type": "ended"])
            self.emitState()
        }

        // readLine() returns nil immediately when nobody is attached to stdin
        // yet (and it fights the debugger). Read the pipe explicitly instead.
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let input = FileHandle.standardInput
            var buffer = ""
            while true {
                let chunk = input.availableData
                if chunk.isEmpty { break }
                buffer += String(decoding: chunk, as: UTF8.self)
                while let newline = buffer.firstIndex(of: "\n") {
                    let line = String(buffer[..<newline])
                    buffer = String(buffer[buffer.index(after: newline)...])
                    guard let data = line.data(using: .utf8),
                          let command = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                          let type = command["type"] as? String
                    else { continue }
                    DispatchQueue.main.async { self?.handle(type, command) }
                }
            }
            DispatchQueue.main.async { NSApp.terminate(nil) }
        }
        send(["type": "ready"])
    }

    private func handle(_ type: String, _ command: [String: Any]) {
        switch type {
        case "load":
            load(command)
        case "play":
            player.play()
        case "pause":
            player.pause()
        case "seek":
            seek(seconds(command["seconds"]))
        case "volume":
            player.volume = max(0, min(1, floatValue(command["volume"])))
            emitState()
        case "showPicker":
            showPicker(command)
        case "hidePicker":
            panel?.orderOut(nil)
        case "stop":
            stop()
        default:
            break
        }
    }

    private func load(_ command: [String: Any]) {
        guard let raw = command["url"] as? String, let url = URL(string: raw) else {
            send(["type": "error", "message": "Missing audio URL."])
            return
        }
        let start = seconds(command["position"])
        activeURL = raw
        loaded = false
        let item = AVPlayerItem(url: url)
        item.preferredForwardBufferDuration = 8
        player.replaceCurrentItem(with: item)
        player.volume = max(0, min(1, floatValue(command["volume"], fallback: 1)))
        seek(start) { [weak self] in
            guard let self else { return }
            self.loaded = true
            if command["paused"] as? Bool == true {
                self.player.pause()
            } else {
                self.player.play()
            }
            self.emitState()
        }
    }

    private func seek(_ position: Double, done: (() -> Void)? = nil) {
        let time = CMTime(seconds: max(0, position), preferredTimescale: 600)
        player.seek(to: time, toleranceBefore: .zero, toleranceAfter: .zero) { _ in
            DispatchQueue.main.async { done?() }
        }
    }

    private func stop() {
        player.pause()
        player.replaceCurrentItem(with: nil)
        activeURL = nil
        loaded = false
        panel?.orderOut(nil)
        emitState()
    }

    /// The system picker is an NSView, so it has to live in a real window.
    /// The panel is parked on the AirPlay button the user clicked (screen
    /// coordinates arrive from the renderer) and then that button is clicked
    /// in code, so the speaker list opens right there.
    private func showPicker(_ command: [String: Any]) {
        let picker = self.picker ?? AVRoutePickerView(frame: NSRect(x: 6, y: 6, width: 28, height: 28))
        picker.delegate = self
        picker.isRoutePickerButtonBordered = false
        self.picker = picker

        let panel = self.panel ?? NSPanel(
            contentRect: NSRect(x: 0, y: 0, width: 40, height: 40),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.level = .popUpMenu
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.hidesOnDeactivate = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient]
        if panel.contentView?.subviews.contains(picker) != true {
            panel.contentView = NSView(frame: panel.frame)
            panel.contentView?.addSubview(picker)
        }
        self.panel = panel

        if let screen = NSScreen.main {
            let x = CGFloat(floatValue(command["x"]))
            let y = CGFloat(floatValue(command["y"]))
            // Already screen coordinates from the renderer. Without them, park
            // the picker at the top-right where the menu bar's AirPlay lives.
            let origin = (x > 0 || y > 0)
                ? NSPoint(x: x, y: y)
                : NSPoint(x: screen.visibleFrame.maxX - 36, y: screen.visibleFrame.maxY - 48)
            panel.setFrameOrigin(origin)
        }
        panel.orderFrontRegardless()
        if let button = picker.subviews.compactMap({ $0 as? NSButton }).first {
            button.performClick(nil)
        }
    }

    func routePickerViewWillBeginPresentingRoutes(_ routePickerView: AVRoutePickerView) {
        send(["type": "picker", "open": true])
    }

    func routePickerViewDidEndPresentingRoutes(_ routePickerView: AVRoutePickerView) {
        panel?.orderOut(nil)
        send(["type": "picker", "open": false])
        emitState()
    }

    private func emitState() {
        let item = player.currentItem
        let duration = item?.duration.seconds ?? 0
        let status: String
        switch player.timeControlStatus {
        case .playing: status = "playing"
        case .waitingToPlayAtSpecifiedRate: status = "waiting"
        default: status = "paused"
        }
        var message: [String: Any] = [
            "type": "state",
            "active": activeURL != nil,
            "status": status,
            "external": player.isExternalPlaybackActive,
            "group": player.isExternalPlaybackActive,
            "position": finite(player.currentTime().seconds),
            "duration": finite(duration),
            "volume": player.volume,
            "loaded": loaded,
        ]
        if let error = item?.error?.localizedDescription {
            message["error"] = error
        }
        send(message)
    }

    private func send(_ message: [String: Any]) {
        guard JSONSerialization.isValidJSONObject(message),
              let data = try? JSONSerialization.data(withJSONObject: message),
              let line = String(data: data, encoding: .utf8)
        else { return }
        print(line)
        fflush(stdout)
    }

    private func seconds(_ value: Any?) -> Double {
        let number = (value as? NSNumber)?.doubleValue ?? 0
        return number.isFinite ? number : 0
    }

    private func floatValue(_ value: Any?, fallback: Float = 0) -> Float {
        let number = (value as? NSNumber)?.floatValue ?? fallback
        return number.isFinite ? number : fallback
    }

    private func finite(_ value: Double) -> Double {
        value.isFinite ? value : 0
    }
}

@main
struct AirPlayMain {
    static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        let airplay = AirPlay()
        DispatchQueue.main.async { airplay.start() }
        app.run()
    }
}

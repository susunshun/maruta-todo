import AppKit
import ImageIO
import SQLite3

private let hideRequest = Notification.Name("local.maruta.todo.pets.hide")
private let visibilityFile = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("Maruta Pets/visibility.json")

struct AgentList: Decodable {
    struct Result: Decodable {
        struct Agent: Decodable, Equatable {
            let state: String
            let title, agent, repo, workspace, orcaSessionId, paneKey, worktreeId: String?
        }
        let agents: [Agent]
        let truncated: Bool
    }
    let result: Result
}

struct WorktreeSummary: Decodable {
    struct Result: Decodable {
        struct Worktree: Decodable {
            struct Pane: Decodable {
                let paneKey, state, orcaSessionId: String?
                let stateStartedAt: Int64?
            }
            let agents: [Pane]
        }
        let worktrees: [Worktree]
        let truncated: Bool
        let totalCount: Int
    }
    let result: Result
}

struct ReadState: Decodable {
    let acknowledgedAgentsByPaneKey: [String: Int64]?
    let activityClearedAtByPaneKey: [String: Int64]?

    func isUnread(_ key: String, since start: Int64) -> Bool {
        start > max(acknowledgedAgentsByPaneKey?[key] ?? 0, activityClearedAtByPaneKey?[key] ?? 0)
    }

    // Orca's CLI exposes workspace unread flags. Pane acknowledgements live in the active profile.
    static func load() throws -> ReadState {
        let root = ProcessInfo.processInfo.environment["ORCA_USER_DATA_PATH"].map { URL(fileURLWithPath: $0) }
            ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("orca")
        struct ProfileIndex: Decodable { let activeProfileId: String }
        let index = try JSONDecoder().decode(ProfileIndex.self, from: Data(contentsOf: root.appendingPathComponent("orca-profile-index.json")))
        let path = root.appendingPathComponent("profiles").appendingPathComponent(index.activeProfileId)
            .appendingPathComponent("profile-state.db").path
        var db: OpaquePointer?
        defer { sqlite3_close(db) }
        guard sqlite3_open_v2(path, &db, SQLITE_OPEN_READONLY, nil) == SQLITE_OK else { throw CocoaError(.fileReadUnknown) }
        var query: OpaquePointer?
        defer { sqlite3_finalize(query) }
        guard sqlite3_prepare_v2(db, "SELECT payload FROM profile_state_documents WHERE domain='ui'", -1, &query, nil) == SQLITE_OK,
              sqlite3_step(query) == SQLITE_ROW, let bytes = sqlite3_column_blob(query, 0) else { throw CocoaError(.fileReadUnknown) }
        return try JSONDecoder().decode(Self.self, from: Data(bytes: bytes, count: Int(sqlite3_column_bytes(query, 0))))
    }
}

struct Activity {
    let label: String
    let color: NSColor
    var working = false
    var attention = false

    var sessions: [AgentList.Result.Agent] = []
    var listNotice: String? = "接続中…"

    var unreadBadge: String?

    static let offline = Activity(label: "Orca 接続待ち", color: .lightGray, listNotice: "Orca に接続できません")

    static func fetch<T: Decodable>(_ type: T.Type, _ arguments: [String]) throws -> T {
        let process = Process()
        let path = ProcessInfo.processInfo.environment["ORCA_CLI_COMMAND"]
            ?? "/Applications/Orca.app/Contents/Resources/bin/orca"
        process.executableURL = URL(fileURLWithPath: path)
        process.arguments = arguments + [ "--environment", "local", "--json"]
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = FileHandle.nullDevice
        try process.run()
        let timeout = DispatchWorkItem { if process.isRunning { process.terminate() } }
        DispatchQueue.global().asyncAfter(deadline: .now() + 10, execute: timeout)
        defer { timeout.cancel() }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else { throw CocoaError(.fileReadUnknown) }
        return try JSONDecoder().decode(type, from: data)
    }

    static func unreadCompletions(_ completed: [AgentList.Result.Agent]) throws -> [AgentList.Result.Agent] {
        guard !completed.isEmpty else { return [] }
        let args = ["worktree", "ps"]
        var summary = try fetch(WorktreeSummary.self, args).result
        if summary.truncated {
            summary = try fetch(WorktreeSummary.self, args + ["--limit", String(summary.totalCount)]).result
        }
        let readState = try ReadState.load()
        let unreadIDs = Set(summary.worktrees.flatMap(\.agents).compactMap { pane -> String? in
            guard pane.state == "done", let key = pane.paneKey, let start = pane.stateStartedAt,
                  readState.isUnread(key, since: start) else { return nil }
            return pane.orcaSessionId
        })
        return completed.filter { $0.orcaSessionId.map(unreadIDs.contains) == true }
    }

    static func read() -> Activity {
        do {
            let result = try fetch(AgentList.self, ["agent", "list"]).result
            let groups = Dictionary(grouping: result.agents, by: \.state)
            var sessions = groups["working"] ?? []
            var notice = result.truncated ? "取得できたセッションのみ表示しています" : nil
            var unreadKnown = true
            do {
                sessions += try unreadCompletions(groups["done"] ?? [])
            } catch {
                unreadKnown = false
                notice = "完了セッションの未読状態を取得できません"
            }
            let unread = sessions.count - (groups["working"]?.count ?? 0)
            let badge = unreadKnown && unread > 0 ? String(unread) + (result.truncated ? "+" : "") : nil
            for (state, label, color) in [("blocked", "ブロック中", NSColor.systemOrange),
                                         ("waiting", "入力待ち", .systemYellow),
                                         ("working", "作業中", .systemMint)] {
                if let count = groups[state]?.count {
                    return Activity(label: "\(label)  \(count)\(result.truncated ? "+" : "")",
                                    color: color, working: state == "working", attention: state != "working",
                                    sessions: sessions, listNotice: notice, unreadBadge: badge)
                }
            }
            if !sessions.isEmpty {
                return Activity(label: "完了・未読  \(sessions.count)", color: .systemBlue, sessions: sessions, listNotice: notice, unreadBadge: badge)
            }
            return Activity(label: result.truncated ? "一部のみ取得" : "ひと休み", color: .lightGray, sessions: sessions, listNotice: notice, unreadBadge: badge)
        } catch { return .offline }
    }
}

private enum PetStyle: String, CaseIterable {
    case classic = "dog"
    case silver
    var title: String { self == .classic ? "いつもの犬" : "銀色のドット犬" }
}

final class PetView: NSView {
    var activity = Activity(label: "接続中", color: .lightGray) {
        didSet {
            if oldValue.working != activity.working {
                tick = 0
                pose = .rest
                needsDisplay = true
            }
        }
    }
    static let displaySize = NSSize(width: 96, height: 112)
    private enum Pose: String, CaseIterable {
        case rest, blink, lift, wave
    }
    fileprivate var style = PetStyle(rawValue: UserDefaults.standard.string(forKey: "marutaPetStyle") ?? "") ?? .classic {
        didSet {
            UserDefaults.standard.set(style.rawValue, forKey: "marutaPetStyle")
            needsDisplay = true
        }
    }
    private let frames = Dictionary(uniqueKeysWithValues: PetStyle.allCases.map { style in
        (style, Dictionary(uniqueKeysWithValues: Pose.allCases.map { pose in
            let url = Bundle.main.url(forResource: style.rawValue + "-" + pose.rawValue, withExtension: "png")!
            let source = CGImageSourceCreateWithURL(url as CFURL, nil)!
            return (pose, CGImageSourceCreateImageAtIndex(source, 0, nil)!)
        }))
    })
    private var pose = Pose.rest
    private var tick = 0

    private static let lapFrames = 16
    // Hold both the sprite and its screen position for two timer ticks.
    private static let ticksPerFrame = 2
    private var runFrame: Int { tick / Self.ticksPerFrame }
    private static let stride: [Pose] = [.rest, .lift, .wave, .lift]
    private var running: Bool {
        activity.working && !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    }

    func advanceFrame() {
        let previousPose = pose
        let previousTick = tick
        if running {
            tick = (tick + 1) % (Self.lapFrames * Self.ticksPerFrame)
            pose = Self.stride[runFrame % Self.stride.count]
        } else if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            tick = 0
            pose = .rest
        } else {
            tick = (tick + 1) % 50
            pose = tick == 49 ? .blink : .rest
        }
        if (running && tick % Self.ticksPerFrame == 0) || previousPose != pose || (previousTick != 0 && tick == 0) {
            needsDisplay = true
        }
    }

    var onToggle: (() -> Void)?
    var onDrag: (() -> Void)?
    var onDragEnd: (() -> Void)?
    private var press: NSEvent?
    override var mouseDownCanMoveWindow: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) { press = event }
    override func mouseDragged(with event: NSEvent) {
        guard let start = press else { return }
        let a = start.locationInWindow, b = event.locationInWindow
        guard hypot(a.x-b.x, a.y-b.y) >= 3 else { return }
        press = nil
        onDrag?()
        window?.performDrag(with: event)
        onDragEnd?()
    }
    override func mouseUp(with event: NSEvent) {
        if press != nil { onToggle?() }
        press = nil
    }
    override func rightMouseDown(with event: NSEvent) {
        if let menu = menu { NSMenu.popUpContextMenu(menu, with: event, for: self) }
    }
    override func draw(_ dirtyRect: NSRect) {
        var frame = style == .silver
            ? NSRect(x: bounds.midX - 48, y: 0, width: 96, height: 96)
            : NSRect(x: bounds.midX - 32, y: 3, width: 64, height: 102)
        if let image = frames[style]?[pose],
           let context = NSGraphicsContext.current?.cgContext {
            context.saveGState()
            context.interpolationQuality = .none
            context.setShouldAntialias(false)
            if running {
                let angle = CGFloat(runFrame) * 2 * .pi / CGFloat(Self.lapFrames)
                let width = (frame.width * 0.70).rounded()
                let height = (frame.height * 0.70).rounded()
                let radius = (bounds.width - width) / 2
                let hop = CGFloat([0, 2, 4, 1][runFrame % Self.stride.count])
                let x = bounds.midX + radius * sin(angle) - width / 2
                let y = bounds.midY - height / 2 + 10 * cos(angle) + hop
                frame = NSRect(x: x.rounded(), y: y.rounded(), width: width, height: height)
                if cos(angle) < 0 {
                    context.translateBy(x: 2 * frame.midX, y: 0)
                    context.scaleBy(x: -1, y: 1)
                }
            }
            context.draw(image, in: frame)
            context.restoreGState()
        }
        if activity.attention {
            ("!" as NSString).draw(at: NSPoint(x: 7, y: bounds.maxY-28), withAttributes: [
                .font: NSFont.boldSystemFont(ofSize: 16), .foregroundColor: activity.color])
        }
        guard let badge = activity.unreadBadge else { return }
        let text = badge as NSString
        let attributes: [NSAttributedString.Key: Any] = [
            .font: NSFont.monospacedDigitSystemFont(ofSize: 11, weight: .bold),
            .foregroundColor: NSColor(srgbRed: 0.27, green: 0.2, blue: 0.08, alpha: 1)]
        let size = text.size(withAttributes: attributes)
        let width = max(18, ceil(size.width) + 8)
        let rect = NSRect(x: bounds.maxX-width-7, y: bounds.maxY-20, width: width, height: 18)
        NSColor(srgbRed: 0.96, green: 0.77, blue: 0.48, alpha: 1).setFill()
        NSBezierPath(roundedRect: rect, xRadius: 9, yRadius: 9).fill()
        text.draw(at: NSPoint(x: rect.midX-size.width/2, y: rect.midY-size.height/2), withAttributes: attributes)
    }
}

private final class SessionRow: NSButton {
    var session: AgentList.Result.Agent?
}

final class Companion: NSObject, NSApplicationDelegate {
    let pet = PetView(frame: NSRect(origin: .zero, size: PetView.displaySize))
    var panel: NSPanel!
    var item: NSStatusItem!
    let list = NSPopover()
    let rowsView = NSView()
    private var displayedSessions: [AgentList.Result.Agent]?
    private var displayedNotice: String?
    private var displayedAttention: String?
    private var navigationMessage: String?
    private var navigating = false
    var polling = false

    func configureList() {
        let controller = NSViewController()
        let body = NSView(frame: NSRect(x: 0, y: 0, width: 300, height: 120))
        body.autoresizingMask = [.width, .height]
        let hide = NSButton(image: NSImage(systemSymbolName: "eye.slash", accessibilityDescription: "Petsを非表示")!, target: self, action: #selector(hidePet))
        hide.toolTip = "Petsを非表示"
        hide.isBordered = false
        hide.frame = NSRect(x: 262, y: 88, width: 28, height: 26)
        hide.autoresizingMask = [.minYMargin]
        body.addSubview(hide)
        let heading = NSTextField(labelWithString: "セッション一覧")
        heading.font = .boldSystemFont(ofSize: 14)
        heading.frame = NSRect(x: 14, y: 92, width: 240, height: 19)
        heading.autoresizingMask = [.minYMargin]
        body.addSubview(heading)
        let scroll = NSScrollView(frame: NSRect(x: 12, y: 8, width: 276, height: 76))
        scroll.autoresizingMask = [.height]
        scroll.hasVerticalScroller = true
        scroll.autohidesScrollers = true
        scroll.drawsBackground = false
        scroll.documentView = rowsView
        body.addSubview(scroll)
        if #available(macOS 26.0, *) {
            let glass = NSGlassEffectView(frame: body.frame)
            glass.style = .regular
            glass.cornerRadius = 16
            glass.contentView = body
            controller.view = glass
        } else {
            let blur = NSVisualEffectView(frame: body.frame)
            blur.material = .popover
            blur.blendingMode = .behindWindow
            blur.state = .active
            blur.addSubview(body)
            controller.view = blur
        }
        list.contentViewController = controller
        list.animates = false
        pet.toolTip = "クリックでセッション一覧を開閉"
        pet.onToggle = { [weak self] in self?.toggleList() }
        pet.onDragEnd = { [weak self] in self?.keepOnScreen() }
        pet.onDrag = { [weak self] in self?.list.close() }
    }

    func updateList() {
        let activity = pet.activity
        let notice = [activity.listNotice, navigationMessage].compactMap { $0 }.joined(separator: "\n")
        let attention = activity.attention ? activity.label : nil
        guard displayedSessions != activity.sessions || displayedNotice != notice || displayedAttention != attention else { return }
        displayedSessions = activity.sessions
        displayedNotice = notice
        displayedAttention = attention
        rowsView.subviews.forEach { $0.removeFromSuperview() }
        let width: CGFloat = 254
        var entries: [(NSView, CGFloat)] = []
        func label(_ text: String, color: NSColor) {
            let field = NSTextField(wrappingLabelWithString: text)
            field.font = .systemFont(ofSize: 12, weight: .semibold)
            field.textColor = color
            let height = field.cell!.cellSize(forBounds: NSRect(x: 0, y: 0, width: width, height: 1000)).height
            entries.append((field, ceil(height) + 5))
        }
        if let attention { label(attention, color: activity.color) }
        for (state, name, color) in [("working", "作業中", NSColor.systemTeal), ("done", "完了・未読", .systemPurple)] {
            let sessions = activity.sessions.filter { $0.state == state }
            guard !sessions.isEmpty else { continue }
            label("\(name)  \(sessions.count)", color: color)
            for session in sessions {
                let title = [session.title, session.orcaSessionId, session.agent].compactMap { $0 }.first { !$0.isEmpty } ?? "名称未設定"
                let subtitle = [session.agent, session.repo, session.workspace].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
                let row = SessionRow()
                row.session = session
                row.isBordered = false
                row.alignment = .left
                row.cell?.wraps = true
                let text = NSMutableAttributedString(string: title, attributes: [.font: NSFont.systemFont(ofSize: 13, weight: .medium), .foregroundColor: NSColor.labelColor])
                if !subtitle.isEmpty {
                    text.append(NSAttributedString(string: "\n" + subtitle, attributes: [.font: NSFont.systemFont(ofSize: 11), .foregroundColor: NSColor.secondaryLabelColor]))
                }
                row.attributedTitle = text
                row.target = self
                row.action = #selector(openSession(_:))
                row.isEnabled = session.orcaSessionId != nil
                row.toolTip = "Orca で「\(title)」を開く"
                row.setAccessibilityLabel(row.toolTip)
                let size = text.boundingRect(with: NSSize(width: width-14, height: 1000), options: [.usesLineFragmentOrigin, .usesFontLeading])
                entries.append((row, ceil(size.height) + 10))
            }
        }
        if !notice.isEmpty { label(notice, color: .secondaryLabelColor) }
        if entries.isEmpty { label("作業中・未読の完了セッションはありません", color: .secondaryLabelColor) }
        let height = entries.reduce(CGFloat.zero) { $0 + $1.1 }
        rowsView.setFrameSize(NSSize(width: width+4, height: height))
        var y = height
        for (view, h) in entries {
            y -= h
            view.frame = NSRect(x: 4, y: y, width: width, height: h)
            rowsView.addSubview(view)
        }
        list.contentSize = NSSize(width: 300, height: min(320, max(74, height + 52)))
    }

    @objc private func openSession(_ row: SessionRow) {
        guard !navigating, let session = row.session, let id = session.orcaSessionId else { return }
        guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: "com.stablyai.orca").first,
              let contents = app.bundleURL?.appendingPathComponent("Contents"),
              let helper = Bundle.main.url(forResource: "open-session", withExtension: "cjs") else {
            navigationMessage = "Orca を起動してから、もう一度クリックしてください。"
            updateList()
            return
        }
        navigating = true
        navigationMessage = nil
        let process = Process()
        process.executableURL = contents.appendingPathComponent("Helpers/Orca Agents.app/Contents/MacOS/Orca Agents")
        process.arguments = [helper.path, contents.path, id, session.paneKey ?? "", session.worktreeId ?? ""]
        process.standardError = FileHandle.nullDevice
        func finish(_ success: Bool) {
            navigating = false
            if success {
                closeList()
                app.activate()
            } else {
                navigationMessage = "セッションを開けませんでした。Orca のタブを確認してください。"
                updateList()
            }
        }
        process.terminationHandler = { task in
            DispatchQueue.main.async { finish(task.terminationStatus == 0) }
        }
        do { try process.run() } catch { finish(false) }
    }

    @objc func closeList() { list.close() }

    @objc func keepOnScreen() {
        guard let screen = panel.screen ?? NSScreen.main else { return }
        let area = screen.visibleFrame
        let y = min(max(panel.frame.minY, area.minY), area.maxY-panel.frame.height)
        let x = min(max(panel.frame.minX, area.minX), area.maxX-panel.frame.width)
        panel.setFrameOrigin(NSPoint(x: x, y: y))
    }

    func toggleList() {
        if list.isShown { list.close(); return }
        navigationMessage = nil
        updateList()
        rowsView.scroll(NSPoint(x: 0, y: rowsView.bounds.maxY))
        list.show(relativeTo: pet.bounds, of: pet, preferredEdge: .maxY)
        poll()
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        panel = NSPanel(contentRect: pet.bounds, styleMask: [.borderless, .nonactivatingPanel],
                        backing: .buffered, defer: false)
        panel.contentView = pet
        panel.backgroundColor = .clear
        panel.isOpaque = false
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        configureList()
        if let screen = NSScreen.main?.visibleFrame {
            panel.setFrameOrigin(NSPoint(x: screen.maxX-pet.frame.width-20, y: screen.minY+16))
        }
        panel.setFrameAutosaveName("MarutaWhaleBubblePosition")
        panel.setContentSize(PetView.displaySize)
        keepOnScreen()
        NotificationCenter.default.addObserver(self, selector: #selector(keepOnScreen), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        DistributedNotificationCenter.default().addObserver(self, selector: #selector(receiveHideRequest(_:)), name: hideRequest, object: Bundle.main.bundlePath)
        panel.orderFrontRegardless()
        publishVisibility()
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = NSImage(systemSymbolName: "water.waves", accessibilityDescription: "Maruta Pets")
        let menu = NSMenu()
        let toggle = menu.addItem(withTitle: "犬を隠す", action: #selector(togglePet(_:)), keyEquivalent: "")
        toggle.target = self
        let choose = menu.addItem(withTitle: "Petsを選ぶ", action: nil, keyEquivalent: "")
        let styles = NSMenu()
        for style in PetStyle.allCases {
            let option = styles.addItem(withTitle: style.title, action: #selector(selectStyle(_:)), keyEquivalent: "")
            option.target = self
            option.representedObject = style.rawValue
            option.state = style == pet.style ? .on : .off
        }
        choose.submenu = styles
        menu.addItem(.separator())
        menu.addItem(withTitle: "Maruta Pets を終了", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        item.menu = menu
        pet.menu = menu
        poll()
        Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { _ in self.poll() }
        Timer.scheduledTimer(withTimeInterval: 1.0 / 12.0, repeats: true) { _ in
            if self.panel.isVisible {
                self.pet.advanceFrame()
            }
        }
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        setVisible(true)
        return true
    }
    private func publishVisibility() {
        do {
            try FileManager.default.createDirectory(at: visibilityFile.deletingLastPathComponent(), withIntermediateDirectories: true)
            let data = try JSONSerialization.data(withJSONObject: ["visible": panel.isVisible, "pid": ProcessInfo.processInfo.processIdentifier, "bundle": Bundle.main.bundlePath])
            try data.write(to: visibilityFile, options: .atomic)
        } catch { NSLog("Maruta Pets visibility: %@", error.localizedDescription) }
    }
    private func setVisible(_ visible: Bool) {
        if visible {
            keepOnScreen()
            panel.orderFrontRegardless()
        } else {
            list.close()
            panel.orderOut(nil)
        }
        pet.menu?.items.first?.title = visible ? "犬を隠す" : "犬を表示"
        publishVisibility()
    }
    func applicationWillTerminate(_ notification: Notification) {
        panel.orderOut(nil)
        publishVisibility()
    }
    @objc private func receiveHideRequest(_ notification: Notification) { hidePet() }
    @objc private func selectStyle(_ sender: NSMenuItem) {
        guard let key = sender.representedObject as? String, let style = PetStyle(rawValue: key) else { return }
        pet.style = style
        for option in sender.menu?.items ?? [] { option.state = option === sender ? .on : .off }
    }
    @objc func hidePet() { setVisible(false) }
    @objc func togglePet(_ sender: NSMenuItem) { setVisible(!panel.isVisible) }
    func poll() {
        guard !polling else { return }
        polling = true
        DispatchQueue.global(qos: .utility).async {
            let activity = Activity.read()
            DispatchQueue.main.async {
                self.pet.activity = activity
                if self.list.isShown { self.updateList() }
                self.pet.needsDisplay = true
                let badgeHint = activity.unreadBadge.map { "　未読 \($0)件" } ?? ""
                self.pet.toolTip = "\(activity.label)\(badgeHint)\nクリックで一覧を開閉"
                self.item.button?.toolTip = self.pet.toolTip
                self.polling = false
            }
        }
    }
}

if CommandLine.arguments.dropFirst().first == "--hide" {
    DistributedNotificationCenter.default().postNotificationName(hideRequest, object: Bundle.main.bundlePath, userInfo: nil, deliverImmediately: true)
    exit(0)
}

let application = NSApplication.shared
let companion = Companion()
application.setActivationPolicy(.accessory)
application.delegate = companion
application.run()

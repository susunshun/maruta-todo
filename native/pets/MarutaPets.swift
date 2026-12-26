import AppKit
import ImageIO

private let hideRequest = Notification.Name("local.maruta.todo.pets.hide")
private let visibilityFile = ProcessInfo.processInfo.environment["MARUTA_PETS_VISIBILITY_FILE"].map { URL(fileURLWithPath:$0) } ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("Maruta Pets/visibility.json")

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
            tick = 0
            pose = .rest
            UserDefaults.standard.set(style.rawValue, forKey: "marutaPetStyle")
            needsDisplay = true
        }
    }
    private let classicFrames = Dictionary(uniqueKeysWithValues: Pose.allCases.map { pose in
        let url = Bundle.main.url(forResource: "dog-" + pose.rawValue, withExtension: "png")!
        let source = CGImageSourceCreateWithURL(url as CFURL, nil)!
        return (pose, CGImageSourceCreateImageAtIndex(source, 0, nil)!)
    })
    private let jumpFrames: [CGImage] = {
        let url = Bundle.main.url(forResource: "silver-jump", withExtension: "gif")!
        let source = CGImageSourceCreateWithURL(url as CFURL, nil)!
        return (0..<CGImageSourceGetCount(source)).map { CGImageSourceCreateImageAtIndex(source, $0, nil)! }
    }()
    private var jumping: Bool { style == .silver && celebrating }
    // All eight frames in silver-jump.gif have a 140 ms delay.
    var frameInterval: TimeInterval { jumping ? 0.14 : 1.0 / 12.0 }
    private var pose = Pose.rest
    private var tick = 0

    private static let ticksPerFrame = 2
    private static let celebration: [Pose] = [.rest, .lift, .wave, .wave, .lift, .wave, .lift, .rest]
    private var celebrating: Bool {
        activity.working && !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    }

    func advanceFrame() {
        if style == .silver {
            let next = jumping ? (tick + 1) % jumpFrames.count : 0
            if next != tick {
                tick = next
                needsDisplay = true
            }
            return
        }
        let previousPose = pose
        if celebrating {
            tick = (tick + 1) % (Self.celebration.count * Self.ticksPerFrame)
            pose = Self.celebration[tick / Self.ticksPerFrame]
        } else if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            tick = 0
            pose = .rest
        } else {
            tick = (tick + 1) % 50
            pose = tick == 49 ? .blink : .rest
        }
        if previousPose != pose {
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
        let frame = style == .silver
            ? NSRect(x: bounds.midX - 48, y: 0, width: 96, height: 96)
            : NSRect(x: bounds.midX - 32, y: 3, width: 64, height: 102)
        if let image = style == .silver ? jumpFrames[jumping ? tick : 0] : classicFrames[pose],
           let context = NSGraphicsContext.current?.cgContext {
            context.saveGState()
            context.interpolationQuality = .none
            context.setShouldAntialias(false)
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
    var session: BotSession?
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

final class Companion: NSObject, NSApplicationDelegate {
    let pet = PetView(frame: NSRect(origin: .zero, size: PetView.displaySize))
    var panel: NSPanel!
    var item: NSStatusItem!
    let list = NSPopover()
    let rowsView = NSView()
    private var displayedSessions: [BotSession]?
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
        pet.toolTip = "クリックでOrcaセッション一覧を開閉"
        pet.onToggle = { [weak self] in self?.toggleList() }
        pet.onDragEnd = { [weak self] in self?.keepOnScreen() }
        pet.onDrag = { [weak self] in self?.list.close() }
    }

    func updateList() {
        let activity = pet.activity.refreshedReads()
        pet.activity = activity
        pet.needsDisplay = true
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
        for section in PetSection.grouped(activity.sessions) {
            let color: NSColor = section.state == "working" ? .systemTeal : section.state == "done" ? .systemPurple : .secondaryLabelColor
            let unread = section.unreadCount > 0 ? " · 新着返信 \(section.unreadCount)件" : ""
            label("\(section.title)  \(section.sessions.count)件" + unread, color:color)
            for session in section.sessions {
                let owner = session.isBot ? "Bot · " + session.bot : "セッション · " + (session.location?.workspace ?? "所属不明")
                let subtitle = owner + " · " + (PetSection.names[session.state] ?? "状態不明") + (session.unread ? " · 新着返信" : "")
                let row = SessionRow()
                row.image = NSImage(systemSymbolName: session.isBot ? "cpu" : "bubble.left", accessibilityDescription: session.isBot ? "Bot" : "セッション")
                row.image?.size = NSSize(width: 14, height: 14)
                row.imagePosition = .imageLeft
                row.imageScaling = .scaleProportionallyDown
                row.session = session
                row.isBordered = false
                row.alignment = .left
                row.cell?.wraps = true
                let text = NSMutableAttributedString(string: session.title, attributes: [.font: NSFont.systemFont(ofSize: 13, weight: .medium), .foregroundColor: NSColor.labelColor])
                text.append(NSAttributedString(string: "\n" + subtitle, attributes: [.font: NSFont.systemFont(ofSize: 11), .foregroundColor: NSColor.secondaryLabelColor]))
                row.attributedTitle = text
                row.target = self
                row.action = #selector(openSession(_:))
                row.toolTip = session.isBot ? "Orca で「\(session.bot) / \(session.title)」を開く"
                    : session.location?.kind == "terminal" ? "Orcaで「\(session.title)」のターミナルを開く"
                    : "Orcaで「\(session.location?.workspace ?? "")」のワークツリーを開く（対象チャットはOrcaで選択）: \(session.title)"
                row.setAccessibilityLabel(row.toolTip)
                let size = text.boundingRect(with: NSSize(width: width-36, height: 1000), options: [.usesLineFragmentOrigin, .usesFontLeading])
                entries.append((row, ceil(size.height) + 10))
            }
        }
        if !notice.isEmpty { label(notice, color: .secondaryLabelColor) }
        if entries.isEmpty { label("表示できるセッションはありません", color: .secondaryLabelColor) }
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
        guard !navigating, let session = row.session else { return }
        navigating = true
        navigationMessage = nil
        func finish(_ success: Bool) {
            navigating = false
            if success {
                do {
                    if !session.revision.isEmpty { try SessionReceipts().acknowledge(session.id, session.revision) }
                } catch {
                    navigationMessage = "既読状態を保存できませんでした。再試行してください。"
                    updateList()
                    return
                }
                pet.activity = pet.activity.refreshedReads()
                closeList()
                poll()
            } else {
                navigationMessage = session.isBot ? "Orcaを前面に開けませんでした。対象チャットとOrcaの状態を確認して再試行してください。" : "作業場所を開けませんでした。フォルダ型や移動したセッションはOrcaのサイドバーで確認してください。"
                updateList()
            }
        }
        PetsNavigation.open(session, completion: finish)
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
        scheduleFrame()
    }
    private func scheduleFrame() {
        Timer.scheduledTimer(withTimeInterval: pet.frameInterval, repeats: false) { _ in
            if self.panel.isVisible {
                self.pet.advanceFrame()
            }
            self.scheduleFrame()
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
                self.pet.activity = activity.refreshedReads()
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

@main
struct MarutaPets {
    static func main() {
        if CommandLine.arguments.dropFirst().first == "--hide" {
            DistributedNotificationCenter.default().postNotificationName(hideRequest, object: Bundle.main.bundlePath, userInfo: nil, deliverImmediately: true)
            exit(0)
        }

        let application = NSApplication.shared
        let companion = Companion()
        application.setActivationPolicy(.accessory)
        application.delegate = companion
        application.run()
    }
}

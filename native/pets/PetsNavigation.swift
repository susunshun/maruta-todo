import AppKit

struct BotOpenReply: Decodable {
    struct Result: Decodable {
        let bot: String
        let chatId: String
        let sessionId: String
        let focused: Bool
    }
    let ok: Bool
    let result: Result
    func confirms(_ session: BotSession) -> Bool {
        ok && result.focused && result.bot == session.bot
            && BotSession.sessionID(result.chatId) == BotSession.sessionID(session.id)
            && BotSession.sessionID(result.sessionId) == BotSession.sessionID(session.id)
    }
}

enum PetsNavigation {
    static func arguments(for session: BotSession) -> [String] {
        ["bot", "chats", "open", session.id, "--bot", session.bot, "--focus"]
    }

    // --focus selects a tab inside Orca; it does not activate the macOS application.
    // Run only for the row the user clicked. A CLI acknowledgement alone must not mark it read.
    static func open(_ session: BotSession, completion: @escaping (Bool) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let reply = try Activity.fetch(BotOpenReply.self, arguments(for: session))
                guard reply.confirms(session) else { DispatchQueue.main.async { completion(false) }; return }
                DispatchQueue.main.async {
                    guard let orca = NSRunningApplication.runningApplications(withBundleIdentifier: "com.stablyai.orca").first,
                          orca.activate(options: [.activateAllWindows]) else { completion(false); return }
                    func verify(_ remaining: Int) {
                        if NSWorkspace.shared.frontmostApplication?.processIdentifier == orca.processIdentifier {
                            completion(true)
                        } else if remaining > 0 {
                            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { verify(remaining - 1) }
                        } else { completion(false) }
                    }
                    verify(20)
                }
            } catch { DispatchQueue.main.async { completion(false) } }
        }
    }
}

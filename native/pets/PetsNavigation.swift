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

    static func openOrdinary(_ session: BotSession) throws {
        guard let original = session.location else { throw CocoaError(.fileReadCorruptFile) }
        let current = try Activity.fetch(PetAgentPlaceReply.self, ["agent", "show", "orca_session_id:" + BotSession.sessionID(session.id)]).result
        guard BotSession.sessionID(current.orcaSessionId) == BotSession.sessionID(session.id),
              current.places.contains(where: { ($0.hostId == nil || $0.hostId == "local") && $0.kind == original.kind && $0.worktreeId == original.worktreeID && $0.paneKey == original.paneKey }) else { throw CocoaError(.fileReadCorruptFile) }
        if original.kind == "terminal" {
            let terminals = try Activity.fetch(PetTerminalList.self, ["terminal", "list", "--worktree", "id:" + original.worktreeID, "--limit", "10000"]).result.terminals
            guard let terminal = terminals.first(where: { $0.worktreeId == original.worktreeID && $0.tabId + ":" + $0.leafId == original.paneKey && $0.orphaned != true }), let handle = terminal.handle else { throw CocoaError(.fileReadCorruptFile) }
            let reply = try Activity.fetch(PetTerminalFocus.self, ["terminal", "switch", "--terminal", handle])
            guard reply.ok && reply.result.focus.navigated else { throw CocoaError(.fileReadCorruptFile) }
        } else {
            guard !original.worktreeID.isEmpty, !original.worktreeID.hasPrefix("folder:") else { throw CocoaError(.fileReadCorruptFile) }
            let reply = try Activity.fetch(WorktreeOpenReply.self, ["worktree", "activate", "--worktree", "id:" + original.worktreeID])
            guard reply.ok && reply.result.activated && reply.result.worktreeId == original.worktreeID else { throw CocoaError(.fileReadCorruptFile) }
        }
    }

    // --focus selects a tab inside Orca; it does not activate the macOS application.
    // Run only for the row the user clicked. A CLI acknowledgement alone must not mark it read.
    static func open(_ session: BotSession, completion: @escaping (Bool) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                if session.isBot {
                    let reply = try Activity.fetch(BotOpenReply.self, arguments(for: session))
                    guard reply.confirms(session) else { throw CocoaError(.fileReadCorruptFile) }
                } else {
                    try openOrdinary(session)
                }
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

struct PetAgentPlaceReply: Decodable {
    struct Result: Decodable { let orcaSessionId: String; let places: [AgentList.Result.Agent] }
    let result: Result
}
struct PetTerminalList: Decodable {
    struct Result: Decodable {
        struct Terminal: Decodable { let worktreeId, tabId, leafId: String; let handle: String?; let orphaned: Bool? }
        let terminals: [Terminal]
    }
    let result: Result
}
struct PetTerminalFocus: Decodable {
    struct Result: Decodable { struct Focus: Decodable { let navigated: Bool }; let focus: Focus }
    let ok: Bool
    let result: Result
}

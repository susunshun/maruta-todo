import Foundation
import CryptoKit

struct BotWork: Decodable {
    struct Result: Decodable {
        struct Item: Decodable { let state: String; let server: String?; var dispatchId: String? = nil }
        let items: [Item]
        var localActive: [Item] { items.filter { ($0.server == nil || $0.server == "local") && ["working", "waiting", "blocked"].contains($0.state) } }
    }
    let result: Result
}

struct BotList: Decodable {
    struct Result: Decodable {
        struct Bot: Decodable { let name: String; let paused: Bool }
        let bots: [Bot]
    }
    let result: Result
}

struct BotChats: Decodable {
    struct Result: Decodable {
        struct Chat: Decodable {
            let id: String
            let title: String?
            let lastActivityAt: Int64?
            let lastSaid: String?
            let closed: Bool?
        }
        let chats: [Chat]
    }
    let result: Result
}

struct AgentList: Decodable {
    struct Result: Decodable {
        struct Agent: Decodable {
            let state: String
            let orcaSessionId: String?
            let hostId: String?
            var kind: String? = nil
            var title: String? = nil
            var workspace: String? = nil
            var worktreeId: String? = nil
            var paneKey: String? = nil
            var updatedAt: Int64? = nil
            var lastAssistantMessage: String? = nil
        }
        let agents: [Agent]
        let truncated: Bool?
    }
    let result: Result
}

struct BotSession: Equatable {
    let bot, id, title, state: String
    var revision: String
    let updatedAt: Int64
    var unread: Bool
    var location: PetLocation? = nil
    var preview: String = ""
    var isBot: Bool { !bot.isEmpty }
    var key: String { isBot ? bot + ":" + id : "session:" + Self.sessionID(id) }
    static func ordinary(agents: [AgentList.Result.Agent], excluding botIDs: Set<String>, seen: [String: String]) -> [BotSession] {
        var latest: [String: AgentList.Result.Agent] = [:]
        for agent in agents {
            guard let rawID = agent.orcaSessionId, !rawID.isEmpty,
                  agent.hostId == nil || agent.hostId == "local",
                  agent.kind == "chat" || agent.kind == "terminal" else { continue }
            let id = sessionID(rawID)
            guard !botIDs.contains(id) else { continue }
            if let previous = latest[id], (previous.updatedAt ?? 0) >= (agent.updatedAt ?? 0) { continue }
            latest[id] = agent
        }
        return latest.map { id, agent in
            let revision = (agent.lastAssistantMessage?.isEmpty == false && agent.state != "working")
                ? SHA256.hash(data: Data("\(agent.updatedAt ?? 0):\(agent.lastAssistantMessage ?? "")".utf8)).map { String(format: "%02x", $0) }.joined() : ""
            return BotSession(bot: "", id: id, title: agent.title ?? "セッション", state: agent.state,
                revision: revision, updatedAt: agent.updatedAt ?? 0,
                unread: !revision.isEmpty && seen["session:" + id] != revision,
                location: PetLocation(kind: agent.kind ?? "", worktreeID: agent.worktreeId ?? "", paneKey: agent.paneKey ?? "", workspace: agent.workspace ?? ""), preview: agent.lastAssistantMessage ?? "")
        }
    }
    static func sorted(_ rows: [BotSession]) -> [BotSession] {
        rows.sorted { $0.updatedAt == $1.updatedAt ? $0.key < $1.key : $0.updatedAt > $1.updatedAt }
    }
    static func sessionID(_ id: String) -> String {
        var value = id
        if value.hasPrefix("chat:") { value = String(value.dropFirst(5)) }
        if value.hasPrefix("orca_session_id:") { value = String(value.dropFirst(16)) }
        return value
    }
    static func rows(bot: BotList.Result.Bot, chats: [BotChats.Result.Chat], agents: [AgentList.Result.Agent], seen: [String: String]) -> [BotSession] {
        chats.filter { $0.closed != true }.map { chat in
            let id = sessionID(chat.id)
            let state = bot.paused ? "paused" : agents.first { $0.orcaSessionId == id && ($0.hostId == nil || $0.hostId == "local") }?.state ?? "unknown"
            // CLI has no bot unread flag. This is a Pets-local acknowledgement of the latest reply.
            let reply = "\(chat.lastActivityAt ?? 0):\(chat.lastSaid ?? "")"
            let revision = (chat.lastSaid?.isEmpty == false && state != "working")
                ? SHA256.hash(data: Data(reply.utf8)).map { String(format: "%02x", $0) }.joined() : ""
            return BotSession(bot: bot.name, id: chat.id, title: chat.title ?? "チャット", state: state,
                              revision: revision, updatedAt: chat.lastActivityAt ?? 0,
                              unread: !revision.isEmpty && seen[bot.name + ":" + chat.id] != revision, preview: chat.lastSaid ?? "")
        }
    }
}

struct PetLocation: Equatable {
    let kind, worktreeID, paneKey, workspace: String
}

struct WorktreeOpenReply: Decodable {
    let ok: Bool
    let result: Result
    struct Result: Decodable {
        let worktreeId: String
        let activated: Bool
    }
}

struct PetWorkerReply: Decodable {
    struct Result: Decodable {
        struct Dispatch: Decodable { let processIncarnation: String? }
        let dispatch: Dispatch
    }
    let result: Result
    var sessionID: String? {
        guard let incarnation = result.dispatch.processIncarnation, incarnation.hasPrefix("structured:") else { return nil }
        return String(incarnation.dropFirst(11))
    }
}

struct PetSection {
    let state, title: String
    let sessions: [BotSession]
    var unreadCount: Int { sessions.filter(\.unread).count }
    static let names = ["working":"作業中", "done":"完了", "waiting":"入力待ち", "blocked":"ブロック中", "failed":"失敗", "paused":"一時停止", "idle":"待機中", "unknown":"状態不明"]
    static func grouped(_ sessions: [BotSession]) -> [PetSection] {
        ["working","done","waiting","blocked","failed","paused","idle","unknown"].compactMap { state in
            let members = sessions.filter { (names[$0.state] == nil ? "unknown" : $0.state) == state }
            return members.isEmpty ? nil : PetSection(state:state,title:names[state]!,sessions:members)
        }
    }
}

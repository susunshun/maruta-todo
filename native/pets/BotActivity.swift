import Foundation
import CryptoKit

struct BotWork: Decodable {
    struct Result: Decodable {
        struct Item: Decodable { let state: String; let server: String? }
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
        }
        let agents: [Agent]
        let truncated: Bool?
    }
    let result: Result
}

struct BotSession: Equatable {
    let bot, id, title, state, revision: String
    let updatedAt: Int64
    let unread: Bool
    var key: String { bot + ":" + id }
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
                              unread: !revision.isEmpty && seen[bot.name + ":" + chat.id] != revision)
        }
    }
}

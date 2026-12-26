import AppKit

struct Activity {
    let label: String
    let color: NSColor
    var working = false
    var attention = false

    var sessions: [BotSession] = []
    var listNotice: String? = "接続中…"

    var unreadBadge: String?

    static let offline = Activity(label: "Orca bots 接続待ち", color: .lightGray, listNotice: "Orca に接続できません")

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

    static func read() -> Activity {
        do {
            let bots = try fetch(BotList.self, ["bot", "list"]).result.bots
            var notice: [String] = []
            var agents: [AgentList.Result.Agent] = []
            do {
                let result = try fetch(AgentList.self, ["agent", "list"]).result
                agents = result.agents
                if result.truncated == true { notice.append("作業状態を一部のみ取得しています") }
            } catch { notice.append("作業状態を取得できません") }
            let seen = UserDefaults.standard.dictionary(forKey: "marutaBotReadReplies") as? [String: String] ?? [:]
            var sessions: [BotSession] = []
            var workerWorking = 0, workerAttention = 0
            for bot in bots {
                do {
                    let chats = try fetch(BotChats.self, ["bot", "chats", "--bot", bot.name]).result.chats
                    sessions += BotSession.rows(bot: bot, chats: chats, agents: agents, seen: seen)
                } catch { notice.append(bot.name + " のチャットを取得できません") }
                do {
                    let work = try fetch(BotWork.self, ["bot", "work", "list", "--bot", bot.name]).result.localActive
                    let active = work.filter { $0.state == "working" }.count
                    let waiting = work.count - active
                    workerWorking += active
                    workerAttention += waiting
                    if !work.isEmpty { notice.append("\(bot.name) の担当作業: 作業中 \(active)件・入力/確認待ち \(waiting)件") }
                } catch { notice.append(bot.name + " の担当作業を取得できません") }
            }
            sessions.sort { $0.updatedAt > $1.updatedAt }
            let working = sessions.filter { $0.state == "working" }.count + workerWorking
            let attention = sessions.filter { ["blocked", "waiting", "failed"].contains($0.state) }.count + workerAttention
            let unread = sessions.filter(\.unread).count
            let label = attention > 0 ? "入力・確認待ち  \(attention)" : working > 0 ? "作業中  \(working)" : unread > 0 ? "新着返信  \(unread)" : bots.isEmpty ? "Orca bots 未登録" : "ひと休み"
            return Activity(label: label, color: attention > 0 ? .systemOrange : working > 0 ? .systemMint : .lightGray,
                            working: working > 0, attention: attention > 0, sessions: sessions,
                            listNotice: notice.isEmpty ? nil : notice.joined(separator: "\n"), unreadBadge: unread > 0 ? String(unread) : nil)
        } catch { return .offline }
    }

}


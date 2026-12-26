import AppKit

struct Activity {
    var label: String
    let color: NSColor
    var working = false
    var attention = false

    var sessions: [BotSession] = []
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

    private static var cachedBots: [BotList.Result.Bot] = []
    private static var cachedChats: [String: [BotChats.Result.Chat]] = [:]

    private static var cachedReplies: [String: (String, String)] = [:]

    func refreshedReads() -> Activity {
        var value = self
        let receipts = SessionReceipts()
        for index in value.sessions.indices {
            value.sessions[index].unread = !value.sessions[index].revision.isEmpty && !receipts.has(value.sessions[index].id, value.sessions[index].revision)
        }
        let count = value.sessions.filter(\.unread).count
        value.unreadBadge = count > 0 ? String(count) : nil
        if !value.working && !value.attention { value.label = count > 0 ? "新着返信  \(count)" : "ひと休み" }
        return value
    }

    static func read() -> Activity {
        var notice: [String] = []
        var agents: [AgentList.Result.Agent] = []
        var bots: [BotList.Result.Bot] = []
        var connected = false
        do {
            let result = try fetch(AgentList.self, ["agent", "list"]).result
            agents = result.agents
            connected = true
            if result.truncated == true { notice.append("セッションを一部のみ取得しています") }
        } catch { notice.append("通常セッションを取得できません") }
        do {
            bots = try fetch(BotList.self, ["bot", "list"]).result.bots
            cachedBots = bots
            connected = true
        } catch { bots = cachedBots; notice.append("Bot一覧を取得できません") }
        guard connected else { return .offline }
        let seen = UserDefaults.standard.dictionary(forKey: "marutaBotReadReplies") as? [String: String] ?? [:]
        var sessions: [BotSession] = []
        var botIDs: Set<String> = []
        var workItems: [BotWork.Result.Item] = []
        for bot in bots {
            do {
                let chats = try fetch(BotChats.self, ["bot", "chats", "--bot", bot.name]).result.chats
                cachedChats[bot.name] = chats
                botIDs.formUnion(chats.map { BotSession.sessionID($0.id) })
                sessions += BotSession.rows(bot: bot, chats: chats, agents: agents, seen: seen)
            } catch {
                let chats = cachedChats[bot.name] ?? []
                botIDs.formUnion(chats.map { BotSession.sessionID($0.id) })
                sessions += BotSession.rows(bot: bot, chats: chats, agents: agents, seen: seen)
                notice.append(bot.name + " のチャットを取得できません")
            }
            do {
                let work = try fetch(BotWork.self, ["bot", "work", "list", "--bot", bot.name]).result.localActive
                workItems += work
                if !work.isEmpty { notice.append("\(bot.name) の担当作業: 作業中 \(work.filter { $0.state == "working" }.count)件・入力/確認待ち \(work.filter { $0.state != "working" }.count)件") }
            } catch { notice.append(bot.name + " の担当作業を取得できません") }
        }
        sessions += BotSession.ordinary(agents: agents, excluding: botIDs, seen: seen)
        let receipts = SessionReceipts()
        for index in sessions.indices {
            let snapshot = sessions[index]
            sessions[index].revision = ""
            sessions[index].unread = false
            guard snapshot.state != "working", !snapshot.preview.isEmpty else { continue }
            let id = BotSession.sessionID(snapshot.id)
            let version = "\(snapshot.updatedAt):\(snapshot.preview)"
            var revision: String?
            if let cached = cachedReplies[id], cached.0 == version { revision = cached.1 }
            else {
                do {
                    let history = try fetch(PetReplyHistory.self, ["agent", "read", "orca_session_id:" + id, "--limit", "100"]).result
                    if BotSession.sessionID(history.orcaSessionId) == id, let (text, context) = history.latest(preview: snapshot.preview) {
                        revision = SessionReceipts.revision(id: id, text: text, context: context)
                        cachedReplies[id] = (version, revision!)
                    }
                } catch { notice.append("「\(snapshot.title)」の返信確認状態を取得できません") }
            }
            guard let revision else { continue }
            // Import only an exact legacy acknowledgement; never reset or guess older history.
            if !snapshot.revision.isEmpty, seen[snapshot.key] == snapshot.revision, !receipts.has(id, revision) {
                do { try receipts.importLegacy(id, snapshot.revision, revision) } catch { notice.append("既読履歴を保存できません") }
            }
            sessions[index].revision = revision
            sessions[index].unread = !receipts.has(id, revision)
        }
        sessions = BotSession.sorted(sessions)
        let visibleIDs = Set(sessions.map { BotSession.sessionID($0.id) })
        var workerWorking = 0, workerAttention = 0
        for work in workItems {
            // Workers now appear among ordinary sessions. Do not count an exact match twice.
            if let dispatch = work.dispatchId,
               let identity = try? fetch(PetWorkerReply.self, ["orchestration", "worker-show", "--dispatch", dispatch, "--full"]),
               let id = identity.sessionID, visibleIDs.contains(id) { continue }
            if work.state == "working" { workerWorking += 1 } else { workerAttention += 1 }
        }
        let working = sessions.filter { $0.state == "working" }.count + workerWorking
        let attention = sessions.filter { ["blocked", "waiting", "failed"].contains($0.state) }.count + workerAttention
        let unread = sessions.filter(\.unread).count
        let label = attention > 0 ? "入力・確認待ち  \(attention)" : working > 0 ? "作業中  \(working)" : unread > 0 ? "新着返信  \(unread)" : "ひと休み"
        return Activity(label: label, color: attention > 0 ? .systemOrange : working > 0 ? .systemMint : .lightGray,
                        working: working > 0, attention: attention > 0, sessions: sessions,
                        listNotice: notice.isEmpty ? nil : notice.joined(separator: "\n"), unreadBadge: unread > 0 ? String(unread) : nil)
    }
}

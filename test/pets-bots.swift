import Foundation

@main
struct BotActivityTests {
    static func main() throws {
        let bots = try JSONDecoder().decode(BotList.self, from: Data(#"{"ok":true,"result":{"bots":[{"name":"丸太くん","paused":false}]}}"#.utf8))
        let chats = try JSONDecoder().decode(BotChats.self, from: Data(#"{"ok":true,"result":{"chats":[{"id":"chat:orca_session_id:home","title":"Home","lastActivityAt":100,"lastSaid":"完了しました。","closed":false},{"id":"busy","title":"作業","lastSaid":"古い返信","lastActivityAt":200},{"id":"closed","closed":true}]}}"#.utf8))
        let agents = try JSONDecoder().decode(AgentList.self, from: Data(#"{"result":{"agents":[{"orcaSessionId":"home","state":"done","hostId":"local"},{"orcaSessionId":"busy","state":"working"},{"orcaSessionId":"other","state":"working"}]}}"#.utf8))
        let bot = bots.result.bots[0]
        let rows = BotSession.rows(bot: bot, chats: chats.result.chats, agents: agents.result.agents, seen: [:])
        precondition(rows.count == 2)
        precondition(rows[0].state == "done" && rows[0].unread)
        precondition(rows[1].state == "working" && !rows[1].unread)
        let seen = [rows[0].key: rows[0].revision]
        precondition(!BotSession.rows(bot: bot, chats: chats.result.chats, agents: agents.result.agents, seen: seen)[0].unread)
        let newer = BotChats.Result.Chat(id: rows[0].id, title: "Home", lastActivityAt: 300, lastSaid: "次の結果", closed: false)
        precondition(BotSession.rows(bot: bot, chats: [newer], agents: agents.result.agents, seen: seen)[0].unread)
        precondition(BotSession.rows(bot: .init(name: bot.name, paused: true), chats: [newer], agents: agents.result.agents, seen: [:])[0].state == "paused")
        precondition(BotSession.rows(bot: bot, chats: [newer], agents: [], seen: [:])[0].state == "unknown")
        precondition(BotSession.rows(bot: bot, chats: [], agents: agents.result.agents, seen: [:]).isEmpty)
        let work = try JSONDecoder().decode(BotWork.self, from: Data(#"{"result":{"items":[{"state":"working","server":null},{"state":"blocked"},{"state":"done"},{"state":"working","server":"remote"}]}}"#.utf8))
        precondition(work.result.localActive.count == 2)
        precondition(!rows[0].revision.contains("完了"))
        let mixed = try JSONDecoder().decode(AgentList.self, from: Data(#"{"result":{"agents":[{"kind":"chat","orcaSessionId":"chat:orca_session_id:home","state":"done","title":"duplicate bot","updatedAt":500},{"kind":"chat","orcaSessionId":"normal","state":"done","title":"old","updatedAt":10},{"kind":"chat","orcaSessionId":"normal","state":"done","title":"latest","lastAssistantMessage":"reply","updatedAt":20,"worktreeId":"repo::work","workspace":"main","paneKey":"pane"},{"kind":"terminal","orcaSessionId":"terminal","state":"waiting","updatedAt":30},{"kind":"chat","orcaSessionId":"remote","state":"done","hostId":"remote"},{"kind":"other","orcaSessionId":"invalid","state":"done"},{"state":"done"}]}}"#.utf8))
        let ordinary = BotSession.ordinary(agents: mixed.result.agents, excluding: ["home"], seen: [:])
        precondition(ordinary.count == 2 && ordinary.allSatisfy { !$0.isBot })
        let normal = ordinary.first { $0.id == "normal" }!
        precondition(normal.title == "latest" && normal.unread && normal.key == "session:normal")
        precondition(normal.location?.worktreeID == "repo::work")
        precondition(!BotSession.ordinary(agents: mixed.result.agents, excluding: ["home"], seen: [normal.key: normal.revision]).first { $0.id == "normal" }!.unread)
        let together = BotSession.sorted(rows + ordinary)
        precondition(together.count == 4 && together.map(\.updatedAt) == [200,100,30,20])
        precondition(rows[0].key == "丸太くん:chat:orca_session_id:home")
        let categories = [
            BotSession(bot:"",id:"normal-working",title:"normal working",state:"working",revision:"",updatedAt:4,unread:false),
            BotSession(bot:"Bot",id:"bot-working",title:"bot working",state:"working",revision:"",updatedAt:3,unread:false),
            BotSession(bot:"",id:"normal-done",title:"normal done",state:"done",revision:"reply",updatedAt:2,unread:true),
            BotSession(bot:"Bot",id:"bot-done",title:"bot done",state:"done",revision:"reply",updatedAt:1,unread:true),
            BotSession(bot:"",id:"idle",title:"idle",state:"idle",revision:"",updatedAt:0,unread:false)]
        let sections = PetSection.grouped(categories)
        precondition(sections.map(\.title) == ["作業中","完了","待機中"])
        precondition(sections.map { $0.sessions.count } == [2,2,1])
        precondition(sections[1].unreadCount == 2)
        let read = categories.map { row -> BotSession in var value=row;value.unread=false;return value }
        precondition(PetSection.grouped(read).map { $0.sessions.map(\.id) } == sections.map { $0.sessions.map(\.id) })
        precondition(PetSection.grouped(read)[1].unreadCount == 0)
        precondition(PetSection.names["done"] == "完了" && PetSection.names["idle"] == "待機中")
        print("Pets work sections: normal/Bot working and completed remain independent of unread acknowledgements")
        print("Pets mixed sessions: local chat/terminal, Bot deduplication, newest identity, order and acknowledgement passed")
        print("Pets bot activity: decoding, isolation, closed chats, state, local read acknowledgement, new replies and pause checks passed")
    }
}

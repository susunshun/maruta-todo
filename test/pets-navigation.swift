import AppKit

@main
struct NavigationTests {
    static func main() throws {
        let session = BotSession(bot: "丸太くん", id: "chat:orca_session_id:target", title: "Home", state: "done", revision: "reply", updatedAt: 1, unread: true)
        precondition(PetsNavigation.arguments(for: session) == ["bot", "chats", "open", "chat:orca_session_id:target", "--bot", "丸太くん", "--focus"])
        func reply(_ id: String = "target", _ bot: String = "丸太くん", _ focused: Bool = true, _ ok: Bool = true) -> BotOpenReply {
            .init(ok: ok, result: .init(bot: bot, chatId: id, sessionId: "orca_session_id:" + id, focused: focused))
        }
        precondition(reply().confirms(session))
        precondition(!reply("other").confirms(session))
        precondition(!reply("target", "別のBot").confirms(session))
        precondition(!reply("target", "丸太くん", false).confirms(session))
        precondition(!reply("target", "丸太くん", true, false).confirms(session))
        precondition(!BotOpenReply(ok: true, result: .init(bot: session.bot, chatId: "target", sessionId: "other", focused: true)).confirms(session))
        print("Pets navigation: exact bot/chat/session identity and focused acknowledgement passed")
    }
}

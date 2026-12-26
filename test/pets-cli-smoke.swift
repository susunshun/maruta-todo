// Read-only integration check against the installed Orca CLI; no chats are opened or sent mail.
import AppKit

@main
struct PetsCLISmoke {
    static func main() {
        let temporary = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        setenv("MARUTA_RECEIPTS_DIR", temporary.path, 1)
        defer { try? FileManager.default.removeItem(at:temporary) }
        let activity = Activity.read()
        guard activity.label != Activity.offline.label else {
            fputs("Pets cannot connect to Orca bots\n", stderr)
            exit(1)
        }
        guard activity.listNotice?.contains("取得できません") != true else {
            fputs("Pets received a partial CLI response\n", stderr)
            exit(1)
        }
        print("Pets installed-CLI smoke passed: \(activity.sessions.filter(\.isBot).count) Bot chats + \(activity.sessions.filter { !$0.isBot }.count) ordinary sessions; \(activity.label)")
    }
}

import AppKit

@main
struct OrdinaryNavigationTests {
    static func main() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        setenv("MARUTA_RECEIPTS_DIR", directory.appendingPathComponent("receipts").path, 1)
        let cli = directory.appendingPathComponent("orca-fixture")
        let fixture = directory.appendingPathComponent("responses.json")
        let script = #"""
#!/usr/bin/python3
import sys,json,pathlib
root=pathlib.Path(__file__).parent
key=' '.join(sys.argv[1:3])
with open(root/'calls','a') as f: f.write(json.dumps(sys.argv[1:])+'\n')
reply=json.loads((root/'responses.json').read_text()).get(key,{'ok':False})
print(json.dumps(reply))
sys.exit(0 if reply.get('ok') else 1)
"""#
        try script.write(to: cli, atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: cli.path)
        let previous = getenv("ORCA_CLI_COMMAND").map { String(cString: $0) }
        setenv("ORCA_CLI_COMMAND", cli.path, 1)
        defer { if let previous { setenv("ORCA_CLI_COMMAND", previous, 1) } else { unsetenv("ORCA_CLI_COMMAND") } }
        var session = BotSession(bot: "", id: "normal", title: "Report", state: "done", revision: "reply", updatedAt: 100, unread: true,
            location: .init(kind: "chat", worktreeID: "repo::work", paneKey: "tab:leaf", workspace: "main"))
        var place: [String: Any] = ["state":"done","kind":"chat","worktreeId":"repo::work","paneKey":"tab:leaf"]
        var open: [String: Any] = ["activated":true,"worktreeId":"repo::work"]
        func write(_ extra: [String: Any] = [:]) throws {
            var responses: [String: Any] = ["agent show":["ok":true,"result":["orcaSessionId":"normal","places":[place]]],"worktree activate":["ok":true,"result":open]]
            responses.merge(extra) { _, new in new }
            try JSONSerialization.data(withJSONObject: responses).write(to: fixture)
        }
        func rejects() {
            do { try PetsNavigation.openOrdinary(session); preconditionFailure("Unconfirmed navigation accepted") } catch {}
        }
        try write(); try PetsNavigation.openOrdinary(session)
        open["activated"] = false; try write(); rejects()
        open = ["activated":true,"worktreeId":"other"]; try write(); rejects()
        place["worktreeId"] = "moved"; try write(); rejects()
        session.location = .init(kind:"terminal",worktreeID:"repo::work",paneKey:"tab:leaf",workspace:"main")
        place = ["state":"done","kind":"terminal","worktreeId":"repo::work","paneKey":"tab:leaf"]
        let terminals: [String: Any] = ["ok":true,"result":["terminals":[
            ["worktreeId":"repo::work","tabId":"tab","leafId":"wrong","handle":"wrong"],
            ["worktreeId":"repo::work","tabId":"tab","leafId":"leaf","handle":"exact"]]]]
        try write(["terminal list":terminals,"terminal switch":["ok":true,"result":["focus":["navigated":true]]]])
        try PetsNavigation.openOrdinary(session)
        let calls = try String(contentsOf: directory.appendingPathComponent("calls"), encoding: .utf8)
        precondition(calls.contains(#""--terminal", "exact""#) && !calls.contains(#""--terminal", "wrong""#))
        try write(["terminal list":terminals,"terminal switch":["ok":true,"result":["focus":["navigated":false]]]])
        rejects()
        let agents: [String: Any] = ["ok":true,"result":["agents":[
            ["kind":"chat","orcaSessionId":"fixture-home","state":"done","updatedAt":300,"lastAssistantMessage":"reply"],
            ["kind":"chat","orcaSessionId":"fixture-worker","state":"working","updatedAt":200],
            ["kind":"terminal","orcaSessionId":"fixture-terminal","state":"done","updatedAt":100,"lastAssistantMessage":"report"]]]]
        var activity: [String: Any] = [
            "agent list":agents,
            "bot list":["ok":true,"result":["bots":[["name":"fixture-bot","paused":false]]]],
            "bot chats":["ok":true,"result":["chats":[["id":"fixture-home","lastActivityAt":300,"lastSaid":"reply"]]]],
            "bot work":["ok":true,"result":["items":[["state":"working","dispatchId":"fixture-dispatch"]]]],
            "orchestration worker-show":["ok":true,"result":["dispatch":["processIncarnation":"structured:fixture-worker"]]]]
        try write(activity)
        let mixed = Activity.read()
        precondition(mixed.sessions.count == 3 && mixed.sessions.filter(\.isBot).count == 1)
        precondition(mixed.label == "作業中  1") // worker is already visible; not counted twice
        precondition(mixed.sessions.map { BotSession.sessionID($0.id) } == ["fixture-home","fixture-worker","fixture-terminal"])
        activity["bot list"] = ["ok":false]
        try write(activity)
        let partial = Activity.read()
        precondition(partial.sessions.count == 3 && partial.listNotice?.contains("Bot一覧を取得できません") == true)
        activity["bot chats"] = ["ok":false]
        try write(activity)
        precondition(Activity.read().sessions.count == 3) // cached official membership, ordinary rows retained
        activity["agent list"] = ["ok":false]
        try write(activity)
        precondition(Activity.read().label == Activity.offline.label)
        print("Pets collection: Bot/ordinary coexistence, worker count deduplication, partial failure/cache and offline passed")
        print("Pets ordinary navigation: exact location revalidation, workspace acknowledgement, terminal pane/handle and rejected focus passed")
    }
}

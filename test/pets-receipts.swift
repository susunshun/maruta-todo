import Foundation

@main
struct ReceiptTests {
    static func main() throws {
        let directory = CommandLine.arguments.count > 1 ? URL(fileURLWithPath:CommandLine.arguments[1]) : FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { if CommandLine.arguments.count == 1 { try? FileManager.default.removeItem(at:directory) } }
        let receipts=SessionReceipts(directory:directory)
        let first=SessionReceipts.revision(id:"shared",text:"完了 🎉\n引用\"",context:"依頼")
        let next=SessionReceipts.revision(id:"shared",text:"次の返信",context:"次の依頼")
        precondition(first==SessionReceipts.revision(id:"chat:orca_session_id:shared",text:"完了 🎉\n引用\"",context:"依頼"))
        if CommandLine.arguments.count > 2 { precondition(first==CommandLine.arguments[2]);precondition(receipts.has("shared",first)) }
        try receipts.acknowledge("shared",first)
        precondition(!receipts.has("shared",next))
        try receipts.acknowledge("shared",next);try receipts.acknowledge("shared",first)
        precondition(SessionReceipts(directory:directory).has("shared",next));precondition(!receipts.has("other",next))
        let legacy=String(repeating:"a",count:64)
        try receipts.importLegacy("migration",legacy,first);try receipts.importLegacy("migration",legacy,next)
        precondition(receipts.has("migration",first));precondition(!receipts.has("migration",next))
        let history=try JSONDecoder().decode(PetReplyHistory.self,from:Data(#"{"result":{"orcaSessionId":"shared","entries":[{"kind":"message","role":"user","text":"依頼"},{"kind":"message","role":"assistant","text":"返信"},{"kind":"message","role":"user","text":"次の依頼"}]}}"#.utf8))
        precondition(history.result.latest(preview:"返信")?.1 == "依頼")
        precondition(history.result.latest(preview:"古い返信")==nil)
        print("Swift receipts passed: stable content/context, exact version, old completion, independent session, restart and legacy binding")
        print(next)
    }
}

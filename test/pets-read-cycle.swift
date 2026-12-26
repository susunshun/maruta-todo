import AppKit

@main
struct ReadCycleTests {
    static func main() throws {
        let root=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at:root,withIntermediateDirectories:true)
        defer { try? FileManager.default.removeItem(at:root) }
        setenv("MARUTA_RECEIPTS_DIR",root.appendingPathComponent("receipts").path,1)
        setenv("MARUTA_READ_FIXTURE",root.appendingPathComponent("fixture.json").path,1)
        setenv("ORCA_CLI_COMMAND",URL(fileURLWithPath:"test/fixtures/pets-read-cli.py").standardizedFileURL.path,1)
        var time=100,body="結果：A",context="依頼A"
        func write(stale: Bool=false) throws {
            let rows:[[String:Any]]=[
                ["id":"fixture-normal","title":"Normal","body":body,"context":context,"time":time],
                ["id":"fixture-bot","title":"Bot","body":body,"context":context,"time":time,"bot":true]]
            try JSONSerialization.data(withJSONObject:["sessions":rows,"stale":stale]).write(to:root.appendingPathComponent("fixture.json"),options:.atomic)
        }
        try write()
        let a=Activity.read(),old=a.sessions.first!.revision
        precondition(a.sessions.count==2 && a.sessions.allSatisfy(\.unread))
        try SessionReceipts().acknowledge("fixture-normal",a.sessions.first { !$0.isBot }!.revision)
        let refreshed=a.refreshedReads()
        precondition(!refreshed.sessions.first { !$0.isBot }!.unread && refreshed.sessions.first { $0.isBot }!.unread)
        time+=1;try write()
        precondition(!Activity.read().sessions.first { !$0.isBot }!.unread)
        context="依頼B";time+=1;try write()
        let b=Activity.read();precondition(b.sessions.allSatisfy(\.unread))
        try SessionReceipts().acknowledge(b.sessions.first!.id,old)
        precondition(Activity.read().sessions.allSatisfy(\.unread))
        for row in b.sessions { try SessionReceipts().acknowledge(row.id,row.revision) }
        precondition(Activity.read().sessions.allSatisfy { !$0.unread })
        time+=1;body="結果：C";try write(stale:true)
        precondition(Activity.read().sessions.allSatisfy { $0.revision.isEmpty })
        try write();precondition(Activity.read().sessions.allSatisfy(\.unread))
        print("Native real collection read cycle passed for ordinary + Bot: activity-only updates, next identical reply/new context, independent receipts, old acknowledgement, late poll and stale histories")
    }
}

import Foundation
import CryptoKit

struct SessionReceipts {
    let directory: URL
    init(directory: URL? = nil) {
        self.directory = directory ?? ProcessInfo.processInfo.environment["MARUTA_RECEIPTS_DIR"].map { URL(fileURLWithPath: $0) }
            ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Maruta TODO/session-receipts-v1")
    }
    static func digest(_ text: String) -> String { SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined() }
    static func revision(id: String, text: String, context: String = "") -> String {
        digest("maruta-reply-v1\n" + BotSession.sessionID(id) + "\n" + Data(context.utf8).base64EncodedString() + "\n" + Data(text.utf8).base64EncodedString())
    }
    func file(_ id: String, _ revision: String) -> URL {
        directory.appendingPathComponent(Self.digest(BotSession.sessionID(id))).appendingPathComponent(revision + ".json")
    }
    func has(_ id: String, _ revision: String) -> Bool {
        guard !revision.isEmpty, let data = try? Data(contentsOf: file(id, revision)),
              let value = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return false }
        return value["version"] as? Int == 1 && value["revision"] as? String == revision
    }
    func importLegacy(_ id: String, _ legacy: String, _ revision: String) throws {
        let marker = file(id, revision).deletingLastPathComponent().appendingPathComponent("legacy-" + legacy + ".json")
        try FileManager.default.createDirectory(at: marker.deletingLastPathComponent(), withIntermediateDirectories: true, attributes: [.posixPermissions:0o700])
        let temporary = marker.appendingPathExtension(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: temporary) }
        try JSONSerialization.data(withJSONObject: ["version":1,"revision":revision]).write(to: temporary, options:.atomic)
        do { try FileManager.default.linkItem(at: temporary, to: marker) }
        catch { if !FileManager.default.fileExists(atPath:marker.path) { throw error } }
        if let value = try JSONSerialization.jsonObject(with:Data(contentsOf:marker)) as? [String:Any], value["revision"] as? String == revision {
            try acknowledge(id,revision)
        }
    }
    func acknowledge(_ id: String, _ revision: String) throws {
        guard revision.count == 64, revision.allSatisfy({ "0123456789abcdef".contains($0) }) else { throw CocoaError(.fileWriteInvalidFileName) }
        let target = file(id, revision)
        try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let data = try JSONSerialization.data(withJSONObject: ["version":1,"revision":revision])
        try data.write(to: target, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions:0o600], ofItemAtPath: target.path)
    }
}

struct PetReplyHistory: Decodable {
    struct Result: Decodable {
        struct Entry: Decodable { let kind: String; let role: String?; let text: String? }
        let orcaSessionId: String
        let entries: [Entry]
        let state: String?
        func latest(preview: String) -> (String, String)? {
            guard state != "working", let index = entries.lastIndex(where: { $0.kind == "message" && $0.role == "assistant" && $0.text?.isEmpty == false }), let text = entries[index].text,
                  preview.isEmpty || text.hasPrefix(preview) else { return nil }
            let context = entries.prefix(index).last(where: { $0.kind == "message" && $0.role == "user" })?.text ?? ""
            return (text, context)
        }
    }
    let result: Result
}

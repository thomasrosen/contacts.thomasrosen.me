import AppKit
import Combine

/*
 * The server is a program of its own (src/archive/main.ts, run by the Node that lies in the app). It
 * says how it stands, one line of JSON each time, and is told what to do the same way. When the app
 * ends its input ends, and with that the server.
 */

struct Report: Decodable {
  struct Line: Decodable, Hashable {
    let text: String
    let bad: Bool?
    let part: Double?
  }
  let state: String
  let why: String?
  let folder: String?
  let name: String?
  let address: String?
  let trusted: Bool?
  let cloud: String?
  let network: Bool?
  let lines: [Line]
}
private struct Said: Decodable {
  let texts: [String: String]?
  let n: Int?
  let error: String?
}

final class Server: ObservableObject {
  @Published private(set) var report: Report?
  @Published private(set) var texts: [String: String] = [:]
  private var process: Process?
  private var input: FileHandle?
  private var answers: [Int: (String) -> Void] = [:]
  private var count = 0
  private var ending = false
  /// hears every state at once, also while the app itself waits
  private var watcher: ((String) -> Void)?
  private let lock = NSLock()

  func text(_ key: String) -> String { texts[key] ?? "" }

  func start() {
    let p = Process(), out = Pipe(), into = Pipe(), inside = Bundle.main.bundleURL.appendingPathComponent("Contents")
    p.executableURL = inside.appendingPathComponent("Helpers/node")
    p.arguments = ["--no-warnings", inside.appendingPathComponent("Resources/contacts-archiv.mjs").path, "start", "--app"]
    var env = ProcessInfo.processInfo.environment
    env["CONTACTS_LANG"] = Locale.preferredLanguages.first ?? "en"
    env["CONTACTS_PICTURES"] = String(data: try! JSONEncoder().encode([Bundle.main.executablePath!, "--pictures"]), encoding: .utf8)
    p.environment = env
    p.standardOutput = out
    p.standardInput = into
    if let log = Server.log() { p.standardError = log }
    p.terminationHandler = { [weak self] _ in
      DispatchQueue.main.asyncAfter(deadline: .now() + 3) { if let self, !self.ending { self.start() } }
    }
    do { try p.run() } catch { return NSLog("server: %@", "\(error)") }
    process = p
    input = into.fileHandleForWriting
    Thread { [weak self] in
      var rest = Data()
      while true {
        let more = out.fileHandleForReading.availableData
        if more.isEmpty { return }
        rest += more
        while let end = rest.firstIndex(of: 10) {
          self?.heard(Data(rest[rest.startIndex..<end]))
          rest = Data(rest[(end + 1)...])
        }
      }
    }.start()
  }
  private func heard(_ line: Data) {
    if let r = try? JSONDecoder().decode(Report.self, from: line) {
      lock.lock()
      let hears = watcher
      lock.unlock()
      hears?(r.state)
      DispatchQueue.main.async { self.report = r }
    } else if let s = try? JSONDecoder().decode(Said.self, from: line) {
      DispatchQueue.main.async {
        if let t = s.texts { self.texts = t }
        if let n = s.n { self.answers.removeValue(forKey: n)?(s.error ?? "") }
      }
    }
  }

  func tell(_ what: String, set: [String: String]? = nil, then: ((String) -> Void)? = nil) {
    count += 1
    var m: [String: Any] = ["do": what, "n": count]
    if let set { m["set"] = set }
    if let then { answers[count] = then }
    try? input?.write(contentsOf: JSONSerialization.data(withJSONObject: m) + Data("\n".utf8))
  }

  /// The disk is about to go: everything on it is closed before the Mac takes it away.
  func release(_ volume: URL) {
    guard let folder = report?.folder, report?.state != "no-folder", (folder + "/").hasPrefix(volume.path == "/" ? "/" : volume.path + "/") else { return }
    let done = DispatchSemaphore(value: 0)
    lock.lock()
    watcher = { if $0 != "running" && $0 != "starting" { done.signal() } }
    lock.unlock()
    tell("release")
    _ = done.wait(timeout: .now() + 6)
    lock.lock()
    watcher = nil
    lock.unlock()
  }

  func end() {
    ending = true
    try? input?.close()
    let until = Date().addingTimeInterval(6)
    while process?.isRunning == true, Date() < until { usleep(50_000) }
    if process?.isRunning == true { process?.terminate() }
  }

  /// Library/Logs, begun anew when it gets long.
  private static func log() -> FileHandle? {
    let at = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0].appendingPathComponent("Logs/Contacts Archiv.log")
    try? FileManager.default.createDirectory(at: at.deletingLastPathComponent(), withIntermediateDirectories: true)
    let size = (try? FileManager.default.attributesOfItem(atPath: at.path)[.size]) as? Int
    if size == nil || size! > 5_000_000 { FileManager.default.createFile(atPath: at.path, contents: nil) }
    let file = try? FileHandle(forWritingTo: at)
    _ = try? file?.seekToEnd()
    return file
  }
}

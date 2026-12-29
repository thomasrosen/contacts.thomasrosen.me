import AppKit

/*
 * What only a program for the Mac can do, for the server of the app (src/desktop/server.ts):
 *
 *   --pictures  makes previews (Pictures.swift)
 *   --model     asks Apple's model (Model.swift)
 *   --disks     says when a disk is about to go, one line with its path, and holds the Mac up until
 *               a line comes back, at most a few seconds: until then everything on it is closed
 */

if CommandLine.arguments.contains("--pictures") { Pictures.run() }
if CommandLine.arguments.contains("--model") { Model.run() }
guard CommandLine.arguments.contains("--disks") else { exit(1) }

let answered = DispatchSemaphore(value: 0)
Thread {
  while readLine() != nil { answered.signal() }
  exit(0)
}.start()
// no symbol in the Dock
NSApplication.shared.setActivationPolicy(.prohibited)
NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.willUnmountNotification, object: nil, queue: nil) { note in
  guard let volume = note.userInfo?[NSWorkspace.volumeURLUserInfoKey] as? URL else { return }
  while answered.wait(timeout: .now()) == .success {}
  FileHandle.standardOutput.write(Data((volume.path + "\n").utf8))
  _ = answered.wait(timeout: .now() + 7)
}
NSApplication.shared.run()

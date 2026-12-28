import AppKit
import Combine
import SwiftUI

/*
 * The app around the archive: a symbol in the menu bar that says how it stands, and a window with the
 * settings. Everything it does is in the server (Server.swift); all words come from there, too.
 */

if CommandLine.arguments.contains("--pictures") { Pictures.run() }

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate, NSWindowDelegate {
  private let server = Server()
  private var item: NSStatusItem!
  private var window: NSWindow?
  private var watching: Set<AnyCancellable> = []
  private var asked = false

  func applicationDidFinishLaunching(_ note: Notification) {
    item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    let menu = NSMenu()
    menu.delegate = self
    menu.autoenablesItems = false
    item.menu = menu
    server.$report.receive(on: DispatchQueue.main).sink { [weak self] in self?.show($0) }.store(in: &watching)
    let disks = NSWorkspace.shared.notificationCenter
    disks.addObserver(forName: NSWorkspace.willUnmountNotification, object: nil, queue: nil) { [weak self] n in
      if let volume = n.userInfo?[NSWorkspace.volumeURLUserInfoKey] as? URL { self?.server.release(volume) }
    }
    disks.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in self?.server.tell("wake") }
    server.start()
  }
  func applicationWillTerminate(_ note: Notification) { server.end() }
  /// Opened once more from the Finder: whoever does that looks for a window.
  func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
    settings()
    return false
  }

  private func show(_ report: Report?) {
    let bad = report?.lines.contains { $0.bad == true } == true, off = report?.state != "running"
    let image = NSImage(systemSymbolName: bad ? "externaldrive.badge.exclamationmark" : off ? "externaldrive" : "externaldrive.badge.checkmark", accessibilityDescription: server.text("title"))
    image?.isTemplate = true
    item.button?.image = image
    item.button?.toolTip = report?.lines.first?.text
    if report?.state == "setup", !asked {
      asked = true
      settings()
    }
  }

  func menuNeedsUpdate(_ menu: NSMenu) {
    menu.removeAllItems()
    func line(_ text: String) { menu.addItem(withTitle: text, action: nil, keyEquivalent: "").isEnabled = false }
    func act(_ key: String, _ action: Selector, _ letter: String = "") { menu.addItem(withTitle: server.text(key), action: action, keyEquivalent: letter).target = self }
    let r = server.report
    for l in r?.lines ?? [] { line(l.text) }
    if let why = r?.why { line(String(why.prefix(80))) }
    menu.addItem(.separator())
    act("app-open", #selector(openApp))
    if r?.folder != nil, r?.state != "no-folder" { act("folder-show", #selector(showFolder)) }
    if r?.state == "running" {
      act("scan", #selector(scan))
      act("pause", #selector(pause))
      if r?.trusted == false { act("trust", #selector(trust)) }
    }
    if r?.state == "paused" { act("resume", #selector(resume)) }
    if r?.state == "no-database" { act("new-database", #selector(newDatabase)) }
    menu.addItem(.separator())
    act("settings", #selector(settings), ",")
    menu.addItem(withTitle: server.text("quit"), action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
  }
  @objc private func openApp() {
    if let u = URL(string: server.report?.cloud ?? "https://contacts.thomasrosen.me") { NSWorkspace.shared.open(u) }
  }
  @objc private func showFolder() {
    if let f = server.report?.folder { NSWorkspace.shared.open(URL(fileURLWithPath: f)) }
  }
  @objc private func scan() { server.tell("scan") }
  @objc private func pause() { server.tell("pause") }
  /// macOS asks for the password of this user
  @objc private func trust() { server.tell("trust") }
  @objc private func resume() { server.tell("resume") }
  @objc private func newDatabase() { server.tell("new-database") }

  @objc func settings() {
    if window == nil {
      let w = NSWindow(contentViewController: NSHostingController(rootView: SettingsView(server: server) { [weak self] in self?.window?.close() }))
      w.title = server.text("title")
      w.styleMask = [.titled, .closable]
      w.isReleasedWhenClosed = false
      w.delegate = self
      w.center()
      window = w
    }
    NSApp.setActivationPolicy(.regular)
    NSApp.activate(ignoringOtherApps: true)
    window?.makeKeyAndOrderFront(nil)
    if let path = ProcessInfo.processInfo.environment["CONTACTS_WINDOW_PICTURE"] { DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.picture(path) } }
  }
  /// A new window next time, with what is set then; no icon in the Dock without one.
  func windowWillClose(_ note: Notification) {
    window = nil
    NSApp.setActivationPolicy(.accessory)
  }
  /// For looking at it on a computer without a screen (mac/test.sh).
  private func picture(_ path: String) {
    guard let view = window?.contentView, let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds) else { return }
    view.cacheDisplay(in: view.bounds, to: rep)
    try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: path))
  }
}

/// ⌘C, ⌘V and the like only work in text fields if a menu has them.
private func mainMenu() -> NSMenu {
  let bar = NSMenu(), app = NSMenu(), edit = NSMenu(), window = NSMenu()
  app.addItem(withTitle: "", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
  for (action, letter) in [("undo:", "z"), ("cut:", "x"), ("copy:", "c"), ("paste:", "v"), ("selectAll:", "a")] { edit.addItem(withTitle: "", action: Selector((action)), keyEquivalent: letter) }
  window.addItem(withTitle: "", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
  for m in [app, edit, window] { bar.addItem(withTitle: "", action: nil, keyEquivalent: "").submenu = m }
  return bar
}

let app = NSApplication.shared
private let delegate = AppDelegate()
app.delegate = delegate
app.mainMenu = mainMenu()
app.setActivationPolicy(.accessory)
app.run()

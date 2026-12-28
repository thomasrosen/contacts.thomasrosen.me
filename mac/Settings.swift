import AppKit
import ServiceManagement
import SwiftUI

/// The window with the settings. A password field that stays empty leaves the password as it is.
struct SettingsView: View {
  @ObservedObject var server: Server
  let close: () -> Void
  @State private var folder = ""
  @State private var name = ""
  @State private var cloud = ""
  @State private var cloudPassword = ""
  @State private var password = ""
  @State private var network = false
  @State private var atLogin = SMAppService.mainApp.status == .enabled
  @State private var error = ""
  @State private var busy = false
  @State private var filled = false

  private var isNew: Bool { server.report?.folder == nil }
  private var kept: Text? { isNew ? nil : Text(server.text("unchanged")) }

  var body: some View {
    VStack(spacing: 0) {
      Form {
        Section {
          LabeledContent(server.text("folder")) {
            HStack {
              Text(folder).truncationMode(.middle).lineLimit(1).foregroundStyle(.secondary).help(folder)
              Button(server.text("folder-choose"), action: choose)
            }
          }
        } footer: {
          Text(server.text("folder-about")).font(.footnote).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
        }
        Section {
          TextField(server.text("cloud"), text: $cloud)
          SecureField(server.text("cloud-password"), text: $cloudPassword, prompt: kept)
        }
        Section {
          TextField(server.text("name"), text: $name)
          SecureField(server.text("password"), text: $password, prompt: kept)
          Toggle(server.text("network"), isOn: $network)
        } footer: {
          Text(server.text("password-about")).font(.footnote).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
        }
        Section {
          Toggle(server.text("login-start"), isOn: $atLogin)
        }
        if let lines = server.report?.lines, !isNew {
          Section {
            ForEach(lines, id: \.self) { l in
              if l.bad == true {
                Label(l.text, systemImage: "exclamationmark.triangle").foregroundStyle(.orange)
              } else {
                Text(l.text)
              }
            }
          }
        }
      }
      .formStyle(.grouped)
      HStack {
        Text(error).font(.callout).foregroundStyle(.red)
        Spacer()
        Button(server.text("save"), action: save)
          .keyboardShortcut(.defaultAction)
          .disabled(busy || folder.isEmpty || (isNew && (cloudPassword.isEmpty || password.isEmpty)))
      }
      .padding([.horizontal, .bottom], 20)
      .padding(.top, 8)
    }
    .frame(width: 520, height: 620)
    .onAppear(perform: fill)
    .onReceive(server.$report) { _ in DispatchQueue.main.async(execute: fill) }
  }

  /// Once, with what is set: afterwards somebody may be typing.
  private func fill() {
    guard !filled, let r = server.report else { return }
    filled = true
    folder = r.folder ?? ""
    name = r.name ?? Host.current().localizedName ?? ""
    cloud = (r.cloud ?? "https://contacts.thomasrosen.me").replacingOccurrences(of: "https://", with: "")
    network = r.network ?? false
  }
  private func choose() {
    let panel = NSOpenPanel()
    panel.canChooseDirectories = true
    panel.canChooseFiles = false
    panel.canCreateDirectories = true
    if !folder.isEmpty { panel.directoryURL = URL(fileURLWithPath: folder) }
    if panel.runModal() == .OK, let url = panel.url { folder = url.path }
  }
  private func save() {
    busy = true
    error = ""
    var set = ["folder": folder, "name": name, "cloud": cloud, "network": network ? "true" : "false"]
    if !cloudPassword.isEmpty { set["cloud-password"] = cloudPassword }
    if !password.isEmpty { set["password"] = password }
    server.tell("set", set: set) { why in
      busy = false
      error = why
      if (SMAppService.mainApp.status == .enabled) != atLogin {
        do {
          if atLogin { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
        } catch let fault {
          error = fault.localizedDescription
        }
      }
      if error.isEmpty { close() }
    }
  }
}

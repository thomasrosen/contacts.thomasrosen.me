import Foundation
import FoundationModels

/*
 * Asks the model the Mac brings along (Apple Intelligence) for the server (src/archive/apple.ts). It runs on
 * the Mac itself, nobody has to agree to anything or install anything, only Apple Intelligence has to be on.
 * One question each time it is started (`--model`): a JSON object over stdin, one of JSON as the answer.
 * Without a prompt it only says whether the model can be asked.
 *
 * From macOS 27 on: the model before it took half as much text, too little for the app's instructions.
 */

struct ModelAsk: Decodable {
  let system: String?
  let prompt: String?
}

struct ModelAnswer: Encodable {
  /// ready, off (Apple Intelligence is turned off) or none
  var state: String?
  var text: String?
  var error: String?
}

enum Model {
  static func run() -> Never {
    Task.detached {
      let answer = await answered(FileHandle.standardInput.readDataToEndOfFile())
      FileHandle.standardOutput.write((try? JSONEncoder().encode(answer)) ?? Data("{}".utf8))
      exit(0)
    }
    dispatchMain()
  }

  private static func answered(_ input: Data) async -> ModelAnswer {
    guard #available(macOS 27.0, *) else { return ModelAnswer(state: "none") }
    do {
      let ask = try JSONDecoder().decode(ModelAsk.self, from: input)
      guard let prompt = ask.prompt else { return ModelAnswer(state: state()) }
      return ModelAnswer(text: try await say(ask.system ?? "", prompt))
    } catch {
      return ModelAnswer(error: String(describing: error))
    }
  }

  @available(macOS 27.0, *)
  private static func state() -> String {
    switch SystemLanguageModel.default.availability {
    case .available: return "ready"
    case .unavailable(.appleIntelligenceNotEnabled): return "off"
    default: return "none"
    }
  }

  @available(macOS 27.0, *)
  private static func say(_ system: String, _ prompt: String) async throws -> String {
    // sentences and searches come back as they were, labelled or translated: what they are about is not to be judged
    let model = SystemLanguageModel(useCase: .general, guardrails: .permissiveContentTransformations)
    let session = system.isEmpty ? LanguageModelSession(model: model) : LanguageModelSession(model: model) { system }
    // the same question gets the same answer
    return try await session.respond(to: prompt, options: GenerationOptions(sampling: .greedy)).content
  }
}

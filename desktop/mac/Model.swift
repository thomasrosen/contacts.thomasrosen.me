import Foundation
import FoundationModels
import ImageIO

/*
 * Asks the model the Mac brings along (Apple Intelligence) for the server (src/archive/apple.ts). It runs on
 * the Mac itself, nobody has to agree to anything or install anything, only Apple Intelligence has to be on.
 * One question each time it is started (`--model`): a JSON object over stdin, one line of JSON as the answer.
 * Without a prompt it only says whether the model can be asked.
 *
 * From macOS 27 on: the model before it could not read pictures and took half as much text.
 */

struct ModelAsk: Decodable {
  let system: String?
  let prompt: String?
  let schema: ModelForm?
  /// a JPEG, PNG or whatever else the Mac reads
  let picture: Data?
  /// the answer only says again what it was given, so what that is about need not be judged
  let rewrites: Bool?
}

/// The JSON Schema of an answer, as far as the app uses it (src/model/aiTasks.ts).
final class ModelForm: Decodable {
  let type: String
  let description: String?
  let items: ModelForm?
  let properties: [String: ModelForm]?
  /// in the order in which they are filled in
  let required: [String]?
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
      return ModelAnswer(text: try await say(ask, prompt))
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
  private static func say(_ ask: ModelAsk, _ prompt: String) async throws -> String {
    let model = SystemLanguageModel(useCase: .general, guardrails: ask.rewrites == true ? .permissiveContentTransformations : .default)
    let system = ask.system ?? ""
    let session = system.isEmpty ? LanguageModelSession(model: model) : LanguageModelSession(model: model) { system }
    // the same question gets the same answer
    let options = GenerationOptions(samplingMode: .greedy)
    let whole: Prompt
    if let picture = ask.picture {
      guard let source = CGImageSourceCreateWithData(picture as CFData, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { throw CocoaError(.fileReadCorruptFile) }
      whole = Prompt {
        prompt
        Attachment(image)
      }
    } else {
      whole = Prompt { prompt }
    }
    guard let form = ask.schema else { return try await session.respond(to: whole, options: options).content }
    let schema = try GenerationSchema(root: shape(form, "Answer"), dependencies: [])
    return try await session.respond(to: whole, schema: schema, options: options).content.jsonString
  }

  @available(macOS 27.0, *)
  private static func shape(_ form: ModelForm, _ name: String) -> DynamicGenerationSchema {
    switch form.type {
    case "object":
      let fields = form.properties ?? [:]
      return DynamicGenerationSchema(name: name, description: form.description, properties: (form.required ?? fields.keys.sorted()).compactMap { key in
        fields[key].map { DynamicGenerationSchema.Property(name: key, description: $0.description, schema: shape($0, "\(name)_\(key)"), isOptional: false) }
      })
    case "array": return DynamicGenerationSchema(arrayOf: form.items.map { shape($0, "\(name)_item") } ?? DynamicGenerationSchema(type: String.self, guides: []), minimumElements: nil, maximumElements: nil)
    case "integer": return DynamicGenerationSchema(type: Int.self, guides: [])
    case "number": return DynamicGenerationSchema(type: Double.self, guides: [])
    case "boolean": return DynamicGenerationSchema(type: Bool.self, guides: [])
    default: return DynamicGenerationSchema(type: String.self, guides: [])
    }
  }
}

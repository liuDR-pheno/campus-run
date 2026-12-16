import Foundation
import Vision

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["zh-Hans", "en-US"]
let data = FileHandle.standardInput.readDataToEndOfFile()
try VNImageRequestHandler(data: data).perform([request])
let rows: [[String: Any]] = (request.results ?? []).compactMap { item in
    guard let text = item.topCandidates(1).first?.string else { return nil }
    return ["text": text, "x": item.boundingBox.midX, "y": item.boundingBox.midY]
}
try FileHandle.standardOutput.write(contentsOf: JSONSerialization.data(withJSONObject: rows))

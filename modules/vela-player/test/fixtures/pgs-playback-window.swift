import Foundation

@main
struct Probe {
    static func main() throws {
        let input = FileHandle.standardInput.readDataToEndOfFile()
        let fields = try JSONSerialization.jsonObject(with: input) as! [String: Any]
        let window = PgsPlaybackWindow(fields)!
        let summary: [String: Any] = [
            "subtitleFormats": AppleSubtitleCapabilities.formats,
            "imageSubtitleWindowFormats": AppleSubtitleCapabilities.windowFormats,
            "sup": window.sup(origin: 52).base64EncodedString(),
        ]
        FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: summary))
    }
}

import Foundation

struct HLSCaptionDeclaration: Sendable, Equatable {
    let codec: String
    let service: Int
    var language: String? = nil

    private static let attribute = try! NSRegularExpression(pattern: #"([A-Z0-9-]+)=(?:"([^"]*)"|([^,]*))(?:,|$)"#)

    static func parse(_ manifest: String) -> [String: HLSCaptionDeclaration] {
        guard manifest.hasPrefix("#EXTM3U") else { return [:] }
        var declarations: [String: HLSCaptionDeclaration] = [:]
        var ambiguous: Set<String> = []
        for line in manifest.split(whereSeparator: \.isNewline) where line.hasPrefix("#EXT-X-MEDIA:") {
            let attributes = String(line.dropFirst("#EXT-X-MEDIA:".count))
            var fields: [String: String] = [:]
            for match in attribute.matches(in: attributes, range: NSRange(attributes.startIndex..., in: attributes)) {
                guard let key = Range(match.range(at: 1), in: attributes),
                      let value = Range(match.range(at: 2), in: attributes) ?? Range(match.range(at: 3), in: attributes) else { continue }
                fields[String(attributes[key])] = String(attributes[value])
            }
            guard let name = fields["NAME"], !name.isEmpty else { continue }
            if fields["TYPE"] == "SUBTITLES" { ambiguous.insert(name) }
            guard fields["TYPE"] == "CLOSED-CAPTIONS", let id = fields["INSTREAM-ID"] else { continue }
            let fact: HLSCaptionDeclaration
            if id.hasPrefix("CC"), let channel = Int(id.dropFirst(2)), (1...4).contains(channel) {
                fact = HLSCaptionDeclaration(codec: "cea-608", service: channel, language: fields["LANGUAGE"])
            } else if id.hasPrefix("SERVICE"), let service = Int(id.dropFirst(7)), (1...63).contains(service) {
                fact = HLSCaptionDeclaration(codec: "cea-708", service: service, language: fields["LANGUAGE"])
            } else { continue }
            if let existing = declarations[name], existing != fact { ambiguous.insert(name) }
            declarations[name] = fact
        }
        for name in ambiguous { declarations.removeValue(forKey: name) }
        return declarations
    }
}

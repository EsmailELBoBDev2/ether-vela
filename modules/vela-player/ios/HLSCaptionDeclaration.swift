import CoreMedia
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
            let fields = attributes(String(line.dropFirst("#EXT-X-MEDIA:".count)))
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

    static func attributes(_ attributes: String) -> [String: String] {
        var fields: [String: String] = [:]
        for match in attribute.matches(in: attributes, range: NSRange(attributes.startIndex..., in: attributes)) {
            guard let key = Range(match.range(at: 1), in: attributes),
                  let value = Range(match.range(at: 2), in: attributes) ?? Range(match.range(at: 3), in: attributes) else { continue }
            fields[String(attributes[key])] = String(attributes[value])
        }
        return fields
    }
}

struct HLSDolbyVision: Equatable {
    let profile: Int
    let level: Int
    let compatibility: Int

    var name: String { profile == 8 && compatibility != 0 ? "\(profile).\(compatibility)" : String(profile) }

    init(profile: Int, level: Int, compatibility: Int) {
        self.profile = profile
        self.level = level
        self.compatibility = compatibility
    }

    init?(description: CMFormatDescription) {
        let subtype = CMFormatDescriptionGetMediaSubType(description)
        guard [kCMVideoCodecType_HEVC, 0x68657631, kCMVideoCodecType_DolbyVisionHEVC, 0x64766865].contains(subtype),
              let atoms = CMFormatDescriptionGetExtension(description, extensionKey: kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms) as? [String: Data],
              let data = atoms["dvvC"] ?? atoms["dvcC"], data.count >= 5 else { return nil }
        let bytes = Array(data.prefix(5))
        let profile = Int(bytes[2] >> 1)
        guard profile > 0 else { return nil }
        self.init(profile: profile, level: Int((bytes[2] & 1) << 5 | bytes[3] >> 3), compatibility: Int(bytes[4] >> 4))
    }

    /// Classify the active rendition, or use a declaration common to every rendition in the master.
    static func declared(in manifest: String, base: URL, active: URL?) -> Self? {
        let lines = manifest.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }
        guard lines.first == "#EXTM3U" else { return nil }
        let variants = lines.indices.filter { lines[$0].hasPrefix("#EXT-X-STREAM-INF:") }
        if let active, let index = variants.first(where: { index in
            lines.indices.contains(index + 1) && URL(string: lines[index + 1], relativeTo: base)?.absoluteURL == active
        }) {
            return declared(in: lines[index])
        }
        guard let first = variants.first, let common = declared(in: lines[first]),
              variants.allSatisfy({ declared(in: lines[$0]) == common }) else { return nil }
        return common
    }

    private static func declared(in line: String) -> Self? {
        let fields = HLSCaptionDeclaration.attributes(String(line.dropFirst("#EXT-X-STREAM-INF:".count)))
        guard fields["CODECS"]?.split(separator: ",").contains(where: {
            let codec = $0.trimmingCharacters(in: .whitespaces).lowercased()
            return codec.hasPrefix("hvc1.") || codec.hasPrefix("hev1.")
        }) == true else { return nil }
        for value in fields["SUPPLEMENTAL-CODECS"]?.split(separator: ",") ?? [] {
            let parts = value.trimmingCharacters(in: .whitespaces).lowercased().split(separator: "/")
            let codec = parts.first?.split(separator: ".") ?? []
            guard codec.count == 3, ["dvh1", "dvhe"].contains(codec[0]),
                  let profile = Int(codec[1]), profile > 0, let level = Int(codec[2]), level > 0 else { continue }
            let compatibility: Int
            switch parts.dropFirst().first {
            case "db1p": compatibility = 1
            case "db2g": compatibility = 2
            case "db4h", "db4g": compatibility = 4
            default:
                switch fields["VIDEO-RANGE"] {
                case "PQ": compatibility = 1
                case "SDR": compatibility = 2
                case "HLG": compatibility = 4
                default: compatibility = 0
                }
            }
            return Self(profile: profile, level: level, compatibility: compatibility)
        }
        return nil
    }
}

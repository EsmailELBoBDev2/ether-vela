import CoreMedia
import Foundation

@main
struct Probe {
    static func main() {
        let base = URL(string: "https://example.test/master.m3u8")!
        let variant = """
        #EXT-X-STREAM-INF:CODECS="hvc1.2.4.L153,mp4a.40.2",SUPPLEMENTAL-CODECS="dvh1.08.06/db1p",VIDEO-RANGE=PQ
        dv.m3u8
        """
        let master = "#EXTM3U\n" + variant
        let expected = HLSDolbyVision(profile: 8, level: 6, compatibility: 1)
        precondition(HLSDolbyVision.declared(in: master, base: base, active: nil) == expected)
        let mixed = master + "\n#EXT-X-STREAM-INF:CODECS=\"hvc1.2.4.L153\"\npq.m3u8"
        precondition(HLSDolbyVision.declared(in: mixed, base: base, active: nil) == nil)
        precondition(HLSDolbyVision.declared(in: mixed, base: base, active: URL(string: "https://example.test/dv.m3u8")) == expected)

        for atom in ["dvvC", "dvcC", "hvcC"] {
            let extensions = [kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms as String:
                [atom: Data([1, 0, 16, 49, 16])]]
            var description: CMVideoFormatDescription?
            precondition(CMVideoFormatDescriptionCreate(allocator: kCFAllocatorDefault, codecType: kCMVideoCodecType_HEVC,
                width: 1920, height: 1080, extensions: extensions as CFDictionary, formatDescriptionOut: &description) == noErr)
            let evidence = HLSDolbyVision(description: description!)
            precondition(evidence == (atom == "hvcC" ? nil : expected))
        }
    }
}

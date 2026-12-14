import Foundation

@main struct Probe {
    static func main() {
        let manifest = """
        #EXTM3U
        #EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="cc",NAME="English, CC",INSTREAM-ID="CC1"
        #EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="cc",NAME="Spanish",LANGUAGE="es",INSTREAM-ID="SERVICE2"
        #EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="cc",NAME="Ambiguous",INSTREAM-ID="CC2"
        #EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="Ambiguous",URI="sidecar.m3u8"
        #EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="cc",NAME="Out of range",INSTREAM-ID="SERVICE64"
        """
        precondition(HLSCaptionDeclaration.parse(manifest) == [
            "English, CC": HLSCaptionDeclaration(codec: "cea-608", service: 1),
            "Spanish": HLSCaptionDeclaration(codec: "cea-708", service: 2, language: "es"),
        ])
        precondition(HLSCaptionDeclaration.parse("#EXTM3U\n#EXTINF:6,\nsegment.m4s").isEmpty)
    }
}

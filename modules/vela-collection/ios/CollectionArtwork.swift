import ImageIO
import SDWebImage
import SDWebImageSVGCoder
import UIKit

final class CollectionArtwork {
    static let shared = CollectionArtwork()
    private final class Key: NSObject {
        let artwork: CollectionPaint.Artwork
        init(_ artwork: CollectionPaint.Artwork) { self.artwork = artwork }
        override var hash: Int { artwork.hashValue }
        override func isEqual(_ object: Any?) -> Bool { (object as? Key)?.artwork == artwork }
    }
    private let cache = NSCache<Key, CGImage>()
    private let decode = DispatchQueue(label: "app.ether.vela.collection.artwork", qos: .userInitiated)
    private var inFlight: [CollectionPaint.Artwork: [(CGImage?) -> Void]] = [:]

    private init() { cache.totalCostLimit = 64 * 1024 * 1024 }

    func cached(_ artwork: CollectionPaint.Artwork) -> CGImage? { cache.object(forKey: Key(artwork)) }

    // The flight table and subscriber delivery are main-thread only.
    func load(_ artwork: CollectionPaint.Artwork, completion: @escaping (CGImage?) -> Void) {
        if let image = cached(artwork) { completion(image); return }
        guard let url = artwork.url else { completion(nil); return }
        if inFlight[artwork] != nil {
            inFlight[artwork]?.append(completion)
            return
        }
        inFlight[artwork] = [completion]
        let finish: (Data?) -> Void = { data in
            self.decode.async {
                let image = data.flatMap { Self.decode($0, artwork) }
                if let image { self.cache.setObject(image, forKey: Key(artwork), cost: image.bytesPerRow * image.height) }
                DispatchQueue.main.async {
                    let callbacks = self.inFlight.removeValue(forKey: artwork) ?? []
                    callbacks.forEach { $0(image) }
                }
            }
        }
        if url.isFileURL || url.scheme == "data" {
            decode.async { finish(try? Data(contentsOf: url)) }
        } else if url.scheme == "http" || url.scheme == "https" {
            var request = URLRequest(url: url)
            artwork.headers.forEach { request.setValue($0.value, forHTTPHeaderField: $0.key) }
            URLSession.shared.dataTask(with: request) { data, response, _ in
                let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                finish((200..<300).contains(status) ? data : nil)
            }.resume()
        } else {
            finish(nil)
        }
    }

    static func svg(_ data: Data, pixels: CGSize) -> CGImage? {
        SDImageSVGCoder.shared.decodedImage(with: data, options: [
            .decodeThumbnailPixelSize: NSValue(cgSize: pixels),
        ])?.cgImage
    }

    private static func decode(_ data: Data, _ artwork: CollectionPaint.Artwork) -> CGImage? {
        let target = CGSize(width: artwork.width, height: artwork.height)
        if SDImageSVGCoder.shared.canDecode(from: data) { return svg(data, pixels: target) }
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.doubleValue,
              let height = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.doubleValue,
              width > 0, height > 0 else { return nil }
        let rotated = ((properties[kCGImagePropertyOrientation] as? NSNumber)?.intValue ?? 1) >= 5
        let targetWidth = rotated ? target.height : target.width
        let targetHeight = rotated ? target.width : target.height
        let sx = targetWidth / width, sy = targetHeight / height
        let ratio = artwork.fit == "cover" ? max(sx, sy) : min(sx, sy)
        let pixels = min(4096, max(1, ceil(max(width, height) * min(1, ratio))))
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: pixels,
        ] as CFDictionary)
    }
}

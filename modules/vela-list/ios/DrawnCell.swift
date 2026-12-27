import React
import SDWebImage
import SDWebImageSVGCoder
import UIKit

struct ListPalette {
    let raw: [String: Any]
    init(_ raw: [String: Any]) { self.raw = raw }
    func size(_ key: String, _ fallback: CGFloat = 0) -> CGFloat { (raw[key] as? NSNumber)?.doubleValue ?? fallback }
    func colour(_ key: String) -> CGColor? {
        guard let number = raw[key] as? NSNumber else { return nil }
        let n = UInt32(truncatingIfNeeded: number.int64Value)
        return UIColor(red: CGFloat((n >> 16) & 255) / 255, green: CGFloat((n >> 8) & 255) / 255,
                       blue: CGFloat(n & 255) / 255, alpha: CGFloat(n >> 24) / 255).cgColor
    }
    var height: CGFloat { size("height", 44) }
    var checkLeading: Bool { raw["check"] as? String == "leading" }
}

// The cell composes Core Animation layers. Text/layout and image requests are set on binding
// or geometry changes. The focus update paints the existing layers in place.
final class DrawnCell: UICollectionViewCell {
    private let fill = CALayer(), imageSurface = CALayer(), picture = CALayer()
    private let progress = CALayer(), elapsed = CALayer(), separator = CALayer()
    private let labels = (0..<7).map { _ in CATextLayer() }
    private var inks: [CGColor?] = Array(repeating: nil, count: 7)
    private var count = 0
    private var row: ListRow?
    private var palette = ListPalette([:])
    private var loading: SDWebImageCombinedOperation?
    private var imageKey: String?
    private var pictureURL: String?
    private var visible = false
    private(set) var selectedRow = false
    private(set) var rtl = false
    private(set) var fontScale: CGFloat = 1
    private var focused = false
    private var pendingLayout = true
    private var lastSize = CGSize.zero
    private static let fonts = NSCache<NSString, UIFont>()
    private static let registerSVG: Void = { SDImageCodersManager.shared.addCoder(SDImageSVGCoder.shared) }()

    override init(frame: CGRect) {
        super.init(frame: frame)
        _ = Self.registerSVG
        [fill, imageSurface, separator, progress, elapsed].forEach(contentView.layer.addSublayer)
        imageSurface.addSublayer(picture)
        imageSurface.masksToBounds = true
        picture.contentsGravity = .resizeAspect
        for layer in labels {
            layer.contentsScale = traitCollection.displayScale
            layer.truncationMode = .end
            contentView.layer.addSublayer(layer)
        }
        isAccessibilityElement = true
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func prepareForReuse() {
        super.prepareForReuse()
        cancelImage()
        row = nil
        focused = false
    }

    func bind(row: ListRow, palette: ListPalette, selected: Bool, rtl: Bool, fontScale: CGFloat) {
        if pictureURL != row.image { clearPicture() }
        pictureURL = row.image
        self.row = row
        self.palette = palette
        self.selectedRow = selected
        self.rtl = rtl
        self.fontScale = fontScale
        focused = isFocused
        accessibilityIdentifier = row.testID
        accessibilityLabel = row.label ?? [row.leading, row.title, row.detail, row.extra, row.trailing]
            .compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", ")
        accessibilityTraits = row.kind == "heading" ? .header : .button
        if row.disabled == true { accessibilityTraits.insert(.notEnabled) }
        if selected || row.checked == true { accessibilityTraits.insert(.selected) }
        pendingLayout = true
        setNeedsLayout()
    }

    private func font(size: CGFloat, weight: String) -> UIFont {
        let family = palette.raw["font"] as? String
        let key = "\(family ?? "")|\(size)|\(weight)" as NSString
        if let cached = Self.fonts.object(forKey: key) { return cached }
        let value = RCTFont.update(nil, withFamily: family, size: NSNumber(value: Double(size)),
                                   weight: weight, style: nil, variant: nil, scaleMultiplier: 1) ?? .systemFont(ofSize: size)
        Self.fonts.countLimit = 48
        Self.fonts.setObject(value, forKey: key)
        return value
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard let row, pendingLayout || lastSize != bounds.size else { return }
        pendingLayout = false
        lastSize = bounds.size
        let width = bounds.width, height = bounds.height
        let inset = palette.size("inset"), gap = palette.size("gap", 10)
        let padding = palette.size("padding", 14)
        var start = padding, end = width - padding
        let titleSize = palette.size("titleSize", 14) * fontScale
        let detailSize = palette.size("detailSize", 12) * fontScale
        let titleFont = font(size: titleSize, weight: palette.raw["titleWeight"] as? String ?? "400")
        let detailFont = font(size: detailSize, weight: "400")
        let chosen = selectedRow || row.checked == true
        count = 0
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        fill.frame = bounds.insetBy(dx: 0, dy: inset)
        fill.cornerRadius = palette.size("radius")
        separator.backgroundColor = palette.colour("separator")
        separator.frame = CGRect(x: 0, y: height - 1, width: width, height: 1)

        func x(_ leading: CGFloat, _ w: CGFloat) -> CGFloat { rtl ? width - leading - w : leading }
        func text(_ string: String?, _ start: CGFloat, _ w: CGFloat, _ mid: CGFloat, _ face: UIFont, _ ink: String) {
            guard let string, !string.isEmpty, w >= 1, count < labels.count else { return }
            let label = labels[count]
            label.isHidden = false
            label.zPosition = 0
            label.alignmentMode = rtl ? .right : .left
            label.font = face
            label.fontSize = face.pointSize
            label.string = string
            inks[count] = palette.colour(ink)
            label.frame = CGRect(x: x(start, w), y: mid - ceil(face.lineHeight) / 2, width: w, height: ceil(face.lineHeight))
            count += 1
        }

        if palette.checkLeading {
            let w = max(14, titleSize)
            if chosen { text("✓", start, w, height / 2, titleFont, "accent") }
            start += w + gap
        }
        let tail: String? = chosen && !palette.checkLeading && row.kind != "track" ? "✓" : row.trailing ?? (row.marked == true ? "★" : nil)
        if let tail, !tail.isEmpty {
            let w = row.trailing == nil ? max(16, titleSize) : 54
            end -= w
            text(tail, end, w, height / 2, detailFont, row.trailing == nil ? "accent" : "secondary")
            end -= gap
        }
        if let leading = row.leading, !leading.isEmpty, row.kind != "channel" {
            let w: CGFloat = row.kind == "track" ? 28 : 24
            text(leading, start, w, height / 2, detailFont, "secondary")
            start += w + gap
        }
        let imageWidth = palette.size("imageWidth")
        if imageWidth > 0 && (row.kind == "channel" || row.image != nil) {
            let h = min(height, palette.size("imageHeight"))
            imageSurface.frame = CGRect(x: x(start, imageWidth), y: (height - h) / 2, width: imageWidth, height: h)
            imageSurface.cornerRadius = palette.size("imageRadius")
            imageSurface.backgroundColor = palette.colour("imageBackground")
            picture.frame = imageSurface.bounds
            imageSurface.isHidden = false
            let initials = row.title.split(separator: " ", maxSplits: 2).prefix(2).compactMap(\.first).map { $0.uppercased() }.joined()
            let placeholder = count
            text(initials, start + imageWidth * 0.27, imageWidth * 0.7, height / 2, detailFont, "secondary")
            // The image sits above the placeholder once it has arrived.
            if count > placeholder { labels[placeholder].isHidden = picture.contents != nil }
            start += imageWidth + gap
        } else {
            imageSurface.isHidden = true
        }

        let name = row.kind == "channel" ? row.leading.map { "\($0) · \(row.title)" } ?? row.title : row.title
        let lines = 1 + (row.detail?.isEmpty == false ? 1 : 0) + (row.extra?.isEmpty == false ? 1 : 0)
        let step = max(titleFont.lineHeight, detailFont.lineHeight)
        let y = height / 2 - CGFloat(lines - 1) * step / 2
        let available = end - start
        text(name, start, available, y, titleFont, row.kind == "heading" ? "secondary" : "ink")
        text(row.detail, start, available, y + step, detailFont, "secondary")
        text(row.extra, start, available, y + CGFloat(lines - 1) * step, detailFont, "secondary")
        for i in count..<labels.count { labels[i].isHidden = true }
        if let fraction = row.progress {
            progress.isHidden = false; elapsed.isHidden = false
            let w = max(0, width - start - padding), filled = w * min(1, max(0, fraction))
            progress.backgroundColor = palette.colour("separator")
            elapsed.backgroundColor = palette.colour("accent")
            progress.frame = CGRect(x: x(start, w), y: height - inset - 5, width: w, height: 2)
            elapsed.frame = CGRect(x: x(start, filled), y: height - inset - 5, width: filled, height: 2)
        } else {
            progress.isHidden = true; elapsed.isHidden = true
        }
        paintFocus()
        CATransaction.commit()
        if visible { loadImage() }
    }

    func highlight(_ value: Bool) {
        focused = value
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        paintFocus()
        CATransaction.commit()
    }

    private func paintFocus() {
        fill.backgroundColor = palette.colour(focused ? "focus" : selectedRow ? "selected" : "background")
        fill.borderWidth = focused && palette.colour("focusEdge") != nil ? 2 : 0
        fill.borderColor = palette.colour("focusEdge")
        let contrast = focused ? palette.colour("focusInk") : nil
        for i in 0..<count {
            labels[i].foregroundColor = contrast ?? inks[i]
            labels[i].opacity = row?.disabled == true ? 0.53 : 1
        }
    }

    func loadImage() {
        visible = true
        guard !imageSurface.isHidden, let path = pictureURL, let url = URL(string: path),
              url.scheme == "https" || url.scheme == "http" else { return }
        let scale = traitCollection.displayScale
        let size = CGSize(width: imageSurface.bounds.width * scale, height: imageSurface.bounds.height * scale)
        guard size.width > 0, size.height > 0 else { return }
        let key = "\(path)|\(size.width)|\(size.height)"
        guard key != imageKey else { return }
        clearPicture()
        imageKey = key
        let context: [SDWebImageContextOption: Any] = [.imageThumbnailPixelSize: NSValue(cgSize: size)]
        loading = SDWebImageManager.shared.loadImage(with: url, options: [.scaleDownLargeImages], context: context, progress: nil) { [weak self] image, _, _, _, finished, _ in
            guard finished, let image else { return }
            DispatchQueue.main.async {
                guard let self, self.imageKey == key else { return }
                self.picture.contents = image.cgImage
                self.pendingLayout = true
                self.setNeedsLayout()
            }
        }
    }

    func cancelImage() {
        visible = false
        clearPicture()
    }

    private func clearPicture() {
        loading?.cancel()
        loading = nil
        imageKey = nil
        picture.contents = nil
    }
}

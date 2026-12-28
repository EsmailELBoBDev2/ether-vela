import ExpoModulesCore
import UIKit
import React

#if os(tvOS)

private struct GuideItem {
    let id: String
    let minute: CGFloat
    let span: CGFloat
}

/// Gaps expose hourly focus targets without allocating an item per hour per channel.
private struct GuideItems: RandomAccessCollection {
    typealias Index = Int
    private var segments: [(index: Int, item: GuideItem, count: Int)] = []
    private(set) var endIndex = 0
    var startIndex: Int { 0 }
    func index(after i: Int) -> Int { i + 1 }
    func index(before i: Int) -> Int { i - 1 }
    init(_ programmes: [GuideItem], minutes: CGFloat) {
        var at: CGFloat = 0
        func gap(_ end: CGFloat) {
            guard end > at else { return }
            let count = Int(ceil((end - at) / 60))
            segments.append((endIndex, GuideItem(id: "", minute: at, span: end - at), count)); endIndex += count; at = end
        }
        for p in programmes { gap(p.minute); segments.append((endIndex, p, 1)); endIndex += 1; at = Swift.max(at, p.minute + p.span) }
        gap(minutes)
    }
    func overlapping(_ from: CGFloat, _ to: CGFloat) -> Range<Int> {
        var low = 0, high = endIndex
        while low < high { let mid = (low + high) / 2; let p = self[mid]; if p.minute + p.span <= from { low = mid + 1 } else { high = mid } }
        let first = low; high = endIndex
        while low < high { let mid = (low + high) / 2; if self[mid].minute < to { low = mid + 1 } else { high = mid } }
        return first..<low
    }
    subscript(index: Int) -> GuideItem {
        var low = 0, high = segments.count
        while low + 1 < high {
            let mid = (low + high) / 2
            if segments[mid].index <= index { low = mid } else { high = mid }
        }
        let segment = segments[low]
        if !segment.item.id.isEmpty { return segment.item }
        let offset = CGFloat(index - segment.index) * 60
        return GuideItem(id: "", minute: segment.item.minute + offset, span: Swift.min(60, segment.item.span - offset))
    }
}

private final class GuideGeometryInvalidation: UICollectionViewLayoutInvalidationContext {
    override var invalidateEverything: Bool { true }
    override var invalidateDataSourceCounts: Bool { false }
}

/// Rect queries touch only intersecting rows, independent of a 1k/10k lineup's height.
private final class GuideLayout: UICollectionViewLayout {
    var diagnostics = false
    private var queries = 0, itemQueries = 0, maxRows = 0
    private var maxQueryMS: Double = 0
    func takeMetrics() -> [String: Any] {
        let value: [String: Any] = ["queries": queries, "items": itemQueries, "maxRows": maxRows, "maxQueryMs": maxQueryMS]
        queries = 0; itemQueries = 0; maxRows = 0; maxQueryMS = 0
        return value
    }
    var rows: [Int: GuideItems] = [:]
    var rowCount = 0
    private var gaps = GuideItems([], minutes: 1440)
    func entries(in row: Int) -> GuideItems { rows[row] ?? gaps }
    func contains(_ row: Int) -> Bool { row >= 0 && row < rowCount }
    var row: CGFloat = 96, scale: CGFloat = 6
    var minutes: CGFloat = 1440 {
        didSet { if minutes != oldValue { gaps = GuideItems([], minutes: minutes) } }
    }
    override var collectionViewContentSize: CGSize { CGSize(width: minutes * scale, height: CGFloat(rowCount) * row) }
    var focusRow = 0, focusColumn = 0
    func metadata(at path: IndexPath) -> GuideItem {
        let minute = CGFloat(path.item), entries = entries(in: path.section)
        if let i = entries.overlapping(minute, minute + 0.001).first { return entries[i] }
        return GuideItem(id: "", minute: minute, span: 1)
    }
    func horizontalNeighbour(of path: IndexPath, step: Int) -> GuideItem? {
        let items = entries(in: path.section)
        let minute = CGFloat(path.item)
        guard let at = items.overlapping(minute, minute + 0.001).first else { return nil }
        let next = at + step
        return items.indices.contains(next) ? items[next] : nil
    }
    func isAnchor(_ path: IndexPath) -> Bool {
        guard contains(path.section), path.item >= 0, path.item < Int(ceil(minutes)) else { return false }
        if path.item == focusColumn { return true }
        guard path.section == focusRow else { return false }
        let item = metadata(at: path)
        let current = metadata(at: IndexPath(item: focusColumn, section: focusRow))
        return Int(ceil(item.minute)) == path.item && (item.id != current.id || item.minute != current.minute)
    }
    override func layoutAttributesForItem(at path: IndexPath) -> UICollectionViewLayoutAttributes? {
        if diagnostics { itemQueries += 1 }
        guard contains(path.section), path.item >= 0, path.item < Int(ceil(minutes)) else { return nil }
        let a = UICollectionViewLayoutAttributes(forCellWith: path)
        // Focus uses a stable time anchor, independent of programme duration. This keeps
        // vertical neighbours aligned; a single edge click cannot skip shorter programmes.
        a.frame = CGRect(x: CGFloat(path.item) * scale, y: CGFloat(path.section) * row, width: scale, height: row)
        return a
    }
    override func layoutAttributesForElements(in rect: CGRect) -> [UICollectionViewLayoutAttributes]? {
        let began = diagnostics ? CACurrentMediaTime() : 0
        defer { if diagnostics { maxQueryMS = max(maxQueryMS, (CACurrentMediaTime() - began) * 1000) } }
        guard rowCount > 0 else { return [] }
        let first = max(0, Int(floor(rect.minY / row))), last = min(rowCount - 1, Int(floor(rect.maxY / row)))
        guard first <= last else { return [] }
        if diagnostics { queries += 1; maxRows = max(maxRows, last - first + 1) }
        return (first...last).flatMap { section -> [UICollectionViewLayoutAttributes] in
            var columns = Set([focusColumn])
            if section == focusRow {
                let entries = entries(in: section)
                for i in entries.overlapping(rect.minX / scale, rect.maxX / scale) { columns.insert(Int(ceil(entries[i].minute))) }
            }
            return columns.sorted().compactMap { column in
                let path = IndexPath(item: column, section: section)
                guard isAnchor(path), let a = layoutAttributesForItem(at: path), a.frame.intersects(rect) else { return nil }
                return a
            }
        }
    }
    override func shouldInvalidateLayout(forBoundsChange newBounds: CGRect) -> Bool { false }

    func invalidateGeometry() {
        invalidateLayout(with: GuideGeometryInvalidation())
    }
}

private final class GuideProgrammeCell: UICollectionViewCell {
    let ring = CALayer()
    override init(frame: CGRect) {
        super.init(frame: frame)
        // These minute-wide targets overlay the opaque row raster. UIKit must never
        // synthesize a selected/focused background above it.
        backgroundConfiguration = UIBackgroundConfiguration.clear()
        automaticallyUpdatesBackgroundConfiguration = false
        backgroundColor = .clear; contentView.backgroundColor = .clear
        ring.borderWidth = 2; ring.isHidden = true; layer.addSublayer(ring)
        clipsToBounds = false; contentView.clipsToBounds = false
        isAccessibilityElement = true; accessibilityTraits = .button
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }
    var focusAllowed: (() -> Bool)?
    var onKey: ((TimeInterval) -> Void)?
    var onVerticalKey: ((UIPress.PressType, Bool) -> Bool)?
    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        for press in presses {
            switch press.type {
            case .upArrow, .downArrow, .leftArrow, .rightArrow, .select: onKey?(press.timestamp)
            default: break
            }
        }
        let unhandled = presses.filter { onVerticalKey?($0.type, true) != true }
        if !unhandled.isEmpty { super.pressesBegan(unhandled, with: event) }
    }
    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        let unhandled = presses.filter { onVerticalKey?($0.type, false) != true }
        if !unhandled.isEmpty { super.pressesEnded(unhandled, with: event) }
    }
    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        let unhandled = presses.filter { onVerticalKey?($0.type, false) != true }
        if !unhandled.isEmpty { super.pressesCancelled(unhandled, with: event) }
    }
    override var canBecomeFocused: Bool { focusAllowed?() ?? true }
    var drawsRing = true
    var programmeRect = CGRect.zero
    override func layoutSubviews() { super.layoutSubviews(); ring.frame = programmeRect }
    override func prepareForReuse() { super.prepareForReuse(); ring.isHidden = true; layer.zPosition = 0; accessibilityLabel = nil }
    override func didUpdateFocus(in context: UIFocusUpdateContext, with coordinator: UIFocusAnimationCoordinator) {
        super.didUpdateFocus(in: context, with: coordinator)
        ring.isHidden = !isFocused || !drawsRing
        layer.zPosition = isFocused ? 2 : 0
    }
}

private final class GuidePaintSlot {
    let view = VelaGuideRowView(appContext: nil)
    let watch = UILabel()
    let placeholder = CALayer()
    var channel = "", version = -1
    var drawing: NSDictionary?
    init() {
        view.accessibilityElementsHidden = true
        placeholder.cornerRadius = 8
        placeholder.borderWidth = 1
        placeholder.zPosition = 0.25
        watch.isAccessibilityElement = false
        watch.isUserInteractionEnabled = false
        watch.lineBreakMode = .byTruncatingTail
        // Keep the transparent label above the raised drawing for the focused row.
        watch.layer.zPosition = 3
    }
}

/// The rail is recycled separately from programme focus, and follows native scrolling per frame.
private final class GuideRail: UIView {
    let image = UIImageView(), title = UILabel(), number = UILabel()
    private let separator = CALayer(), logoTile = UIView()
    private lazy var logo = GuideLogoRequest(image)
    private var colourVersion = -1
    private var lastPaintedFocus = false
    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = guideInitialBackground
        image.backgroundColor = guideInitialBackground
        image.contentMode = .scaleAspectFit; image.clipsToBounds = true
        title.font = .systemFont(ofSize: 18, weight: .semibold); title.textColor = .white
        number.font = .monospacedDigitSystemFont(ofSize: 14, weight: .regular); number.textColor = .lightGray
        logoTile.layer.cornerRadius = 10; logoTile.clipsToBounds = true
        addSubview(logoTile); [image, title, number].forEach(addSubview)
        layer.addSublayer(separator)
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }
    func cancel() { logo.cancel() }
    func colours(_ palette: [String: UIColor], version: Int, focused: Bool) {
        guard version != colourVersion || focused != lastPaintedFocus else { return }
        colourVersion = version; lastPaintedFocus = focused
        backgroundColor = palette[focused ? "railOn" : "rail"]; image.backgroundColor = .clear
        logoTile.backgroundColor = palette["logo"]; separator.backgroundColor = palette["separator"]?.cgColor
        title.textColor = palette["ink"]; number.textColor = palette["secondary"]
    }
    func show(_ channel: [String: Any]) {
        let nextTitle = channel["name"] as? String, nextNumber = channel["number"] as? String
        if title.text != nextTitle { title.text = nextTitle }; if number.text != nextNumber { number.text = nextNumber }
        logo.show(channel, size: CGSize(width: 52, height: 36), scale: window?.screen.scale ?? traitCollection.displayScale)
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        number.frame = CGRect(x: 10, y: 0, width: 46, height: bounds.height)
        logoTile.frame = CGRect(x: 62, y: (bounds.height - 48) / 2, width: 64, height: 48)
        image.frame = logoTile.frame.insetBy(dx: 6, dy: 6)
        separator.frame = CGRect(x: 0, y: bounds.height - 1, width: bounds.width, height: 1)
        title.frame = CGRect(x: 132, y: 0, width: max(0, bounds.width - 140), height: bounds.height)
    }
}

final class VelaGuideCollectionView: ExpoView, UICollectionViewDataSource, UICollectionViewDelegate {
    let onWindow = EventDispatcher(), onProgramme = EventDispatcher(), onExit = EventDispatcher()
    private let layout = GuideLayout()
    private lazy var collection = UICollectionView(frame: .zero, collectionViewLayout: layout)
    private var channels: [[String: Any]] = []
    private lazy var bridge = GuideBridge(lineup: { [weak self] in self?.setChannels($0) },
        data: { [weak self] in self?.setData($0) })
    private var emptyLabel = "", watchLabel = ""
    private var chrome: [String: String] = [:]
    private var colours: [String: UIColor] = [:]
    private var colourVersion = 0
    private var previousCells: [String: NSArray] = [:]
    private var channelIndices: [String: Int] = [:]
    private var cacheOrder: [String] = []
    private var latestData: [String: Any]?
    private var drawings: [String: [String: Any]] = [:]
    private var coverage: [String: GuideLoadedSpans] = [:]
    private var drawingOrder: [String] = []
    private var rails: [GuideRail] = [], ticks: [UILabel] = []
    private var paints: [GuidePaintSlot] = []
    private var paintVersion = 0
    private var emptyRows: [String: String] = [:]
    private var accent: CGColor = UIColor.white.cgColor
    private var placeholderColor = guideInitialSurface.cgColor
    private var placeholderBorder = UIColor.lightGray.withAlphaComponent(0.22).cgColor
    private let ruler = UIView(), railHost = UIView()
    private let openingCover = UIView()
    private var openingFallback: DispatchWorkItem?
    private var openingPainted = false
    private let dayLabel = UILabel(), nowPill = UILabel()
    private var timeLabels: [Int: (String, Bool)] = [:]
    private var rail: CGFloat = 320, rulerHeight: CGFloat = 44
    private var startsAt: Double = 0, now: CGFloat = -1
    private let nowLine = UIView()
    private struct Window: Equatable {
        let first: Int, last: Int, from: CGFloat, to: CGFloat
        let requestedMinute: CGFloat?
        let drive: Drive?
    }
    private enum Drive: String { case left, right }
    private var lastWindow: Window?, serial = -1
    private var requestedMinute: CGFloat?
    private var loadedTime: [Range<CGFloat>]?
    private var lastWindowTime: CFTimeInterval = 0
    private var windowWork: DispatchWorkItem?
    private var drive: Drive?
    private var driveUntil: CFTimeInterval = 0
    private var driveWork: DispatchWorkItem?
    private var lastScrollOffset = CGPoint.zero
    private struct LineupAnchor {
        let channel: String?
        let inset: CGFloat
        let offset: CGPoint
        let restoreFocus: Bool
    }
    private var lineupAnchor: LineupAnchor?
    private var focusedWindowWork: DispatchWorkItem?
    private var lastFocusTime: CFTimeInterval = 0
    private var pendingProgramme: IndexPath?
    private lazy var nativeDiagnostics = GuideNativeDiagnostics(surface: "guide")
    // Reserve a stable index space for the seven-day timeline including DST and
    // prefetched edges. UIKit need only recount its sections when the lineup changes.
    private var minuteCapacity = 9 * 25 * 60
    private var target: IndexPath?
    private var focusMinute: CGFloat = -1
    var diagnostics = false { didSet { layout.diagnostics = diagnostics; traceMount() } }
    private var tracedMount = false
    private var traceLineupLayout = false
    private var enabled = true
    private var hasPosition = false
    private var lastMotion: CFTimeInterval = 0
    private var lastHorizontalMotion: CFTimeInterval = 0
    private var lastHorizontalGlide: CFTimeInterval = -.infinity
    private var horizontalMoveQueued = false
    private var verticalPress: UIPress.PressType?
    private var verticalRemoteHold = false
    private var verticalLeft: CGFloat?
    private var verticalRowOffset: CGFloat?
    private var verticalDestination: CGFloat?
    private var verticalTarget: IndexPath?
    private var verticalLink: CADisplayLink?
    private var verticalLastFrame: CFTimeInterval = 0
    private var verticalNextStep: CFTimeInterval = 0
    private var verticalMoveQueued = false
    private var tracedVerticalClamp = false
    private var verticalWait = GuideRunwayWait()
    private var horizontalWait = GuideRunwayWait()
    private var horizontalWaitStep = 0
    private var horizontalTravelStep = 0
    private var horizontalRow = 0
    private var horizontalAnchor: CGFloat = 0
    private var horizontalLeft: CGFloat?
    private var horizontalRowOffset: CGFloat?
    private var horizontalLink: CADisplayLink?
    private var horizontalLastFrame: CFTimeInterval = 0
    private var horizontalLastFocus: CFTimeInterval = 0
    private var horizontalSpeed: CGFloat = 0
    private var dataWork: DispatchWorkItem?
    private var motion: [(Double, CGPoint)] = []
    private var settleWork: DispatchWorkItem?
    private var pendingFocus: Int?
    private var focusAttempts = 0
    private var pendingCommand: [String: Any]?
    private var frameLink: CADisplayLink?
    private var frameDeadline: CFTimeInterval = 0
    private let verboseFrameDiagnostics = ProcessInfo.processInfo.arguments.contains("--vela-guide-frame-state")

    private func probeFrames() {
        guard diagnostics, verboseFrameDiagnostics, window != nil else { return }
        frameDeadline = CACurrentMediaTime() + 0.8
        guard frameLink == nil else { return }
        let link = CADisplayLink(target: self, selector: #selector(probeFrame(_:)))
        link.add(to: .main, forMode: .common); frameLink = link
    }
    @objc private func probeFrame(_ link: CADisplayLink) {
        guard diagnostics, window != nil, CACurrentMediaTime() < frameDeadline else {
            link.invalidate(); frameLink = nil; return
        }
        let rows = paints.filter { !$0.view.isHidden }.map { $0.view.frameState }
        let state: [String: Any] = ["t": link.timestamp, "y": collection.contentOffset.y,
            "rows": rows, "cells": collection.visibleCells.map { cell -> [String: Any] in
                ["focused": cell.isFocused, "selected": cell.isSelected,
                 "background": cell.backgroundColor?.description ?? "nil",
                 "configuredBackground": cell.backgroundConfiguration?.backgroundColor?.description ?? "nil"]
            }]
        if let data = try? JSONSerialization.data(withJSONObject: state), let json = String(data: data, encoding: .utf8) {
            print("[vela-guide-frame] \(json)")
        }
    }

    required init(appContext: AppContext? = nil) {
        super.init(appContext: appContext)
        collection.dataSource = self; collection.delegate = self
        collection.allowsFocus = true
        // The focus grid owns both axes. tvOS's accelerated scroll can move
        // its collection independently after the focused cell loses the press.
        collection.isScrollEnabled = false
        collection.register(GuideProgrammeCell.self, forCellWithReuseIdentifier: "programme")
        backgroundColor = guideInitialBackground
        collection.backgroundColor = guideInitialBackground
        railHost.backgroundColor = guideInitialBackground
        collection.remembersLastFocusedIndexPath = false
        collection.contentInsetAdjustmentBehavior = .never
        collection.showsHorizontalScrollIndicator = false; collection.showsVerticalScrollIndicator = false
        NotificationCenter.default.addObserver(self, selector: #selector(focusMovementFailed(_:)),
            name: UIFocusSystem.movementDidFailNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(remoteVertical(_:)),
            name: Notification.Name("RCTTVNavigationEventNotification"), object: nil)
        addSubview(collection); addSubview(railHost); addSubview(ruler)
        dayLabel.font = .systemFont(ofSize: 14, weight: .semibold); addSubview(dayLabel)
        nowPill.font = .monospacedDigitSystemFont(ofSize: 14, weight: .semibold); nowPill.textAlignment = .center
        nowPill.layer.cornerRadius = 12; nowPill.clipsToBounds = true; ruler.addSubview(nowPill)
        ruler.backgroundColor = guideInitialBackground; ruler.clipsToBounds = true
        railHost.clipsToBounds = true
        nowLine.backgroundColor = .systemRed; nowLine.isUserInteractionEnabled = false; collection.addSubview(nowLine)
        openingCover.backgroundColor = guideInitialBackground
        openingCover.isUserInteractionEnabled = false
        addSubview(openingCover)
    }
    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil { traceMount(); setNeedsLayout(); fulfillFocus() }
        else {
            frameLink?.invalidate(); frameLink = nil
            nativeDiagnostics.stop()
            openingFallback?.cancel(); openingFallback = nil
            windowWork?.cancel(); windowWork = nil
            finishVertical(clearTime: true)
            stopHorizontal(clearPosition: true)
            resetDrive()
            focusedWindowWork?.cancel(); focusedWindowWork = nil; pendingProgramme = nil
        }
    }
    private func traceMount() {
        guard diagnostics, !tracedMount, window != nil else { return }
        tracedMount = true
        GuideNativeDiagnostics.trace("Vela native guide opening mounted")
    }
    private func fulfillFocus() {
        guard pendingFocus != nil, window != nil else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self, self.enabled, let next = self.pendingFocus, self.serial == next,
                  self.window != nil, let target = self.target else { return }
            self.collection.layoutIfNeeded()
            guard let cell = self.collection.cellForItem(at: target), let system = UIFocusSystem(for: self) else { return }
            self.requestFocus(cell, system)
            self.focusAttempts += 1
            if cell.isFocused { self.pendingFocus = nil }
            else if self.focusAttempts < 12 {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in self?.fulfillFocus() }
            } else { self.pendingFocus = nil }
            if self.diagnostics { print("[vela-guide] requestedFocus row=\(target.section) attempt=\(self.focusAttempts) key=\(self.window?.isKeyWindow ?? false) focused=\(system.focusedItem.map { String(describing: type(of: $0)) } ?? "nil")") }
        }
    }
    private func requestFocus(_ cell: UICollectionViewCell, _ system: UIFocusSystem) {
        // Use the React Native root's preference only for this focus update.
        var ancestor: UIView? = self
        while let view = ancestor {
            if let root = view as? RCTSurfaceHostingProxyRootView {
                root.reactPreferredFocusEnvironments = nil
                root.reactPreferredFocusedView = cell
                root.setNeedsFocusUpdate(); root.updateFocusIfNeeded()
                if root.reactPreferredFocusedView === cell { root.reactPreferredFocusedView = nil }
                break
            }
            ancestor = view.superview
        }
        system.requestFocusUpdate(to: cell); system.updateFocusIfNeeded()
    }
    override var preferredFocusEnvironments: [UIFocusEnvironment] { [collection] }
    func setActive(_ active: Bool) {
        enabled = active; collection.isUserInteractionEnabled = active
        if active {
            lastWindow = nil
            reportWindow()
        } else {
            windowWork?.cancel(); windowWork = nil
            finishVertical(clearTime: true)
            stopHorizontal(clearPosition: true)
            resetDrive()
            focusedWindowWork?.cancel(); focusedWindowWork = nil; pendingProgramme = nil
            nativeDiagnostics.stop()
        }
    }
    override func layoutSubviews() {
        let began = CACurrentMediaTime()
        super.layoutSubviews()
        collection.frame = CGRect(x: rail, y: rulerHeight, width: max(0, bounds.width - rail), height: max(0, bounds.height - rulerHeight))
        ruler.frame = CGRect(x: rail, y: 0, width: max(0, bounds.width - rail), height: rulerHeight)
        dayLabel.frame = CGRect(x: 20, y: 0, width: max(0, rail - 30), height: rulerHeight)
        railHost.frame = CGRect(x: 0, y: rulerHeight, width: rail, height: max(0, bounds.height - rulerHeight))
        if !openingCover.isHidden { openingCover.frame = bounds }
        if let command = pendingCommand, bounds.width > 0 { pendingCommand = nil; navigate(command) }
        updateChrome(); reportWindow(); fulfillFocus()
        if traceLineupLayout {
            traceLineupLayout = false
            GuideNativeDiagnostics.trace("Vela native guide opening layout channels=\(channels.count) ms=\((CACurrentMediaTime() - began) * 1000)")
        }
    }
    func setLineupJSON(_ json: String) { bridge.setLineup(json) }
    func setDataJSON(_ json: String) { bridge.setData(json) }

    private func setChannels(_ lineup: GuideLineup) {
        let began = CACurrentMediaTime()
        let focused = collection.indexPathsForVisibleItems.first { collection.cellForItem(at: $0)?.isFocused == true }
        let selection = focused ?? target
        let id = selection.flatMap { channels.indices.contains($0.section) ? channels[$0.section]["id"] as? String : nil }
        if hasPosition {
            let offset = collection.contentOffset
            let first = max(0, Int(offset.y / layout.row))
            let channel = channels.indices.contains(first) ? channels[first]["id"] as? String : nil
            lineupAnchor = LineupAnchor(channel: channel, inset: offset.y - CGFloat(first) * layout.row,
                offset: offset, restoreFocus: focused != nil)
        }
        finishVertical(clearTime: true)
        stopHorizontal(clearPosition: true)
        channels = lineup.channels; channelIndices = lineup.indices
        latestData = nil; dataWork?.cancel(); dataWork = nil
        lastMotion = 0; lastHorizontalMotion = 0; lastWindow = nil; pendingProgramme = nil; requestedMinute = nil
        resetDrive()
        previousCells.removeAll(); cacheOrder.removeAll()
        layout.rows.removeAll(); layout.rowCount = channels.count
        target = id.flatMap { channelIndices[$0] }.map { path(section: $0, minute: focusMinute) }
        if let target { layout.focusRow = target.section; layout.focusColumn = target.item }
        collection.reloadData(); layout.invalidateGeometry()
        setNeedsLayout()
        if diagnostics {
            traceLineupLayout = true
            nativeDiagnostics.sample()
            GuideNativeDiagnostics.trace("Vela native guide opening lineup channels=\(channels.count) applyMs=\((CACurrentMediaTime() - began) * 1000)")
        }
    }

    func setData(_ data: [String: Any]) {
        let began = CACurrentMediaTime()
        latestData = data
        guard !channels.isEmpty else { return }
        // A listing response must not replace focus targets in the middle of UIKit's
        // gesture/deceleration. Prefetch keeps running; coalesce presentation until settled.
        let nextScale = CGFloat((data["scale"] as? NSNumber)?.doubleValue ?? 6)
        let nextRow = CGFloat((data["row"] as? NSNumber)?.doubleValue ?? 96)
        let nextStart = (data["startsAt"] as? NSNumber)?.doubleValue ?? 0
        let paintGeometryChanged = nextScale != layout.scale || nextRow != layout.row || nextStart != startsAt
        let clock = CACurrentMediaTime()
        if hasPosition, window != nil, lineupAnchor == nil, clock - lastMotion < 0.35, clock - lastHorizontalMotion > 0.35 {
            // Keep the row pictures current while UIKit settles its focus geometry.
            if !paintGeometryChanged {
                storeDrawings(data)
                updateChrome()
            }
            dataWork?.cancel()
            let work = DispatchWorkItem { [weak self] in
                guard let self, let latest = self.latestData else { return }
                self.setData(latest)
            }
            dataWork = work; DispatchQueue.main.asyncAfter(deadline: .now() + 0.4, execute: work)
            return
        }
        dataWork?.cancel(); dataWork = nil
        let oldStart = startsAt, oldScale = layout.scale, oldMinutes = layout.minutes
        let replacingLineup = lineupAnchor != nil
        let oldOffset = lineupAnchor?.offset ?? collection.contentOffset
        let anchoredLeft = verticalLeft ?? horizontalLeft
        let focused = collection.indexPathsForVisibleItems.first { collection.cellForItem(at: $0)?.isFocused == true }
        let oldItem = focused.map { layout.metadata(at: $0) }
        rail = CGFloat((data["rail"] as? NSNumber)?.doubleValue ?? 320)
        layout.row = nextRow
        layout.scale = nextScale
        layout.minutes = CGFloat((data["minutes"] as? NSNumber)?.doubleValue ?? 1440)
        startsAt = nextStart
        if let anchoredLeft, oldStart > 0, startsAt > 0, oldStart != startsAt || oldScale != nextScale {
            let delta = CGFloat((oldStart - startsAt) / 60000)
            let limit = max(0, layout.minutes * layout.scale - collection.bounds.width)
            let rebased = min(limit, max(0, (anchoredLeft / oldScale + delta) * nextScale))
            if verticalLeft != nil { verticalLeft = rebased }
            if horizontalLeft != nil { horizontalLeft = rebased }
            horizontalWait.reset()
        }
        now = CGFloat((data["now"] as? NSNumber)?.doubleValue ?? -1)
        loadedTime = (data["loadedRanges"] as? [[String: NSNumber]])?.compactMap { range in
            guard let from = range["from"], let to = range["to"], from.doubleValue < to.doubleValue else { return nil }
            return CGFloat(from.doubleValue)..<CGFloat(to.doubleValue)
        }
        if let requestedMinute, timeLoaded(requestedMinute) { self.requestedMinute = nil }
        timeLabels = Dictionary((data["ticks"] as? [[String: Any]] ?? []).map { tick in
            (Int((tick["minute"] as? NSNumber)?.doubleValue ?? 0), (tick["label"] as? String ?? "", tick["hour"] as? Bool ?? false))
        }, uniquingKeysWith: { _, b in b })
        dayLabel.text = data["dayLabel"] as? String; nowPill.text = data["nowLabel"] as? String
        let palette = (data["chrome"] as? [String: Any] ?? [:]).compactMapValues { $0 as? String }
        let coloursChanged = palette != chrome
        if coloursChanged {
            chrome = palette; colours = palette.mapValues { guideColour($0) }; colourVersion += 1
            backgroundColor = colours["background"]
            collection.backgroundColor = backgroundColor
            if !openingCover.isHidden { openingCover.backgroundColor = backgroundColor }
            railHost.backgroundColor = colours["rail"]
            ruler.backgroundColor = colours["rail"]; dayLabel.textColor = colours["secondary"]
            nowPill.backgroundColor = colours["now"]; nowLine.backgroundColor = colours["now"]; nowPill.textColor = colours["ink"]
            accent = (colours["accent"] ?? .white).cgColor
            placeholderColor = (colours["surface"] ?? guideInitialSurface).cgColor
            placeholderBorder = (colours["secondary"] ?? .lightGray).withAlphaComponent(0.22).cgColor
        }
        probeFrames()
        if paintGeometryChanged {
            drawings.removeAll(keepingCapacity: true); coverage.removeAll(keepingCapacity: true)
            drawingOrder.removeAll(keepingCapacity: true); emptyRows.removeAll(keepingCapacity: true)
        }
        storeDrawings(data)
        var changed = IndexSet()
        if oldMinutes != layout.minutes || oldStart != startsAt && oldStart > 0 {
            previousCells.removeAll(); cacheOrder.removeAll()
            layout.rows.removeAll(keepingCapacity: true)
        }
        for row in data["rows"] as? [[String: Any]] ?? [] {
            let id = row["id"] as? String ?? ""
            guard let index = channelIndices[id] else { continue }
            let cells = (row["cells"] as? [[String: Any]] ?? []) as NSArray
            cacheOrder.removeAll { $0 == id }; cacheOrder.append(id)
            if previousCells[id]?.isEqual(cells) == true { continue }
            previousCells[id] = cells
            let items = (row["cells"] as? [[String: Any]] ?? []).map { cell in
                GuideItem(id: cell["id"] as? String ?? "", minute: CGFloat((cell["at"] as? NSNumber)?.doubleValue ?? 0), span: CGFloat((cell["span"] as? NSNumber)?.doubleValue ?? 30))
            }.sorted { $0.minute < $1.minute }
            layout.rows[index] = GuideItems(items, minutes: layout.minutes); changed.insert(index)
        }
        while cacheOrder.count > 256 {
            let id = cacheOrder.removeFirst(); previousCells.removeValue(forKey: id)
            if let index = channelIndices[id] { layout.rows.removeValue(forKey: index); changed.insert(index) }
        }
        if let focused = focused ?? target, let oldItem = oldItem ?? (target.map { layout.metadata(at: $0) }) {
            focusMinute = (focusMinute >= 0 ? focusMinute : oldItem.minute) + (oldStart > 0 && startsAt > 0 ? CGFloat((oldStart - startsAt) / 60000) : 0)
            target = path(section: focused.section, minute: focusMinute)
            layout.focusRow = focused.section; layout.focusColumn = target!.item
        }
        let geometryChanged = paintGeometryChanged || oldMinutes != layout.minutes || !changed.isEmpty
        if geometryChanged { layout.invalidateGeometry() }
        if Int(ceil(layout.minutes)) > minuteCapacity {
            minuteCapacity = Int(ceil(layout.minutes))
            collection.reloadData()
            if focused != nil { pendingFocus = serial; focusAttempts = 0; fulfillFocus() }
        }
        for case let cell as GuideProgrammeCell in collection.visibleCells {
            if let p = collection.indexPath(for: cell), paintGeometryChanged || coloursChanged || changed.contains(p.section) {
                configure(cell, at: p)
            }
        }
        if let anchor = lineupAnchor {
            collection.layoutIfNeeded()
            let index = anchor.channel.flatMap { channelIndices[$0] }
            let y = index.map { CGFloat($0) * layout.row + min(anchor.inset, layout.row - 1) } ?? 0
            let delta = oldStart > 0 && startsAt > 0 ? CGFloat((oldStart - startsAt) / 60000) : 0
            let x = (oldOffset.x / oldScale + delta) * layout.scale
            let extent = layout.collectionViewContentSize
            collection.setContentOffset(CGPoint(
                x: min(max(0, x), max(0, extent.width - collection.bounds.width)),
                y: min(max(0, y), max(0, extent.height - collection.bounds.height))), animated: false)
            lineupAnchor = nil
            if anchor.restoreFocus, target != nil {
                pendingFocus = serial; focusAttempts = 0; fulfillFocus()
            }
        } else if oldStart > 0, startsAt > 0, oldStart != startsAt || oldScale != layout.scale {
            let x = (oldOffset.x / oldScale + CGFloat((oldStart - startsAt) / 60000)) * layout.scale
            let limit = max(0, layout.collectionViewContentSize.width - collection.bounds.width)
            collection.setContentOffset(CGPoint(x: min(max(0, x), limit), y: oldOffset.y), animated: false)
        }
        setNeedsLayout()
        if !changed.isEmpty, let target, collection.cellForItem(at: target)?.isFocused == true { emit(target, press: false) }
        if diagnostics, replacingLineup {
            GuideNativeDiagnostics.trace("Vela native guide opening rebase channels=\(channels.count) ms=\((CACurrentMediaTime() - began) * 1000)")
        }
        if diagnostics { print("[vela-guide-data] ms=\((CACurrentMediaTime() - began) * 1000) rows=\((data["rows"] as? [Any])?.count ?? 0) sections=\(changed.count)") }
    }

    private func storeDrawings(_ data: [String: Any]) {
        paintVersion += 1
        emptyLabel = data["emptyLabel"] as? String ?? ""
        watchLabel = data["watchLabel"] as? String ?? ""
        var resolved = Set<String>()
        var updated: [String] = []
        for row in data["rows"] as? [[String: Any]] ?? [] {
            guard let id = row["id"] as? String else { continue }
            let loaded = row["loaded"] as? Bool == true
            let unavailable = row["unavailable"] as? Bool == true
            if loaded || unavailable {
                resolved.insert(id)
                let label = unavailable ? watchLabel : row["listed"] as? Bool == true ? nil : "\(emptyLabel) · \(watchLabel)"
                emptyRows[id] = label
                if label != nil {
                    drawings.removeValue(forKey: id); coverage.removeValue(forKey: id)
                    updated.append(id)
                }
            }
        }
        for drawing in data["drawings"] as? [[String: Any]] ?? [] {
            guard let id = drawing["channelId"] as? String else { continue }
            let cells = drawing["cells"] as? [[String: Any]] ?? []
            guard !cells.isEmpty || resolved.contains(id) || drawings[id] == nil else { continue }
            drawings[id] = drawing
            coverage[id] = GuideLoadedSpans(drawing)
            if emptyRows[id] == nil { updated.append(id) }
        }
        let current = Set(updated)
        drawingOrder.removeAll(where: current.contains)
        drawingOrder.append(contentsOf: updated)
        if drawingOrder.count > 256 {
            let excess = drawingOrder.count - 256
            for id in drawingOrder.prefix(excess) {
                drawings.removeValue(forKey: id); coverage.removeValue(forKey: id); emptyRows.removeValue(forKey: id)
            }
            drawingOrder.removeFirst(excess)
        }
    }

    private func path(section: Int, minute: CGFloat) -> IndexPath {
        IndexPath(item: max(0, min(Int(ceil(layout.minutes)) - 1, Int(floor(minute)))), section: section)
    }
    func navigate(_ command: [String: Any]) {
        guard bounds.width > 0, !channels.isEmpty, startsAt != 0 else { pendingCommand = command; return }
        if diagnostics { print("[vela-guide] navigate rows=\(channels.count) focus=\(command["focus"] as? Bool ?? false) bounds=\(bounds.size)") }
        let next = (command["serial"] as? NSNumber)?.intValue ?? 0
        guard next > serial else { return }
        if command["retainPosition"] as? Bool == true, hasPosition, target != nil {
            serial = next
            pendingFocus = next; focusAttempts = 0; fulfillFocus()
            return
        }
        let delta = ((command["startsAt"] as? NSNumber)?.doubleValue ?? startsAt) - startsAt
        let minute = CGFloat((command["minute"] as? NSNumber)?.doubleValue ?? 0) + CGFloat(delta / 60000)
        guard minute >= 0, minute < layout.minutes else { pendingCommand = command; return }
        finishVertical(clearTime: true)
        stopHorizontal(clearPosition: true)
        serial = next
        let id = command["channel"] as? String ?? ""
        let section = channelIndices[id] ?? 0
        let left = (command["left"] as? NSNumber).map { CGFloat($0.doubleValue + delta / 60000) } ?? (minute - 60)
        focusMinute = minute
        target = path(section: section, minute: minute)
        layout.focusRow = section; layout.focusColumn = target!.item; layout.invalidateGeometry()
        hasPosition = true
        collection.setContentOffset(CGPoint(x: max(0, min(layout.minutes * layout.scale - collection.bounds.width, left * layout.scale)), y: max(0, min(CGFloat(channels.count) * layout.row - collection.bounds.height, CGFloat(max(0, section - 1)) * layout.row))), animated: false)
        collection.layoutIfNeeded()
        if diagnostics, let target {
            let cell = collection.cellForItem(at: target)
            print("[vela-guide] target section=\(target.section) item=\(target.item) cell=\(cell != nil) focusable=\(cell?.canBecomeFocused ?? false) enabled=\(enabled) attached=\(window != nil) system=\(UIFocusSystem(for: self) != nil)")
        }
        pendingFocus = nil
        if command["focus"] as? Bool == true { pendingFocus = next; focusAttempts = 0; fulfillFocus() }
        updateChrome(); reportWindow()
    }
    func numberOfSections(in collectionView: UICollectionView) -> Int { channels.count }
    func collectionView(_ collectionView: UICollectionView, numberOfItemsInSection section: Int) -> Int { minuteCapacity }
    func collectionView(_ collectionView: UICollectionView, cellForItemAt indexPath: IndexPath) -> UICollectionViewCell {
        let cell = collectionView.dequeueReusableCell(withReuseIdentifier: "programme", for: indexPath) as! GuideProgrammeCell
        cell.onKey = { [weak self] time in if let self, self.diagnostics { self.nativeDiagnostics.key(time) } }
        cell.onVerticalKey = { [weak self] type, began in self?.handleVerticalKey(type, began: began) ?? false }
        configure(cell, at: indexPath); return cell
    }
    private func configure(_ cell: GuideProgrammeCell, at p: IndexPath) {
        let item = layout.metadata(at: p), id = channels[p.section]["id"] as? String ?? ""
        cell.focusAllowed = { [weak self] in self?.canFocus(p) ?? false }
        cell.ring.borderColor = accent
        cell.ring.cornerRadius = (drawings[id]?["radius"] as? NSNumber)?.doubleValue ?? 8
        cell.drawsRing = item.id.isEmpty
        cell.ring.isHidden = !cell.isFocused || !cell.drawsRing
        cell.programmeRect = CGRect(x: (item.minute - CGFloat(p.item)) * layout.scale + 2, y: 5, width: max(2, item.span * layout.scale - 4), height: layout.row - 11)
        cell.ring.frame = cell.programmeRect
        let name = channels[p.section]["name"] as? String ?? ""
        let watch = emptyRows[id].map { "\(name), \($0)" }
        let cells = drawings[id]?["cells"] as? [[String: Any]]
        let label = cells?.first { $0["id"] as? String == item.id }?["label"] as? String ?? watch ?? name
        if cell.accessibilityLabel != label { cell.accessibilityLabel = label }
    }

    func indexPathForPreferredFocusedView(in collectionView: UICollectionView) -> IndexPath? { target }
    private func canFocus(_ p: IndexPath) -> Bool { enabled && layout.isAnchor(p) }
    func collectionView(_ collectionView: UICollectionView, canFocusItemAt indexPath: IndexPath) -> Bool { canFocus(indexPath) }
    // Up from the first channel goes to the top bar, as the Apple TV app's guide does, rather than
    // to whatever the focus engine finds above the grid: JavaScript moves focus to the bar's
    // destination, and this update is held so focus does not stop on the way.
    func collectionView(_ collectionView: UICollectionView, shouldUpdateFocusIn context: UICollectionViewFocusUpdateContext) -> Bool {
        #if os(tvOS)
        if let previous = context.previouslyFocusedIndexPath {
            let heading = context.focusHeading
            if heading.contains(.up) || heading.contains(.down) {
                queueVerticalMove(from: previous, step: heading.contains(.up) ? -1 : 1)
                return false
            }
            if let step = horizontalStep(heading) {
                if horizontalTravelStep != 0 { return false }
                finishVertical(clearTime: true)
                lastHorizontalMotion = CACurrentMediaTime()
                guard let next = context.nextFocusedIndexPath, next.section == previous.section,
                      timeLoaded(CGFloat(next.item)) else {
                    queueHorizontalMove(from: previous, step: step)
                    return false
                }
            }
        }
        #endif
        return true
    }
    func collectionView(_ collectionView: UICollectionView, didUpdateFocusIn context: UICollectionViewFocusUpdateContext, with coordinator: UIFocusAnimationCoordinator) {
        guard lineupAnchor == nil else { return }
        if let p = context.nextFocusedIndexPath {
            focusMinute = CGFloat(p.item)
            lastMotion = CACurrentMediaTime(); target = p
            layout.focusRow = p.section; layout.focusColumn = p.item
            layout.invalidateGeometry()
            if let step = horizontalStep(context.focusHeading) {
                lastHorizontalMotion = lastMotion
                followHorizontal(p, step: step, animated: !UIAccessibility.isReduceMotionEnabled)
            }
            if diagnostics, let previous = context.previouslyFocusedIndexPath,
               previous.section == p.section, previous.item != p.item {
                GuideNativeDiagnostics.trace("Vela native guide motion rightward=\(p.item > previous.item) row=\(p.section) minute=\(p.item) t=\(lastMotion)")
            }
            updateChrome()
            emit(p, press: false)
        }
        else if context.previouslyFocusedIndexPath != nil {
            if context.nextFocusedItem != nil { stopHorizontal(clearPosition: true) }
            flushProgramme()
            updateChrome(); onExit(["toolbar": false])
        }
    }
    private func horizontalStep(_ heading: UIFocusHeading) -> Int? {
        if heading.contains(.right) { return 1 }
        if heading.contains(.left) { return -1 }
        return nil
    }

    private func timeLoaded(_ minute: CGFloat) -> Bool {
        loadedTime?.contains { $0.contains(minute) } ?? true
    }

    @objc private func focusMovementFailed(_ notification: Notification) {
        guard enabled, lineupAnchor == nil,
              let context = notification.userInfo?[UIFocusSystem.focusUpdateContextUserInfoKey] as? UIFocusUpdateContext,
              let cell = context.previouslyFocusedItem as? GuideProgrammeCell,
              let path = collection.indexPath(for: cell) else { return }
        let heading = context.focusHeading
        if heading.contains(.up) || heading.contains(.down) {
            queueVerticalMove(from: path, step: heading.contains(.up) ? -1 : 1)
        } else if let step = horizontalStep(heading) {
            finishVertical(clearTime: true)
            queueHorizontalMove(from: path, step: step)
        }
    }

    private func handleVerticalKey(_ type: UIPress.PressType, began: Bool) -> Bool {
        guard type == .upArrow || type == .downArrow else { return false }
        if !began {
            if verticalPress == type, !verticalRemoteHold { finishVertical(clearTime: false) }
            return true
        }
        guard enabled, lineupAnchor == nil, let path = target,
              collection.cellForItem(at: path)?.isFocused == true else { return false }
        stopHorizontal(clearPosition: true)
        if verticalPress == type { return true }
        finishVertical(clearTime: false)
        verticalPress = type
        let clock = CACurrentMediaTime()
        verticalNextStep = clock + 0.42
        beginVerticalMove(from: path, step: type == .upArrow ? -1 : 1, repeated: false)
        if verticalPress != nil { runVerticalFrames() }
        return true
    }

    @objc private func remoteVertical(_ note: Notification) {
        guard let event = note.object as? [String: Any], let type = event["eventType"] as? String,
              let action = event["eventKeyAction"] as? Int else { return }
        let press: UIPress.PressType
        switch type {
        case "longUp": press = .upArrow
        case "longDown": press = .downArrow
        case "longLeft", "longRight":
            if action == 0 { startHorizontal(step: type == "longRight" ? 1 : -1) }
            else { stopHorizontal(clearPosition: false) }
            return
        default: return
        }
        if action == 0 {
            if handleVerticalKey(press, began: true) {
                verticalRemoteHold = true
                verticalNextStep = CACurrentMediaTime()
            }
        } else if verticalRemoteHold, verticalPress == press {
            finishVertical(clearTime: false)
        }
    }

    private func queueVerticalMove(from path: IndexPath, step: Int) {
        guard verticalPress == nil, !verticalMoveQueued, verticalTarget == nil else { return }
        verticalMoveQueued = true
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.verticalMoveQueued = false
            guard self.enabled, self.verticalPress == nil, self.lineupAnchor == nil,
                  self.collection.cellForItem(at: path)?.isFocused == true else { return }
            self.beginVerticalMove(from: path, step: step, repeated: false)
        }
    }

    private func beginVerticalMove(from path: IndexPath, step: Int, repeated: Bool) {
        let next = path.section + step
        if next < 0, !repeated {
            finishVertical(clearTime: true)
            onExit(["toolbar": false, "navigation": true])
            return
        }
        guard channels.indices.contains(next) else { return }
        stopHorizontal(clearPosition: true)
        let size = collection.bounds.size
        let offset = collection.contentOffset
        let left = verticalLeft ?? offset.x
        verticalLeft = left
        verticalRowOffset = offset.y
        requestedMinute = nil
        resetDrive()
        let row = layout.row
        let margin = min(row, size.height / 4)
        let top = CGFloat(next) * row
        let wanted = min(max(offset.y, top + row + margin - size.height), top - margin)
        let y = min(max(wanted, 0), max(0, layout.collectionViewContentSize.height - size.height))
        if repeated && !hasVerticalRunway(y: y, left: left, size: size, step: step) {
            reportWindow()
            guard verticalWait.mayPass(edge: nil, now: CACurrentMediaTime()) else { return }
        } else { verticalWait.reset() }
        verticalTarget = IndexPath(item: path.item, section: next)
        verticalDestination = y
        if diagnostics {
            GuideNativeDiagnostics.trace("Vela native guide motion vertical=\(step) row=\(next) minute=\(path.item) left=\(left / layout.scale)")
        }
        runVerticalFrames()
    }

    private func hasVerticalRunway(y: CGFloat, left: CGFloat, size: CGSize, step: Int) -> Bool {
        let first = max(0, Int(floor(y / layout.row)) - (step < 0 ? 1 : 0))
        let end = min(channels.count, Int(ceil((y + size.height) / layout.row)) + (step > 0 ? 1 : 0))
        return (first..<max(first, end)).allSatisfy { index in
            guard let id = channels[index]["id"] as? String else { return false }
            if emptyRows[id] != nil { return true }
            return coverage[id]?.intersects(left, left + size.width) == true
        }
    }

    private func runVerticalFrames() {
        guard verticalLink == nil else { return }
        verticalLastFrame = CACurrentMediaTime()
        let link = CADisplayLink(target: self, selector: #selector(advanceVertical(_:)))
        link.add(to: .main, forMode: .common)
        verticalLink = link
    }

    @objc private func advanceVertical(_ link: CADisplayLink) {
        guard enabled, window != nil, lineupAnchor == nil else {
            finishVertical(clearTime: true)
            return
        }
        let now = link.timestamp
        let elapsed = min(0.04, max(0, now - verticalLastFrame))
        verticalLastFrame = now
        if let y = verticalDestination, let left = verticalLeft {
            let offset = collection.contentOffset
            let delta = y - offset.y
            // At 60 Hz a row takes about seven frames, matching the repeat period.
            let step = layout.row * 8.8 * elapsed
            let atEnd = abs(delta) <= max(step, 0.5) || UIAccessibility.isReduceMotionEnabled
            let nextY = atEnd ? y : offset.y + (delta > 0 ? step : -step)
            verticalRowOffset = nextY
            collection.setContentOffset(CGPoint(x: left, y: nextY), animated: false)
            if atEnd { verticalDestination = nil }
            if let path = verticalTarget, layout.layoutAttributesForItem(at: path).map({ collection.bounds.contains($0.frame) }) == true {
                collection.layoutIfNeeded()
                if let cell = collection.cellForItem(at: path), let system = UIFocusSystem.focusSystem(for: self) {
                    requestFocus(cell, system)
                    if cell.isFocused { verticalTarget = nil }
                }
            }
            if atEnd { verticalTarget = nil }
        }
        if let press = verticalPress, now >= verticalNextStep, verticalDestination == nil,
           let path = target, collection.cellForItem(at: path)?.isFocused == true {
            verticalNextStep = now + 0.108
            beginVerticalMove(from: path, step: press == .upArrow ? -1 : 1, repeated: true)
        }
        if verticalPress == nil, verticalDestination == nil {
            verticalLink?.invalidate(); verticalLink = nil
        }
    }

    private func finishVertical(clearTime: Bool) {
        verticalPress = nil
        verticalRemoteHold = false
        verticalWait.reset()
        if clearTime {
            verticalLeft = nil
            verticalRowOffset = nil
            tracedVerticalClamp = false
            verticalDestination = nil; verticalTarget = nil
            verticalLink?.invalidate(); verticalLink = nil
        }
    }


    private func queueHorizontalMove(from path: IndexPath, step: Int) {
        guard horizontalTravelStep == 0, !horizontalMoveQueued else { return }
        lastHorizontalMotion = CACurrentMediaTime()
        trackDrive(step > 0 ? .right : .left)
        horizontalMoveQueued = true
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.horizontalMoveQueued = false
            guard self.enabled, self.lineupAnchor == nil,
                  self.collection.cellForItem(at: path)?.isFocused == true else { return }
            guard let item = self.layout.horizontalNeighbour(of: path, step: step) else {
                self.reportWindow()
                return
            }
            let minute = Int(ceil(item.minute))
            guard minute >= 0, minute < Int(ceil(self.layout.minutes)) else { return }
            let next = IndexPath(item: minute, section: path.section)
            if !self.timeLoaded(CGFloat(minute)) { self.requestedMinute = CGFloat(minute) }
            self.followHorizontal(next, step: step)
            let x = CGFloat(minute) * self.layout.scale
            guard x >= self.collection.bounds.minX, x < self.collection.bounds.maxX else { return }
            self.collection.layoutIfNeeded()
            guard let cell = self.collection.cellForItem(at: next),
                  let system = UIFocusSystem.focusSystem(for: self) else { return }
            self.requestFocus(cell, system)
        }
    }

    private func followHorizontal(_ path: IndexPath, step: Int, animated: Bool = false) {
        trackDrive(step > 0 ? .right : .left)
        let width = collection.bounds.width
        let offset = collection.contentOffset
        let x = CGFloat(path.item) * layout.scale
        let nextMinute = layout.horizontalNeighbour(of: path, step: step)?.minute ?? CGFloat(path.item)
        let distance = abs(nextMinute - CGFloat(path.item))
        let margin = min(width * 0.7, max(30, distance + 12) * layout.scale)
        let wanted = step > 0 ? max(offset.x, x - width + margin) : min(offset.x, x - margin)
        let limit = max(0, layout.collectionViewContentSize.width - width)
        let liveOffset = min(limit, max(0, wanted))
        let next = horizontalRunway(from: offset, towards: liveOffset, step: step)
        if abs(next - liveOffset) > 0.5 {
            requestedMinute = nextMinute
        }
        if abs(next - offset.x) > 0.5 {
            let position = CGPoint(x: next, y: offset.y)
            horizontalLeft = next
            horizontalRowOffset = offset.y
            if animated {
                // A remote press has a longer wait before its first repeat.
                // Keep that initial scroll moving while later steps catch up quickly.
                let now = CACurrentMediaTime()
                let firstStep = now - lastHorizontalGlide > 0.45
                lastHorizontalGlide = now
                let curve: UIView.AnimationOptions = firstStep ? .curveLinear : .curveEaseOut
                UIView.animate(withDuration: firstStep ? 0.42 : 0.22, delay: 0,
                               options: [.beginFromCurrentState, .allowUserInteraction, curve]) {
                    self.collection.contentOffset = position
                }
            } else {
                collection.setContentOffset(position, animated: false)
            }
        }
        reportWindow()
    }
    private func startHorizontal(step: Int) {
        guard enabled, lineupAnchor == nil, horizontalTravelStep != step,
              !UIAccessibility.isReduceMotionEnabled, let path = target,
              collection.cellForItem(at: path)?.isFocused == true else { return }
        finishVertical(clearTime: true)
        stopHorizontal(clearPosition: true)
        let offset = collection.contentOffset
        let width = collection.bounds.width
        horizontalTravelStep = step
        horizontalRow = path.section
        horizontalAnchor = max(width * 0.25, min(width * 0.7, CGFloat(path.item) * layout.scale - offset.x))
        horizontalLeft = offset.x; horizontalRowOffset = offset.y
        horizontalLastFrame = CACurrentMediaTime()
        let link = CADisplayLink(target: self, selector: #selector(advanceHorizontal(_:)))
        horizontalLink = link
        link.add(to: .main, forMode: .common)
    }

    @objc private func advanceHorizontal(_ link: CADisplayLink) {
        let step = horizontalTravelStep
        guard step != 0, enabled, window != nil, lineupAnchor == nil else { stopHorizontal(clearPosition: true); return }
        let now = link.timestamp
        let elapsed = min(0.04, max(0, now - horizontalLastFrame))
        horizontalLastFrame = now
        lastHorizontalMotion = now
        trackDrive(step > 0 ? .right : .left)
        let offset = collection.contentOffset
        let width = collection.bounds.width
        let limit = max(0, layout.collectionViewContentSize.width - width)
        let rate = layout.scale * 112
        let ahead = step > 0 ? min(layout.minutes, ceil(((offset.x + width) / layout.scale + 120) / 30) * 30)
            : max(0, floor((offset.x / layout.scale - 120) / 30) * 30)
        requestedMinute = ahead
        let wanted = min(limit, max(0, offset.x + CGFloat(step) * rate * elapsed))
        let safe = horizontalRunway(from: offset, towards: wanted, step: step)
        let room = abs(safe - offset.x)
        let minimum = min(room, rate * elapsed)
        let availableRate = elapsed > 0 ? minimum / elapsed : 0
        horizontalSpeed += (availableRate - horizontalSpeed) * min(1, elapsed * 18)
        let next = offset.x + CGFloat(step) * min(room, horizontalSpeed * elapsed)
        if abs(next - offset.x) > 0.01 {
            horizontalLeft = next
            collection.setContentOffset(CGPoint(x: next, y: offset.y), animated: false)
        }
        if now - horizontalLastFocus >= 0.09 {
            horizontalLastFocus = now
            let focus = path(section: horizontalRow, minute: (next + horizontalAnchor) / layout.scale)
            if focus != target {
                layout.focusRow = focus.section; layout.focusColumn = focus.item
                layout.invalidateGeometry()
                collection.layoutIfNeeded()
                if let cell = collection.cellForItem(at: focus), let system = UIFocusSystem.focusSystem(for: self) {
                    requestFocus(cell, system)
                }
            }
        }
        reportWindow()
    }

    private func stopHorizontal(clearPosition: Bool) {
        horizontalLink?.invalidate(); horizontalLink = nil
        horizontalTravelStep = 0; horizontalSpeed = 0
        if clearPosition {
            horizontalLeft = nil; horizontalRowOffset = nil
            horizontalWait.reset(); horizontalWaitStep = 0
        }
    }

    private func horizontalRunway(from offset: CGPoint, towards wanted: CGFloat, step: Int) -> CGFloat {
        guard abs(wanted - offset.x) > 0.5 else { return wanted }
        if horizontalWaitStep != step {
            horizontalWaitStep = step; horizontalWait.reset()
        }
        let size = collection.bounds.size
        let forward = step > 0
        let visibleEdge = offset.x + (forward ? size.width : 0)
        let first = max(0, Int(floor(offset.y / layout.row)))
        let end = min(channels.count, Int(ceil((offset.y + size.height) / layout.row)))
        var loadedEdge: CGFloat?
        for row in first..<max(first, end) {
            guard let id = channels[row]["id"] as? String else { loadedEdge = nil; break }
            if emptyRows[id] != nil { continue }
            guard let edge = coverage[id]?.edge(at: visibleEdge, forward: forward) else { loadedEdge = nil; break }
            loadedEdge = loadedEdge.map { forward ? min($0, edge) : max($0, edge) } ?? edge
        }
        let safeOffset = loadedEdge.map { $0 - (forward ? size.width : 0) } ?? offset.x
        let next = forward ? max(offset.x, min(wanted, safeOffset)) : min(offset.x, max(wanted, safeOffset))
        if next == wanted { horizontalWait.reset(); return wanted }
        return horizontalWait.mayPass(edge: loadedEdge, now: CACurrentMediaTime()) ? wanted : next
    }

    func collectionView(_ collectionView: UICollectionView, didSelectItemAt indexPath: IndexPath) { emit(indexPath, press: true) }
    private func emit(_ p: IndexPath, press: Bool) {
        guard enabled, channels.indices.contains(p.section) else { return }
        focusedWindowWork?.cancel(); focusedWindowWork = nil
        if press {
            pendingProgramme = nil
            sendProgramme(p, press: true)
            return
        }
        pendingProgramme = p
        if CACurrentMediaTime() - lastFocusTime >= 0.1 { flushProgramme() }
        let rest = DispatchWorkItem { [weak self] in self?.flushProgramme() }
        focusedWindowWork = rest
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1, execute: rest)
    }
    private func flushProgramme() {
        focusedWindowWork = nil
        guard let path = pendingProgramme else { return }
        pendingProgramme = nil
        sendProgramme(path, press: false)
    }
    private func sendProgramme(_ p: IndexPath, press: Bool) {
        guard enabled, channels.indices.contains(p.section) else { return }
        lastFocusTime = CACurrentMediaTime()
        if diagnostics { print("[vela-guide] focus t=\(lastFocusTime) row=\(p.section) item=\(p.item) press=\(press)") }
        onProgramme(["channel": channels[p.section]["id"] as? String ?? "", "minute": CGFloat(p.item), "startsAt": startsAt, "press": press])
    }
    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        lastMotion = CACurrentMediaTime()
        let offset = scrollView.contentOffset
        let left = verticalLeft ?? horizontalLeft ?? offset.x
        let y = verticalRowOffset ?? horizontalRowOffset ?? offset.y
        if abs(offset.x - left) > 0.5 || abs(offset.y - y) > 0.5 {
            if diagnostics, verticalLeft != nil, !tracedVerticalClamp {
                tracedVerticalClamp = true
                GuideNativeDiagnostics.trace("Vela native guide motion vertical preservedTime=\(left / layout.scale) proposedTime=\(offset.x / layout.scale) preservedRow=\(y / layout.row) proposedRow=\(offset.y / layout.row)")
            }
            collection.setContentOffset(CGPoint(x: left, y: y), animated: false)
            return
        }
        let verticalDelta = offset.y - lastScrollOffset.y
        lastScrollOffset = offset
        if drive != nil, abs(verticalDelta) > 1 { resetDrive() }
        probeFrames()
        updateChrome(); reportWindow()
        guard diagnostics else { return }
        nativeDiagnostics.sample()
        guard verboseFrameDiagnostics else { return }
        if motion.count < 1200 { motion.append((CACurrentMediaTime(), scrollView.contentOffset)) }
        settleWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, let first = self.motion.first, let last = self.motion.last else { return }
            let dy = (last.1.y - first.1.y) / self.layout.row, dx = (last.1.x - first.1.x) / self.layout.scale
            print("[vela-guide-motion] samples=\(self.motion.count) rows=\(dy) minutes=\(dx) duration=\(last.0 - first.0)")
            if let data = try? JSONSerialization.data(withJSONObject: self.layout.takeMetrics()), let json = String(data: data, encoding: .utf8) { print("[vela-guide-layout] \(json)") }
            self.motion.removeAll(keepingCapacity: true)
        }
        settleWork = work; DispatchQueue.main.asyncAfter(deadline: .now() + 0.2, execute: work)
    }
    private func trackDrive(_ next: Drive) {
        drive = next
        driveUntil = CACurrentMediaTime() + 0.45
        if driveWork == nil { scheduleDriveRest() }
    }
    private func resetDrive() {
        driveWork?.cancel(); driveWork = nil
        drive = nil
        lastScrollOffset = collection.contentOffset
    }
    private func scheduleDriveRest() {
        let work = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.driveWork = nil
            if CACurrentMediaTime() < self.driveUntil { self.scheduleDriveRest(); return }
            self.drive = nil
            self.horizontalWait.reset(); self.horizontalWaitStep = 0
            self.reportWindow()
        }
        driveWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, driveUntil - CACurrentMediaTime()), execute: work)
    }
    private func reportWindow() {
        guard enabled, hasPosition, lineupAnchor == nil, window != nil, collection.bounds.width > 0, !channels.isEmpty else { return }
        let first = max(0, Int(collection.contentOffset.y / layout.row / 4) * 4)
        let last = min(channels.count, first + Int(ceil(collection.bounds.height / layout.row)) + 4)
        let from = max(0, floor(collection.contentOffset.x / layout.scale / 30) * 30)
        let to = min(layout.minutes, ceil((collection.contentOffset.x + collection.bounds.width) / layout.scale / 30) * 30)
        let next = Window(first: first, last: last, from: from, to: to, requestedMinute: requestedMinute, drive: drive)
        guard next != lastWindow else { return }
        let time = CACurrentMediaTime()
        if time - lastWindowTime >= 0.1 {
            windowWork?.cancel(); windowWork = nil
            lastWindow = next; lastWindowTime = time
            let channel = channels.indices.contains(first) ? channels[first]["id"] as? String ?? "" : ""
            var event: [String: Any] = ["first": first, "last": last, "from": from, "to": to, "channel": channel]
            if let drive { event["drive"] = drive.rawValue }
            if let requestedMinute { event["requestedMinute"] = requestedMinute }
            onWindow(event)
        } else if windowWork == nil {
            let work = DispatchWorkItem { [weak self] in self?.windowWork = nil; self?.reportWindow() }
            windowWork = work
            DispatchQueue.main.asyncAfter(deadline: .now() + max(0.001, 0.1 - (time - lastWindowTime)), execute: work)
        }
    }
    private func updateChrome() {
        guard !channels.isEmpty else { return }
        let offset = collection.contentOffset, size = collection.bounds.size
        // During a focus glide UIKit reports the destination immediately while
        // the scroll layer still presents the old time window.
        let presentedX = collection.layer.presentation()?.bounds.minX ?? offset.x
        let visibleLeft = min(offset.x, presentedX)
        let visibleRight = max(offset.x, presentedX) + size.width
        // Keep pending row frames underneath the part of the viewport that
        // can still be presented when repeated focus steps retarget the glide.
        let horizontalGlide = CACurrentMediaTime() - lastHorizontalGlide < 0.45
        let pendingLeft = horizontalGlide ? max(0, visibleLeft - size.width) : visibleLeft
        let pendingRight = horizontalGlide ? visibleRight + size.width : visibleRight
        CATransaction.begin(); CATransaction.setDisableActions(true)
        defer { CATransaction.commit() }
        let count = Int(ceil(size.height / layout.row)) + 2
        while rails.count < count { let v = GuideRail(); railHost.addSubview(v); rails.append(v) }
        let first = max(0, min(channels.count, Int(offset.y / layout.row)))
        while paints.count < count {
            let slot = GuidePaintSlot()
            if !openingPainted { slot.view.onPictureReady = { [weak self] in self?.revealOpeningPage() } }
            collection.addSubview(slot.watch)
            paints.append(slot)
        }
        let focusedPath = target.flatMap { collection.cellForItem(at: $0)?.isFocused == true ? $0 : nil }
        var used = Set<Int>()
        for index in first..<min(channels.count, first + count) {
            let slot = index % count; used.insert(slot)
            let v = rails[slot], paint = paints[slot], channel = channels[index]
            // The row raster and pending frame move with the scroll layer. Keep
            // them above the collection background across lineup reloads.
            if paint.placeholder.superlayer !== collection.layer { collection.layer.addSublayer(paint.placeholder) }
            if paint.view.layer.superlayer !== collection.layer { collection.layer.addSublayer(paint.view.layer) }
            let id = channel["id"] as? String ?? ""
            v.isHidden = false
            v.frame = CGRect(x: 0, y: CGFloat(index) * layout.row - offset.y, width: rail, height: layout.row)
            v.colours(colours, version: colourVersion, focused: focusedPath?.section == index); v.show(channel)
            let drawing = drawings[id]
            paint.view.layer.zPosition = focusedPath?.section == index ? 1 : 0.5
            paint.view.select(focusedPath.flatMap { $0.section == index ? layout.metadata(at: $0).id : nil } ?? "")
            if paint.channel != id || paint.version != paintVersion {
                paint.channel = id; paint.version = paintVersion
                let cells = drawing?["cells"] as? [Any] ?? []
                let empty = cells.isEmpty ? emptyRows[id] : nil
                paint.watch.text = empty
                paint.watch.isHidden = empty == nil
                let palette = drawing?["colours"] as? [String: Any] ?? [:]
                if empty != nil {
                    paint.watch.font = guideFont(drawing?["font"] as? String, size: (drawing?["titleSize"] as? NSNumber) ?? 18.2, weight: "600")
                    paint.watch.textColor = guideColour(palette["ink"] ?? chrome["ink"])
                }
                if let drawing {
                    let next = drawing as NSDictionary
                    if paint.drawing != next {
                        paint.drawing = next
                        // Keep the native row frame visible behind holes in a partial listing window.
                        paint.view.drawRow(drawing, scale: collection.traitCollection.displayScale, showsPendingFrame: true)
                    }
                    let x = (drawing["originX"] as? NSNumber)?.doubleValue ?? 0
                    let width = (drawing["width"] as? NSNumber)?.doubleValue ?? 1
                    paint.view.frame = CGRect(x: x, y: CGFloat(index) * layout.row, width: width, height: layout.row)
                }
            }
            let origin = paint.view.frame.origin
            let viewport = CGRect(x: offset.x - origin.x, y: offset.y - origin.y, width: size.width, height: size.height)
            let paintViewport = CGRect(x: visibleLeft - origin.x, y: viewport.minY,
                width: visibleRight - visibleLeft, height: viewport.height)
            let showsProgrammes = drawing != nil && paint.view.hasProgrammes(in: paintViewport)
            paint.view.isHidden = !showsProgrammes
            paint.placeholder.isHidden = false
            paint.placeholder.backgroundColor = placeholderColor
            paint.placeholder.borderColor = placeholderBorder
            paint.placeholder.frame = CGRect(x: pendingLeft + 2, y: CGFloat(index) * layout.row + 5,
                width: max(2, pendingRight - pendingLeft - 4), height: max(1, layout.row - 11))
            // This label belongs to the visible viewport even between listings windows.
            if paint.watch.text != nil {
                paint.watch.isHidden = false
                paint.watch.frame = CGRect(x: offset.x + 16, y: CGFloat(index) * layout.row,
                    width: max(0, size.width - 32), height: layout.row)
            }
            if showsProgrammes {
                paint.view.setVisibleOffset(offset.x, viewport: viewport)
            }
        }
        for i in rails.indices where !used.contains(i) && !rails[i].isHidden {
            rails[i].isHidden = true; rails[i].cancel()
        }
        for i in paints.indices where !used.contains(i) {
            paints[i].view.isHidden = true; paints[i].watch.isHidden = true; paints[i].placeholder.isHidden = true
        }
        let tickCount = Int(ceil(collection.bounds.width / layout.scale / 30)) + 2
        while ticks.count < tickCount { let v = UILabel(); v.font = .systemFont(ofSize: 15, weight: .semibold); v.textColor = .lightGray; ruler.addSubview(v); ticks.append(v) }
        let start = floor(collection.contentOffset.x / layout.scale / 30) * 30
        let end = ceil((collection.contentOffset.x + collection.bounds.width) / layout.scale / 30) * 30
        for (i, v) in ticks.enumerated() {
            let minute = start + CGFloat(i) * 30
            v.isHidden = i >= tickCount || minute <= start || minute >= min(end - 30, layout.minutes)
            v.frame = CGRect(x: minute * layout.scale - collection.contentOffset.x + 8, y: 0, width: 150, height: rulerHeight)
            let tick = timeLabels[Int(minute)]
            let ink = colours[tick?.1 == true ? "ink" : "secondary"]
            if v.textColor != ink { v.textColor = ink }
            if v.text != tick?.0 { v.text = tick?.0 }
        }
        let nowX = now * layout.scale - collection.contentOffset.x
        let pillX = max(4, min(max(4, ruler.bounds.width - 92), nowX - 44))
        nowPill.frame = CGRect(x: pillX, y: 8, width: 88, height: 26)
        nowPill.isHidden = now < 0 || nowX < 0 || nowX > ruler.bounds.width; ruler.bringSubviewToFront(nowPill)
        let pillCover = nowPill.frame.insetBy(dx: -4, dy: 0)
        for label in ticks where !label.isHidden {
            var overlaps = false
            if !nowPill.isHidden, label.frame.intersects(pillCover) {
                let textWidth = min(label.bounds.width, label.intrinsicContentSize.width + 8)
                let textFrame = CGRect(x: label.frame.minX, y: label.frame.minY, width: textWidth, height: label.frame.height)
                overlaps = textFrame.intersects(pillCover)
            }
            label.alpha = overlaps ? 0 : 1
        }
        nowLine.frame = CGRect(x: now * layout.scale, y: 0, width: 1, height: CGFloat(channels.count) * layout.row)
        nowLine.isHidden = now < 0; collection.bringSubviewToFront(nowLine)
        revealOpeningPage()
    }

    private func revealOpeningPage(allowPending: Bool = false) {
        guard !openingPainted, hasPosition, window != nil, !paints.isEmpty,
              collection.bounds.height > 0 else { return }
        let first = max(0, Int(floor(collection.bounds.minY / layout.row)))
        let end = min(channels.count, Int(ceil(collection.bounds.maxY / layout.row)))
        guard first < end else { return }
        let complete = (first..<end).allSatisfy { index in
            let slot = paints[index % paints.count]
            return slot.channel == channels[index]["id"] as? String
                && (emptyRows[slot.channel] != nil || drawings[slot.channel] != nil && slot.view.hasPicture)
        }
        if !complete, !openingCover.isHidden, !allowPending, openingFallback == nil {
            let fallback = DispatchWorkItem { [weak self] in
                self?.openingFallback = nil
                self?.revealOpeningPage(allowPending: true)
            }
            openingFallback = fallback
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35, execute: fallback)
        }
        guard complete || allowPending else { return }
        openingFallback?.cancel(); openingFallback = nil
        if !complete, !openingCover.isHidden, diagnostics {
            GuideNativeDiagnostics.trace("Vela native guide opening shows pending row frames rows=\(end - first)")
        }
        openingCover.isHidden = true
        guard complete else { return }
        openingPainted = true
        for slot in paints { slot.view.onPictureReady = nil }
        if diagnostics { nativeDiagnostics.firstDraw(rows: end - first) }
    }
}

#endif

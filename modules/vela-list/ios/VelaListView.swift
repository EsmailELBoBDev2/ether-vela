import ExpoModulesCore
import React
import UIKit

// Uniform slots allow inverting a rect to an index range without walking the lineup.
private final class ListLayout: UICollectionViewLayout {
    var rowHeight: CGFloat = 44
    var bottom: CGFloat = 0
    private var count: Int { collectionView?.numberOfItems(inSection: 0) ?? 0 }

    override var collectionViewContentSize: CGSize {
        CGSize(width: collectionView?.bounds.width ?? 0, height: CGFloat(count) * rowHeight + bottom)
    }

    override func layoutAttributesForElements(in rect: CGRect) -> [UICollectionViewLayoutAttributes]? {
        let start = max(0, Int(floor(rect.minY / rowHeight)))
        let end = min(count, Int(ceil(rect.maxY / rowHeight)))
        guard start < end else { return [] }
        return (start..<end).compactMap { layoutAttributesForItem(at: IndexPath(item: $0, section: 0)) }
    }

    override func layoutAttributesForItem(at indexPath: IndexPath) -> UICollectionViewLayoutAttributes? {
        guard indexPath.item >= 0, indexPath.item < count else { return nil }
        let attributes = UICollectionViewLayoutAttributes(forCellWith: indexPath)
        attributes.frame = CGRect(x: 0, y: CGFloat(indexPath.item) * rowHeight,
                                  width: collectionView?.bounds.width ?? 0, height: rowHeight)
        return attributes
    }

    override func shouldInvalidateLayout(forBoundsChange newBounds: CGRect) -> Bool {
        collectionView?.bounds.width != newBounds.width
    }
}

final class VelaListView: ExpoView, UICollectionViewDataSource, UICollectionViewDelegate {
    let onPick = EventDispatcher(), onRowFocus = EventDispatcher(), onRowMenu = EventDispatcher()
    let onClose = EventDispatcher(), onWindow = EventDispatcher()
    private let listLayout = ListLayout()
    private lazy var collection = UICollectionView(frame: .zero, collectionViewLayout: listLayout)
    private static let decoder = DispatchQueue(label: "app.ether.vela.list.decode", qos: .userInitiated)
    private var generation = -1
    private var rows: [ListRow] = []
    private var indices: [String: Int] = [:]
    private var firstSelectable: Int?
    private var palette = ListPalette([:])
    private var paletteJSON = ""
    private var stylingChanged = false
    private var preferred: IndexPath?
    private weak var opener: UIView?
    private var tookFocus = false
    private var focusAttempts = 0
    private var focusQueued = false
    private var focusWork: DispatchWorkItem?
    private var windowWork: DispatchWorkItem?
    private var lastFocus: CFTimeInterval = 0
    private var lastWindow: CFTimeInterval = 0
    private var visibleRange: ListWindow?
    private var topCommand = 0
    private var lastFrame: CFTimeInterval = 0
    private var started: CFTimeInterval = 0
    private var frameCount = 0
    private var worstFrame: CFTimeInterval = 0
    private var keys: [TimeInterval] = []
    private var displayLink: CADisplayLink?
    private lazy var longPress = UILongPressGestureRecognizer(target: self, action: #selector(openMenu(_:)))
    private var lastFocused: IndexPath?
    var selected = ""
    var active = true
    var autoFocus = false
    var trap = false
    var still = false
    var rtl = false
    var fontScale: CGFloat = 1
    var bottomPadding: CGFloat = 0
    var diagnostics = false
    var dismissible = false
    var hasRowMenu = false

    required init(appContext: AppContext? = nil) {
        super.init(appContext: appContext)
        collection.register(DrawnCell.self, forCellWithReuseIdentifier: "row")
        collection.dataSource = self
        collection.delegate = self
        collection.backgroundColor = .clear
        collection.showsVerticalScrollIndicator = false
        collection.contentInsetAdjustmentBehavior = .never
        #if os(iOS)
        collection.scrollsToTop = true
        #else
        collection.remembersLastFocusedIndexPath = true
        longPress.allowedPressTypes = [NSNumber(value: UIPress.PressType.select.rawValue)]
        #endif
        longPress.isEnabled = false
        collection.addGestureRecognizer(longPress)
        addSubview(collection)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        collection.frame = bounds
        acquireFocus()
        requestWindow()
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil {
            updateDiagnostics()
            acquireFocus()
        } else {
            displayLink?.invalidate()
            displayLink = nil
            focusWork?.cancel()
            focusWork = nil
            windowWork?.cancel()
            windowWork = nil
        }
    }

    override func willMove(toWindow newWindow: UIWindow?) {
        if newWindow == nil { restoreFocus() }
        super.willMove(toWindow: newWindow)
    }

    func receive(_ json: String) {
        Self.decoder.async { [weak self] in
            guard let snapshot = try? JSONDecoder().decode(ListSnapshot.self, from: Data(json.utf8)) else { return }
            var index = [String: Int](minimumCapacity: snapshot.rows.count)
            for (position, row) in snapshot.rows.enumerated() { index[row.id] = position }
            let indices = index
            let first = snapshot.rows.firstIndex(where: \.selectable)
            DispatchQueue.main.async { self?.apply(snapshot, indices, first: first) }
        }
    }

    private func apply(_ snapshot: ListSnapshot, _ index: [String: Int], first: Int?) {
        guard snapshot.generation > generation else { return }
        let position = lastFocused?.item ?? preferred?.item
        let previous = position.flatMap { rows.indices.contains($0) ? rows[$0].id : nil }
        let initial = rows.isEmpty
        generation = snapshot.generation
        rows = snapshot.rows
        indices = index
        firstSelectable = first
        preferred = (previous.flatMap { index[$0] } ?? index[selected] ?? first).map { IndexPath(item: $0, section: 0) }
        lastFocused = nil
        collection.reloadData()
        if initial, let preferred, !selected.isEmpty { reveal(preferred) }
        requestWindow()
        if !tookFocus { acquireFocus() }
    }

    func setPalette(_ json: String) {
        guard paletteJSON != json,
              let raw = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any] else { return }
        paletteJSON = json
        palette = ListPalette(raw)
        stylingChanged = true
    }

    func applyProps() {
        let height = max(1, palette.height * max(1, fontScale))
        if height != listLayout.rowHeight || bottomPadding != listLayout.bottom {
            listLayout.rowHeight = height
            listLayout.bottom = bottomPadding
            listLayout.invalidateLayout()
        }
        collection.semanticContentAttribute = rtl ? .forceRightToLeft : .forceLeftToRight
        longPress.isEnabled = active && hasRowMenu
        for case let cell as DrawnCell in collection.visibleCells {
            guard let path = collection.indexPath(for: cell), rows.indices.contains(path.item) else { continue }
            let row = rows[path.item]
            if stylingChanged || cell.selectedRow != (selected == row.id) || cell.rtl != rtl || cell.fontScale != fontScale {
                configure(cell, path)
            }
        }
        stylingChanged = false
        if !active { restoreFocus() }
        updateDiagnostics()
        acquireFocus()
    }

    func toTop(_ serial: Int) {
        guard serial != topCommand else { return }
        topCommand = serial
        collection.setContentOffset(.zero, animated: !still && !UIAccessibility.isReduceMotionEnabled)
    }

    private func reveal(_ path: IndexPath) {
        guard rows.indices.contains(path.item) else { return }
        collection.layoutIfNeeded()
        guard collection.numberOfItems(inSection: 0) > path.item else { return }
        collection.scrollToItem(at: path, at: .centeredVertically, animated: false)
        collection.layoutIfNeeded()
    }

    #if os(tvOS)
    override var preferredFocusEnvironments: [UIFocusEnvironment] { [collection] }
    #endif

    private func acquireFocus() {
        #if os(tvOS)
        guard autoFocus, active, !tookFocus, !focusQueued, window != nil, bounds.height > 0, preferred != nil else { return }
        focusQueued = true
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.focusQueued = false
            guard self.active, self.autoFocus, !self.tookFocus, self.window != nil,
                  let target = self.preferred, let system = UIFocusSystem(for: self) else { return }
            self.reveal(target)
            guard let cell = self.collection.cellForItem(at: target) else { return }
            if let previous = system.focusedItem as? UIView, !previous.isDescendant(of: self) { self.opener = previous }
            self.requestFocus(cell, system)
            self.tookFocus = cell.isFocused
            self.focusAttempts += 1
            if !self.tookFocus && self.focusAttempts < 8 {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { [weak self] in self?.acquireFocus() }
            }
        }
        #endif
    }

    private func restoreFocus() {
        #if os(tvOS)
        let hadFocus = tookFocus
        tookFocus = false
        focusAttempts = 0
        guard hadFocus, let opener, opener.window != nil, let system = UIFocusSystem(for: opener) else { return }
        DispatchQueue.main.async { [weak self, weak opener] in
            guard let opener, opener.window != nil else { return }
            self?.requestFocus(opener, system)
            system.requestFocusUpdate(to: opener)
            system.updateFocusIfNeeded()
        }
        self.opener = nil
        #endif
    }

    #if os(tvOS)
    private func requestFocus(_ target: UIView, _ system: UIFocusSystem) {
        var ancestor: UIView? = target
        while let view = ancestor {
            if let root = view as? RCTSurfaceHostingProxyRootView {
                root.reactPreferredFocusEnvironments = nil
                root.reactPreferredFocusedView = target
                root.setNeedsFocusUpdate()
                root.updateFocusIfNeeded()
                break
            }
            ancestor = view.superview
        }
        system.requestFocusUpdate(to: target)
        system.updateFocusIfNeeded()
    }
    #endif

    func collectionView(_ collectionView: UICollectionView, numberOfItemsInSection section: Int) -> Int { rows.count }

    func collectionView(_ collectionView: UICollectionView, cellForItemAt path: IndexPath) -> UICollectionViewCell {
        let cell = collectionView.dequeueReusableCell(withReuseIdentifier: "row", for: path) as! DrawnCell
        configure(cell, path)
        return cell
    }

    private func configure(_ cell: DrawnCell, _ path: IndexPath) {
        let row = rows[path.item]
        cell.bind(row: row, palette: palette, selected: selected == row.id, rtl: rtl, fontScale: fontScale)
    }

    func collectionView(_ collectionView: UICollectionView, willDisplay cell: UICollectionViewCell, forItemAt path: IndexPath) {
        (cell as? DrawnCell)?.loadImage()
    }

    func collectionView(_ collectionView: UICollectionView, didEndDisplaying cell: UICollectionViewCell, forItemAt path: IndexPath) {
        (cell as? DrawnCell)?.cancelImage()
    }

    func indexPathForPreferredFocusedView(in collectionView: UICollectionView) -> IndexPath? { preferred }

    func collectionView(_ collectionView: UICollectionView, canFocusItemAt path: IndexPath) -> Bool {
        active && rows.indices.contains(path.item) && rows[path.item].selectable
    }

    #if os(tvOS)
    func collectionView(_ collectionView: UICollectionView, shouldUpdateFocusIn context: UICollectionViewFocusUpdateContext) -> Bool {
        !active || !trap || context.previouslyFocusedIndexPath == nil || context.nextFocusedIndexPath != nil
            || context.focusHeading.isEmpty
    }

    func collectionView(_ collectionView: UICollectionView, didUpdateFocusIn context: UICollectionViewFocusUpdateContext, with coordinator: UIFocusAnimationCoordinator) {
        (context.previouslyFocusedView as? DrawnCell)?.highlight(false)
        lastFocused = context.nextFocusedIndexPath
        guard let path = lastFocused else { focusWork?.cancel(); return }
        preferred = path
        (context.nextFocusedView as? DrawnCell)?.highlight(true)
        let now = CACurrentMediaTime()
        if now - lastFocus >= 0.1 { reportFocus(path, now) }
        focusWork?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.reportFocus(path, CACurrentMediaTime()) }
        focusWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15, execute: work)
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        if diagnostics {
            for press in presses {
                switch press.type {
                case .upArrow, .downArrow, .leftArrow, .rightArrow, .select: keys.append(press.timestamp)
                default: break
                }
            }
        }
        super.pressesBegan(presses, with: event)
    }

    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        if active && dismissible && presses.contains(where: { $0.type == .menu }) {
            onClose([:])
            return
        }
        super.pressesEnded(presses, with: event)
    }
    #endif

    private func reportFocus(_ path: IndexPath, _ now: CFTimeInterval) {
        guard let payload = fact(path) else { return }
        lastFocus = now
        onRowFocus(payload)
    }

    private func fact(_ path: IndexPath) -> [String: Any]? {
        guard active, rows.indices.contains(path.item), rows[path.item].selectable else { return nil }
        let rect = collection.cellForItem(at: path).map { $0.convert($0.bounds, to: window) } ?? convert(bounds, to: window)
        return ["id": rows[path.item].id, "index": path.item, "x": rect.minX, "y": rect.minY,
                "width": rect.width, "height": rect.height]
    }

    func collectionView(_ collectionView: UICollectionView, didSelectItemAt path: IndexPath) {
        collectionView.deselectItem(at: path, animated: false)
        if let event = fact(path) { onPick(event) }
    }

    @objc private func openMenu(_ gesture: UILongPressGestureRecognizer) {
        guard gesture.state == .began else { return }
        #if os(tvOS)
        let path = lastFocused
        #else
        let path = collection.indexPathForItem(at: gesture.location(in: collection))
        #endif
        if let path, let event = fact(path) { onRowMenu(event) }
    }

    func scrollViewDidScroll(_ scrollView: UIScrollView) { requestWindow() }

    private struct ListWindow: Equatable {
        let first: Int, last: Int
        let offset: CGFloat, height: CGFloat
    }

    private func requestWindow() {
        guard windowWork == nil, !rows.isEmpty else { return }
        let work = DispatchWorkItem { [weak self] in self?.reportWindow() }
        windowWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, 0.1 - (CACurrentMediaTime() - lastWindow)), execute: work)
    }

    private func reportWindow() {
        windowWork = nil
        guard !rows.isEmpty, collection.bounds.height > 0 else { return }
        let y = max(0, collection.contentOffset.y)
        let first = min(rows.count - 1, Int(y / listLayout.rowHeight))
        let last = max(first, min(rows.count - 1, Int((y + collection.bounds.height) / listLayout.rowHeight)))
        let value = ListWindow(first: first, last: last, offset: y, height: collection.bounds.height)
        guard visibleRange != value else { return }
        visibleRange = value
        lastWindow = CACurrentMediaTime()
        onWindow(["first": first, "last": last, "offset": y, "height": value.height])
    }

    private func updateDiagnostics() {
        if diagnostics, displayLink == nil, window != nil {
            lastFrame = 0; started = 0; frameCount = 0; worstFrame = 0
            let link = CADisplayLink(target: self, selector: #selector(frame(_:)))
            displayLink = link
            link.add(to: .main, forMode: .common)
        } else if !diagnostics {
            displayLink?.invalidate()
            displayLink = nil
        }
    }

    @objc private func frame(_ frame: CADisplayLink) {
        if started == 0 { started = frame.timestamp }
        if lastFrame > 0 { worstFrame = max(worstFrame, frame.timestamp - lastFrame) }
        lastFrame = frame.timestamp
        frameCount += 1
        let drawn = Int(frame.timestamp * 1000)
        for key in keys { print("Vela native list key \(Int(key * 1000)) drawn \(drawn)") }
        keys.removeAll(keepingCapacity: true)
        if frame.timestamp - started >= 1 {
            print("Vela native list frames \(frameCount) worst \(worstFrame * 1000) ms")
            started = frame.timestamp; worstFrame = 0; frameCount = 0
        }
    }
}

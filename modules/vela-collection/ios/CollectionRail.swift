import UIKit

final class CollectionRail: UICollectionView, UICollectionViewDataSource, UICollectionViewDataSourcePrefetching, UICollectionViewDelegate {
    let geometry = CollectionGeometry()
    weak var surface: VelaCollectionView?
    var lane: CollectionLane?
    private var prepared: [Int: CollectionCellPaint] = [:]
    private var prefetched: Set<Int> = []
    private var generation: Int?
    private var fontScale: CGFloat?
    private var still: Bool?
    private var reloading = false

    init(surface: VelaCollectionView) {
        self.surface = surface
        super.init(frame: .zero, collectionViewLayout: geometry)
        dataSource = self
        delegate = self
        prefetchDataSource = self
        backgroundColor = .clear
        contentInsetAdjustmentBehavior = .never
        showsVerticalScrollIndicator = false
        showsHorizontalScrollIndicator = false
        register(CollectionCell.self, forCellWithReuseIdentifier: "card")
        #if os(iOS)
        scrollsToTop = false
        #endif
        #if os(tvOS)
        remembersLastFocusedIndexPath = false
        #endif
        let menu = UILongPressGestureRecognizer(target: self, action: #selector(longPress(_:)))
        #if os(tvOS)
        menu.allowedPressTypes = [NSNumber(value: UIPress.PressType.select.rawValue)]
        #endif
        addGestureRecognizer(menu)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    func configure(lane: CollectionLane, horizontal: Bool, top: CGFloat, bottom: CGFloat, reset: Bool) {
        let previous = self.lane
        let rtl = surface?.model?.rtl ?? false
        let model = surface?.model
        let nextGeneration = model?.generation
        let nextFontScale = model?.fontScale
        let nextStill = model?.reduceMotion
        let paintChanged = fontScale != nextFontScale || still != nextStill || geometry.rtl != rtl
        let replace = reset || lane.id != previous?.id || generation != nextGeneration
        let changed = previous != lane || geometry.top != top || geometry.bottom != bottom || geometry.rail != horizontal
        guard changed || replace || paintChanged else { return }
        generation = nextGeneration
        fontScale = nextFontScale
        still = nextStill
        reloading = true
        defer { reloading = false }
        self.lane = lane
        geometry.lane = lane
        geometry.rail = horizontal
        geometry.top = top
        geometry.bottom = bottom
        geometry.rtl = rtl
        // Geometry already mirrors physical frames. UIKit should interpret physical offsets as supplied.
        semanticContentAttribute = rtl ? .forceRightToLeft : .forceLeftToRight
        if replace || paintChanged || lane.cardWidth != previous?.cardWidth || lane.cardHeight != previous?.cardHeight
            || lane.tracks != previous?.tracks { prepared.removeAll(); prefetched.removeAll() }
        geometry.invalidateLayout()
        reloadData()
        if replace {
            layoutIfNeeded()
            restoreOffset()
        }
    }

    func restoreOffset() {
        guard geometry.rail, let lane, bounds.width > 0 else { return }
        let saved = surface?.offsets[lane.id] ?? 0
        let limit = max(0, contentSize.width - bounds.width)
        setContentOffset(CGPoint(x: geometry.rtl ? max(0, limit - saved) : min(limit, saved), y: 0), animated: false)
    }

    func invalidateCards(_ indices: Set<Int>) {
        for index in indices { prepared[index] = nil }
        for case let cell as CollectionCell in visibleCells {
            if let index = indexPath(for: cell)?.item, indices.contains(index) { bind(cell, index) }
        }
    }

    private func preparation(_ index: Int, priority: Operation.QueuePriority) -> CollectionCellPaint? {
        if let existing = prepared[index] {
            if priority == .high { existing.prioritize() }
            return existing
        }
        guard let surface, let lane, let item = surface.card(CollectionPosition(lane: lane.id, index: index)) else { return nil }
        let track = lane.tracks.flatMap { $0.indices.contains(index) ? $0[index] : nil }
        let size = CGSize(width: track?.width ?? lane.cardWidth, height: track?.height ?? lane.cardHeight)
        guard size.width > 0, size.height > 0 else { return nil }
        let paint = CollectionPaint(size: size, scale: max(1, traitCollection.displayScale),
                                    fontScale: surface.model?.fontScale ?? 1, rtl: geometry.rtl)
        let result = CollectionCellPaint(card: item, paint: paint, priority: priority)
        prepared[index] = result
        return result
    }

    func collectionView(_ collectionView: UICollectionView, numberOfItemsInSection section: Int) -> Int {
        max(0, lane?.total ?? 0)
    }

    func collectionView(_ collectionView: UICollectionView, cellForItemAt path: IndexPath) -> UICollectionViewCell {
        let cell = dequeueReusableCell(withReuseIdentifier: "card", for: path) as! CollectionCell
        bind(cell, path.item)
        return cell
    }

    private func bind(_ cell: CollectionCell, _ index: Int) {
        guard let surface, let model = surface.model, let lane else { return }
        let position = CollectionPosition(lane: lane.id, index: index)
        let item = surface.card(position)
        cell.bind(position: position, label: item?.label, testId: item?.testId, style: model.placeholder,
                  preparation: preparation(index, priority: .high), still: model.reduceMotion)
        cell.activate = { [weak surface, weak cell] in surface?.press(cell, menu: false) ?? false }
        cell.menu = { [weak surface, weak cell] in surface?.press(cell, menu: true) ?? false }
        #if os(tvOS)
        if cell.isFocused { surface.cardHasFocus(cell) }
        #endif
    }

    func collectionView(_ collectionView: UICollectionView, prefetchItemsAt paths: [IndexPath]) {
        for path in paths {
            prefetched.insert(path.item)
            _ = preparation(path.item, priority: .low)
        }
        surface?.scheduleRange()
    }

    func collectionView(_ collectionView: UICollectionView, cancelPrefetchingForItemsAt paths: [IndexPath]) {
        for path in paths {
            prefetched.remove(path.item)
            if cellForItem(at: path) == nil { prepared[path.item] = nil }
        }
    }

    func collectionView(_ collectionView: UICollectionView, didEndDisplaying cell: UICollectionViewCell, forItemAt path: IndexPath) {
        (cell as? CollectionCell)?.releaseDrawing()
        if !prefetched.contains(path.item) { prepared[path.item] = nil }
    }

    func trimPreparation() {
        let active = Set(indexPathsForVisibleItems.map(\.item))
        guard let first = active.min(), let last = active.max() else { return }
        let keep = max(0, first - 12)..<(last + 13)
        for key in Array(prepared.keys) where !keep.contains(key) { prepared[key] = nil }
        prefetched = prefetched.filter(keep.contains)
    }

    func collectionView(_ collectionView: UICollectionView, didSelectItemAt path: IndexPath) {
        deselectItem(at: path, animated: false)
        _ = surface?.press(cellForItem(at: path) as? CollectionCell, menu: false)
    }

    @objc private func longPress(_ gesture: UILongPressGestureRecognizer) {
        guard gesture.state == .began else { return }
        #if os(tvOS)
        let cell = surface?.currentCard
        #else
        let cell = indexPathForItem(at: gesture.location(in: self)).flatMap { cellForItem(at: $0) } as? CollectionCell
        #endif
        _ = surface?.press(cell, menu: true)
    }

    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        if !reloading, geometry.rail, let lane, bounds.width > 0 {
            let limit = max(0, contentSize.width - bounds.width)
            surface?.offsets[lane.id] = max(0, min(limit, geometry.rtl ? limit - contentOffset.x : contentOffset.x))
        }
        surface?.scheduleRange()
    }

    #if os(tvOS)
    func indexPathForPreferredFocusedView(in collectionView: UICollectionView) -> IndexPath? {
        guard let lane, lane.total > 0 else { return nil }
        let index = surface?.remembered[lane.id] ?? 0
        return IndexPath(item: min(index, lane.total - 1), section: 0)
    }

    func collectionView(_ collectionView: UICollectionView, canFocusItemAt path: IndexPath) -> Bool { true }

    func collectionView(_ collectionView: UICollectionView, shouldUpdateFocusIn context: UICollectionViewFocusUpdateContext) -> Bool {
        surface?.shouldMoveFocus(in: self, context: context) ?? true
    }

    func collectionView(_ collectionView: UICollectionView, didUpdateFocusIn context: UICollectionViewFocusUpdateContext,
                        with coordinator: UIFocusAnimationCoordinator) {
        (context.previouslyFocusedView as? CollectionCell)?.pose(false)
        if let cell = context.nextFocusedView as? CollectionCell, cell.position?.lane == lane?.id {
            surface?.cardHasFocus(cell)
        }
    }
    #endif
}

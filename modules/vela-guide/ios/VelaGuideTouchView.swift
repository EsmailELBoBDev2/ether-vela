#if os(iOS)
import ExpoModulesCore
import UIKit

private struct GuideHit: Equatable {
    let row: Int
    let minute: CGFloat
    let id: String
    var watch = false
}

final class VelaGuideCollectionView: ExpoView, UIScrollViewDelegate, UIContextMenuInteractionDelegate {
    let onWindow = EventDispatcher(), onProgramme = EventDispatcher(), onExit = EventDispatcher()
    private let scroll = UIScrollView()
    private let timeline = UIView(), railHost = UIView(), ruler = UIView(), corner = UILabel()
    private let top = UIButton(type: .custom), clock = UILabel(), times = UILabel()
    private let line = UIView(), rulerEdge = UIView()
    private var ticks: [GuideTouchTick] = []
    private var gridLines: [UIView] = []
    private var slots: [GuideTouchRow] = []
    private var channels: [[String: Any]] = [], indices: [String: Int] = [:]
    private var details: [String: [String: Any]] = [:], drawings: [String: [String: Any]] = [:]
    private var labels: [Int: (String, Bool)] = [:]
    private var style = GuideTouchStyle()
    private var minutes: CGFloat = 1440, scale: CGFloat = 6, row: CGFloat = 58, rail: CGFloat = 84
    private var startsAt: Double = 0, now: CGFloat = -1
    private var selected: GuideHit?, hovered: GuideHit?
    private var oldWindow: Window?, lastWindowTime: CFTimeInterval = 0
    private var windowWork: DispatchWorkItem?, focusWork: DispatchWorkItem?, timesWork: DispatchWorkItem?
    private var pendingCommand: [String: Any]?, serial = -1
    private var enabled = true, ready = false, applying = false, folded = false, timesRested = true
    private var keyboardFocus = false
    private var lastFocusTime: CFTimeInterval = 0
    private var rtl = false
    private var styleVersion = 0, revision = 0
    var diagnostics = false
    private lazy var diagnosticsProbe = GuideNativeDiagnostics(surface: "guide")
    private lazy var bridge = GuideBridge(lineup: { [weak self] in self?.setChannels($0) },
        data: { [weak self] in self?.apply($0) })

    private struct Window: Equatable {
        let first: Int, last: Int, from: CGFloat, to: CGFloat, folded: Bool
    }

    required init(appContext: AppContext? = nil) {
        super.init(appContext: appContext)
        backgroundColor = guideInitialBackground
        scroll.delegate = self
        scroll.contentInsetAdjustmentBehavior = .never
        scroll.showsHorizontalScrollIndicator = false
        scroll.showsVerticalScrollIndicator = false
        scroll.isDirectionalLockEnabled = true
        scroll.bounces = false
        scroll.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped(_:))))
        scroll.addGestureRecognizer(UIHoverGestureRecognizer(target: self, action: #selector(pointerMoved(_:))))
        scroll.addInteraction(UIContextMenuInteraction(delegate: self))
        addSubview(scroll)
        for view in [timeline, railHost, ruler, corner] {
            view.isUserInteractionEnabled = false
            view.clipsToBounds = true
            addSubview(view)
        }
        ruler.accessibilityElementsHidden = true
        corner.accessibilityElementsHidden = true
        timeline.addSubview(line)
        ruler.addSubview(clock); ruler.addSubview(times); ruler.addSubview(rulerEdge)
        clock.textAlignment = .center; clock.clipsToBounds = true; clock.numberOfLines = 1
        times.numberOfLines = 1
        top.addTarget(self, action: #selector(goToTop), for: .touchUpInside)
        top.accessibilityIdentifier = "guide-back-to-top"
        top.layer.borderWidth = 1
        top.layer.shadowOpacity = 1; top.layer.shadowRadius = 16
        top.layer.shadowOffset = CGSize(width: 0, height: 12)
        addSubview(top)
        isAccessibilityElement = false
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window == nil {
            diagnosticsProbe.stop()
            windowWork?.cancel(); windowWork = nil
            focusWork?.cancel(); focusWork = nil
            timesWork?.cancel(); timesWork = nil
        } else { setNeedsLayout() }
    }

    func setLineupJSON(_ json: String) { bridge.setLineup(json) }
    func setDataJSON(_ json: String) { bridge.setData(json) }
    func setActive(_ active: Bool) {
        enabled = active
        isUserInteractionEnabled = active
        accessibilityElementsHidden = !active
        if active {
            oldWindow = nil
            reportWindow(rest: true)
        } else {
            if isFirstResponder { resignFirstResponder() }
            windowWork?.cancel(); windowWork = nil
            focusWork?.cancel(); focusWork = nil
        }
    }

    private func setChannels(_ lineup: GuideLineup) {
        let oldFirst = firstRow
        let id = channels.indices.contains(oldFirst) ? channels[oldFirst]["id"] as? String : nil
        let selectedID = selected.flatMap { channels.indices.contains($0.row) ? channels[$0.row]["id"] as? String : nil }
        let offset = scroll.contentOffset.y - CGFloat(oldFirst) * row
        channels = lineup.channels; indices = lineup.indices
        if let id, let next = indices[id] {
            scroll.contentOffset.y = CGFloat(next) * row + offset
        }
        if let selectedID, let index = indices[selectedID], let hit = selected {
            selected = GuideHit(row: index, minute: hit.minute, id: hit.id, watch: hit.watch)
        } else { selected = nil }
        oldWindow = nil
        hovered = nil
        details.removeAll(); drawings.removeAll()
        for slot in slots { slot.invalidate() }
    }

    private func apply(_ data: [String: Any]) {
        guard let touch = data["touch"] as? [String: Any] else { return }
        let began = CACurrentMediaTime()
        applying = true
        let oldOffset = scroll.contentOffset
        let oldStart = startsAt, oldScale = scale, oldRow = row
        let oldMode = style.nowList
        let next = GuideTouchStyle(touch, chrome: data["chrome"] as? [String: Any] ?? [:])
        revision += 1
        if style.appearance != next.appearance || row != guideNumber(data["row"], 58) { styleVersion += 1 }
        style = next
        row = max(1, guideNumber(data["row"], 58))
        rail = guideNumber(data["rail"], 84)
        scale = max(0.01, guideNumber(data["scale"], 6))
        minutes = max(1, guideNumber(data["minutes"], 1440))
        startsAt = (data["startsAt"] as? NSNumber)?.doubleValue ?? 0
        now = guideNumber(data["now"], -1)
        labels.removeAll(keepingCapacity: true)
        for tick in data["ticks"] as? [[String: Any]] ?? [] {
            labels[Int(guideNumber(tick["minute"], 0))] = (tick["label"] as? String ?? "", tick["hour"] as? Bool ?? false)
        }
        details.removeAll(keepingCapacity: true)
        for raw in touch["rows"] as? [[String: Any]] ?? [] {
            if let id = raw["id"] as? String { details[id] = raw }
        }
        drawings.removeAll(keepingCapacity: true)
        for raw in data["drawings"] as? [[String: Any]] ?? [] {
            if let id = raw["channelId"] as? String { drawings[id] = raw }
        }
        corner.text = (data["dayLabel"] as? String)?.uppercased()
        clock.text = data["nowLabel"] as? String
        times.text = style.times
        accessibilityLabel = style.label("guide")
        applyStyle()
        let delta = oldStart > 0 && startsAt > 0 ? CGFloat((oldStart - startsAt) / 60000) : 0
        ready = true
        if oldMode != style.nowList { oldWindow = nil; folded = false }
        updateGeometry()
        if let command = pendingCommand, bounds.width > 0 {
            pendingCommand = nil
            position(command)
        } else if oldStart > 0 && (delta != 0 || oldScale != scale || oldRow != row) {
            if let hit = selected { selected = GuideHit(row: hit.row, minute: hit.minute + delta, id: hit.id, watch: hit.watch) }
            scroll.setContentOffset(clamped(CGPoint(x: (oldOffset.x / oldScale + delta) * scale,
                y: oldOffset.y / oldRow * row)), animated: false)
        }
        applying = false
        render()
        reportWindow()
        if diagnostics {
            print("Vela native guide data \((CACurrentMediaTime() - began) * 1000)ms channels \(channels.count) rows \(details.count)")
            diagnosticsProbe.sample()
        }
    }

    private func applyStyle() {
        backgroundColor = style.colour("background")
        railHost.backgroundColor = style.colour("rail")
        corner.backgroundColor = style.colour("rail"); corner.textColor = style.colour("secondary")
        corner.font = style.font(12, 650)
        ruler.backgroundColor = style.colour("ruler")
        rulerEdge.backgroundColor = style.colour("edge")
        clock.backgroundColor = style.colour("now"); clock.textColor = style.colour("liveInk"); clock.font = style.font(12, 700)
        clock.layer.cornerRadius = style.ruler / 2
        times.textColor = style.colour("ink"); times.font = style.font(12, 650)
        line.backgroundColor = style.colour("now")
        top.backgroundColor = style.colour("popover"); top.layer.borderColor = style.colour("edge").cgColor
        top.layer.shadowColor = style.colour("shadow").cgColor
        top.accessibilityLabel = style.label("top")
        top.tintColor = style.colour("ink")
        top.setImage(UIImage(systemName: style.phone ? "arrow.up" : "chevron.up"), for: .normal)
        top.titleLabel?.font = style.font(14, 600)
        top.setTitleColor(style.colour("ink"), for: .normal)
        top.setTitle(style.phone ? nil : "  " + style.label("top"), for: .normal)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard ready else { return }
        applying = true
        updateGeometry()
        if let command = pendingCommand, bounds.width > 0 {
            pendingCommand = nil; position(command)
        }
        applying = false
        render()
        reportWindow()
    }

    private func updateGeometry() {
        rtl = effectiveUserInterfaceLayoutDirection == .rightToLeft
        let header = style.nowList ? 0 : style.ruler
        let width = max(0, bounds.width - rail), height = max(0, bounds.height - header)
        let x = rtl ? 0 : rail
        timeline.frame = CGRect(x: x, y: header, width: width, height: height)
        railHost.frame = CGRect(x: rtl ? width : 0, y: header, width: rail, height: height)
        ruler.frame = CGRect(x: x, y: 0, width: width, height: header)
        corner.frame = CGRect(x: railHost.frame.minX, y: 0, width: rail, height: header)
        ruler.isHidden = style.nowList; corner.isHidden = style.nowList; railHost.isHidden = style.nowList
        scroll.transform = rtl ? CGAffineTransform(scaleX: -1, y: 1) : .identity
        scroll.frame = CGRect(x: 0, y: header, width: bounds.width, height: height)
        scroll.contentSize = CGSize(width: style.nowList ? bounds.width : max(bounds.width, rail + minutes * scale),
            height: CGFloat(channels.count) * row + style.bottom + (style.phone ? 60 : 24))
        scroll.contentOffset = clamped(scroll.contentOffset)
        let topWidth: CGFloat = style.phone ? 44 : top.intrinsicContentSize.width + 28
        let gutter: CGFloat = style.phone ? 8 : 16
        top.frame = CGRect(x: rtl ? gutter : max(0, bounds.width - gutter - topWidth),
            y: max(0, bounds.height - style.bottom - gutter - 44), width: topWidth, height: 44)
        top.layer.cornerRadius = style.phone ? 22 : style.controlRadius
    }

    private func clamped(_ point: CGPoint) -> CGPoint {
        CGPoint(x: max(0, min(point.x, scroll.contentSize.width - scroll.bounds.width)),
                y: max(0, min(point.y, scroll.contentSize.height - scroll.bounds.height)))
    }

    private var firstRow: Int { max(0, min(max(0, channels.count - 1), Int(scroll.contentOffset.y / row))) }

    func navigate(_ command: [String: Any]) {
        guard ready, bounds.width > 0, !channels.isEmpty else { pendingCommand = command; return }
        position(command)
        render()
        reportWindow(rest: true)
    }

    private func position(_ command: [String: Any]) {
        let next = (command["serial"] as? NSNumber)?.intValue ?? 0
        guard next > serial else { return }
        serial = next
        let id = command["channel"] as? String ?? ""
        let index = indices[id]
        let minute = guideNumber(command["minute"], 0)
        let focus = command["focus"] as? Bool == true
        let x = style.nowList ? 0 : minute * scale - timeline.bounds.width / 3
        let y = index.map { CGFloat(max(0, $0 - (style.nowList ? 0 : 1))) * row } ?? scroll.contentOffset.y
        scroll.setContentOffset(clamped(CGPoint(x: x, y: y)), animated: false)
        if let index, !style.nowList {
            selected = programme(at: index, minute: minute)
            if focus { emitFocus(rest: true) }
        }
    }

    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        guard ready, !applying else { return }
        if style.phone {
            folded = folded ? scroll.contentOffset.y > 2 : scroll.contentOffset.y >= 48
        }
        if !times.isHidden || timesRested {
            timesRested = false
        }
        render()
        reportWindow()
        if diagnostics { diagnosticsProbe.sample() }
    }

    func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
        hovered = nil
    }

    func scrollViewDidEndDragging(_ scrollView: UIScrollView, willDecelerate decelerate: Bool) {
        if !decelerate { scrollSettled() }
    }
    func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) { scrollSettled() }
    func scrollViewDidEndScrollingAnimation(_ scrollView: UIScrollView) { scrollSettled() }
    func scrollViewDidScrollToTop(_ scrollView: UIScrollView) { scrollSettled() }

    private func scrollSettled() {
        reportWindow(rest: true)
        timesWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            self?.timesRested = true
            self?.renderRuler()
        }
        timesWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.45, execute: work)
    }

    private func reportWindow(rest: Bool = false) {
        guard enabled, ready, window != nil, timeline.bounds.width > 0, !channels.isEmpty else { return }
        let y = firstRow / 4 * 4
        let x = scroll.contentOffset.x / scale
        let next = Window(first: y, last: min(channels.count, firstRow + Int(ceil(scroll.bounds.height / row)) + 1),
            from: floor(x / 30) * 30, to: min(minutes, ceil((x + timeline.bounds.width / scale) / 30) * 30), folded: folded)
        if rest { windowWork?.cancel(); windowWork = nil }
        guard next != oldWindow else { return }
        let time = CACurrentMediaTime()
        if rest || time - lastWindowTime >= 0.1 {
            windowWork?.cancel(); windowWork = nil
            oldWindow = next; lastWindowTime = time
            onWindow(["first": next.first, "last": next.last, "from": next.from, "to": next.to, "folded": next.folded])
        } else if windowWork == nil {
            let work = DispatchWorkItem { [weak self] in self?.windowWork = nil; self?.reportWindow(rest: true) }
            windowWork = work
            DispatchQueue.main.asyncAfter(deadline: .now() + max(0, 0.1 - (time - lastWindowTime)), execute: work)
        }
    }

    private func render() {
        guard ready, timeline.bounds.width > 0 else { return }
        let visible = Int(ceil(scroll.bounds.height / row)) + 2
        while slots.count < visible {
            let slot = GuideTouchRow()
            timeline.insertSubview(slot.programmes, belowSubview: line)
            railHost.addSubview(slot.rail)
            slots.append(slot)
        }
        let first = firstRow, end = min(channels.count, first + visible)
        for (i, slot) in slots.enumerated() where i >= visible || !(first..<end).contains(slot.index) { slot.hide() }
        let offset = scroll.contentOffset
        for index in first..<end {
            let slot = slots[index % visible], channel = channels[index]
            guard let id = channel["id"] as? String else { continue }
            let y = CGFloat(index) * row - offset.y
            let hit = selected?.row == index ? selected : nil
            if style.nowList {
                slot.showNow(index: index, channel: channel, facts: details[id], style: style, version: styleVersion, revision: revision,
                    frame: CGRect(x: 0, y: y, width: timeline.bounds.width, height: row), rtl: rtl,
                    highlighted: keyboardFocus && hit != nil || hovered?.row == index,
                    watch: { [weak self] in self?.activate(GuideHit(row: index, minute: 0, id: "", watch: true)) })
            } else {
                slot.showGrid(index: index, channel: channel, facts: details[id], drawing: drawings[id], style: style, version: styleVersion, revision: revision,
                    railFrame: CGRect(x: 0, y: y, width: rail, height: row),
                    frame: CGRect(x: 0, y: y, width: timeline.bounds.width, height: row),
                    offset: offset.x, rtl: rtl,
                    selected: hit?.id ?? (style.selectedChannel == id ? style.selectedProgramme : ""),
                    channelSelected: hit != nil || style.selectedChannel == id,
                    hovered: hovered?.row == index ? hovered?.id : nil,
                    activate: { [weak self, weak slot] cell in
                        guard let self, let slot else { return }
                        let minute = ((slot.origin + cell.x - 2) / self.scale) + 0.001
                        self.activate(GuideHit(row: index, minute: minute, id: cell.id))
                    }, watch: { [weak self] in self?.activate(GuideHit(row: index, minute: 0, id: "", watch: true)) })
            }
        }
        top.isHidden = !(style.phone ? folded : offset.y >= scroll.bounds.height)
        if !style.nowList { renderRuler() }
    }

    private func renderRuler() {
        let width = ruler.bounds.width
        guard width > 0, !style.nowList else { return }
        let left = scroll.contentOffset.x
        let slot = scale * 30
        let start = Int(floor(left / slot)) * 30
        let count = Int(ceil(width / slot)) + 2
        while ticks.count < count {
            let tick = GuideTouchTick()
            let grid = UIView()
            ruler.insertSubview(tick, belowSubview: clock)
            timeline.insertSubview(grid, belowSubview: timeline.subviews.first ?? line)
            ticks.append(tick); gridLines.append(grid)
        }
        let nowX = now * scale - left
        let clockWidth = min(width, clock.intrinsicContentSize.width + 16)
        let pin = max(0, min(width - clockWidth, nowX - clockWidth / 2))
        let clockHeight = clock.font.lineHeight + 6
        clock.frame = CGRect(x: guideX(pin, clockWidth, width, rtl), y: style.ruler - clockHeight - 7,
                             width: clockWidth, height: clockHeight)
        clock.isHidden = now < 0 || nowX < 0 || nowX > width
        let timesWidth = times.intrinsicContentSize.width + 12
        let after = pin + clockWidth + 6
        let timesX = after + timesWidth <= width ? after : pin - timesWidth - 6
        times.isHidden = clock.isHidden || !timesRested || style.times.isEmpty || timesX < 0
        times.frame = CGRect(x: guideX(timesX, timesWidth, width, rtl), y: 0, width: timesWidth, height: style.ruler)
        for index in ticks.indices {
            let tick = ticks[index], grid = gridLines[index], minute = start + index * 30
            let logicalX = CGFloat(minute) * scale - left
            let labelLeft = logicalX + 10
            let entry = labels[minute]
            let hour = entry?.1 ?? (minute % 60 == 0)
            let hide = index >= count || CGFloat(minute) >= minutes
            tick.isHidden = hide; grid.isHidden = hide
            guard !hide else { continue }
            tick.frame = CGRect(x: guideX(logicalX, slot, width, rtl), y: 0, width: slot, height: style.ruler)
            tick.update(entry?.0, hour: hour, style: style, version: styleVersion, rtl: rtl)
            tick.label.isHidden = labelLeft < 0 || labelLeft + 82 > width ||
                (now >= 0 && labelLeft < pin + clockWidth + 4 && labelLeft + 86 > pin) ||
                (!times.isHidden && labelLeft < timesX + timesWidth && labelLeft + 86 > timesX)
            grid.backgroundColor = style.colour(hour ? "hour" : "half")
            grid.frame = CGRect(x: guideX(logicalX, 1, width, rtl), y: 0, width: 1, height: timeline.bounds.height)
        }
        line.frame = CGRect(x: guideX(nowX, 1, width, rtl), y: 0, width: 1, height: timeline.bounds.height)
        line.isHidden = now < 0 || nowX < 0 || nowX > width
        rulerEdge.frame = CGRect(x: 0, y: style.ruler - 1, width: width, height: 1)
    }

    private func hit(at point: CGPoint) -> GuideHit? {
        guard enabled, ready, scroll.frame.contains(point) else { return nil }
        let index = Int((point.y - scroll.frame.minY + scroll.contentOffset.y) / row)
        guard channels.indices.contains(index) else { return nil }
        if style.nowList || railHost.frame.contains(point) {
            return GuideHit(row: index, minute: 0, id: "", watch: true)
        }
        let x = rtl ? timeline.frame.maxX - point.x : point.x - timeline.frame.minX
        let id = channels[index]["id"] as? String ?? ""
        let hit = programme(at: index, minute: (x + scroll.contentOffset.x) / scale)
        if hit.id.isEmpty {
            return details[id]?["empty"] as? Bool == true ? GuideHit(row: index, minute: 0, id: "", watch: true) : nil
        }
        return hit
    }

    private func programme(at index: Int, minute: CGFloat) -> GuideHit {
        let id = channels[index]["id"] as? String ?? ""
        let drawing = drawings[id]
        let x = minute * scale - guideNumber(drawing?["originX"], 0)
        for cell in drawing?["cells"] as? [[String: Any]] ?? [] {
            let left = guideNumber(cell["x"], 0), width = guideNumber(cell["width"], 0)
            if x >= left - 2, x < left + width + 2 {
                return GuideHit(row: index, minute: minute, id: cell["id"] as? String ?? "")
            }
        }
        return GuideHit(row: index, minute: minute, id: "")
    }

    @objc private func tapped(_ gesture: UITapGestureRecognizer) {
        guard gesture.state == .ended, let hit = hit(at: gesture.location(in: self)) else { return }
        activate(hit)
    }

    @objc private func pointerMoved(_ gesture: UIHoverGestureRecognizer) {
        let next = gesture.state == .ended || gesture.state == .cancelled ? nil : hit(at: gesture.location(in: self))
        guard next?.row != hovered?.row || next?.id != hovered?.id || next?.watch != hovered?.watch else { return }
        hovered = next
        render()
    }

    func contextMenuInteraction(_ interaction: UIContextMenuInteraction,
                                configurationForMenuAtLocation location: CGPoint) -> UIContextMenuConfiguration? {
        guard let hit = hit(at: scroll.convert(location, to: self)),
              let id = channels[hit.row]["id"] as? String else { return nil }
        let watch = style.label("watch"), details = style.label("details")
        return UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
            let tune = UIAction(title: watch, image: UIImage(systemName: "play")) { [weak self] _ in
                self?.onProgramme(["channel": id, "minute": hit.minute, "press": true, "action": "watch"])
            }
            guard !hit.watch else { return UIMenu(children: [tune]) }
            let info = UIAction(title: details, image: UIImage(systemName: "info.circle")) { [weak self] _ in
                guard let self, let index = self.indices[id] else { return }
                let selection = GuideHit(row: index, minute: hit.minute, id: hit.id)
                self.selected = selection; self.render()
                self.send(selection, press: false, action: "details")
            }
            return UIMenu(children: [info, tune])
        }
    }

    private func activate(_ hit: GuideHit) {
        if !hit.watch { selected = hit; render() }
        focusWork?.cancel(); focusWork = nil
        send(hit, press: true, action: hit.watch ? "watch" : nil)
    }

    private func send(_ hit: GuideHit, press: Bool, action: String? = nil) {
        guard enabled, channels.indices.contains(hit.row) else { return }
        var payload: [String: Any] = ["channel": channels[hit.row]["id"] as? String ?? "",
            "minute": hit.minute, "id": hit.id, "press": press]
        if let action { payload["action"] = action }
        onProgramme(payload)
    }

    @objc private func goToTop() {
        if style.nowList {
            scroll.setContentOffset(.zero, animated: !style.reduceMotion && !UIAccessibility.isReduceMotionEnabled)
        } else {
            // Move immediately, then let TS load today's listings if the timeline does not contain them.
            scroll.setContentOffset(clamped(CGPoint(x: max(0, now * scale - timeline.bounds.width / 3), y: 0)), animated: false)
            onProgramme(["channel": "", "minute": max(0, now), "press": true, "action": "top"])
        }
    }

    override var canBecomeFocused: Bool { enabled }
    override var canBecomeFirstResponder: Bool { enabled }
    override func didUpdateFocus(in context: UIFocusUpdateContext, with coordinator: UIFocusAnimationCoordinator) {
        super.didUpdateFocus(in: context, with: coordinator)
        if context.nextFocusedView === self {
            keyboardFocus = true
            becomeFirstResponder()
            if !channels.isEmpty && (selected == nil || (selected?.row ?? 0) < firstRow) {
                selected = programme(at: firstRow, minute: scroll.contentOffset.x / scale + timeline.bounds.width / scale / 3)
            }
            emitFocus(rest: true)
        } else if context.previouslyFocusedView === self {
            keyboardFocus = false
            resignFirstResponder()
            emitFocus(rest: true)
            onExit(["toolbar": false])
        }
        render()
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        guard enabled, !channels.isEmpty, let press = presses.first, let key = press.key else {
            super.pressesBegan(presses, with: event); return
        }
        let current = selected ?? programme(at: firstRow, minute: scroll.contentOffset.x / scale + timeline.bounds.width / scale / 3)
        switch key.keyCode {
        case .keyboardReturnOrEnter, .keypadEnter, .keyboardSpacebar:
            if current.watch || style.nowList { activate(GuideHit(row: current.row, minute: current.minute, id: "", watch: true)) }
            else if !current.id.isEmpty { activate(current) }
            else { return }
        case .keyboardUpArrow, .keyboardDownArrow, .keyboardLeftArrow, .keyboardRightArrow:
            let vertical = key.keyCode == .keyboardUpArrow || key.keyCode == .keyboardDownArrow
            let direction = vertical ? (key.keyCode == .keyboardUpArrow ? -1 : 1)
                : ((key.keyCode == .keyboardLeftArrow) != rtl ? -1 : 1)
            let index = current.row + (vertical ? direction : 0)
            if !channels.indices.contains(index) || style.nowList && !vertical {
                super.pressesBegan(presses, with: event); return
            }
            let minute = vertical ? current.minute : adjacentMinute(current, direction: direction)
            selected = programme(at: index, minute: max(0, min(minutes - 0.001, minute)))
            revealSelection()
            emitFocus(rest: false)
        default:
            super.pressesBegan(presses, with: event); return
        }
        if diagnostics { diagnosticsProbe.key(press.timestamp) }
    }

    private func adjacentMinute(_ hit: GuideHit, direction: Int) -> CGFloat {
        let id = channels[hit.row]["id"] as? String ?? ""
        guard !hit.id.isEmpty, let drawing = drawings[id],
              let cells = drawing["cells"] as? [[String: Any]],
              let cell = cells.first(where: { $0["id"] as? String == hit.id }) else { return hit.minute + CGFloat(direction * 60) }
        let start = guideNumber(drawing["originX"], 0) + guideNumber(cell["x"], 0) - 2
        return direction < 0 ? start / scale - 0.01 : (start + guideNumber(cell["width"], 0) + 4) / scale + 0.01
    }

    private func revealSelection() {
        guard let selected else { return }
        var offset = scroll.contentOffset
        let y = CGFloat(selected.row) * row, x = selected.minute * scale
        if y < offset.y { offset.y = y }
        else if y + row > offset.y + scroll.bounds.height { offset.y = y + row - scroll.bounds.height }
        if !style.nowList {
            if x < offset.x { offset.x = x - 8 }
            else if x > offset.x + timeline.bounds.width - 8 { offset.x = x - timeline.bounds.width + 8 }
        }
        scroll.setContentOffset(clamped(offset), animated: false)
        render()
    }

    private func emitFocus(rest: Bool) {
        if rest { focusWork?.cancel(); focusWork = nil }
        guard !style.nowList, let selected else { return }
        let now = CACurrentMediaTime()
        if rest || now - lastFocusTime >= 0.1 {
            lastFocusTime = now
            send(selected, press: false)
        }
        if !rest {
            focusWork?.cancel()
            let work = DispatchWorkItem { [weak self] in self?.emitFocus(rest: true) }
            focusWork = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1, execute: work)
        }
    }

    override func accessibilityScroll(_ direction: UIAccessibilityScrollDirection) -> Bool {
        var next = scroll.contentOffset
        switch direction {
        case .up: next.y -= scroll.bounds.height
        case .down: next.y += scroll.bounds.height
        case .left: next.x += rtl ? -timeline.bounds.width : timeline.bounds.width
        case .right: next.x += rtl ? timeline.bounds.width : -timeline.bounds.width
        default: return false
        }
        next = clamped(next)
        guard next != scroll.contentOffset else { return false }
        scroll.setContentOffset(next, animated: false)
        reportWindow(rest: true)
        UIAccessibility.post(notification: .pageScrolled, argument: nil)
        return true
    }
}
#endif

// Word layout from packages/visualizer/runtime/glrec.js. A flush never splits a command.
struct VisualizerCommands {
    private static let operands = [
        0, 1, 1, 8, 8, 3, 1, 1, 1, 3, 3, 1, 1, 5, 1, 3,
        1, 10, 2, 1, 4, 1, 4, 6, 6, 2, 5, 6, 12, 1, 0,
    ]
    static let capacity = 16 << 20
    private let words: UnsafeBufferPointer<Int32>
    private(set) var cursor = 1

    init?(_ bytes: UnsafeRawBufferPointer) {
        guard bytes.count >= 4, bytes.count <= Self.capacity, bytes.count.isMultiple(of: 4) else { return nil }
        words = bytes.bindMemory(to: Int32.self)
        guard Int(words[0]) == words.count else { return nil }
    }

    var atEnd: Bool { cursor == words.count }

    mutating func next() -> (op: Int32, operands: Int)? {
        guard !atEnd else { return nil }
        let op = words[cursor]
        guard op > 0, Self.operands.indices.contains(Int(op)) else { return nil }
        let start = cursor + 1
        let fixed = Self.operands[Int(op)]
        guard fixed <= words.count - start else { return nil }
        var end = start + fixed
        switch op {
        case 3, 4, 15:
            let bytes = Int(words[end - 1])
            guard bytes >= 0, (bytes + 3) / 4 <= words.count - end else { return nil }
            end += (bytes + 3) / 4
        case 20:
            let components = Self.uniformComponents(words[start + 2])
            let count = Int(words[start + 3])
            guard components > 0, count > 0, count <= (words.count - end) / components else { return nil }
            end += count * components
        case 30:
            guard end == words.count else { return nil }
        default: break
        }
        cursor = end
        return (op, start)
    }

    static func uniformComponents(_ kind: Int32) -> Int {
        switch kind {
        case 1...4: return Int(kind)
        case 5: return 1
        case 6: return 9
        case 7: return 16
        default: return 0
        }
    }
}

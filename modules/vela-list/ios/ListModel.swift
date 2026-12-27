import Foundation

struct ListRow: Decodable {
    let id: String
    let title: String
    let kind: String?
    let detail: String?
    let extra: String?
    let leading: String?
    let trailing: String?
    let image: String?
    let checked: Bool?
    let marked: Bool?
    let disabled: Bool?
    let progress: Double?
    let label: String?
    let testID: String?

    var selectable: Bool { kind != "heading" && disabled != true }
}

struct ListSnapshot: Decodable {
    let generation: Int
    let rows: [ListRow]
}

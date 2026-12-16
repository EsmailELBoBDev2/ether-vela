import AppIntents
internal import VelaSearch

/// Search from anywhere on Apple TV. The system offers in-app search to an app that declares this
/// intent: a short press of the remote's Siri button shows a field for the app, held it takes
/// dictation, and the term arrives here with the app opened. It waits in VelaSearchRequests until
/// React takes it; search opens once the app is signed in with a viewer chosen.
///
/// Compiled into the app target itself (the search module's config plugin adds this file at an
/// Apple TV prebuild): the system reads app intents from the app's own metadata, which a pod's
/// code does not reach.
struct VelaInAppSearchIntent: ShowInAppSearchResultsIntent {
    static var title: LocalizedStringResource = "Search"
    static var searchScopes: [StringSearchScope] = [.general]

    @Parameter(title: "Search")
    var criteria: StringSearchCriteria

    @MainActor
    func perform() async throws -> some IntentResult {
        VelaSearchRequests.deliver(criteria.term)
        return .result()
    }
}

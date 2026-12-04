namespace Vela.Windows;

internal static class HostConfiguration
{
    internal static string? DevelopmentOverride(string name)
    {
#if DEBUG
        return Environment.GetEnvironmentVariable(name);
#else
        return null;
#endif
    }

    internal static string DataPath => DevelopmentOverride("VELA_DATA_DIR") is { Length: > 0 } path ? path
        : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Vela");

    internal static void IgnoreReleaseWebViewOverrides()
    {
#if !DEBUG
        foreach (var name in new[] { "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "WEBVIEW2_BROWSER_EXECUTABLE_FOLDER",
            "WEBVIEW2_USER_DATA_FOLDER", "WEBVIEW2_RELEASE_CHANNEL_PREFERENCE", "WEBVIEW2_PIPE_FOR_SCRIPT_DEBUGGER",
            "WEBVIEW2_WAIT_FOR_SCRIPT_DEBUGGER", "WEBVIEW2_CHANNEL_SEARCH_KIND", "WEBVIEW2_RELEASE_CHANNELS" })
            Environment.SetEnvironmentVariable(name, null);
#endif
    }
}

using System.Text.RegularExpressions;

namespace Vela.Windows;

internal sealed class WebViewPolicy(string appOrigin)
{
    private const string TrailerOrigin = "https://www.youtube-nocookie.com";
    private Uri? launchServer;
    private string launchPrefix = "";
    private static readonly Regex Launch = new(@"\A(.*)/vela/v0/titles/[^/]+/launch\z");
    private static readonly Regex Player = new(@"\A[A-Za-z0-9._~-]+/player/\z");

    // Connections and server art can use user-supplied HTTP(S) hosts. Frame navigations also
    // pass the native allowlist, which can bind an Ether player to its authenticated launch.
    internal const string ContentSecurityPolicy =
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
        "connect-src 'self' http: https: ws: wss: blob:; img-src 'self' http: https: data: blob:; " +
        "media-src 'self' http: https: blob:; font-src 'self' data:; worker-src 'self' blob:; " +
        "frame-src 'self' http: https:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'";

    internal void ObserveLaunch(string address, string method, string origin, bool authenticated)
    {
        if (method != "POST" || origin != appOrigin || !authenticated ||
            !Uri.TryCreate(address, UriKind.Absolute, out var url) || url.Query.Length != 0 ||
            url.Scheme is not ("http" or "https") || url.UserInfo.Length != 0) return;
        var match = Launch.Match(url.AbsolutePath);
        if (!match.Success) return;
        launchServer = url;
        launchPrefix = match.Groups[1].Value + "/vela/v0/launch/";
    }

    internal void Reset()
    {
        launchServer = null;
        launchPrefix = "";
    }

    internal bool AllowsFrame(string address)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var url) || url.UserInfo.Length != 0) return false;
        string origin = url.GetLeftPart(UriPartial.Authority);
        if (origin == TrailerOrigin && url.AbsolutePath.StartsWith("/embed/", StringComparison.Ordinal)) return true;
        return launchServer != null && MediaScope.Contains(launchServer, launchPrefix, url) &&
            url.AbsolutePath.StartsWith(launchPrefix, StringComparison.Ordinal) &&
            url.Query.Length == 0 && url.Fragment.Length == 0 && Player.IsMatch(url.AbsolutePath[launchPrefix.Length..]);
    }
}

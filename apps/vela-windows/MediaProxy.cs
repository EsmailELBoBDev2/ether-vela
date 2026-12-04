using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Vela.Windows;

/// <summary>Token-scoped streaming proxy for mpv, including HLS resources.</summary>
public sealed class MediaProxy : IDisposable
{
    private const int MaxPlaylistBytes = 2 * 1024 * 1024;
    private readonly HttpListener listener = new();
    private readonly HttpClient client = new(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }) { Timeout = Timeout.InfiniteTimeSpan };
    private readonly CancellationTokenSource stopping = new();
    private const int MaxRoutes = 16384;
    private sealed record Resource(Uri Uri, LiveTimeline.Startup? Startup);
    private readonly MediaRoutes<Resource> resources = new(MaxRoutes);
    private readonly string token = Convert.ToHexString(RandomNumberGenerator.GetBytes(24));
    private readonly Uri origin;
    private readonly string pathPrefix;
    private readonly Dictionary<string, string> headers;
    private readonly Uri endpoint;
    private double targetDuration;

    /// <summary>The newest media playlist's EXT-X-TARGETDURATION (the live segment length), or null before one.</summary>
    public double? TargetDurationSeconds => Volatile.Read(ref targetDuration) is var value && value > 0 ? value : null;

    public MediaProxy(Uri origin, string pathPrefix, Dictionary<string, string> headers)
    {
        this.origin = origin;
        this.pathPrefix = pathPrefix;
        this.headers = new(headers, StringComparer.OrdinalIgnoreCase);
        if (!pathPrefix.StartsWith('/') || !MediaScope.Contains(origin, "/", origin))
            throw new ArgumentException("Invalid media access grant.");
        // Reserve an ephemeral loopback port; HttpListener binds it immediately afterward.
        var socket = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
        socket.Start();
        int port = ((IPEndPoint)socket.LocalEndpoint).Port;
        socket.Stop();
        endpoint = new Uri($"http://127.0.0.1:{port}/{token}/");
        listener.Prefixes.Add($"http://127.0.0.1:{port}/");
        listener.Start();
        _ = AcceptAsync();
    }

    public Uri Register(string source) => Register(source, null);

    internal Uri Register(string source, LiveTimeline.Startup? startup) =>
        Register(new Uri(origin, source), startup);

    private Uri Register(Uri source, LiveTimeline.Startup? startup)
    {
        if (!MediaScope.Contains(origin, pathPrefix, source))
            throw new HttpRequestException("Media is outside the session access grant.");
        return new Uri(endpoint, resources.Register(new(source, startup)));
    }

    private async Task AcceptAsync()
    {
        while (!stopping.IsCancellationRequested)
        {
            try { var context = await listener.GetContextAsync().ConfigureAwait(false); _ = ServeAsync(context); }
            catch (Exception) when (stopping.IsCancellationRequested) { break; }
            catch (HttpListenerException) { break; }
        }
    }

    private async Task ServeAsync(HttpListenerContext context)
    {
        try
        {
            var request = context.Request;
            string[] parts = request.Url!.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries);
            if ((request.HttpMethod != "GET" && request.HttpMethod != "HEAD") || parts.Length != 2 || parts[0] != token || resources.Find(parts[1]) is not { } resource)
            { context.Response.StatusCode = 404; return; }
            Uri target = resource.Uri;
            HttpResponseMessage? upstream = null;
            try
            {
                for (int redirects = 0; ; redirects++)
                {
                    using var outgoing = new HttpRequestMessage(new HttpMethod(request.HttpMethod), target);
                    if (request.Headers["Range"] is string range) outgoing.Headers.TryAddWithoutValidation("Range", range);
                    if (request.Headers["If-Range"] is string ifRange) outgoing.Headers.TryAddWithoutValidation("If-Range", ifRange);
                    if (!MediaScope.Contains(origin, pathPrefix, target))
                        throw new HttpRequestException("Media redirect is outside the session access grant.");
                    foreach (var pair in headers) outgoing.Headers.TryAddWithoutValidation(pair.Key, pair.Value);
                    upstream = await client.SendAsync(outgoing, HttpCompletionOption.ResponseHeadersRead, stopping.Token).ConfigureAwait(false);
                    if ((int)upstream.StatusCode < 300 || (int)upstream.StatusCode >= 400 || upstream.Headers.Location == null) break;
                    if (redirects >= 5) throw new HttpRequestException("Too many redirects.");
                    target = new Uri(target, upstream.Headers.Location);
                    upstream.Dispose();
                    upstream = null;
                }
                var response = context.Response;
                response.StatusCode = (int)upstream.StatusCode;
                foreach (string name in new[] { "Accept-Ranges", "Content-Range", "ETag", "Last-Modified" })
                    if (upstream.Headers.TryGetValues(name, out var values) || upstream.Content.Headers.TryGetValues(name, out values)) response.Headers[name] = string.Join(", ", values);
                string? contentType = upstream.Content.Headers.ContentType?.ToString();
                if (contentType != null) response.ContentType = contentType;
                bool playlist = request.HttpMethod == "GET" && upstream.IsSuccessStatusCode && (target.AbsolutePath.EndsWith(".m3u8", StringComparison.OrdinalIgnoreCase) || contentType?.Contains("mpegurl", StringComparison.OrdinalIgnoreCase) == true);
                if (playlist)
                {
                    using var input = await upstream.Content.ReadAsStreamAsync(stopping.Token).ConfigureAwait(false);
                    using var buffer = new MemoryStream();
                    byte[] chunk = new byte[8192]; int read;
                    while ((read = await input.ReadAsync(chunk, stopping.Token).ConfigureAwait(false)) != 0) { if (buffer.Length + read > MaxPlaylistBytes) throw new HttpRequestException("Playlist too large."); buffer.Write(chunk, 0, read); }
                    string text = Encoding.UTF8.GetString(buffer.ToArray());
                    var duration = Regex.Match(text, @"(?m)^#EXT-X-TARGETDURATION:\s*(\d+(?:\.\d+)?)\s*$");
                    if (duration.Success && double.TryParse(duration.Groups[1].Value, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var seconds) && seconds > 0 && seconds <= 60)
                        Volatile.Write(ref targetDuration, seconds);
                    if (resource.Startup is { } startup && text.StartsWith("#EXTM3U", StringComparison.Ordinal))
                    {
                        string? Header(string name) => upstream.Headers.TryGetValues(name, out var values) ? values.FirstOrDefault() : null;
                        text = startup.Apply(text, Header("X-Ether-Live-Media-Sequence"), Header("X-Ether-Live-Window-Start"));
                    }
                    string rewritten = Regex.Replace(text, @"(?m)^(?!#)([^\r\n]+)|URI=""([^""]+)""", match =>
                    {
                        string value = match.Groups[1].Success ? match.Groups[1].Value.Trim() : match.Groups[2].Value;
                        string url = Register(new Uri(target, value), resource.Startup).ToString();
                        return match.Groups[1].Success ? url : "URI=\"" + url + "\"";
                    });
                    byte[] bytes = Encoding.UTF8.GetBytes(rewritten); response.ContentLength64 = bytes.Length;
                    await response.OutputStream.WriteAsync(bytes, stopping.Token).ConfigureAwait(false);
                }
                else
                {
                    if (upstream.Content.Headers.ContentLength is long length) response.ContentLength64 = length;
                    if (request.HttpMethod != "HEAD") await upstream.Content.CopyToAsync(response.OutputStream, stopping.Token).ConfigureAwait(false);
                }
            }
            finally { upstream?.Dispose(); }
        }
        catch (Exception) { try { context.Response.StatusCode = 502; } catch { } }
        finally { try { context.Response.Close(); } catch { } }
    }

    public void Dispose()
    {
        stopping.Cancel(); resources.Close(); listener.Close(); client.Dispose(); stopping.Dispose();
    }
}

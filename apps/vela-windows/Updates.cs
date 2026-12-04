using System.Net.Http.Headers;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.Json;

namespace Vela.Windows;

/// <summary>
/// Vela updates itself from its own GitHub releases, independent of any server. At most twice a day
/// it reads the latest release; when that is newer and carries a Windows installer, the viewer is
/// asked, the installer is downloaded over HTTPS and run quietly, and Vela closes so it can be replaced.
/// </summary>
internal static class Updates
{
    private const string Latest = "https://api.github.com/repos/braedonsaunders/vela/releases/latest";
    private static readonly TimeSpan Interval = TimeSpan.FromHours(12);

    internal static async Task CheckAsync(Form owner)
    {
        if (HostConfiguration.DevelopmentOverride("VELA_NO_UPDATE_CHECK") == "1") return;
        string? manualReleasePage = null;
        try
        {
            var current = CurrentVersion();
            if (current == null) return;
            string stamp = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Vela", "update-check.txt");
            if (File.Exists(stamp) && DateTime.UtcNow - File.GetLastWriteTimeUtc(stamp) < Interval) return;
            Directory.CreateDirectory(Path.GetDirectoryName(stamp)!);
            File.WriteAllText(stamp, DateTime.UtcNow.ToString("O"));

            using var http = Client();
            using var document = JsonDocument.Parse(await http.GetStringAsync(Latest));
            var release = document.RootElement;
            var tag = release.GetProperty("tag_name").GetString() ?? "";
            if (!Version.TryParse(tag.TrimStart('v'), out var latest) || latest <= current) return;
            string architecture = RuntimeInformation.ProcessArchitecture.ToString().ToLowerInvariant();
            string expected = $"Vela-Setup-{latest}-{architecture}.exe";
            var assets = release.GetProperty("assets").EnumerateArray().ToArray();
            JsonElement Asset(string file) => assets.SingleOrDefault(asset => asset.GetProperty("name").GetString() == file);
            var installer = Asset(expected);
            if (installer.ValueKind == JsonValueKind.Undefined) return;

            var answer = MessageBox.Show(owner, $"Vela {latest} is available (you have {current}).\n\nInstall it now? Vela will close and reopen when the update is done.",
                "Update Vela", MessageBoxButtons.YesNo, MessageBoxIcon.Information);
            if (answer != DialogResult.Yes) return;
            manualReleasePage = "https://github.com/braedonsaunders/vela/releases/tag/" + Uri.EscapeDataString(tag);

            string name = UpdateAssets.InstallerName(installer.GetProperty("name").GetString()!, tag, architecture);
            var address = UpdateAssets.ReleaseAsset(installer.GetProperty("browser_download_url").GetString()!, tag, name);
            var sidecar = Asset(name + ".sha256");
            if (sidecar.ValueKind == JsonValueKind.Undefined)
                throw new InvalidDataException("This release is missing the published installer checksum.");
            var checksumUrl = UpdateAssets.ReleaseAsset(sidecar.GetProperty("browser_download_url").GetString()!, tag, name + ".sha256");
            using var deadline = new CancellationTokenSource(TimeSpan.FromMinutes(10));
            using var checksumResponse = await DownloadAsync(http, checksumUrl, deadline.Token);
            await using var checksumBody = await checksumResponse.Content.ReadAsStreamAsync(deadline.Token);
            byte[] checksumBuffer = new byte[256];
            int count = await checksumBody.ReadAtLeastAsync(checksumBuffer, checksumBuffer.Length, false, deadline.Token);
            if (count == checksumBuffer.Length) throw new InvalidDataException("The published installer checksum is invalid.");
            byte[] expectedHash = UpdateAssets.Checksum(Encoding.ASCII.GetString(checksumBuffer, 0, count), name);
            await InstallAsync(http, address, name, expectedHash, deadline.Token);
            owner.Close();
        }
        catch (Exception error)
        {
            if (manualReleasePage != null && !owner.IsDisposed)
            {
                string reason = error is InvalidDataException ? error.Message : "Vela could not download or verify the update.";
                if (MessageBox.Show(owner, reason + "\n\nOpen the GitHub release page for manual download?",
                    "Update refused", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) == DialogResult.Yes)
                    MainWindow.OpenExternal(manualReleasePage);
            }
        }
    }

    private static async Task InstallAsync(HttpClient http, Uri address, string name, byte[] expectedHash, CancellationToken cancellation)
    {
        using var identity = WindowsIdentity.GetCurrent();
        var security = new DirectorySecurity();
        security.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
        security.AddAccessRule(new FileSystemAccessRule(identity.User!, FileSystemRights.FullControl,
            InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        string directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Vela", "updates", Guid.NewGuid().ToString("N"));
        new DirectoryInfo(directory).Create(security);
        string file = Path.Combine(directory, name);
        try
        {
            using (var response = await DownloadAsync(http, address, cancellation))
            await using (var source = await response.Content.ReadAsStreamAsync(cancellation))
            await using (var target = new FileStream(file, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                await source.CopyToAsync(target, cancellation);

            // Deny writes and replacement while verifying and starting the same file.
            await using var verified = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read);
            var hash = await SHA256.HashDataAsync(verified, cancellation);
            if (!CryptographicOperations.FixedTimeEquals(hash, expectedHash))
                throw new InvalidDataException("The downloaded installer failed SHA-256 verification.");
            verified.Position = 0;
            if (!await Task.Run(() => Authenticode.IsVelaInstaller(file, verified.SafeFileHandle), cancellation))
                throw new InvalidDataException("The installer does not have a trusted Vela publisher signature.");

            using var process = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(file,
                "/SILENT /SUPPRESSMSGBOXES /NORESTART /CLOSEAPPLICATIONS") { UseShellExecute = false });
            if (process == null) throw new InvalidOperationException("Could not start the installer.");
        }
        catch
        {
            try { Directory.Delete(directory, recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            throw;
        }
    }

    private static async Task<HttpResponseMessage> DownloadAsync(HttpClient http, Uri target, CancellationToken cancellation)
    {
        for (int i = 0; i < 5; i++)
        {
            if (target.Scheme != Uri.UriSchemeHttps || target.UserInfo.Length != 0 ||
                target.IdnHost is not ("github.com" or "release-assets.githubusercontent.com" or "objects.githubusercontent.com") ||
                !target.IsDefaultPort)
                throw new InvalidDataException("The release redirected outside GitHub's HTTPS asset hosts.");
            var response = await http.GetAsync(target, HttpCompletionOption.ResponseHeadersRead, cancellation);
            if (response.IsSuccessStatusCode) return response;
            using (response)
            {
                if ((int)response.StatusCode is not (301 or 302 or 303 or 307 or 308) || response.Headers.Location is not { } next)
                    throw new InvalidDataException("GitHub did not return the requested release asset.");
                target = new Uri(target, next);
            }
        }
        throw new InvalidDataException("Too many release asset redirects.");
    }

    private static Version? CurrentVersion()
    {
        string? text = Assembly.GetExecutingAssembly().GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion;
        text = text?.Split('+')[0];
        return Version.TryParse(text, out var version) && version > new Version(0, 0, 0) ? version : null;
    }

    private static HttpClient Client()
    {
        var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }) { Timeout = TimeSpan.FromMinutes(10) };
        http.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("Vela", CurrentVersion()?.ToString() ?? "0"));
        http.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
        return http;
    }
}

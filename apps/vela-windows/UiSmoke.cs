using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;

namespace Vela.Windows;

/// <summary>Install smoke probe for the actual bundled page and Evergreen browser process.</summary>
internal static class UiSmoke
{
    internal static async Task CaptureAsync(CoreWebView2 view, string browserVersion, string output)
    {
        const string setupPage = """
            (() => {
                if (window.__VELA_WINDOWS__?.version !== 1 ||
                    document.querySelector('[data-testid="launch-ident"]')) return null;
                const address = document.querySelector('[data-testid="connect-address"]');
                if (address?.getBoundingClientRect().height > 0)
                    return document.querySelector('#root')?.innerText.trim() ?? null;
                const openAddress = document.querySelector('[data-testid="connect-address-open"]');
                if (openAddress?.getBoundingClientRect().height > 0) openAddress.click();
                return null;
            })()
            """;
        string? text = null;
        for (int attempt = 0; attempt < 60; attempt++)
        {
            text = JsonSerializer.Deserialize<string>(await view.ExecuteScriptAsync(setupPage));
            if (text != null) break;
            await Task.Delay(500);
        }
        if (text == null)
            throw new InvalidOperationException("Vela did not show the server address field.");

        const string probeSecrets = """
            (() => {
                const bridge = window.__VELA_SECRETS__;
                const key = 'vela.viewer-session.windows-smoke';
                if (bridge?.version !== 1 || bridge.get(key) !== null) return false;
                bridge.set(key, 'windows-ci-fixture');
                if (bridge.get(key) !== 'windows-ci-fixture') return false;
                bridge.set(key, '');
                return bridge.get(key) === '';
            })()
            """;
        if (await view.ExecuteScriptAsync(probeSecrets) != "true")
            throw new InvalidOperationException("The WebView could not round-trip a credential through DPAPI.");

        using var browser = Process.GetProcessById((int)view.BrowserProcessId);
        if (!IsWow64Process2(browser.Handle, out ushort processMachine, out ushort nativeMachine))
            throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());

        await using (var screenshot = File.Create(Path.Combine(output, "vela.png")))
            await view.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, screenshot);
        Write(output, new { browserVersion, processMachine, nativeMachine, text, url = view.Source });
    }

    internal static void Fail(string output, Exception error) => Write(output, new { error = error.ToString() });

    private static void Write(string output, object report) =>
        File.WriteAllText(Path.Combine(output, "webview.json"), JsonSerializer.Serialize(report));

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool IsWow64Process2(IntPtr process, out ushort processMachine, out ushort nativeMachine);
}

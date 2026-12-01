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
        string? text = null;
        for (int attempt = 0; attempt < 60; attempt++)
        {
            string scriptResult = await view.ExecuteScriptAsync(
                "window.__VELA_WINDOWS__?.version === 1 ? document.querySelector('#root')?.innerText.trim() : null");
            text = JsonSerializer.Deserialize<string>(scriptResult);
            if (text?.Contains("Add a server", StringComparison.Ordinal) == true
                || text?.Contains("Choose a server", StringComparison.Ordinal) == true) break;
            await Task.Delay(500);
        }
        if (text?.Contains("Add a server", StringComparison.Ordinal) != true
            && text?.Contains("Choose a server", StringComparison.Ordinal) != true)
            throw new InvalidOperationException($"Vela did not render the server setup page. Page text: {text}");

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

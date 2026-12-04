using System.Text.RegularExpressions;

namespace Vela.Windows;

internal static class UpdateAssets
{
    private const string ReleaseBase = "https://github.com/braedonsaunders/vela/releases/download/";

    internal static string InstallerName(string name, string tag, string architecture)
    {
        string file = Path.GetFileName(name);
        if (file != name || !Regex.IsMatch(file, @"\AVela-Setup-[0-9]+\.[0-9]+\.[0-9]+-(x64|arm64)\.exe\z") ||
            file != $"Vela-Setup-{tag.TrimStart('v')}-{architecture}.exe")
            throw new InvalidDataException("The release listed an invalid installer filename.");
        return file;
    }

    internal static Uri ReleaseAsset(string address, string tag, string name)
    {
        string expected = ReleaseBase + Uri.EscapeDataString(tag) + "/" + Uri.EscapeDataString(name);
        if (!address.Equals(expected, StringComparison.Ordinal))
            throw new InvalidDataException("The installer and checksum must belong to the same Vela release.");
        return new Uri(expected);
    }

    internal static byte[] Checksum(string text, string name)
    {
        var match = Regex.Match(text, @"\A([0-9a-fA-F]{64})  " + Regex.Escape(name) + @"\r?\n?\z");
        if (!match.Success) throw new InvalidDataException("The published installer checksum is invalid.");
        return Convert.FromHexString(match.Groups[1].Value);
    }
}

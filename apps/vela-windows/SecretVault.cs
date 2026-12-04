using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Vela.Windows;

[ComVisible(true)]
[InterfaceType(ComInterfaceType.InterfaceIsIDispatch)]
public interface ISecretVault
{
    string Get(string key);
    void Set(string key, string value);
}

[ComVisible(true)]
[ClassInterface(ClassInterfaceType.None)]
[ComDefaultInterface(typeof(ISecretVault))]
public sealed class SecretVault : ISecretVault
{
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("Vela/Windows/SecretStore/v1");
    private readonly string directory;

    internal SecretVault(string dataPath) => directory = Path.Combine(dataPath, "secrets");

    public string Get(string key)
    {
        string file = FileFor(key);
        byte[] encrypted;
        try { encrypted = File.ReadAllBytes(file); }
        catch (FileNotFoundException) { return "null"; }
        catch (DirectoryNotFoundException) { return "null"; }
        byte[] plaintext = ProtectedData.Unprotect(encrypted, Entropy, DataProtectionScope.CurrentUser);
        try { return JsonSerializer.Serialize(Encoding.UTF8.GetString(plaintext)); }
        finally { CryptographicOperations.ZeroMemory(plaintext); }
    }

    public void Set(string key, string value)
    {
        string file = FileFor(key);
        byte[] plaintext = Encoding.UTF8.GetBytes(value);
        byte[] encrypted;
        try { encrypted = ProtectedData.Protect(plaintext, Entropy, DataProtectionScope.CurrentUser); }
        finally { CryptographicOperations.ZeroMemory(plaintext); }

        Directory.CreateDirectory(directory);
        string temporary = Path.Combine(directory, Guid.NewGuid().ToString("N") + ".tmp");
        try
        {
            using (var stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                stream.Write(encrypted);
                stream.Flush(flushToDisk: true);
            }
            File.Move(temporary, file, overwrite: true);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }

    private string FileFor(string key)
    {
        if (key.Length > 1024 || !Regex.IsMatch(key,
            @"\Avela\.(?:(?:device|session|servers|server-sessions|plex-accounts)\z|viewer-(?:account|roster|session)\..+\z)"))
            throw new ArgumentException("Unknown Vela credential key.");
        string name = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key)));
        return Path.Combine(directory, name + ".dpapi");
    }
}

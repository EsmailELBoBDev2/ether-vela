using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;
using Microsoft.Win32.SafeHandles;

namespace Vela.Windows;

internal static class Authenticode
{
    private static readonly Guid GenericVerifyV2 = new("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");

    internal static bool IsVelaInstaller(string path, SafeFileHandle handle)
    {
        var file = new FileInfo
        {
            Size = (uint)Marshal.SizeOf<FileInfo>(),
            Path = path,
            Handle = handle.DangerousGetHandle(),
        };
        IntPtr filePointer = Marshal.AllocHGlobal(Marshal.SizeOf<FileInfo>());
        var data = new TrustData
        {
            Size = (uint)Marshal.SizeOf<TrustData>(),
            UiChoice = 2, // WTD_UI_NONE
            RevocationChecks = 1, // WTD_REVOKE_WHOLECHAIN
            UnionChoice = 1, // WTD_CHOICE_FILE
            File = filePointer,
            StateAction = 1, // WTD_STATEACTION_VERIFY
            ProviderFlags = 0x80, // WTD_REVOCATION_CHECK_CHAIN_EXCLUDE_ROOT
        };
        Marshal.StructureToPtr(file, filePointer, false);
        try
        {
            if (WinVerifyTrust(new IntPtr(-1), GenericVerifyV2, ref data) != 0 || data.State == IntPtr.Zero)
                return false;
            // Bind the publisher check to the signer returned by the trust operation.
            IntPtr provider = WTHelperProvDataFromStateData(data.State);
            if (provider == IntPtr.Zero) return false;
            IntPtr signer = WTHelperGetProvSignerFromChain(provider, 0, false, 0);
            if (signer == IntPtr.Zero) return false;
            IntPtr certificate = WTHelperGetProvCertFromChain(signer, 0);
            if (certificate == IntPtr.Zero) return false;
            IntPtr context = Marshal.PtrToStructure<ProviderCertificate>(certificate).Context;
            if (context == IntPtr.Zero) return false;
            using var verified = new X509Certificate2(context);
            return IsPublisher(verified);
        }
        finally
        {
            data.StateAction = 2; // WTD_STATEACTION_CLOSE
            if (data.State != IntPtr.Zero) WinVerifyTrust(new IntPtr(-1), GenericVerifyV2, ref data);
            Marshal.DestroyStructure<FileInfo>(filePointer);
            Marshal.FreeHGlobal(filePointer);
        }
    }

    private static readonly X500DistinguishedName Publisher = new(
        "CN=Braedon Saunders, O=Braedon Saunders, L=Port Dover, S=on, C=CA");

    internal static bool IsPublisher(X509Certificate2 certificate) =>
        string.Equals(certificate.SubjectName.Name, Publisher.Name, StringComparison.OrdinalIgnoreCase);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct FileInfo
    {
        internal uint Size;
        [MarshalAs(UnmanagedType.LPWStr)] internal string Path;
        internal IntPtr Handle, KnownSubject;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct TrustData
    {
        internal uint Size;
        internal IntPtr PolicyCallback, SipClient;
        internal uint UiChoice, RevocationChecks, UnionChoice;
        internal IntPtr File;
        internal uint StateAction;
        internal IntPtr State, Url;
        internal uint ProviderFlags, UiContext;
        internal IntPtr SignatureSettings;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProviderCertificate
    {
        internal uint Size;
        internal IntPtr Context;
    }

    [DllImport("wintrust.dll", ExactSpelling = true)]
    private static extern int WinVerifyTrust(IntPtr window, [MarshalAs(UnmanagedType.LPStruct)] Guid action, ref TrustData data);
    [DllImport("wintrust.dll", ExactSpelling = true)]
    private static extern IntPtr WTHelperProvDataFromStateData(IntPtr state);
    [DllImport("wintrust.dll", ExactSpelling = true)]
    private static extern IntPtr WTHelperGetProvSignerFromChain(IntPtr provider, uint signer, [MarshalAs(UnmanagedType.Bool)] bool counterSigner, uint counterSignerIndex);
    [DllImport("wintrust.dll", ExactSpelling = true)]
    private static extern IntPtr WTHelperGetProvCertFromChain(IntPtr signer, uint certificate);
}

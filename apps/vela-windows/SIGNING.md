# Windows release signing

Builds are unsigned unless `-CertificateProfileName` is supplied. Once identity
validation and a certificate profile are ready in an Azure signing account
(endpoint `https://eus.codesigning.azure.net/`):

1. Install Windows SDK SignTool and Microsoft's Trusted Signing client dlib
   (`Microsoft.Trusted.Signing.Client`, now also named `Microsoft.ArtifactSigning.Client`).
   Use the x64 SignTool and x64 `Azure.CodeSigning.Dlib.dll`; install its required
   .NET runtime. Authenticate with `az login` using an identity granted the
   signing role on the certificate profile.
2. Run:

```powershell
./build.ps1 -Version 0.2.16 -Ui C:\release\ui `
  -CertificateProfileName '<profile name>' `
  -SignTool 'C:\path\to\x64\signtool.exe' `
  -SigningDlib 'C:\path\to\x64\Azure.CodeSigning.Dlib.dll'
```

Set `VELA_SIGNING_ACCOUNT` (or pass `-SigningAccountName`) to the signing account.
`VELA_SIGNING_DLIB` can supply the dlib path. The script creates `metadata.json`
in `obj/package-<architecture>` with Endpoint, CodeSigningAccountName and CertificateProfileName.
It signs and verifies Vela.exe before Inno packages it, then signs and verifies
the installer, using SHA-256 and Microsoft's timestamp service. Authentication,
signing and verification failures fail the build.

Publish the signed installer and its adjacent `.sha256` as assets on the same
release. The updater requires both before it can install.

Pass `-Architecture arm64` to sign the ARM64 app and installer using the same
x64 SignTool and signing client on a Windows build host.

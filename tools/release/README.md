# Web release checklist

- Start from main with the latest published asset record. Run one web release at
  a time so each release checks the preceding release's paths.
- Run `build.ts` and `sign.ts` through the normal release flow. The build checks
  the final archive inventory against the release checkout's immutable path
  history. Signing repeats the check on the inventory and verifies those file
  digests against the archive before using a signing key.
- Run `publish.ts` for the approved release. It checks the exact manifest bound
  by the signed descriptor before uploading. Once the versioned archive is
  public, it adds new paths from that manifest to
  `packages/skin/release/immutable-assets.published.json` before moving the
  stable channel. A dry run checks the manifest and leaves the record alone.
- Commit the record update and land it on main before the next web release.
  Keep records for every versioned archive that was publicly retrievable.

If the versioned archive went public and the record update did not complete,
verify the published manifest's checksum against the signed descriptor and
rerun:

```sh
bun packages/skin/release/record-immutable-assets.ts /path/to/vela-VERSION.manifest.json
```

Commit that update even if the stable channel update failed.

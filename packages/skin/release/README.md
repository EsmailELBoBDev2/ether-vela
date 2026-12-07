# Immutable web assets

The checked-in record maps each immutable archive path to its historical SHA-256
digests. It includes the earlier skin history and the exact file inventory from
all 78 public web releases through Vela 0.2.96. Each imported inventory matched
the SHA-256 in a descriptor signed by the production key. A path published with
different digests is permanently retired.

Skin CI builds with the release document writer and compares its individual file
digests against this record. The skin version lock separately retains the first
aggregate hash recorded for a skin version. After a version bump, regenerate the
app's asset map and add lock entries.

```sh
bun apps/vela/scripts/assets.ts
VELA_UPDATE_SKIN_LOCK=1 bun test skin-versions
```

Before publishing a web archive, record its immutable paths from the manifest
emitted by the release build. Commit the record alongside the release workflow
and land it on main before uploading the archive so later builds see the same
history. Use the manifest for the exact archive being published.

```sh
bun packages/skin/release/record-immutable-assets.ts /path/to/vela-VERSION.manifest.json
```

This command adds new paths and rejects existing URLs with changed bytes. Keep
reserved entries even if the release is withdrawn or an upload fails.

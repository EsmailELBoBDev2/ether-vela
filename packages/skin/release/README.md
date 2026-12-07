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

The [release tooling checklist](../../../tools/release/README.md) covers
recording the exact signed manifest after publication and recovering a missed
update.

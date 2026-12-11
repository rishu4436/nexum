# Sale validator v1

`protected-sale-v1.json` preserves the CIP-57 mint entry built from NEXUM commit `d70ef437ce0d6f8feb958f15bf6c7b0542588095` with Aiken 1.1.24. Its unapplied hash is `d0f053856a3ea0386b05800f7bdd57aeb6308eb277c001288c482534`. The entry contains the same script used by both protected sale purposes.

Unversioned launch IDs continue to bind their one-shot input to this artifact. Version 2 IDs resolve from the current `blueprint/plutus.json`. Rebuilding that file leaves old policy IDs and script addresses resolvable.

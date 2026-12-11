# Widget SDK

Copy the snippet from Studio after publishing the launch. The SDK supports inline and modal displays.

```html
<script src="https://your-nexum-origin/sdk/v1/nexum.js" defer></script>
<nexum-widget sale="PUBLIC_LAUNCH_ID" network="preprod" theme="dark" mode="inline"></nexum-widget>
```

| Attribute | Behavior |
| --- | --- |
| `sale` | Published launch ID. |
| `network` | `preprod`, `yaci`, or `demo` for the isolated preview. |
| `theme` | `dark`, `light`, or `auto`. |
| `mode` | `inline` or `modal`. |
| `campaign` | Optional campaign code for receipt attribution. |

Add the host origin to `NEXUM_EMBED_ORIGINS`. Run the [external host example](../examples/widget-host/index.html) as directed in the [application guide](APP.md). The SDK presents a contribution quote, then opens first-party checkout for a fresh quote and wallet review. Confirmed receipts can earn non-monetary points for an active campaign. Counts refer to observed payment addresses.

An explicitly configured Live widget opens Live checkout even if Demo was previously selected in the App. The link carries the launch ID, network, amount and optional campaign. Use **Open checkout in this tab** in browsers that block new tabs. NuFi Google and extension approvals are handled in first-party checkout.

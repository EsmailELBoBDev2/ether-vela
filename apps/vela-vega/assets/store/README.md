# Amazon Appstore & Package Visual Assets

All assets are PNG with sRGB color profile and no transparency issues, sized to Amazon Fire TV / Vega OS Appstore requirements:

| Asset | Dimensions | Purpose |
| --- | --- | --- |
| `../image/vela_icon_512.png` | 512 × 512 px | In-package launcher icon referenced by `manifest.toml` (`icon = "@image/vela_icon_512.png"`) |
| `app-icon-512.png` | 512 × 512 px | Amazon Appstore large app icon (PNG, no alpha transparency required) |
| `app-icon-114.png` | 114 × 114 px | Amazon Appstore small app icon |
| `tv-banner-1280x720.png` | 1280 × 720 px | Fire TV / Vega launcher & Appstore promotional tile (16:9) |
| `tv-background-1920x1080.png` | 1920 × 1080 px | Fire TV Appstore detail page background (16:9, title-safe left-weighted composition) |

## Verification

`.github/workflows/vega-release.yml` and `apps/vela-vega/scripts/build-release.sh` verify that all five PNG files exist with exact dimensions before producing a release VPKG.

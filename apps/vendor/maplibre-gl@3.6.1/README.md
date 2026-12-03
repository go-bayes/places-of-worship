# MapLibre GL JS 3.6.1 (vendored)

Byte-for-byte copy of the npm package `maplibre-gl@3.6.1`, added 2026-12-03 so that the map pages no longer load it from unpkg.com.

- Source: https://registry.npmjs.org/maplibre-gl/-/maplibre-gl-3.6.1.tgz (the files unpkg.com serves at https://unpkg.com/maplibre-gl@3.6.1/dist/).
- Version: 3.6.1.
- Licence: BSD 3-Clause (see `LICENSE.txt`, which the package ships both at its root and in `dist/`).
- Package integrity (npm registry `dist.integrity`, SHA-512 of the tarball): `sha512-XQpLkNTD6WYJXqF7vTxgHbAyShoZMm5o8fohXCn9PC/S/g3zBk92m7GUsN6KfuECh2rO01uiYbSNCSURkOODyQ==`.

| File | SHA-384 |
| --- | --- |
| `dist/maplibre-gl.js` | `sha384-uofOi1moPDuBpTo0FkNAG4WsnGegNBw9g6c0yU85W9DOyVkz3Ht2vKC744Y92hu0` |
| `dist/maplibre-gl.css` | `sha384-p5cy4wHtKSqjnLUNjQ+8ffCwUp0vlLS+6lg1lc3qqXax2E1EmVCMCAimU+R0MOZH` |

Both values are the subresource-integrity pins the map pages carried on their unpkg tags, so the served bytes are unchanged.

The source maps are not vendored; the trailing `sourceMappingURL` comment is left as published, so a browser with developer tools open may report one missing map.

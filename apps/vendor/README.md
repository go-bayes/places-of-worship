# Vendored browser libraries

Third-party builds served from this repository instead of a CDN. Each folder is `<package>@<version>/` and holds the package's `LICENSE` (plus `THIRD-PARTY-NOTICES.md` where the build inlines other packages) and a `README.md` naming the source URL, version, licence and SHA-384 of each file. Files are unmodified copies of the npm package contents.

Leaflet is used by `apps/regions/nz/verification.html` and `apps/regions/nz/review.html`. MapLibre GL 3.6.1 is used by the global map and every country map page, which load it from here with `defer`.

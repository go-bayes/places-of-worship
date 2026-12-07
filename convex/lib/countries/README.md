# Country outlines

`outlines.generated.ts` holds the country outlines that check C3 and the minting of a new place's identifier read. `outlines.ts` reads them: a point inside one country's outline takes that country; a point inside none takes the nearest country whose outline lies within 2 km; otherwise no country can be published and the identifier takes `ZZ`.

## Source

- Natural Earth, Admin 0 – Countries, 1:10m cultural vectors, version 5.1.1.
- Downloaded on 7 December 2026 from Natural Earth's CDN: `https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_0_countries.zip`.
- SHA-256 of the zip: `ce1ac7036499a0edd641fbc093cd209a98f96a49d2eca8480aaacad35138a7f6`.
- Licence: public domain (Natural Earth's terms of use: <https://www.naturalearthdata.com/about/terms-of-use/>). Credit: "Made with Natural Earth."

## Processing

- Country code: `ISO_A2_EH`, falling back to `ISO_A2`; features with neither as two letters are left out (Akrotiri, Bajo Nuevo Bank, Bir Tawil, the Cyprus U.N. buffer zone, Dhekelia, N. Cyprus, Scarborough Reef, Serranilla Bank, Siachen Glacier, Somaliland, the Southern Patagonian Ice Field, Spratly Is., USNB Guantanamo Bay). Features sharing a code are joined.
- Simplified ring by ring with Douglas–Peucker at a tolerance of 0.005 degree (about 550 m; longitude scaled by the cosine of latitude), then quantised to 0.002 degree (about 220 m). Rings left with fewer than three distinct points are dropped. The pass was run locally with a short Node.js script written for the purpose (no external library); it reads the shapefile and its table directly.
- Each ring is encoded with the polyline algorithm (latitude and longitude deltas in units of 0.002 degree); rings are separated by spaces.
- Result: 238 countries, 4,000 rings, 250,885 points; `outlines.generated.ts` is 748,200 bytes (about 520 KB compressed).
- SHA-256 of `outlines.generated.ts`: `d9d18f68ec0cae3ce1bca9d6d72590b5b13a03768a415d6c6661532ba12077a8`.

## Known limits

- The outlines are accurate to about half a kilometre after simplification; a point that close to a border or a coast takes the outline's answer. The 2 km allowance keeps coastal points on land.
- Natural Earth draws de facto boundaries; a disputed area takes the country that administers it in the source.
- Territories without their own feature take their sovereign's code (Tokelau falls inside New Zealand's outline). The registry's `UK` has no outline under that code (Natural Earth uses `GB`), so C3 falls back to the registry's box for a change stated as `UK`, and a point in Britain is minted `GB`.

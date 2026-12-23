# Third-party notices

Sendy Universe's own code, models, pictures, videos and text are dedicated to the public domain under
CC0 1.0 (see [LICENSE](LICENSE)). Some of the project's own Solidity files still carry an MIT license line
from before; you may use those under CC0 as well.

The Kingdom Realm (`game/public/realm/`), `game/public/js/meta/land/realm-farm.js` and parts of
`game/public/js/meta/colosseum/hazards.js` are adapted from https://github.com/taproot26/taproot26. Its author
agreed to CC0 for the code used here, so CC0 covers those files too.

**CC0 does not cover the parts below.** They come from other people and keep their own licenses. Where a license
asks for its copyright and permission notice to travel with the code, the notice is kept here verbatim or sits
beside the files.

| Part | License | Where |
|---|---|---|
| Send Farms contracts (`contracts/farms/`) | MIT; the AMM files and `FarmToolsFacet.sol` GPL-3.0-or-later | below |
| Kingdom contracts (`contracts/kingdoms/`) and the diamond core that follows Nick Mudge's reference | MIT | below |
| Sendlings contracts (`contracts/sendlings/`) and the wardrobe's balance numbers | MIT | below |
| Small helpers in `contracts/farms/libraries/`: the square root in `LibSendMath.sol` (solmate) and the Merkle proof check in `LibSendDrop.sol` (OpenZeppelin) | AGPL-3.0 (solmate); MIT (OpenZeppelin) | those files |
| three.js (`game/public/vendor/three/`) | MIT | `LICENSE` beside it |
| mp4-muxer (`game/public/vendor/mp4-muxer/`) | MIT | `LICENSE` beside it |
| The Solidity compiler, 0.8.34 (`game/public/vendor/solc/`) | GPL-3.0; source: https://github.com/ethereum/solidity | unmodified official build |
| Fonts (`game/public/fonts/`) | Apache-2.0 and SIL Open Font License 1.1 | `LICENSES.md` beside them |
| Photo surfaces (`game/public/img/arena/`) | CC0 1.0, from ambientCG | `SOURCES.md` beside them |
| Weather data | NLOD 2.0 and CC BY 4.0 (MET Norway) | below |

CC0 also gives no rights in names, logos or trademarks: "Sendy", "Sendy Universe", "SendRH" and the $SEND
marks are not licensed by it, and neither are other companies' names that appear here.

## `contracts/farms/` (Send Farms)

The DeFi modules in `contracts/farms/` are adapted from MIT-licensed
Solidity sources.

```
MIT License

Copyright (c) 2024-2026 Tegridy Farms contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

The AMM module (`AmmFacet.sol`, `AmmViewFacet.sol`, `AmmAdminFacet.sol`,
`libraries/LibSendAmm.sol`, `interfaces/ISendAmm.sol`) and `FarmToolsFacet.sol`,
which restarts its pools, derive from that project's factory, pair and router,
which are themselves forks of Uniswap V2. Upstream relabelled those three
sources GPL-3.0-or-later on 2026-10-29, as Uniswap publishes V2, so these files
carry `SPDX-License-Identifier: GPL-3.0-or-later` too.
`LibSendAmm.currentCumulativePrices` follows the method of Uniswap V2's
`UniswapV2OracleLibrary`, which Uniswap publishes under GPL-3.0-or-later.

## `contracts/kingdoms/` (The Kingdom)

The Kingdom modules in `contracts/kingdoms/` are adapted from MIT-licensed
Solidity sources.

```
MIT License

Copyright (c) 2021 Nick Mudge

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## `contracts/sendlings/` (Sendlings)

The Sendlings modules in `contracts/sendlings/` adapt the game mechanics of
MIT-licensed Solidity sources: characters with traits, rarity scoring, a
stake, bond and levels; wearables, sets and treats; rentals, buy orders,
smelting and forging, and raffles. No names, characters, items or art were
taken from them: every name, item and image in `contracts/sendlings/` and the
Sendlings catalogue is Send's own. The wardrobe catalogue's balance numbers
(each item type's slot, supply tier and trait modifiers, and the outfit sets'
pieces and bonuses, in `lib/seeds/wardrobe-catalogue.json`) follow the
original's data, under new names.

```
MIT License

Copyright (c) 2020 Aavegotchi

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

The source repository also holds files under other licences (an AGPL-3.0
wrapped-token contract, an Apache-2.0 RLP reader, a CC0-1.0 interface, and a
few unlicensed or Unlicense test and drop files). None of them was used.

## Weather data (`game/meta/weather.mjs`)

Sendy Universe's local weather is based on data from MET Norway (the Norwegian Meteorological
Institute), Locationforecast 2.0 (https://api.met.no), licensed under the Norwegian Licence for Open
Government Data (NLOD) 2.0 and Creative Commons Attribution 4.0 International (CC BY 4.0). The game
reads the current hour's symbol, wind, temperature, cloud cover and precipitation and turns them into
its own kinds of weather; no MET Norway data is redistributed.

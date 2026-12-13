# Third-party sources

| Source | Use |
| --- | --- |
| [cardano-init](https://github.com/input-output-hk/cardano-init) 0.6.1 | Generated the original repository commit. |
| [Aiken](https://github.com/aiken-lang/aiken) 1.1.24 and stdlib 4.0.0 | Compiles and tests the Aiken mint, sale and receipt validators. |
| [MeshJS](https://github.com/MeshJS/mesh) 2.0.1 | Builds Cardano transactions and connects to chain providers. |
| [ContractsLibrary](https://github.com/input-output-hk/contracts-library) | The Aiken manifest pins 0.1.0. The off-chain manifest pins `@contracts-library/meshjs` 0.2.0 for Settings and linear vesting. |
| [Yaci DevKit](https://github.com/bloxbean/yaci-devkit) 0.12.0 | Provides the local Cardano chain and indexer for integration tests. |
| [CoinPaprika](https://api.coinpaprika.com/), [Kraken OHLC](https://docs.kraken.com/api/docs/rest-api/get-ohlc-data/), [DefiLlama](https://defillama.com/) | Supply reference market, candle and yield data. |
| [Minswap V2](https://github.com/minswap/minswap-dex-v2) | Third-party pool and order protocol used by the swap builder. NEXUM implements its interface, embed, recovery and fee accounting. |
| [Minswap aggregator](https://docs.minswap.org/developer/aggregator-api), [Realtap](https://realtap.app/developers/reference.md#swap) and optional [DexHunter](https://dexhunter.gitbook.io/dexhunter-partners/trading/swap) | External estimates and handoffs for Mainnet Auto routing. NEXUM validates and compares estimates. |
| [Coinbase](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles) | Historical ADA/USD reference for qualifying trades. |
| [Inter](https://github.com/rsms/inter) and [Space Grotesk](https://github.com/floriankarsten/space-grotesk) | Open Font License typefaces distributed by Fontsource for the interface and pitch. |
| [NuFiConnect](https://nufi.gitbook.io/developer-docs/) | Embedded wallet and Google onboarding SDK. External wallets expose CIP-30. |
| [Demeter](https://demeter.run/docs/blockfrost), [CoinGecko](https://docs.coingecko.com/) | Cardano provider access and Mainnet pool market data, respectively. |
| [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts) | Renders the token charts. The chart component displays attribution. |
| [AI SDK](https://ai-sdk.dev/) | Classifies optional assistant topics when a gateway key and model are configured. |

Application dependency versions and transitive dependencies are recorded in the npm lockfiles. The [AlwaysTrue hackathon rules](https://alwaystrue.io/terms-hackathon) define competition requirements.

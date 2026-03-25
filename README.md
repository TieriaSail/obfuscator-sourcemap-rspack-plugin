# obfuscator-sourcemap-rspack-plugin

[Rspack](https://rspack.dev) plugin that fixes SourceMap chain breakage when using [webpack-obfuscator](https://github.com/nicedayfor/webpack-obfuscator) with Rspack / [Rsbuild](https://rsbuild.dev).

[中文文档](./README.zh_CN.md)

## Problem

When using `webpack-obfuscator` with Rspack, **SourceMap resolution fails completely** — stack traces from obfuscated code return `null` positions.

This happens because:

1. `webpack-obfuscator` correctly merges SourceMaps at `PROCESS_ASSETS_STAGE_DEV_TOOLING` (the merged map covers the full obfuscated code range)
2. Rspack's **native** `SourceMapDevToolPlugin` then generates `.map` files using the **original** module-graph SourceMap, discarding the merged version
3. The final `.map` file only covers ~17% of the obfuscated code — any error beyond that range is unresolvable

> This issue does **not** occur with traditional webpack, which faithfully reads the map from `SourceMapSource`.

## Install

```bash
# npm
npm install obfuscator-sourcemap-rspack-plugin --save-dev

# yarn
yarn add obfuscator-sourcemap-rspack-plugin -D

# pnpm
pnpm add obfuscator-sourcemap-rspack-plugin -D
```

## Usage

Add the plugin **after** `webpack-obfuscator` in your Rspack / Rsbuild configuration:

### ESM

```typescript
import WebpackObfuscator from 'webpack-obfuscator';
import { ObfuscatorSourceMapRspackPlugin } from 'obfuscator-sourcemap-rspack-plugin';

// rsbuild.config.ts — inside tools.rspack callback
config.plugins?.push(
  new WebpackObfuscator(
    { sourceMap: true, sourceMapMode: 'separate', /* ... */ },
    ['**/lib-*'],
  ),
  new ObfuscatorSourceMapRspackPlugin(),
);
```

### CJS

```javascript
const WebpackObfuscator = require('webpack-obfuscator');
const { ObfuscatorSourceMapRspackPlugin } = require('obfuscator-sourcemap-rspack-plugin');

// rspack.config.js
module.exports = {
  plugins: [
    new WebpackObfuscator({ sourceMap: true, sourceMapMode: 'separate' }, ['**/lib-*']),
    new ObfuscatorSourceMapRspackPlugin(),
  ],
};
```

## Options

| Option | Type | Default | Description |
|---|---|---|---|
| `hashPattern` | `RegExp` | `/\.[0-9a-f]{6,16}\./` | Regex to match the content hash segment in filenames (see below). |
| `silent` | `boolean` | `false` | Suppress console output during build. |

### `hashPattern`

The plugin works in two phases at different build stages. Between these phases, Rspack may recalculate the content hash, causing the same chunk to have different filenames:

```
Phase 1 captures:  async/767.a1b2c3d4.js
Phase 2 sees:      async/767.e5f6a7b8.js.map
```

The plugin strips the hash portion to match them as the same chunk (`async/767.js`). The default pattern `/\.[0-9a-f]{6,16}\./` matches a dot-separated segment of 6–16 lowercase hex characters, which covers most build tools.

**Most users do not need to change this.** Only customize it if your build output uses a non-standard hash format:

```typescript
// Default — works for most projects (Rspack, webpack, Vite, etc.)
new ObfuscatorSourceMapRspackPlugin()

// Custom — if your hashes include uppercase letters or other characters
new ObfuscatorSourceMapRspackPlugin({
  hashPattern: /\.[a-zA-Z0-9]{8,20}\./,
})

// Custom — if your hashes are shorter (e.g. 4 characters)
new ObfuscatorSourceMapRspackPlugin({
  hashPattern: /\.[0-9a-f]{4,16}\./,
})
```

**How to check your hash format:** look at your build output filenames (e.g. `main.a3f8b2c1.js`). If the hash segment is lowercase hex and 6–16 characters, the default works fine.

## How It Works

```
Rspack Build Pipeline
━━━━━━━━━━━━━━━━━━━━━

1. Module compilation & code generation
   → Rspack generates bundled code + original SourceMap

2. PROCESS_ASSETS_STAGE_DEV_TOOLING (stage 500)
   → webpack-obfuscator runs:
     • Reads inputSourceMap from SourceMapSource
     • Obfuscates code
     • Merges SourceMaps (obfuscated → original)  ← ✅ correct at this point

3. STAGE_DEV_TOOLING + 1 (stage 501)
   → 🔧 This plugin — Phase 1:
     Captures the merged SourceMap from SourceMapSource → cache

4. Rspack native SourceMapDevToolPlugin
   → Splits SourceMapSource into .js + .map
   → ⚠️ .map uses the original module-graph SourceMap, NOT the merged one

5. PROCESS_ASSETS_STAGE_REPORT (stage 5000)
   → 🔧 This plugin — Phase 2:
     Replaces .map files with the cached merged maps → ✅ chain restored
```

## Compatibility

| Dependency | Supported Versions |
|---|---|
| `@rspack/core` | `>=1.0.0` |
| `webpack-obfuscator` | `>=3.0.0` |
| Node.js | `>=16.0.0` |

> **Note**: If you are using traditional webpack (not Rspack), you do **not** need this plugin — webpack's JS-based `SourceMapDevToolPlugin` correctly preserves the merged SourceMap.

## License

[MIT](./LICENSE)

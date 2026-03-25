# obfuscator-sourcemap-rspack-plugin

[Rspack](https://rspack.dev) 插件 — 修复 [webpack-obfuscator](https://github.com/nicedayfor/webpack-obfuscator) 在 Rspack / [Rsbuild](https://rsbuild.dev) 中 SourceMap chain 断裂的问题。

[English](./README.md)

## 问题背景

在 Rspack 中使用 `webpack-obfuscator` 时，**SourceMap 解析完全失效**——混淆后代码的错误堆栈无法还原到原始位置。

原因：

1. `webpack-obfuscator` 在 `PROCESS_ASSETS_STAGE_DEV_TOOLING` 阶段正确合并了 SourceMap（合并后的 map 覆盖了完整的混淆代码范围）
2. Rspack 的 **native** `SourceMapDevToolPlugin` 在后续阶段生成 `.map` 文件时，使用了 webpack 模块图中的**原始 SourceMap**，而非合并后的版本
3. 最终 `.map` 文件仅覆盖了混淆代码的约 17%——超出覆盖范围的错误位置全部解析为 null

> 传统 webpack 中**不会**出现此问题，因为 webpack 的 `SourceMapDevToolPlugin` 是 JS 实现，会忠实读取 `SourceMapSource` 中的 map。

## 安装

```bash
# npm
npm install obfuscator-sourcemap-rspack-plugin --save-dev

# yarn
yarn add obfuscator-sourcemap-rspack-plugin -D

# pnpm
pnpm add obfuscator-sourcemap-rspack-plugin -D
```

## 使用

在 Rspack / Rsbuild 配置中，将此插件放在 `webpack-obfuscator` **之后**：

### ESM

```typescript
import WebpackObfuscator from 'webpack-obfuscator';
import { ObfuscatorSourceMapRspackPlugin } from 'obfuscator-sourcemap-rspack-plugin';

// rsbuild.config.ts — 在 tools.rspack 回调中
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

## 配置项

| 选项 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `hashPattern` | `RegExp` | `/\.[0-9a-f]{6,16}\./` | 用于匹配文件名中 content hash 段的正则（详见下方说明）。 |
| `silent` | `boolean` | `false` | 静默模式，构建时不输出日志。 |

### `hashPattern`

插件分两个阶段工作。在这两个阶段之间，Rspack 可能会重新计算 content hash，导致同一个 chunk 的文件名不同：

```
Phase 1 捕获时：async/767.a1b2c3d4.js
Phase 2 替换时：async/767.e5f6a7b8.js.map
```

插件通过去除 hash 部分来匹配同一个 chunk（`async/767.js`）。默认正则 `/\.[0-9a-f]{6,16}\./` 匹配由点分隔的 6-16 位小写十六进制字符，覆盖大多数构建工具的默认配置。

**大多数用户不需要修改此项。** 只有当你的构建产物使用了非标准的 hash 格式时才需要自定义：

```typescript
// 默认 — 适用于大多数项目（Rspack、webpack、Vite 等）
new ObfuscatorSourceMapRspackPlugin()

// 自定义 — 如果 hash 包含大写字母或其他字符
new ObfuscatorSourceMapRspackPlugin({
  hashPattern: /\.[a-zA-Z0-9]{8,20}\./,
})

// 自定义 — 如果 hash 较短（如 4 个字符）
new ObfuscatorSourceMapRspackPlugin({
  hashPattern: /\.[0-9a-f]{4,16}\./,
})
```

**如何确认你的 hash 格式：** 查看构建产物的文件名（如 `main.a3f8b2c1.js`）。如果 hash 部分是小写十六进制且长度在 6-16 位之间，默认配置即可。

## 工作原理

```
Rspack 构建流水线
━━━━━━━━━━━━━━━━

1. 模块编译 & 代码生成
   → Rspack 生成打包代码 + 原始 SourceMap

2. PROCESS_ASSETS_STAGE_DEV_TOOLING (stage 500)
   → webpack-obfuscator 执行：
     • 读取 SourceMapSource 中的 inputSourceMap
     • 混淆代码
     • 合并 SourceMap（混淆后 → 原始源码） ← ✅ 此时是正确的

3. STAGE_DEV_TOOLING + 1 (stage 501)
   → 🔧 本插件 — Phase 1：
     从 SourceMapSource 中捕获合并后的 map → 缓存

4. Rspack native SourceMapDevToolPlugin
   → 将 SourceMapSource 拆分为 .js + .map
   → ⚠️ .map 使用了模块图的原始 SourceMap，而非合并后的版本

5. PROCESS_ASSETS_STAGE_REPORT (stage 5000)
   → 🔧 本插件 — Phase 2：
     用缓存的合并 map 替换 .map 文件 → ✅ chain 恢复
```

## 兼容性

| 依赖 | 支持版本 |
|---|---|
| `@rspack/core` | `>=1.0.0` |
| `webpack-obfuscator` | `>=3.0.0` |
| Node.js | `>=16.0.0` |

> **注意**：如果你使用的是传统 webpack（非 Rspack），**不需要**此插件——webpack 的 JS 实现会正确保留合并后的 SourceMap。

## 许可证

[MIT](./LICENSE)

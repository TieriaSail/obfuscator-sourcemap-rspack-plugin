# Changelog

## 1.0.0 (2026-03-25)

### Features

- Initial release
- Two-phase SourceMap restoration: capture merged maps after `webpack-obfuscator`, replace Rspack-generated `.map` files before output
- Support for `.js` and `.mjs` assets
- Configurable `hashPattern` for custom content hash formats
- `silent` option to suppress build logs
- ESM + CJS dual format output with TypeScript declarations

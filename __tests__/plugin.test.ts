import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ObfuscatorSourceMapRspackPlugin } from '../src/index';

describe('ObfuscatorSourceMapRspackPlugin', () => {
  describe('exports', () => {
    it('should export the plugin class as a named export', () => {
      expect(ObfuscatorSourceMapRspackPlugin).toBeDefined();
      expect(typeof ObfuscatorSourceMapRspackPlugin).toBe('function');
    });

    it('should be instantiable without options', () => {
      const plugin = new ObfuscatorSourceMapRspackPlugin();
      expect(plugin).toBeInstanceOf(ObfuscatorSourceMapRspackPlugin);
    });

    it('should accept custom options', () => {
      const plugin = new ObfuscatorSourceMapRspackPlugin({
        hashPattern: /\.[a-z0-9]{8}\./,
        silent: true,
      });
      expect(plugin).toBeInstanceOf(ObfuscatorSourceMapRspackPlugin);
    });

    it('should have an apply method', () => {
      const plugin = new ObfuscatorSourceMapRspackPlugin();
      expect(typeof plugin.apply).toBe('function');
    });
  });

  describe('stripHash logic', () => {
    function createStripHash(pattern: RegExp) {
      return (name: string) => name.replace(pattern, '.');
    }

    const defaultPattern = /\.[0-9a-f]{6,16}\./;

    it('should strip 8-char hex hash', () => {
      const stripHash = createStripHash(defaultPattern);
      expect(stripHash('async/767.a1b2c3d4.js')).toBe('async/767.js');
    });

    it('should strip 16-char hex hash', () => {
      const stripHash = createStripHash(defaultPattern);
      expect(stripHash('main.a1b2c3d4e5f60718.js')).toBe('main.js');
    });

    it('should not strip non-hex segments', () => {
      const stripHash = createStripHash(defaultPattern);
      expect(stripHash('vendor.bundle.js')).toBe('vendor.bundle.js');
    });

    it('should strip hash from .map paths', () => {
      const stripHash = createStripHash(defaultPattern);
      const mapName = 'async/767.e5f6a7b8.js.map';
      const jsKey = stripHash(mapName.replace(/\.map$/, ''));
      expect(jsKey).toBe('async/767.js');
    });

    it('should work with custom hash pattern', () => {
      const stripHash = createStripHash(/\.[a-z0-9]{8}\./);
      expect(stripHash('chunk.abcd1234.js')).toBe('chunk.js');
    });
  });

  describe('apply (mock compiler)', () => {
    let captureCallback: ((assets: Record<string, unknown>) => void) | null;
    let replaceCallback: ((assets: Record<string, unknown>) => void) | null;

    function createMockCompiler() {
      captureCallback = null;
      replaceCallback = null;

      const mockCompilation = {
        constructor: {
          PROCESS_ASSETS_STAGE_DEV_TOOLING: 500,
          PROCESS_ASSETS_STAGE_REPORT: 5000,
        },
        hooks: {
          processAssets: {
            tap(options: { name: string; stage: number }, fn: (assets: Record<string, unknown>) => void) {
              if (options.stage === 501) {
                captureCallback = fn;
              } else if (options.stage === 5000) {
                replaceCallback = fn;
              }
            },
          },
        },
      };

      return {
        hooks: {
          compilation: {
            tap(_name: string, fn: (compilation: typeof mockCompilation) => void) {
              fn(mockCompilation);
            },
          },
        },
        webpack: {
          sources: {
            RawSource: class MockRawSource {
              private _source: string;
              constructor(source: string, _convertToBuffer: boolean) {
                this._source = source;
              }
              source() { return this._source; }
            },
          },
        },
      };
    }

    function createMockAsset(code: string, map: Record<string, unknown> | null) {
      return {
        source() { return code; },
        sourceAndMap() { return { source: code, map }; },
      };
    }

    function createMockMapAsset(mapJson: Record<string, unknown>) {
      const str = JSON.stringify(mapJson);
      return {
        source() { return str; },
      };
    }

    beforeEach(() => {
      captureCallback = null;
      replaceCallback = null;
    });

    it('should register two processAssets hooks', () => {
      const plugin = new ObfuscatorSourceMapRspackPlugin({ silent: true });
      const compiler = createMockCompiler();
      plugin.apply(compiler as never);

      expect(captureCallback).toBeTypeOf('function');
      expect(replaceCallback).toBeTypeOf('function');
    });

    it('Phase 1 should capture merged source maps from .js assets', () => {
      const plugin = new ObfuscatorSourceMapRspackPlugin({ silent: true });
      const compiler = createMockCompiler();
      plugin.apply(compiler as never);

      const mergedMap = {
        version: 3,
        sources: ['src/app.ts'],
        sourcesContent: ['console.log("hello")'],
        mappings: 'AAAA,GAAG',
        file: 'main.abc123.js',
      };

      const assets = {
        'main.a1b2c3d4.js': createMockAsset('var _0x123=...', mergedMap),
        'style.css': { source() { return ''; } },
      };

      captureCallback!(assets);

      // Phase 2: verify that .map files get replaced
      const rspackMap = {
        version: 3,
        sources: ['src/other.ts'],
        mappings: 'BBBB',
        file: 'main.e5f6a7b8.js',
      };

      const mapAssets: Record<string, unknown> = {
        'main.e5f6a7b8.js.map': createMockMapAsset(rspackMap),
      };

      replaceCallback!(mapAssets);

      const result = JSON.parse((mapAssets['main.e5f6a7b8.js.map'] as { source(): string }).source());
      expect(result.sources).toEqual(['src/app.ts']);
      expect(result.mappings).toBe('AAAA,GAAG');
      expect(result.file).toBe('main.e5f6a7b8.js');
    });

    it('Phase 2 should skip when no maps were captured', () => {
      const plugin = new ObfuscatorSourceMapRspackPlugin({ silent: true });
      const compiler = createMockCompiler();
      plugin.apply(compiler as never);

      // Skip Phase 1 — no capture
      const mapAssets = {
        'main.abc123.js.map': createMockMapAsset({ version: 3, mappings: 'AAAA' }),
      };

      const originalSource = (mapAssets['main.abc123.js.map'] as { source(): string }).source();
      replaceCallback!(mapAssets);
      const afterSource = (mapAssets['main.abc123.js.map'] as { source(): string }).source();

      expect(afterSource).toBe(originalSource);
    });

    it('should not capture non-.js assets', () => {
      const plugin = new ObfuscatorSourceMapRspackPlugin({ silent: true });
      const compiler = createMockCompiler();
      plugin.apply(compiler as never);

      const assets = {
        'style.a1b2c3d4.css': createMockAsset('body{}', { version: 3, mappings: 'AAAA' }),
      };

      captureCallback!(assets);

      const mapAssets = {
        'main.e5f6a7b8.js.map': createMockMapAsset({ version: 3, mappings: 'BBBB' }),
      };

      const originalSource = (mapAssets['main.e5f6a7b8.js.map'] as { source(): string }).source();
      replaceCallback!(mapAssets);
      const afterSource = (mapAssets['main.e5f6a7b8.js.map'] as { source(): string }).source();

      expect(afterSource).toBe(originalSource);
    });

    it('should capture .mjs assets', () => {
      const plugin = new ObfuscatorSourceMapRspackPlugin({ silent: true });
      const compiler = createMockCompiler();
      plugin.apply(compiler as never);

      const mergedMap = {
        version: 3,
        sources: ['src/mod.ts'],
        mappings: 'CCCC',
      };

      captureCallback!({
        'chunk.a1b2c3d4.mjs': createMockAsset('export var x=1;', mergedMap),
      });

      const mapAssets: Record<string, unknown> = {
        'chunk.e5f6a7b8.mjs.map': createMockMapAsset({ version: 3, mappings: 'DDDD', file: 'chunk.e5f6a7b8.mjs' }),
      };

      replaceCallback!(mapAssets);

      const result = JSON.parse((mapAssets['chunk.e5f6a7b8.mjs.map'] as { source(): string }).source());
      expect(result.mappings).toBe('CCCC');
    });

    it('should log when not silent', () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const plugin = new ObfuscatorSourceMapRspackPlugin({ silent: false });
      const compiler = createMockCompiler();
      plugin.apply(compiler as never);

      captureCallback!({
        'main.a1b2c3d4.js': createMockAsset('code', { version: 3, mappings: 'AAAA' }),
      });

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Captured 1 merged source maps'),
      );

      const mapAssets: Record<string, unknown> = {
        'main.e5f6a7b8.js.map': createMockMapAsset({ version: 3, mappings: 'BBBB', file: 'main.e5f6a7b8.js' }),
      };
      replaceCallback!(mapAssets);

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Fixed 1 source maps'),
      );

      consoleSpy.mockRestore();
    });

    it('should handle malformed .map JSON gracefully', () => {
      const plugin = new ObfuscatorSourceMapRspackPlugin({ silent: true });
      const compiler = createMockCompiler();
      plugin.apply(compiler as never);

      captureCallback!({
        'main.a1b2c3d4.js': createMockAsset('code', { version: 3, mappings: 'AAAA' }),
      });

      const mapAssets: Record<string, unknown> = {
        'main.e5f6a7b8.js.map': { source() { return 'not-valid-json'; } },
      };

      expect(() => replaceCallback!(mapAssets)).not.toThrow();
    });
  });
});

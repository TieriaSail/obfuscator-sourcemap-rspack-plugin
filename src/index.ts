/**
 * ObfuscatorSourceMapRspackPlugin
 *
 * Fixes SourceMap chain breakage when using webpack-obfuscator with Rspack/Rsbuild.
 *
 * webpack-obfuscator correctly merges SourceMaps at PROCESS_ASSETS_STAGE_DEV_TOOLING,
 * but Rspack's native SourceMapDevToolPlugin later overwrites the merged map with the
 * original module-graph SourceMap, breaking the chain.
 *
 * This plugin captures the merged SourceMap right after obfuscation and restores it
 * after Rspack generates the final .map files.
 *
 * @see https://github.com/TieriaSail/obfuscator-sourcemap-rspack-plugin
 */

import type { Compiler, Compilation } from '@rspack/core';

export interface ObfuscatorSourceMapRspackPluginOptions {
  /**
   * Regex pattern to match content hash segments in filenames.
   *
   * Rspack may recalculate the content hash after obfuscation, causing .js and .map
   * filenames to differ. The plugin strips the hash to match chunks across phases.
   *
   * @default /\.[0-9a-f]{6,16}\./
   */
  hashPattern?: RegExp;

  /**
   * Suppress console output.
   * @default false
   */
  silent?: boolean;
}

interface SourceMapAsset {
  source(): string | Buffer;
  sourceAndMap?(): { source: string | Buffer; map: Record<string, unknown> | null };
}

const PLUGIN_NAME = 'ObfuscatorSourceMapRspackPlugin';

export class ObfuscatorSourceMapRspackPlugin {
  private readonly options: Required<ObfuscatorSourceMapRspackPluginOptions>;

  constructor(options?: ObfuscatorSourceMapRspackPluginOptions) {
    this.options = {
      hashPattern: options?.hashPattern ?? /\.[0-9a-f]{6,16}\./,
      silent: options?.silent ?? false,
    };
  }

  apply(compiler: Compiler): void {
    const { hashPattern, silent } = this.options;
    const cache = new Map<string, string>();

    const stripHash = (name: string): string =>
      name.replace(hashPattern, '.');

    compiler.hooks.compilation.tap(PLUGIN_NAME, (compilation: Compilation) => {
      const Compilation = compilation.constructor as typeof import('@rspack/core').Compilation;

      // Phase 1: capture merged SourceMap right after webpack-obfuscator
      compilation.hooks.processAssets.tap(
        {
          name: `${PLUGIN_NAME}_capture`,
          stage: Compilation.PROCESS_ASSETS_STAGE_DEV_TOOLING + 1,
        },
        (assets) => {
          for (const [name, rawAsset] of Object.entries(assets)) {
            const asset = rawAsset as SourceMapAsset;
            if (
              (!name.endsWith('.js') && !name.endsWith('.mjs')) ||
              !asset.sourceAndMap
            ) {
              continue;
            }

            const { map } = asset.sourceAndMap();
            if (map) {
              cache.set(stripHash(name), JSON.stringify(map));
            }
          }

          if (!silent && cache.size > 0) {
            console.log(
              `[${PLUGIN_NAME}] Captured ${cache.size} merged source maps`,
            );
          }
        },
      );

      // Phase 2: replace Rspack-generated .map files with the cached merged maps
      compilation.hooks.processAssets.tap(
        {
          name: `${PLUGIN_NAME}_replace`,
          stage: Compilation.PROCESS_ASSETS_STAGE_REPORT,
        },
        (assets) => {
          if (cache.size === 0) return;

          let replaced = 0;

          for (const mapName of Object.keys(assets)) {
            if (!mapName.endsWith('.map')) continue;

            const jsKey = stripHash(mapName.replace(/\.map$/, ''));
            const cached = cache.get(jsKey);
            if (!cached) continue;

            const rawAsset = assets[mapName] as SourceMapAsset;
            let existing: Record<string, unknown>;
            try {
              existing = JSON.parse(rawAsset.source().toString());
            } catch {
              continue;
            }

            const merged: Record<string, unknown> = JSON.parse(cached);

            // Only sync the `file` field (Rspack may have recalculated the content hash).
            // sources / sourcesContent / mappings must stay paired — never mix across maps.
            if (existing.file) merged.file = existing.file;

            assets[mapName] = new compiler.webpack.sources.RawSource(
              JSON.stringify(merged),
              false,
            ) as unknown as typeof assets[string];
            replaced++;
          }

          if (!silent && replaced > 0) {
            console.log(
              `[${PLUGIN_NAME}] Fixed ${replaced} source maps (chain restored)`,
            );
          }
        },
      );
    });
  }
}

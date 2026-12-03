import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { cacheDirectory } from '@amazon-devices/expo-file-system';
import { loadAsync as loadVegaFont } from '@amazon-devices/expo-font';
import { TurboModuleRegistry, type KeplerTurboModule } from '@amazon-devices/keplerscript-turbomodule-api';

type FontSource = number | { uri: string };

interface BinaryFileSystem extends KeplerTurboModule {
  writeArrayBufferAsync(path: string, bytes: ArrayBuffer): Promise<void>;
}

export async function loadAsync(fonts: Record<string, FontSource>): Promise<void> {
  await Promise.all(Object.entries(fonts).map(async ([family, source]) => {
    if (typeof source === 'number' || !source.uri.startsWith('data:')) {
      await loadVegaFont(family, source);
      return;
    }

    // Authenticated skin assets arrive as data URLs. The typeface registry needs a file,
    // and the Vega asset downloader handles network URLs and bundled file paths.
    const inline = /^data:[^,]*;base64,([\s\S]+)$/i.exec(source.uri);
    if (!inline || !cacheDirectory) throw new Error('Font data or cache directory unavailable');
    const base64 = inline[1];
    const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, `${family}\n${base64}`);
    const path = `${cacheDirectory}vela-font-${digest}.font`;
    const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    const fileSystem = TurboModuleRegistry.getEnforcing<BinaryFileSystem>('ExponentFileSystemAppTM');
    await fileSystem.writeArrayBufferAsync(path, bytes.buffer);
    await loadVegaFont(family, { uri: `file://${path}` });
  }));
}

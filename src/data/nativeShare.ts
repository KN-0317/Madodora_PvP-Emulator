import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { sanitizeFilename } from '../core/serialization';

function isShareCancelledError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  return /cancel|canceled|cancelled/i.test(msg);
}

export async function shareTextFileOnNative(
  content: string,
  filename: string,
  title?: string,
): Promise<{ filename: string; cancelled: boolean }> {
  const written = await Filesystem.writeFile({
    path: filename,
    data: content,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
  });

  try {
    await Share.share({
      title: title ?? filename,
      dialogTitle: title ?? 'ファイルを共有',
      files: [written.uri],
    });
    return { filename, cancelled: false };
  } catch (err) {
    if (isShareCancelledError(err)) {
      return { filename, cancelled: true };
    }
    throw err;
  }
}

export async function shareJsonFileOnNative(
  data: unknown,
  rawName: string,
  title?: string,
): Promise<{ filename: string; cancelled: boolean }> {
  const filename = sanitizeFilename(rawName);
  const content = JSON.stringify(data, null, 2) + '\n';
  return shareTextFileOnNative(content, filename, title);
}

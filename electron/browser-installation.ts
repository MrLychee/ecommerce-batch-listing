import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import JSZip from 'jszip';

/**
 * 浏览器扩展必须放在 App 目录之外（浏览器重启后还要能读到）。
 *
 * 以前每次导出都用「版本号 + 内容哈希」建目录，结果每更新一次 App 就多一个目录：
 * 浏览器里加载的还是旧目录、旧扩展版本，新服务与旧扩展对不上，用户看到的就是「连接失效」。
 * 现在目录名固定（Kimi当前扩展），内容变化时原地刷新，浏览器记住的路径永远不变。
 */
export const EXTENSION_DIR = 'Kimi当前扩展';
export const EXTENSION_SUBDIR = 'extension';

export type ExtensionPlan = 'create' | 'reuse' | 'refresh' | 'sibling';

/**
 * 决定这次导出怎么写：
 * - create：目录还不存在 → 建固定路径那一份；
 * - reuse：内容与上次一致 → 什么都不改；
 * - refresh：是我们写的、但内容变了 → 原地刷新（路径不变，浏览器那条加载记录继续有效）；
 * - sibling：目录在、但不是我们完整写入的（用户改过）→ 另开一份，绝不覆盖。
 */
export function planExtensionExport(input: {
  exists: boolean;
  recordedHash?: string;
  contentHash: string;
  complete: boolean;
}): ExtensionPlan {
  if (!input.exists) return 'create';
  if (!input.complete || !input.recordedHash) return 'sibling';
  if (input.recordedHash === input.contentHash) return 'reuse';
  return 'refresh';
}

async function sameFile(file: string, expected: Uint8Array) {
  try {
    return (await fs.readFile(file)).equals(expected);
  } catch {
    return false;
  }
}

export async function exportBrowserExtension(resourcesRoot: string, documents: string) {
  const archive = await fs.readFile(
    path.join(resourcesRoot, 'browser-extension/kimi-browser-extension.zip'),
  );
  const source = JSON.parse(
    await fs.readFile(path.join(resourcesRoot, 'browser-extension/source.json'), 'utf8'),
  );
  const hash = createHash('sha256').update(archive).digest('hex');
  if (
    source.files?.find(
      (file: { path: string }) => file.path === 'browser-extension/kimi-browser-extension.zip',
    )?.sha256 !== hash
  )
    throw new Error('内置扩展安装包校验失败，请重新安装电商批量上架助手');
  const zip = await JSZip.loadAsync(archive, { checkCRC32: true });
  const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
  if (
    manifest.manifest_version !== 3 ||
    manifest.version !== source.version ||
    !/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(manifest.version)
  )
    throw new Error('内置扩展版本信息不正确');
  const parent = path.join(documents, '商品运营台浏览器扩展');
  const stable = path.join(parent, EXTENSION_DIR);
  const stableFolder = path.join(stable, EXTENSION_SUBDIR);
  const stableZip = path.join(stable, 'Kimi浏览器扩展.zip');
  let recordedHash: string | undefined;
  try {
    recordedHash = (await fs.readFile(path.join(stable, '.source-sha256'), 'utf8')).trim();
  } catch {
    recordedHash = undefined;
  }
  // 文件是否仍是我们上次写入的那份：只要有一个文件对不上，就当用户改过，绝不覆盖。
  let complete = Boolean(recordedHash);
  if (complete) {
    if (!(await sameFile(stableZip, archive))) complete = false;
    for (const entry of Object.values(zip.files)) {
      if (entry.dir) continue;
      if (!(await sameFile(path.join(stableFolder, entry.name), await entry.async('nodebuffer'))))
        complete = false;
    }
  }
  const dirExists = await fs
    .stat(stable)
    .then((s) => s.isDirectory())
    .catch(() => false);
  const plan = planExtensionExport({
    exists: dirExists,
    recordedHash,
    contentHash: hash,
    complete,
  });

  if (plan === 'reuse') {
    await fs.copyFile(
      path.join(resourcesRoot, 'browser-extension/安装指南.html'),
      path.join(stable, '安装指南.html'),
    );
    return { folder: stableFolder, zip: stableZip, refreshed: false };
  }

  await fs.mkdir(parent, { recursive: true });
  const target =
    plan === 'sibling' ? path.join(parent, `${EXTENSION_DIR}-${randomUUID().slice(0, 8)}`) : stable;
  const staging = await fs.mkdtemp(path.join(parent, '.install-'));
  try {
    for (const entry of Object.values(zip.files)) {
      const original =
        (entry as typeof entry & { unsafeOriginalName?: string }).unsafeOriginalName || entry.name;
      if (
        original !== entry.name ||
        path.posix.isAbsolute(original) ||
        original.split('/').includes('..') ||
        original.includes('\\') ||
        original.includes(':') ||
        original.includes('\0') ||
        ((Number(entry.unixPermissions) || 0) & 0o170000) === 0o120000
      )
        throw new Error('内置扩展安装包包含无效路径');
      const file = path.join(staging, EXTENSION_SUBDIR, entry.name);
      if (entry.dir) {
        await fs.mkdir(file, { recursive: true });
        continue;
      }
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, await entry.async('nodebuffer'));
    }
    await fs.writeFile(path.join(staging, 'Kimi浏览器扩展.zip'), archive);
    await fs.copyFile(
      path.join(resourcesRoot, 'browser-extension/安装指南.html'),
      path.join(staging, '安装指南.html'),
    );
    await fs.writeFile(path.join(staging, '.source-sha256'), hash);
    // 原地刷新：先备份旧目录再换，路径始终存在——半途失败就回滚，绝不把扩展目录留成空洞。
    if (plan === 'refresh') {
      const backup = `${stable}.bak-${randomUUID().slice(0, 8)}`;
      await fs.rename(stable, backup);
      try {
        await fs.rename(staging, stable);
      } catch (error) {
        await fs.rename(backup, stable).catch(() => undefined);
        throw error;
      }
      await fs.rm(backup, { recursive: true, force: true }).catch(() => undefined);
    } else {
      await fs.rename(staging, target);
    }
    return {
      folder: path.join(target, EXTENSION_SUBDIR),
      zip: path.join(target, 'Kimi浏览器扩展.zip'),
      refreshed: plan === 'refresh',
    };
  } catch (error) {
    await fs.rm(staging, { recursive: true, force: true });
    throw error;
  }
}

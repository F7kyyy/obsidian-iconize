import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IconPackManager } from './index';
import { FileManager } from './file-manager';
import IconizePlugin from '@app/main';

vi.mock('obsidian', () => ({
  Notice: vi.fn(),
}));

const createMockPlugin = (
  filesByPath: Record<string, string>,
  folders: string[],
  files: string[],
) => {
  const adapter = {
    exists: vi.fn(async (p: string) => {
      return p === '.obsidian/icons' || p in filesByPath || folders.includes(p);
    }),
    list: vi.fn(async (dir: string) => {
      if (dir === '.obsidian/icons') {
        return { files, folders };
      }
      const dirFiles = Object.keys(filesByPath).filter((f) =>
        f.startsWith(`${dir}/`),
      );
      return { files: dirFiles, folders: [] };
    }),
    read: vi.fn(async (p: string) => filesByPath[p] ?? ''),
    readBinary: vi.fn(async () => new ArrayBuffer(0)),
    write: vi.fn(async (p: string, content: string) => {
      filesByPath[p] = content;
    }),
    mkdir: vi.fn(async () => undefined),
    rmdir: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
  };

  return {
    app: { vault: { adapter } },
    doesUseNativeLucideIconPack: vi.fn(() => false),
    doesUseCustomLucideIconPack: vi.fn(() => false),
  } as unknown as IconizePlugin;
};

describe('IconPackManager custom icon packs', () => {
  const validSvg = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';
  let filesByPath: Record<string, string>;

  beforeEach(() => {
    filesByPath = {
      '.obsidian/icons/custom-icons/Milvus.svg': validSvg,
      '.obsidian/icons/custom-icons/.DS_Store': 'binary',
      '.obsidian/icons/simple-icons/obsidian.svg': validSvg,
    };
  });

  it('registers custom icon pack directories on init and ignores zip-backed or hidden folders', async () => {
    const plugin = createMockPlugin(
      filesByPath,
      [
        '.obsidian/icons/custom-icons',
        '.obsidian/icons/simple-icons',
        '.obsidian/icons/.git',
      ],
      ['.obsidian/icons/simple-icons.zip'],
    );

    const manager = new IconPackManager(plugin, '.obsidian/icons');
    await manager.init();

    const names = manager.getIconPacks().map((p) => p.getName());
    expect(names).toContain('custom-icons');
    expect(names).toContain('simple-icons');
    expect(names).not.toContain('.git');
    expect(manager.getIconPackByName('custom-icons')?.getIsCustom()).toBe(true);
    expect(manager.getIconPackByName('simple-icons')?.getIsCustom()).toBe(
      false,
    );
  });

  it('populates custom icon pack icons in loadAll even after init and skips non-svg files', async () => {
    const plugin = createMockPlugin(
      filesByPath,
      ['.obsidian/icons/custom-icons'],
      [],
    );

    const manager = new IconPackManager(plugin, '.obsidian/icons');
    await manager.init();
    await manager.loadAll();

    const customPack = manager.getIconPackByName('custom-icons');
    expect(customPack).toBeDefined();
    expect(customPack?.getIcons()).toHaveLength(1);
    expect(customPack?.getIcons()[0].name).toBe('Milvus');
    expect(manager.doesIconExists('CiMilvus')).toBe(true);
  });

  it('removes only the target icon pack in removeIconPack', async () => {
    const plugin = createMockPlugin(
      filesByPath,
      ['.obsidian/icons/custom-icons', '.obsidian/icons/extra-icons'],
      [],
    );

    const manager = new IconPackManager(plugin, '.obsidian/icons');
    (plugin as any).getIconPackManager = () => manager;
    await manager.init();
    const firstPack = manager.getIconPackByName('custom-icons')!;
    await manager.removeIconPack(firstPack);

    expect(manager.getIconPacks().map((p) => p.getName())).toEqual([
      'extra-icons',
    ]);
  });

  it('still loads custom icon packs when a zip file is corrupted', async () => {
    const plugin = createMockPlugin(
      filesByPath,
      ['.obsidian/icons/custom-icons'],
      ['.obsidian/icons/simple-icons.zip'],
    );
    (plugin.app.vault.adapter.readBinary as any) = vi.fn(async () => {
      throw new Error('zipfile corrupt');
    });

    const manager = new IconPackManager(plugin, '.obsidian/icons');
    await manager.init();
    await manager.loadAll();

    const customPack = manager.getIconPackByName('custom-icons');
    expect(customPack?.getIcons()).toHaveLength(1);
    expect(customPack?.getIcons()[0].name).toBe('Milvus');
  });
});

describe('FileManager.createFile', () => {
  it('returns false without throwing when file exists and absoluteFilename is omitted', async () => {
    const plugin = createMockPlugin(
      { '.obsidian/icons/custom-icons/Milvus.svg': '<svg/>' },
      ['.obsidian/icons/custom-icons'],
      [],
    );
    const fileManager = new FileManager(plugin);

    const created = await fileManager.createFile(
      'custom-icons',
      '.obsidian/icons',
      'Milvus.svg',
      '<svg/>',
    );

    expect(created).toBe(false);
  });
});

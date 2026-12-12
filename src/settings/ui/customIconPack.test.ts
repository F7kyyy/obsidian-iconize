import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CustomIconPackSetting from './customIconPack';
import { IconPack } from '@app/icon-pack-manager/icon-pack';
import IconizePlugin from '@app/main';

const { buttonCallbacks } = vi.hoisted(() => ({
  buttonCallbacks: [] as Array<{ tooltip?: string; onClick?: () => void }>,
}));

vi.mock('obsidian', () => {
  class MockSetting {
    public settingEl = document.createElement('div');
    constructor(containerEl: HTMLElement) {
      containerEl.appendChild(this.settingEl);
    }
    setName() {
      return this;
    }
    setDesc() {
      return this;
    }
    addText(cb: (text: any) => void) {
      cb({ setPlaceholder: vi.fn(), getValue: () => '', setValue: vi.fn() });
      return this;
    }
    addDropdown(cb: (dropdown: any) => void) {
      cb({
        addOptions: vi.fn(),
        setValue: vi.fn(),
        onChange: vi.fn(),
        setDisabled: vi.fn(),
      });
      return this;
    }
    addButton(cb: (btn: any) => void) {
      const entry: { tooltip?: string; onClick?: () => void } = {};
      const btn = {
        setButtonText: vi.fn(() => btn),
        setIcon: vi.fn(() => btn),
        setTooltip: vi.fn((t: string) => {
          entry.tooltip = t;
          return btn;
        }),
        onClick: vi.fn((fn: () => void) => {
          entry.onClick = fn;
          return btn;
        }),
      };
      cb(btn);
      buttonCallbacks.push(entry);
      return this;
    }
  }

  return {
    Notice: vi.fn(),
    Setting: MockSetting,
    TextComponent: vi.fn(),
  };
});

describe('CustomIconPackSetting file selector', () => {
  beforeEach(() => {
    buttonCallbacks.length = 0;
    document.body.innerHTML = '';
    if (!(HTMLElement.prototype as any).addClass) {
      (HTMLElement.prototype as any).addClass = function (cls: string) {
        this.classList.add(cls);
      };
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('attaches file input to document.body before clicking and cleans up on cancel', async () => {
    const containerEl = document.createElement('div');
    document.body.appendChild(containerEl);

    const mockPlugin = {
      getIconPackManager: () => ({
        loadCustomIconPacks: vi.fn(async () => false),
        getIconPacks: () => [
          new IconPack({} as IconizePlugin, 'custom-icons', true),
        ],
        getPath: () => '.obsidian/icons',
        getFileManager: () => ({
          createFile: vi.fn(async () => true),
        }),
      }),
    } as unknown as IconizePlugin;

    const setting = new CustomIconPackSetting(mockPlugin, containerEl, vi.fn());
    setting.display();

    const addIconBtn = buttonCallbacks.find((b) => b.tooltip === 'Add an icon');
    expect(addIconBtn?.onClick).toBeDefined();

    let isConnectedOnClick = false;
    const clickSpy = vi
      .spyOn(HTMLInputElement.prototype, 'click')
      .mockImplementation(function (this: HTMLInputElement) {
        isConnectedOnClick = this.isConnected;
      });

    addIconBtn!.onClick!();

    const clickedInput = document.body.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement | null;
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(isConnectedOnClick).toBe(true);
    expect(clickedInput).not.toBeNull();
    expect(clickedInput?.type).toBe('file');
    expect(clickedInput?.multiple).toBe(true);
    expect(clickedInput?.accept).toContain('.svg');

    clickedInput!.dispatchEvent(new Event('cancel'));
    expect(clickedInput!.isConnected).toBe(false);
  });

  it('uses Electron native dialog when available on desktop Obsidian', async () => {
    const containerEl = document.createElement('div');
    document.body.appendChild(containerEl);

    const createFileMock = vi.fn(async () => true);
    const iconPack = new IconPack({} as IconizePlugin, 'custom-icons', true);
    const mockPlugin = {
      getIconPackManager: () => ({
        loadCustomIconPacks: vi.fn(async () => false),
        getIconPacks: () => [iconPack],
        getPath: () => '.obsidian/icons',
        getFileManager: () => ({
          createFile: createFileMock,
        }),
      }),
    } as unknown as IconizePlugin;

    const showOpenDialogMock = vi.fn(async () => ({
      canceled: false,
      filePaths: ['/tmp/MyIcon.svg'],
    }));
    const readFileMock = vi.fn(
      async () => '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>',
    );

    const win = window as unknown as {
      electron?: unknown;
      require?: unknown;
    };
    const prevElectron = win.electron;
    const prevRequire = win.require;
    win.electron = {
      remote: { dialog: { showOpenDialog: showOpenDialogMock } },
    };
    win.require = vi.fn((id: string) => {
      if (id === 'fs') {
        return { promises: { readFile: readFileMock } };
      }
      return undefined;
    });

    try {
      const setting = new CustomIconPackSetting(
        mockPlugin,
        containerEl,
        vi.fn(),
      );
      setting.display();

      const addIconBtn = buttonCallbacks.find(
        (b) => b.tooltip === 'Add an icon',
      );
      addIconBtn!.onClick!();

      await vi.waitFor(() => {
        expect(createFileMock).toHaveBeenCalledTimes(1);
      });

      expect(showOpenDialogMock).toHaveBeenCalledTimes(1);
      expect(readFileMock).toHaveBeenCalledWith('/tmp/MyIcon.svg', 'utf8');
      expect(iconPack.getIcons()).toHaveLength(1);
      expect(iconPack.getIcons()[0].name).toBe('MyIcon');
    } finally {
      win.electron = prevElectron;
      win.require = prevRequire;
    }
  });
});

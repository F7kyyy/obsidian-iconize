import { Notice, Setting, TextComponent } from 'obsidian';
import IconFolderSetting from './iconFolderSetting';
import IconizePlugin from '@app/main';
import { readFileSync } from '@app/util';
import icon from '@app/lib/icon';
import { LucideIconPackType } from '../data';
import { LUCIDE_ICON_PACK_NAME } from '@app/icon-pack-manager/lucide';
import { IconPack } from '@app/icon-pack-manager/icon-pack';

export default class CustomIconPackSetting extends IconFolderSetting {
  private textComponent: TextComponent;
  private dragOverElement: HTMLElement;
  private closeTimer: NodeJS.Timeout;
  private dragTargetElement: HTMLElement;
  private refreshDisplay: () => void;
  private isSyncingCustomPacks = false;

  constructor(
    plugin: IconizePlugin,
    containerEl: HTMLElement,
    refreshDisplay: () => void,
  ) {
    super(plugin, containerEl);
    this.refreshDisplay = refreshDisplay;
    this.dragOverElement = document.createElement('div');
    this.dragOverElement.addClass('iconize-dragover-el');
    this.dragOverElement.style.display = 'hidden';
    this.dragOverElement.innerHTML = '<p>Drop to add icon.</p>';
  }

  private normalizeIconPackName(value: string): string {
    return value.toLowerCase().replace(/\s/g, '-');
  }

  private preventDefaults(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
  }

  private highlight(el: HTMLElement): void {
    clearTimeout(this.closeTimer);

    if (!this.dragTargetElement) {
      el.appendChild(this.dragOverElement);
      el.classList.add('iconize-dragover');
      this.dragTargetElement = el;
    }
  }

  private unhighlight(target: HTMLElement, el: HTMLElement): void {
    if (this.dragTargetElement && this.dragTargetElement !== target) {
      this.dragTargetElement.removeChild(this.dragOverElement);
      this.dragTargetElement.classList.remove('iconize-dragover');
      this.dragTargetElement = undefined;
    }

    clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => {
      if (this.dragTargetElement) {
        el.removeChild(this.dragOverElement);
        el.classList.remove('iconize-dragover');
        this.dragTargetElement = undefined;
      }
    }, 100);
  }

  private async addIconContentToPack(
    fileName: string,
    content: string,
    iconPack: IconPack,
    iconPackSetting: Setting,
    absoluteFilename?: string,
  ): Promise<boolean> {
    const created = await this.plugin
      .getIconPackManager()
      .getFileManager()
      .createFile(
        iconPack.getName(),
        this.plugin.getIconPackManager().getPath(),
        fileName,
        content,
        absoluteFilename,
      );
    if (!created) {
      return false;
    }

    iconPack.addIcon(fileName, content);
    iconPackSetting.setDesc(
      `Total icons: ${iconPack.getIcons().length} (added: ${fileName})`,
    );
    return true;
  }

  private async addIconsToPack(
    files: FileList | null,
    iconPack: IconPack,
    iconPackSetting: Setting,
  ): Promise<void> {
    if (!files || files.length === 0) {
      return;
    }

    let addedCount = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const isSvg =
        file.type === 'image/svg+xml' ||
        file.name.toLowerCase().endsWith('.svg');
      if (!isSvg) {
        new Notice(`File ${file.name} is not a SVG file.`);
        continue;
      }

      const content = await readFileSync(file);
      if (
        await this.addIconContentToPack(
          file.name,
          content,
          iconPack,
          iconPackSetting,
        )
      ) {
        addedCount++;
      }
    }

    if (addedCount > 0) {
      new Notice('Icons successfully added.');
    }
  }

  private getElectronContext(): {
    dialog: {
      showOpenDialog?: (options: {
        title?: string;
        properties?: string[];
        filters?: Array<{ name: string; extensions: string[] }>;
      }) => Promise<{ canceled: boolean; filePaths: string[] }>;
      showOpenDialogSync?: (options: {
        title?: string;
        properties?: string[];
        filters?: Array<{ name: string; extensions: string[] }>;
      }) => string[] | undefined;
    };
    readFileUtf8: (filePath: string) => Promise<string>;
  } | null {
    const win = window as unknown as {
      electron?: { remote?: { dialog?: any } };
      require?: (id: string) => any;
    };

    try {
      const electron = win.electron ?? win.require?.('electron');
      const dialog = electron?.remote?.dialog;
      const fs = win.require?.('fs');
      if (!dialog || (!dialog.showOpenDialog && !dialog.showOpenDialogSync)) {
        return null;
      }
      if (!fs?.promises?.readFile && !fs?.readFileSync) {
        return null;
      }

      const readFileUtf8 = async (filePath: string): Promise<string> => {
        if (fs.promises?.readFile) {
          return fs.promises.readFile(filePath, 'utf8');
        }
        return fs.readFileSync(filePath, 'utf8');
      };

      return { dialog, readFileUtf8 };
    } catch {
      return null;
    }
  }

  private async openElectronSvgFileSelector(
    iconPack: IconPack,
    iconPackSetting: Setting,
  ): Promise<boolean> {
    const electronCtx = this.getElectronContext();
    if (!electronCtx) {
      return false;
    }

    const dialogOptions = {
      title: 'Select SVG icons',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'SVG Icons', extensions: ['svg'] }],
    };

    let selectedPaths: string[] = [];
    if (electronCtx.dialog.showOpenDialog) {
      const result = await electronCtx.dialog.showOpenDialog(dialogOptions);
      if (result.canceled || !result.filePaths?.length) {
        return true;
      }
      selectedPaths = result.filePaths;
    } else if (electronCtx.dialog.showOpenDialogSync) {
      selectedPaths =
        electronCtx.dialog.showOpenDialogSync(dialogOptions) ?? [];
      if (selectedPaths.length === 0) {
        return true;
      }
    }

    let addedCount = 0;
    for (const filePath of selectedPaths) {
      const fileName = filePath.split(/[\\/]/).pop();
      if (!fileName || !fileName.toLowerCase().endsWith('.svg')) {
        new Notice(`File ${fileName ?? filePath} is not a SVG file.`);
        continue;
      }

      const content = await electronCtx.readFileUtf8(filePath);
      if (
        await this.addIconContentToPack(
          fileName,
          content,
          iconPack,
          iconPackSetting,
          filePath,
        )
      ) {
        addedCount++;
      }
    }

    if (addedCount > 0) {
      new Notice('Icons successfully added.');
    }
    return true;
  }

  private openDomSvgFileSelector(
    iconPack: IconPack,
    iconPackSetting: Setting,
  ): void {
    const fileSelector = document.createElement('input');
    fileSelector.type = 'file';
    fileSelector.multiple = true;
    fileSelector.accept = '.svg,image/svg+xml';
    // Attach to DOM so newer Chromium/Electron versions allow programmatic click and keep change listeners alive.
    fileSelector.style.position = 'fixed';
    fileSelector.style.left = '-9999px';
    fileSelector.style.top = '-9999px';
    fileSelector.style.width = '0';
    fileSelector.style.height = '0';
    fileSelector.style.opacity = '0';

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) {
        return;
      }
      cleaned = true;
      window.removeEventListener('focus', handleWindowFocus);
      fileSelector.remove();
    };

    const handleWindowFocus = () => {
      setTimeout(() => {
        if (
          !cleaned &&
          (!fileSelector.files || fileSelector.files.length === 0)
        ) {
          cleanup();
        }
      }, 300);
    };

    fileSelector.addEventListener('change', async () => {
      try {
        await this.addIconsToPack(
          fileSelector.files,
          iconPack,
          iconPackSetting,
        );
      } finally {
        cleanup();
      }
    });
    fileSelector.addEventListener('cancel', cleanup);

    document.body.appendChild(fileSelector);
    window.addEventListener('focus', handleWindowFocus, { once: true });
    fileSelector.click();
  }

  private openSvgFileSelector(
    iconPack: IconPack,
    iconPackSetting: Setting,
  ): void {
    // Prefer native Electron dialog on desktop Obsidian to avoid Chromium blocking hidden <input type="file">.click().
    if (this.getElectronContext()) {
      void this.openElectronSvgFileSelector(iconPack, iconPackSetting).catch(
        () => {
          this.openDomSvgFileSelector(iconPack, iconPackSetting);
        },
      );
      return;
    }

    this.openDomSvgFileSelector(iconPack, iconPackSetting);
  }

  public display(): void {
    if (!this.isSyncingCustomPacks) {
      this.isSyncingCustomPacks = true;
      this.plugin
        .getIconPackManager()
        .loadCustomIconPacks()
        .then((changed) => {
          if (changed && this.containerEl.isConnected) {
            this.refreshDisplay();
          }
        })
        .finally(() => {
          this.isSyncingCustomPacks = false;
        });
    }

    new Setting(this.containerEl)
      .setName('Add custom icon pack')
      .setDesc('Add a custom icon pack.')
      .addText((text) => {
        text.setPlaceholder('Your icon pack name');
        this.textComponent = text;
      })
      .addButton((btn) => {
        btn.setButtonText('Add icon pack');
        btn.onClick(async () => {
          const name = this.textComponent.getValue();
          if (name.length === 0) {
            return;
          }

          const normalizedName = this.normalizeIconPackName(
            this.textComponent.getValue(),
          );

          if (
            await this.plugin
              .getIconPackManager()
              .doesIconPackExist(normalizedName)
          ) {
            new Notice('Icon pack already exists.');
            return;
          }

          await this.plugin
            .getIconPackManager()
            .createCustomIconPackDirectory(normalizedName);
          this.textComponent.setValue('');
          this.refreshDisplay();
          new Notice('Icon pack successfully created.');
        });
      });

    // Sorts lucide icon pack always to the top.
    const iconPacks = [...this.plugin.getIconPackManager().getIconPacks()].sort(
      (a, b) => {
        if (a.getName() === LUCIDE_ICON_PACK_NAME) return -1;
        if (b.getName() === LUCIDE_ICON_PACK_NAME) return 1;
        return a.getName().localeCompare(b.getName());
      },
    );

    iconPacks.forEach((iconPack) => {
      const isLucideIconPack = iconPack.getName() === LUCIDE_ICON_PACK_NAME;
      const additionalLucideDescription =
        '(Native Pack has fewer icons but 100% Obsidian Sync support)';
      const iconPackSetting = new Setting(this.containerEl)
        .setName(`${iconPack.getName()} (${iconPack.getPrefix()})`)
        .setDesc(
          `Total icons: ${iconPack.getIcons().length}${isLucideIconPack ? ` ${additionalLucideDescription}` : ''}`,
        );
      // iconPackSetting.addButton((btn) => {
      //   btn.setIcon('broken-link');
      //   btn.setTooltip('Try to fix icon pack');
      //   btn.onClick(async () => {
      //     new Notice('Try to fix icon pack...');
      //     getIconPack(iconPack.name).icons = [];
      //     const icons = await getFilesInDirectory(this.plugin, `${getPath()}/${iconPack.name}`);
      //     for (let i = 0; i < icons.length; i++) {
      //       const filePath = icons[i];
      //       const fileName = filePath.split('/').pop();
      //       const file = await this.plugin.app.vault.adapter.read(filePath);
      //       const iconContent = file
      //         .replace(/stroke="#fff"/g, 'stroke="currentColor"')
      //         .replace(/fill="#fff"/g, 'fill="currentColor"');

      //       await this.plugin.app.vault.adapter.write(filePath, iconContent);
      //       await normalizeFileName(this.plugin, filePath);

      //       addIconToIconPack(iconPack.name, fileName, iconContent);
      //     }
      //     new Notice('...tried to fix icon pack');

      //     // Refreshes the DOM.
      //     Object.entries(this.plugin.getData()).forEach(async ([k, v]) => {
      //       const doesPathExist = await this.plugin.app.vault.adapter.exists(k, true);
      //       if (doesPathExist && typeof v === 'string') {
      //         // dom.removeIconInPath(k);
      //         dom.createIconNode(this.plugin, k, v);
      //       }
      //     });
      //   });
      // });

      if (isLucideIconPack) {
        iconPackSetting.addDropdown((dropdown) => {
          dropdown.addOptions({
            native: 'Native',
            custom: 'Custom',
            none: 'None',
          } satisfies Record<LucideIconPackType, string>);
          dropdown.setValue(this.plugin.getSettings().lucideIconPackType);
          dropdown.onChange(async (value: LucideIconPackType) => {
            dropdown.setDisabled(true);
            new Notice('Changing icon packs...');
            this.plugin.getSettings().lucideIconPackType = value;
            await this.plugin.saveIconFolderData();
            if (value === 'native' || value === 'none') {
              await this.plugin
                .getIconPackManager()
                .getLucideIconPack()
                .removeCustom();
              this.plugin.getIconPackManager().getLucideIconPack().init();
            } else {
              await this.plugin
                .getIconPackManager()
                .getLucideIconPack()
                .addCustom();
              await icon.checkMissingIcons(
                this.plugin,
                Object.entries(this.plugin.getData()) as any,
              );
            }

            dropdown.setDisabled(false);
            new Notice('Done. This change requires a restart of Obsidian');
          });
        });
        return;
      }

      iconPackSetting.addButton((btn) => {
        btn.setIcon('plus');
        btn.setTooltip('Add an icon');
        btn.onClick(() => {
          this.openSvgFileSelector(iconPack, iconPackSetting);
        });
      });
      iconPackSetting.addButton((btn) => {
        btn.setIcon('trash');
        btn.setTooltip('Remove the icon pack');
        btn.onClick(async () => {
          await this.plugin.getIconPackManager().removeIconPack(iconPack);
          this.refreshDisplay();
          new Notice('Icon pack successfully deleted.');
        });
      });

      ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((event) => {
        iconPackSetting.settingEl.addEventListener(
          event,
          this.preventDefaults,
          false,
        );
      });
      ['dragenter', 'dragover'].forEach((event) => {
        iconPackSetting.settingEl.addEventListener(
          event,
          () => this.highlight(iconPackSetting.settingEl),
          false,
        );
      });
      ['dragleave', 'drop'].forEach((event) => {
        iconPackSetting.settingEl.addEventListener(
          event,
          (event) =>
            this.unhighlight(
              event.currentTarget as HTMLElement,
              iconPackSetting.settingEl,
            ),
          false,
        );
      });
      iconPackSetting.settingEl.addEventListener(
        'drop',
        async (event) => {
          await this.addIconsToPack(
            event.dataTransfer?.files ?? null,
            iconPack,
            iconPackSetting,
          );
        },
        false,
      );
    });
  }
}

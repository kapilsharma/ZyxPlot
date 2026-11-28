import { App, PluginSettingTab, Setting } from 'obsidian'
import {
  CARD_FONT_MAX,
  CARD_FONT_MIN,
  CARD_IMAGE_HEIGHT_MAX,
  CARD_IMAGE_HEIGHT_MIN,
  DEFAULT_SETTINGS,
  clampCardImageHeight,
  normalizeCardImageTitle,
  type AppSettings,
  type CardImageTitle
} from '@shared/config'
import type ZyxPlotPlugin from './main'

/**
 * Plugin settings. They are StoryLine's `AppSettings` (so StoryLine code reads
 * them unchanged), stored in the plugin's data.json. Only the ones that mean
 * something in Obsidian are shown: editor colours, fonts and the theme come
 * from the Obsidian theme instead.
 *
 * `boardNoteView`: 'popup' is StoryLine's read-only popup; 'panel' (StoryLine's
 * side panel) opens the note in an Obsidian tab beside the board.
 */
export type ZyxSettings = AppSettings & {
  /** Escape closes the note Zyx Plot opened to the side (StoryLine's side panel closes on Escape). */
  escapeClosesSideNote: boolean
}

/** StoryLine's "Note opened from a board" (#83). Its side panel is an Obsidian tab on the right here. */
export const NOTE_VIEW_OPTIONS = { popup: 'Popup', panel: 'To the side (Obsidian tab on the right)' }
export const NOTE_VIEW_DESC =
  'What a click on a card, a row name or a column note opens: a read-only popup over the board, or the note itself in a tab beside the board, ready to edit.'

export function loadSettings(raw: unknown): ZyxSettings {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Partial<ZyxSettings>
  const s: ZyxSettings = { ...DEFAULT_SETTINGS, escapeClosesSideNote: true, ...data }
  s.cardImageMaxHeight = clampCardImageHeight(s.cardImageMaxHeight)
  s.cardImageTitle = normalizeCardImageTitle(s.cardImageTitle)
  s.cardFontSize = Math.min(CARD_FONT_MAX, Math.max(CARD_FONT_MIN, Number(s.cardFontSize) || DEFAULT_SETTINGS.cardFontSize))
  if (s.boardNoteView !== 'panel') s.boardNoteView = 'popup'
  if (typeof s.escapeClosesSideNote !== 'boolean') s.escapeClosesSideNote = true
  return s
}

export class ZyxSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: ZyxPlotPlugin
  ) {
    super(app, plugin)
  }

  override display(): void {
    const { containerEl } = this
    const s = this.plugin.prefs
    const save = async (patch: Partial<ZyxSettings>): Promise<void> => {
      Object.assign(s, patch)
      await this.plugin.saveSettings()
    }
    containerEl.empty()

    new Setting(containerEl).setName('Board').setHeading()

    new Setting(containerEl)
      .setName('Note opened from a board')
      .setDesc(NOTE_VIEW_DESC)
      .addDropdown((d) =>
        d
          .addOption('popup', NOTE_VIEW_OPTIONS.popup)
          .addOption('panel', NOTE_VIEW_OPTIONS.panel)
          .setValue(s.boardNoteView)
          .onChange((v) => save({ boardNoteView: v === 'panel' ? 'panel' : 'popup' }))
      )

    new Setting(containerEl)
      .setName('Escape closes the side note')
      .setDesc('Pressing Escape closes the note Zyx Plot opened to the side and returns to the board, as StoryLine’s side panel does. Not while a popup or menu is open, and not inside the editor in Vim mode.')
      .addToggle((t) => t.setValue(s.escapeClosesSideNote).onChange((v) => save({ escapeClosesSideNote: v })))

    new Setting(containerEl)
      .setName('Card text size')
      .setDesc(`Card font size at 100% zoom (${CARD_FONT_MIN}–${CARD_FONT_MAX} px).`)
      .addSlider((sl) =>
        sl
          .setLimits(CARD_FONT_MIN, CARD_FONT_MAX, 1)
          .setValue(s.cardFontSize)
          .setDynamicTooltip()
          .onChange((v) => save({ cardFontSize: v }))
      )

    new Setting(containerEl)
      .setName('Image card height')
      .setDesc(`Tallest a card picture is drawn, at 100% zoom (${CARD_IMAGE_HEIGHT_MIN}–${CARD_IMAGE_HEIGHT_MAX} px).`)
      .addSlider((sl) =>
        sl
          .setLimits(CARD_IMAGE_HEIGHT_MIN, CARD_IMAGE_HEIGHT_MAX, 10)
          .setValue(s.cardImageMaxHeight)
          .setDynamicTooltip()
          .onChange((v) => save({ cardImageMaxHeight: v }))
      )

    new Setting(containerEl).setName('Image card title').addDropdown((d) =>
      d
        .addOption('right', 'Beside the picture')
        .addOption('below', 'Below the picture')
        .addOption('none', 'Hidden')
        .setValue(s.cardImageTitle)
        .onChange((v) => save({ cardImageTitle: v as CardImageTitle }))
    )

    new Setting(containerEl)
      .setName('Progress colours')
      .setDesc('Colour of the % complete bar at 0% and at 100%.')
      .addColorPicker((c) => c.setValue(s.progressColorStart).onChange((v) => save({ progressColorStart: v })))
      .addColorPicker((c) => c.setValue(s.progressColorEnd).onChange((v) => save({ progressColorEnd: v })))

    new Setting(containerEl).setName('Family tree').setHeading()
    const num = (name: string, key: keyof AppSettings, min: number, max: number): void => {
      new Setting(containerEl).setName(name).addSlider((sl) =>
        sl
          .setLimits(min, max, 1)
          .setValue(s[key] as number)
          .setDynamicTooltip()
          .onChange((v) => save({ [key]: v } as Partial<AppSettings>))
      )
    }
    num('Box width', 'nodeWidth', 100, 320)
    num('Box height', 'nodeHeight', 40, 140)
    num('Gap between generations', 'generationGap', 40, 200)
    num('Gap between siblings', 'siblingGap', 8, 120)
    num('Gap between partners', 'partnerGap', 8, 120)
    num('Box text size', 'nodeFontSize', 9, 24)
  }
}

/**
 * App-level configuration — stored outside any project folder (in Electron's
 * userData dir). Holds recent projects and global preferences (Requirements §12).
 */

export type ExternalEditor = 'vscode' | 'obsidian' | 'system'
export type Theme = 'light' | 'dark'
/** Which side the rendered preview sits on in the dedicated editor. */
export type PreviewPosition = 'left' | 'right'

/**
 * How a note opens from a board card or row header (Issue #83).
 *
 * `popup` is the modal that has been there since Feature 12 — a read-only
 * preview over the grid, with **Edit** going to the fullscreen editor. `panel`
 * is the side panel: half the page, beside a board that stays visible, and
 * editable in place. Both are kept because they suit different work — a quick
 * check mid-thought against sitting with a note while the plot is on screen —
 * and the popup stays the default.
 */
export type BoardNoteView = 'popup' | 'panel' | 'tab'

/**
 * Where an image card puts its title on the board (Issue #218): beside the
 * picture, under it, or nowhere — the picture alone, with the title still in
 * the popup, the panel and the hover.
 */
export type CardImageTitle = 'right' | 'below' | 'none'

export interface RecentProject {
  name: string
  /** Absolute path to the project folder. */
  path: string
  /** ISO date of the last time it was opened. */
  lastOpened: string
}

export interface AppSettings {
  /** @deprecated External editing was removed in v0.4.0; kept for config back-compat. */
  editor: ExternalEditor
  /** @deprecated External editing was removed in v0.4.0; kept for config back-compat. */
  obsidianVault: string | null
  theme: Theme
  /** Base font size (px) for board card text at 100% zoom; scales with zoom. */
  cardFontSize: number
  /** Side the preview pane sits on in the dedicated editor. */
  previewPosition: PreviewPosition
  /** Bar colour on a card at 0% complete (Issue #165); blended toward the 100% one. */
  progressColorStart: string
  /** Bar colour on a card at 100% complete (Issue #165). */
  progressColorEnd: string
  /**
   * Tallest an image card's picture is drawn on the board, in px at 100% zoom
   * (Issue #218); scales with zoom. A row holding an image card grows to fit it.
   */
  cardImageMaxHeight: number
  /** Where an image card's title sits on the board (#218). */
  cardImageTitle: CardImageTitle
  /** Popup over the board, or panel beside it, when a note is opened (#83). */
  boardNoteView: BoardNoteView
  /**
   * Share of the boards page the note side panel takes (Issue #83) — a fraction
   * rather than pixels, so the split someone dragged still means the same thing
   * on the next screen they open the project on. Ignored by the popup.
   */
  notePanelFraction: number
  /** Colours/sizes for the markdown preview. */
  editorStyles: EditorStyles
  /** Word count at the bottom left of every note editor (#194). Ctrl+Alt+W toggles it. */
  showWordCount: boolean

  // ── Family tree geometry (v0.6.0) ──
  /** Node box width in world units at zoom 1. */
  nodeWidth: number
  /** Node box height in world units at zoom 1. */
  nodeHeight: number
  /** Vertical gap between generations. */
  generationGap: number
  /** Horizontal gap between sibling subtrees. */
  siblingGap: number
  /** Gap between the two partners of a couple. */
  partnerGap: number
  /** Base font size on a family-tree node label. */
  nodeFontSize: number
}

/** Clamp range for the card font size, shared by UI and rendering. */
export const CARD_FONT_MIN = 9
export const CARD_FONT_MAX = 24

/** Clamp range for an image card's picture height (#218), shared by UI and rendering. */
export const CARD_IMAGE_HEIGHT_MIN = 40
export const CARD_IMAGE_HEIGHT_MAX = 400

/** A hand-edited or missing image height, pulled into the usable range. */
export function clampCardImageHeight(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_SETTINGS.cardImageMaxHeight
  return Math.min(CARD_IMAGE_HEIGHT_MAX, Math.max(CARD_IMAGE_HEIGHT_MIN, Math.round(raw)))
}

/** A hand-edited image-title position falls back to the default. */
export function normalizeCardImageTitle(raw: unknown): CardImageTitle {
  return raw === 'right' || raw === 'below' || raw === 'none' ? raw : DEFAULT_SETTINGS.cardImageTitle
}

/** The note panel's share of the boards page: default, and the drag limits (#83). */
export const NOTE_PANEL_FRACTION_DEFAULT = 0.5
export const NOTE_PANEL_FRACTION_MIN = 0.25
export const NOTE_PANEL_FRACTION_MAX = 0.75

/**
 * Clamp a dragged (or hand-edited) panel fraction into the usable range.
 *
 * The floor keeps the note wide enough to read prose in; the ceiling keeps a
 * quarter of the window on the board, so the panel can never swallow the plot
 * you opened it from. A missing or nonsense value falls back to the default
 * rather than collapsing the panel to nothing.
 */
export function clampNotePanelFraction(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return NOTE_PANEL_FRACTION_DEFAULT
  return Math.min(NOTE_PANEL_FRACTION_MAX, Math.max(NOTE_PANEL_FRACTION_MIN, raw))
}

export type PreviewFont = 'sans' | 'serif' | 'mono'

/** A colour that can differ between the light and dark themes (Issue 14). */
export interface ThemeColor {
  light: string
  dark: string
}

/** One heading level's style in the markdown preview. Size is theme-independent. */
export interface HeadingStyle {
  /** Font size in px. */
  size: number
  color: ThemeColor
}

/** Configurable colours/sizes for the markdown preview (editor + note popup). */
export interface EditorStyles {
  /** H1–H6, index 0 = H1. */
  headings: HeadingStyle[]
  bold: ThemeColor
  italic: ThemeColor
  boldItalic: ThemeColor
  strikethrough: ThemeColor
  /** `==highlight==` background. */
  highlightBg: ThemeColor
  /** Inline `code` background. */
  inlineCodeBg: ThemeColor
  /** Fenced code-block background. */
  codeBlockBg: ThemeColor
  linkColor: ThemeColor
  /** Blockquote accent (left border + text tint). */
  blockquoteColor: ThemeColor
  bodyFont: PreviewFont
  /** Normal (paragraph) text size in px (#193). Headings keep their own sizes. */
  bodySize: number
  /** Normal (paragraph) text colour (#193). */
  bodyColor: ThemeColor
  lineHeight: number
}

/** Clamp range for the normal-text size, shared by UI and normalisation. */
export const BODY_SIZE_MIN = 10
export const BODY_SIZE_MAX = 32

/** Colour-valued keys of {@link EditorStyles} (everything except headings/font/sizes/line-height). */
export type EditorColorKey =
  | 'bodyColor'
  | 'bold'
  | 'italic'
  | 'boldItalic'
  | 'strikethrough'
  | 'highlightBg'
  | 'inlineCodeBg'
  | 'codeBlockBg'
  | 'linkColor'
  | 'blockquoteColor'

/**
 * Tasteful, colourful defaults with a distinct palette per theme: brighter,
 * higher-contrast text colours and darker backgrounds for the dark theme.
 */
export const DEFAULT_EDITOR_STYLES: EditorStyles = {
  headings: [
    { size: 28, color: { light: '#3b82f6', dark: '#60a5fa' } },
    { size: 24, color: { light: '#8b5cf6', dark: '#a78bfa' } },
    { size: 20, color: { light: '#06b6d4', dark: '#22d3ee' } },
    { size: 17, color: { light: '#10b981', dark: '#34d399' } },
    { size: 15, color: { light: '#f59e0b', dark: '#fbbf24' } },
    { size: 14, color: { light: '#ec4899', dark: '#f472b6' } }
  ],
  bold: { light: '#1d4ed8', dark: '#93c5fd' },
  italic: { light: '#7c3aed', dark: '#c4b5fd' },
  boldItalic: { light: '#be123c', dark: '#fda4af' },
  strikethrough: { light: '#9ca3af', dark: '#6b7280' },
  highlightBg: { light: '#fef08a', dark: '#78350f' },
  inlineCodeBg: { light: '#eef2ff', dark: '#312e5b' },
  codeBlockBg: { light: '#f1f5f9', dark: '#1e293b' },
  linkColor: { light: '#2563eb', dark: '#60a5fa' },
  blockquoteColor: { light: '#94a3b8', dark: '#64748b' },
  bodyFont: 'sans',
  // Match the app's root font size and theme `--fg`, so the defaults look as before #193.
  bodySize: 14,
  bodyColor: { light: '#1c1c1e', dark: '#e8e8ea' },
  lineHeight: 1.6
}

/**
 * Coerce a possibly-legacy editor-styles object into the current per-theme
 * shape. Pre-Issue-14 configs stored each colour as a single string; those are
 * expanded to `{ light, dark }` (same value both ways) so nothing is lost.
 * Missing fields fall back to {@link DEFAULT_EDITOR_STYLES}.
 */
export function normalizeEditorStyles(raw: unknown): EditorStyles {
  const toThemeColor = (v: unknown, fallback: ThemeColor): ThemeColor => {
    if (typeof v === 'string') return { light: v, dark: v }
    if (v && typeof v === 'object') {
      const o = v as Partial<ThemeColor>
      return {
        light: typeof o.light === 'string' ? o.light : fallback.light,
        dark: typeof o.dark === 'string' ? o.dark : fallback.dark
      }
    }
    return fallback
  }

  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<string, unknown>>
  const d = DEFAULT_EDITOR_STYLES

  const rawHeadings = Array.isArray(src.headings) ? src.headings : []
  const headings = d.headings.map((dh, i) => {
    const rh = (rawHeadings[i] ?? {}) as { size?: unknown; color?: unknown }
    return {
      size: typeof rh.size === 'number' ? rh.size : dh.size,
      color: toThemeColor(rh.color, dh.color)
    }
  })

  const colorKeys: EditorColorKey[] = [
    'bodyColor',
    'bold',
    'italic',
    'boldItalic',
    'strikethrough',
    'highlightBg',
    'inlineCodeBg',
    'codeBlockBg',
    'linkColor',
    'blockquoteColor'
  ]
  const colors = {} as Record<EditorColorKey, ThemeColor>
  for (const k of colorKeys) colors[k] = toThemeColor(src[k], d[k])

  const bodyFont =
    src.bodyFont === 'serif' || src.bodyFont === 'mono' || src.bodyFont === 'sans'
      ? src.bodyFont
      : d.bodyFont

  return {
    headings,
    ...colors,
    bodyFont,
    bodySize:
      typeof src.bodySize === 'number' && Number.isFinite(src.bodySize)
        ? Math.min(BODY_SIZE_MAX, Math.max(BODY_SIZE_MIN, src.bodySize))
        : d.bodySize,
    lineHeight: typeof src.lineHeight === 'number' ? src.lineHeight : d.lineHeight
  }
}

export interface AppConfig {
  recents: RecentProject[]
  settings: AppSettings
}

export const DEFAULT_SETTINGS: AppSettings = {
  editor: 'vscode',
  obsidianVault: null,
  theme: 'light',
  cardFontSize: 13,
  progressColorStart: '#d93a3a',
  progressColorEnd: '#2e9e4f',
  cardImageMaxHeight: 120,
  cardImageTitle: 'right',
  previewPosition: 'left',
  // The view the app has always had. Someone who prefers the side panel says so
  // in Settings; nobody is moved off what they are used to by an update.
  // Zyx Plot #47: one reused note tab beside the board, on desktop and mobile.
  boardNoteView: 'tab',
  notePanelFraction: NOTE_PANEL_FRACTION_DEFAULT,
  editorStyles: DEFAULT_EDITOR_STYLES,
  showWordCount: true,
  nodeWidth: 180,
  nodeHeight: 64,
  generationGap: 90,
  siblingGap: 28,
  partnerGap: 36,
  nodeFontSize: 13
}

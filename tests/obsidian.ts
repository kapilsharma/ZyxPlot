/* Test-only stand-in for the `obsidian` module (types-only on npm). See tests/zyx/obsidian-stub.ts. */
import { obsidianModule } from './zyx/obsidian-stub'

const m = obsidianModule() as Record<string, never>
export const Setting = m.Setting
export const Menu = m.Menu
export const Component = m.Component
export const ItemView = m.ItemView
export const Modal = m.Modal
export const FuzzySuggestModal = m.FuzzySuggestModal
export const PluginSettingTab = m.PluginSettingTab
export const Plugin = m.Plugin
export const Notice = m.Notice
export const Platform = m.Platform
export const TFile = m.TFile
export const TFolder = m.TFolder
export const MarkdownRenderer = m.MarkdownRenderer
export const normalizePath = m.normalizePath
export const parseYaml = m.parseYaml
export const stringifyYaml = m.stringifyYaml
export const Keymap = m.Keymap
export const parseLinktext = m.parseLinktext
export const setIcon = m.setIcon

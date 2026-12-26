import { App, Modal, Notice, Setting, type ButtonComponent } from 'obsidian'
import type { Character, ColumnGroup, Gender, Place, TimelineUnit } from '@shared/types'
import { GENDERS } from '@shared/types'
import { isPartialDate, toPartialDate } from '@shared/dates'
import { displayName, familiesIn } from '@shared/families'
import { hasFamilyFeatures, levelLabel, timelineLevelLabels } from '@shared/project'
import { buildGraph } from '@shared/graph'
import { buildColumnTree, canMoveUnder, type ColumnRef } from '@shared/columns'
import { parseCharacterCsv } from '@shared/characterImport'
import { OUTLINE_INDENT, parseOutline } from '@shared/outline'
import { DEFAULT_PLACE_ICON, cleanPlaceName, placeNameProblem } from '@shared/places'
import { pluralize } from '@renderer/lib/text'
import { api } from '../storyline/preload'
import type { ProjectStore } from './store'
import { parseYear, storeGregorian, type Calendar } from '../core/calendars'
import { cardSpan, spanLines } from '../core/dates'
import { characterLifeNotice } from '../core/boardDates'
import { lower, words } from './words'

/**
 * StoryLine's entity forms: CharacterForm, TimelineForm, ColumnGroupForm,
 * AddCharactersModal and AddOutlineModal. Same fields, same rules, same saves
 * (through StoryLine's IPC handlers). The three entity forms are render
 * functions, drawn inline by the Characters and Timeline split views and in a
 * modal by the board's "+ Row" / "+ Column".
 */
export class Forms {
  constructor(private readonly app: App) {}

  character(store: ProjectStore, boardId: string, initial: Character | null, addToBoard = false, onDone?: () => void): void {
    new FormModal(this.app, initial ? `Edit ${initial.name}` : 'New row', (el, close) =>
      renderCharacterForm(el, store, boardId, initial, addToBoard, {
        onSaved: () => (close(), onDone?.()),
        onCancel: close,
        autofocus: true
      })
    ).open()
  }
  timeline(store: ProjectStore, boardId: string, initial: TimelineUnit | null, defaultParent: string | null = null, onDone?: () => void): void {
    const project = store.snapshot?.project
    const word = project ? (timelineLevelLabels(project).at(-1) ?? 'Column') : 'Column'
    new FormModal(this.app, initial ? `Edit ${initial.label}` : `New ${word.toLowerCase()}`, (el, close) =>
      renderTimelineForm(el, store, boardId, initial, defaultParent, { onSaved: () => (close(), onDone?.()), onCancel: close, autofocus: true })
    ).open()
  }
  colgroup(store: ProjectStore, boardId: string, initial: ColumnGroup | null, defaultParent: string | null = null, onDone?: () => void): void {
    const word = groupWord(store, boardId, initial ? (initial.parent ?? null) : defaultParent)
    new FormModal(this.app, initial ? `Edit ${initial.label}` : `New ${word.toLowerCase()}`, (el, close) =>
      renderColumnGroupForm(el, store, boardId, initial, defaultParent, { onSaved: () => (close(), onDone?.()), onCancel: close, autofocus: true })
    ).open()
  }
  /** A new place (#115). `onDone` gets its id, once the dialog has closed. */
  newPlace(store: ProjectStore, onDone: (id: string) => void): void {
    new FormModal(this.app, 'New place', (el, close) =>
      renderPlaceForm(el, store, null, { onSaved: (id) => (close(), onDone(id)), onCancel: close, autofocus: true })
    ).open()
  }
  addCharacters(store: ProjectStore, boardId: string): void {
    new AddCharactersModal(this.app, store, boardId).open()
  }
  addOutline(store: ProjectStore, boardId: string): void {
    new AddOutlineModal(this.app, store, boardId).open()
  }
}

/** What a form does around its own Save: the inline view and the modal differ here. */
export interface FormHooks {
  /** After a successful save (or a rename). */
  onSaved: () => void
  /** Shows a Cancel button. */
  onCancel?: () => void
  /** Shows a Delete button (editing only). */
  onDelete?: () => void
  /** Shows an "Open note" button (editing only). */
  onOpenNote?: () => void
  /** Extra buttons before Delete, e.g. "Break into scenes…". */
  extra?: Array<{ text: string; onClick: () => void }>
  /** Focus the first field when drawn (modals; not the inline split view). */
  autofocus?: boolean
  /** #167: a new column group's level word changed with its "Inside" choice ("Culture", "Century"). */
  onLevelWord?: (word: string) => void
}

/** A modal around a form renderer. */
class FormModal extends Modal {
  constructor(
    app: App,
    private readonly title: string,
    private readonly draw: (el: HTMLElement, close: () => void) => void
  ) {
    super(app)
  }
  override onOpen(): void {
    this.modalEl.addClass('zyx-plot', 'zyx-form')
    this.setTitle(this.title)
    this.draw(this.contentEl, () => this.close())
  }
  override onClose(): void {
    this.contentEl.empty()
  }
}

/** The common Save / Open note / extras / Delete / Cancel row. */
function formActions(body: HTMLElement, saveLabel: string, onSave: () => void | Promise<void>, hooks: FormHooks, readOnly: boolean): void {
  const s = new Setting(body).setClass('zyx-form-actions')
  s.addButton((b) => b.setButtonText(saveLabel).setCta().setDisabled(readOnly).onClick(() => void onSave()))
  if (hooks.onOpenNote) s.addButton((b) => b.setButtonText('Open note').onClick(hooks.onOpenNote!))
  for (const x of hooks.extra ?? []) s.addButton((b) => b.setButtonText(x.text).setDisabled(readOnly).onClick(x.onClick))
  if (hooks.onDelete) s.addButton((b) => b.setButtonText('Delete').setDestructive().setDisabled(readOnly).onClick(hooks.onDelete!))
  if (hooks.onCancel) s.addButton((b) => b.setButtonText('Cancel').onClick(hooks.onCancel!))
}

const splitTags = (s: string): string[] =>
  s
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)

/** "Inside" picker over the board's column groups (StoryLine's ColumnParentPicker). */
function parentPicker(
  container: HTMLElement,
  store: ProjectStore,
  boardId: string,
  value: string | null,
  onChange: (v: string | null) => void,
  moving?: ColumnRef
): void {
  const data = store.board(boardId)
  if (!data || data.colGroups.length === 0) return
  const tree = buildColumnTree(data.colGroups, data.timeline)
  const options: Array<{ id: string; label: string }> = []
  const walk = (parentId: string | null, depth: number): void => {
    for (const item of tree.childrenOf(parentId)) {
      if (item.kind !== 'node') continue
      if (!moving || canMoveUnder(tree, moving, item.node.id)) options.push({ id: item.node.id, label: `${'— '.repeat(depth)}${item.node.label}` })
      walk(item.node.id, depth + 1)
    }
  }
  walk(null, 0)
  if (options.length === 0) return
  new Setting(container).setName('Inside').addDropdown((d) => {
    d.addOption('', 'Top level')
    for (const o of options) d.addOption(o.id, o.label)
    d.setValue(value ?? '').onChange((v) => onChange(v || null))
  })
}

/**
 * A place's name and icon (#115). A name another place already has is refused
 * here, beside the box, and nothing is saved. `onSaved` gets the place's id.
 */
export function renderPlaceForm(
  body: HTMLElement,
  store: ProjectStore,
  initial: Place | null,
  hooks: Omit<FormHooks, 'onSaved'> & { onSaved: (id: string) => void }
): void {
  const places = (): Place[] => store.snapshot?.places ?? []
  let name = initial?.name ?? ''
  let icon = initial?.icon ?? ''
  const save = async (): Promise<void> => {
    const problem = placeNameProblem(places(), name, initial?.id)
    problemEl.setText(problem ?? '')
    if (problem) return
    const before = new Set(places().map((p) => p.id))
    const { icon: _icon, hasNote: _derived, ...rest } = initial ?? { id: '', type: 'place' as const }
    await store.mutate((root) => api.savePlace(root, { ...rest, name: cleanPlaceName(name), ...(icon.trim() ? { icon: icon.trim() } : {}) }))
    if (store.error) return
    hooks.onSaved(initial?.id ?? places().find((p) => !before.has(p.id))?.id ?? '')
  }
  new Setting(body).setName('Name').addText((t) => {
    t.setPlaceholder('e.g. Library')
      .setValue(name)
      .onChange((v) => {
        name = v
        problemEl.setText('')
      })
    t.inputEl.addClass('zyx-place-name')
    t.inputEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || store.readOnly) return
      e.preventDefault()
      void save()
    })
    if (hooks.autofocus) window.setTimeout(() => t.inputEl.focus(), 0)
  })
  const problemEl = body.createDiv({ cls: 'zyx-place-problem', attr: { role: 'alert' } })
  new Setting(body)
    .setName('Icon')
    .setDesc(`An emoji for its cards. ${DEFAULT_PLACE_ICON} when empty.`)
    .addText((t) => {
      t.setPlaceholder(DEFAULT_PLACE_ICON).setValue(icon).onChange((v) => (icon = v))
      t.inputEl.addClass('status-icon-input')
    })
  formActions(body, initial ? 'Save' : 'Create', save, { ...hooks, onSaved: () => {} }, store.readOnly)
}

/** StoryLine's CharacterForm, drawn into `body` (inline in the Characters tab, or in a modal). */
export function renderCharacterForm(
  body: HTMLElement,
  store: ProjectStore,
  boardId: string,
  initial: Character | null,
  addToBoard: boolean,
  hooks: FormHooks
): void {
  {
    const project = store.snapshot?.project
    const w = words(project)
    const c: Character = initial ? structuredClone(initial) : { id: '', type: 'character', name: '', colour: '#4A90D9' }
    delete c.hasNote
    const custom = customRowsOf(c.custom)
    const draw = (): void => {
      body.empty()
      const all = store.board(boardId)?.characters ?? []
      const isPlot = c.rowKind === 'plot'
      const showFamily = (project ? hasFamilyFeatures(project) : true) && !isPlot
      const others = all.filter((x) => x.id !== c.id).sort((a, b) => displayName(a).localeCompare(displayName(b)))
      const nameOf = (id: string): string => {
        const x = all.find((y) => y.id === id)
        return x ? displayName(x) : id
      }

      new Setting(body).setName('Name').addText((t) => {
        t.setValue(c.name).onChange((v) => (c.name = v))
        if (hooks.autofocus) window.setTimeout(() => t.inputEl.focus(), 0)
      })
      if (initial) {
        new Setting(body)
          .setDesc(`The file keeps its id (${initial.id}) when you rename: relations point at the id.`)
          .addButton((b) =>
            b.setButtonText('Rename the file too').onClick(async () => {
              if (!c.name.trim() || c.name.trim() === initial.name) return
              await store.mutate((root) => api.renameCharacter(root, boardId, initial.id, c.name.trim()))
              hooks.onSaved()
            })
          )
      }
      new Setting(body).setName('Colour').addColorPicker((p) => p.setValue(c.colour).onChange((v) => (c.colour = v)))
      // #60: Calendar is a plot row with `calendarRow: true`, so StoryLine still sees a plot row.
      const kind = c.rowKind === 'plot' ? (c.calendarRow ? 'calendar' : 'plot') : 'character'
      new Setting(body)
        .setName('Row type')
        .setDesc(
          kind === 'calendar'
            ? 'A calendar row holds periods (eras, books, wars) dated with Date…. It sits at the top of the board, above the plot rows, and stays off the family tree.'
            : isPlot
              ? `A plot row is a planning thread (an arc, the stakes, the mystery), not a person. It sits above the ${lower(w.row)} rows and stays off the family tree.`
              : ''
        )
        .addDropdown((d) =>
          d
            .addOption('character', w.row)
            .addOption('plot', 'Plot (planning thread)')
            .addOption('calendar', 'Calendar (periods)')
            .setValue(kind)
            .onChange((v) => {
              if (v === 'character') delete c.rowKind
              else c.rowKind = 'plot'
              if (v === 'calendar') c.calendarRow = true
              else delete c.calendarRow
              draw()
            })
        )
      if (!isPlot) {
        new Setting(body).setName('Role').addText((t) => t.setValue(c.role ?? '').onChange((v) => (c.role = v.trim() || undefined)))
        new Setting(body).setName('Age').addText((t) => {
          t.inputEl.type = 'number'
          t.setValue(c.age != null ? String(c.age) : '').onChange((v) => (c.age = v.trim() && !Number.isNaN(Number(v)) ? Number(v) : undefined))
        })
        new Setting(body).setName('Species').addText((t) => t.setValue(c.species ?? '').onChange((v) => (c.species = v.trim() || undefined)))
      }
      new Setting(body)
        .setName('Group')
        // #85: per board since schema 5; the character itself is the project's.
        .setDesc(`Rows with the same group are grouped on this board. Each board keeps its own group for a ${lower(w.row)}.`)
        .addText((t) => t.setPlaceholder('e.g. Humans, Fae').setValue(c.group ?? '').onChange((v) => (c.group = v.trim() || undefined)))
      new Setting(body).setName('Tags').addText((t) =>
        t
          .setPlaceholder('comma, separated')
          .setValue((c.tags ?? []).join(', '))
          .onChange((v) => {
            const tags = splitTags(v)
            c.tags = tags.length ? tags : undefined
          })
      )

      if (showFamily) {
        new Setting(body).setName('Family tree').setHeading()
        // #108: picked from the project's families, or a new one typed in. Never
        // taken from the name: a last word is not always a surname.
        const NEW_FAMILY = '\u0000new'
        const current = c.family?.trim()
        const families = familiesIn(all)
        if (current && !families.includes(current)) families.push(current)
        families.sort((a, b) => a.localeCompare(b))
        let newName: HTMLInputElement | null = null
        new Setting(body)
          .setName('Family')
          .setDesc('Colours the family tree.')
          .addDropdown((d) => {
            d.addOption('', '— none —')
            for (const f of families) d.addOption(f, f)
            d.addOption(NEW_FAMILY, 'Add new…')
            d.setValue(current ?? '').onChange((v) => {
              const adding = v === NEW_FAMILY
              if (newName) newName.hidden = !adding
              if (adding) {
                c.family = newName?.value.trim() || undefined
                newName?.focus()
              } else c.family = v || undefined
            })
          })
          .addText((t) => {
            newName = t.inputEl
            t.setPlaceholder('New family, e.g. Ashvale').onChange((v) => (c.family = v.trim() || undefined))
            t.inputEl.hidden = true
          })
        new Setting(body).setName('Gender').addDropdown((d) => {
          d.addOption('', '— not set —')
          for (const g of GENDERS) d.addOption(g, g)
          d.setValue(c.gender ?? '').onChange((v) => (c.gender = (v || undefined) as Gender | undefined))
        })
        // #59: also a BC year, or a year in one of the project's calendars (saved as Gregorian).
        const dateSetting = (name: string, key: 'birthday' | 'died', placeholder: string): void => {
          const s = new Setting(body).setName(name)
          const describe = (v: string): void => {
            const r = lifeDateInput(v, store.calendars)
            if (!r.ok) s.setDesc(r.error)
            else s.setDesc(r.value ? lifeDateDesc(r.value, store.calendars) : '')
          }
          s.addText((t) =>
            t
              .setPlaceholder(placeholder)
              .setValue(c[key] ?? '')
              .onChange((v) => {
                c[key] = v.trim() || undefined
                describe(v)
              })
          )
          describe(c[key] ?? '')
        }
        dateSetting('Born', 'birthday', '1984, 1984-06-12 or 85000 BC')
        dateSetting('Died', 'died', 'blank if living')
        new Setting(body).setName('Maiden name').addText((t) => t.setValue(c.maidenName ?? '').onChange((v) => (c.maidenName = v.trim() || undefined)))
        const personPicker = (name: string, key: 'father' | 'mother'): void => {
          new Setting(body).setName(name).addDropdown((d) => {
            d.addOption('', '— unknown —')
            for (const o of others) d.addOption(o.id, displayName(o))
            d.setValue(c[key] ?? '').onChange((v) => (c[key] = v || undefined))
          })
        }
        personPicker('Father', 'father')
        personPicker('Mother', 'mother')
        const spouse = new Setting(body).setName('Spouse').setDesc((c.spouse ?? []).map(nameOf).join(', ') || 'None')
        spouse.addDropdown((d) => {
          d.addOption('', '— add a spouse —')
          for (const o of others) if (!(c.spouse ?? []).includes(o.id)) d.addOption(o.id, displayName(o))
          d.onChange((v) => {
            if (!v) return
            c.spouse = [...(c.spouse ?? []), v]
            draw()
          })
        })
        for (const sid of c.spouse ?? []) {
          spouse.addExtraButton((b) =>
            b
              .setIcon('x')
              .setTooltip(`Remove ${nameOf(sid)}`)
              .onClick(() => {
                c.spouse = (c.spouse ?? []).filter((s) => s !== sid)
                if (c.spouse.length === 0) delete c.spouse
                draw()
              })
          )
        }
        if (initial) {
          // Children edit each child's file (father/mother), at once, as StoryLine does.
          const children = buildGraph(all).childrenOf.get(initial.id) ?? []
          const ch = new Setting(body).setName('Children').setDesc(children.map(nameOf).join(', ') || 'None')
          ch.addDropdown((d) => {
            d.addOption('', '— add a child —')
            for (const o of others) if (!children.includes(o.id)) d.addOption(o.id, displayName(o))
            d.onChange(async (v) => {
              if (!v) return
              await store.mutate((root) => api.setChildren(root, boardId, initial.id, [...children, v]))
              draw()
            })
          })
          for (const kid of children) {
            ch.addExtraButton((b) =>
              b
                .setIcon('x')
                .setTooltip(`Remove ${nameOf(kid)}`)
                .onClick(async () => {
                  await store.mutate((root) => api.setChildren(root, boardId, initial.id, children.filter((k) => k !== kid)))
                  draw()
                })
            )
          }
        }
      }

      new Setting(body)
        .setName('Custom fields')
        .addButton((b) =>
          b.setButtonText('+ Field').onClick(() => {
            custom.push({ key: '', value: '' })
            draw()
          })
        )
      custom.forEach((f, i) => {
        new Setting(body)
          .addText((t) => t.setPlaceholder('key').setValue(f.key).onChange((v) => (f.key = v)))
          .addText((t) => t.setPlaceholder('value').setValue(f.value).onChange((v) => (f.value = v)))
          .addExtraButton((b) =>
            b.setIcon('x').onClick(() => {
              custom.splice(i, 1)
              draw()
            })
          )
      })

      formActions(
        body,
        initial ? 'Save' : 'Create',
        async () => {
          if (!c.name.trim()) {
            new Notice('A name is needed.')
            return
          }
          // #59: birth and death as Gregorian, whatever calendar was typed.
          for (const key of ['birthday', 'died'] as const) {
            const r = lifeDateInput(c[key] ?? '', store.calendars)
            if (!r.ok) {
              new Notice(`${key === 'birthday' ? 'Born' : 'Died'}: ${r.error}`)
              return
            }
            c[key] = r.value
          }
          const lifeChanged = !initial || initial.birthday !== c.birthday || initial.died !== c.died
          await store.mutate((root) => api.saveCharacter(root, boardId, toCharacter(c, custom), addToBoard))
          if (store.error) return
          // A notice, never a block (#59): cards outside the new life are the author's call.
          const data = store.board(boardId)
          const saved = data?.characters.find((x) => x.name === c.name.trim() || x.id === initial?.id)
          const notice = lifeChanged && data && saved ? characterLifeNotice(data, saved.id, store.calendars) : null
          if (notice) new Notice(`${notice}\nSaved anyway.`, 10000)
          hooks.onSaved()
        },
        hooks,
        store.readOnly
      )
    }
    draw()
  }
}

/**
 * One editable row of the character form's Custom fields. `value` is the text in the box; `orig` is
 * the value as read from the file (number, true/false, list…), so an untouched field keeps its type
 * (#77, as StoryLine#250).
 */
export interface CustomRow {
  key: string
  value: string
  orig?: unknown
}

/** A custom value as the form shows it: lists joined with commas, an empty value as nothing. */
function customText(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (Array.isArray(v)) return v.map(customText).join(',')
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return v.toString()
  return JSON.stringify(v) ?? ''
}

/** A character's custom fields as form rows. */
export function customRowsOf(custom: Record<string, unknown> | undefined): CustomRow[] {
  return Object.entries(custom ?? {}).map(([key, value]) => ({ key, value: customText(value), orig: value }))
}

/** Form rows back to custom fields: an unchanged value is written as it was read; an edited one as text. */
export function customFromRows(rows: CustomRow[]): Record<string, unknown> {
  const custom: Record<string, unknown> = {}
  for (const { key, value, orig } of rows) {
    const k = key.trim()
    if (k) custom[k] = orig !== undefined && value === customText(orig) ? orig : value
  }
  return custom
}

/** The form's draft as a Character, with only the fields that hold something (StoryLine's toCharacter). */
function toCharacter(c: Character, customRows: CustomRow[]): Character {
  const custom = customFromRows(customRows)
  const out: Character = { id: c.id, type: 'character', name: c.name.trim(), colour: c.colour }
  if (c.group?.trim()) out.group = c.group.trim()
  if (c.tags?.length) out.tags = c.tags
  if (Object.keys(custom).length) out.custom = custom
  if (c.rowKind === 'plot') {
    out.rowKind = 'plot'
    if (c.calendarRow) out.calendarRow = true
    return out
  }
  if (c.role) out.role = c.role
  if (c.age != null) out.age = c.age
  if (c.species) out.species = c.species
  if (c.family) out.family = c.family
  if (c.gender) out.gender = c.gender
  if (c.birthday) out.birthday = c.birthday
  if (c.died) out.died = c.died
  if (c.maidenName) out.maidenName = c.maidenName
  if (c.father) out.father = c.father
  if (c.mother) out.mother = c.mother
  if (c.spouse?.length) out.spouse = c.spouse
  return out
}

/** StoryLine's TimelineForm, drawn into `body`. */
export function renderTimelineForm(
  body: HTMLElement,
  store: ProjectStore,
  boardId: string,
  initial: TimelineUnit | null,
  defaultParent: string | null,
  hooks: FormHooks
): void {
  body.empty()
  const f = {
    label: initial?.label ?? '',
    summary: initial?.summary ?? '',
    parent: initial ? (initial.parent ?? null) : defaultParent,
    tags: (initial?.tags ?? []).join(', ')
  }
  new Setting(body).setName('Label').addText((t) => {
    t.setValue(f.label).onChange((v) => (f.label = v))
    if (hooks.autofocus) window.setTimeout(() => t.inputEl.focus(), 0)
  })
  new Setting(body).setName('Summary').addTextArea((t) => {
    t.setValue(f.summary).onChange((v) => (f.summary = v))
    t.inputEl.rows = 3
  })
  parentPicker(body, store, boardId, f.parent, (v) => (f.parent = v), initial ? { kind: 'unit', id: initial.id } : undefined)
  new Setting(body).setName('Tags').addText((t) => t.setPlaceholder('comma, separated').setValue(f.tags).onChange((v) => (f.tags = v)))
  formActions(
    body,
    initial ? 'Save' : 'Create',
    async () => {
      if (!f.label.trim()) return
      const tags = splitTags(f.tags)
      const unit: TimelineUnit = { ...(initial ?? {}), id: initial?.id ?? '', label: f.label.trim(), order: initial?.order ?? 0 }
      delete unit.hasNote
      if (f.summary.trim()) unit.summary = f.summary.trim()
      else delete unit.summary
      if (f.parent) unit.parent = f.parent
      else delete unit.parent
      if (tags.length) unit.tags = tags
      else delete unit.tags
      await store.mutate((root) => api.saveTimelineUnit(root, boardId, unit))
      if (!store.error) hooks.onSaved()
    },
    hooks,
    store.readOnly
  )
}

/** What a group is called at the depth it would sit (its parent's depth + 1). */
function groupWord(store: ProjectStore, boardId: string, parent: string | null): string {
  const project = store.snapshot?.project
  const data = store.board(boardId)
  let depth = 0
  for (let p = parent; p; p = data?.colGroups.find((g) => g.id === p)?.parent ?? null) depth++
  return project ? levelLabel(project, depth) : 'Group'
}

/** StoryLine's ColumnGroupForm, drawn into `body`. */
export function renderColumnGroupForm(
  body: HTMLElement,
  store: ProjectStore,
  boardId: string,
  initial: ColumnGroup | null,
  defaultParent: string | null,
  hooks: FormHooks
): void {
  body.empty()
  let parent = initial ? (initial.parent ?? null) : defaultParent
  let label = initial?.label ?? ''
  let nameInput: HTMLInputElement | null = null
  new Setting(body).setName('Name').addText((t) => {
    t.setPlaceholder(`${groupWord(store, boardId, parent)} name`).setValue(label).onChange((v) => (label = v))
    nameInput = t.inputEl
    if (hooks.autofocus) window.setTimeout(() => t.inputEl.focus(), 0)
  })
  // #167: the level follows "Inside": inside a Range it is a Culture, so the name box says so.
  parentPicker(
    body,
    store,
    boardId,
    parent,
    (v) => {
      parent = v
      const word = groupWord(store, boardId, parent)
      nameInput?.setAttribute('placeholder', `${word} name`)
      hooks.onLevelWord?.(word)
    },
    initial ? { kind: 'node', id: initial.id } : undefined
  )
  formActions(
    body,
    initial ? 'Save' : 'Create',
    async () => {
      if (!label.trim()) return
      await store.mutate((root) =>
        api.saveColumnGroup(root, boardId, {
          id: initial?.id ?? '',
          type: 'colgroup',
          label: label.trim(),
          order: initial?.order ?? 0,
          ...(parent ? { parent } : {})
        })
      )
      if (!store.error) hooks.onSaved()
    },
    hooks,
    store.readOnly
  )
}

/** Paste CSV / TSV to add many characters (StoryLine #175). */
class AddCharactersModal extends Modal {
  constructor(
    app: App,
    private readonly store: ProjectStore,
    private readonly boardId: string
  ) {
    super(app)
  }
  override onOpen(): void {
    this.modalEl.addClass('zyx-plot', 'zyx-form')
    const w = words(this.store.snapshot?.project)
    this.setTitle(`Add multiple ${lower(w.rows)}`)
    const existing = this.store.board(this.boardId)?.characters ?? []
    const body = this.contentEl
    body.createEl('p', {
      cls: 'muted',
      text: 'Paste rows from a spreadsheet, or CSV. The first line names the columns (Name, Species, Group, Family, Father, Mother, Spouse…); any other column becomes a custom field.'
    })
    const area = body.createEl('textarea', { cls: 'zyx-paste', attr: { rows: '10', placeholder: 'Name, Species, Group, Family\nGriffith Devoras, Mage, Council, Devoras' } })
    const report = body.createDiv({ cls: 'zyx-report' })
    let parsed = parseCharacterCsv('', existing)
    const actions = new Setting(body)
    // The component, not its element: Obsidian ignores clicks while the component
    // is disabled, whatever the element says (setting `buttonEl.disabled` left Add dead).
    let addBtn: ButtonComponent | null = null
    actions.addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
    actions.addButton((b) => {
      addBtn = b
      b.setButtonText('Add').setCta().setDisabled(true).onClick(async () => {
        await this.store.mutate((root) => api.addCharacters(root, this.boardId, parsed.characters))
        this.close()
      })
    })
    area.addEventListener('input', () => {
      parsed = parseCharacterCsv(area.value, existing)
      report.empty()
      if (parsed.columns.length) {
        const cols = report.createDiv({ cls: 'zyx-columns' })
        for (const col of parsed.columns) cols.createSpan({ cls: 'tag', text: col.field ? `${col.header} → ${col.field}` : `${col.header} (custom)` })
      }
      if (parsed.errors.length) {
        const ul = report.createEl('ul', { cls: 'zyx-errors' })
        for (const err of parsed.errors) ul.createEl('li', { text: `Line ${err.line}: ${err.message}` })
      } else if (parsed.characters.length) {
        report.createEl('p', { text: `${parsed.characters.length} ${lower(parsed.characters.length === 1 ? w.row : w.rows)} will be added.` })
      }
      const ok = parsed.characters.length > 0 && parsed.errors.length === 0
      addBtn?.setDisabled(!ok)
    })
  }
  override onClose(): void {
    this.contentEl.empty()
  }
}

/** Paste an indented outline to add many columns and groups (StoryLine #172). */
class AddOutlineModal extends Modal {
  constructor(
    app: App,
    private readonly store: ProjectStore,
    private readonly boardId: string
  ) {
    super(app)
  }
  override onOpen(): void {
    this.modalEl.addClass('zyx-plot', 'zyx-form')
    const project = this.store.snapshot?.project
    const levels = project ? timelineLevelLabels(project) : ['Chapter']
    this.setTitle(`Add multiple ${pluralize(levels[0]).toLowerCase()}`)
    const nested = levels.length > 1
    const body = this.contentEl
    body.createEl('p', {
      cls: 'muted',
      text: nested
        ? `One per line. Indent by ${OUTLINE_INDENT} spaces (or a tab) for each level: ${levels.join(' ▸ ')}.`
        : 'One per line.'
    })
    const area = body.createEl('textarea', {
      cls: 'zyx-paste',
      attr: {
        rows: '10',
        placeholder: nested ? `${levels[0]} 1\n    ${levels[1]} 1\n    ${levels[1]} 2\n${levels[0]} 2` : `${levels[0]} 1\n${levels[0]} 2\n${levels[0]} 3`
      }
    })
    const report = body.createDiv({ cls: 'zyx-report' })
    let parsed = parseOutline('', levels.length)
    // The component, not its element: Obsidian ignores clicks while the component
    // is disabled, whatever the element says (setting `buttonEl.disabled` left Add dead).
    let addBtn: ButtonComponent | null = null
    new Setting(body)
      .addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
      .addButton((b) => {
        addBtn = b
        b.setButtonText('Add').setCta().setDisabled(true).onClick(async () => {
          await this.store.mutate((root) => api.addColumnOutline(root, this.boardId, parsed.items))
          this.close()
        })
      })
    area.addEventListener('input', () => {
      parsed = parseOutline(area.value, levels.length)
      report.empty()
      if (parsed.errors.length) {
        const ul = report.createEl('ul', { cls: 'zyx-errors' })
        for (const err of parsed.errors) ul.createEl('li', { text: `Line ${err.line}: ${err.message}` })
      } else if (parsed.items.length) {
        const parts = parsed.counts.map((n, d) => (n ? `${n} ${n === 1 ? levels[d] : pluralize(levels[d])}` : '')).filter(Boolean)
        report.createEl('p', { text: `Will add ${parts.join(', ')}.` })
      }
      addBtn?.setDisabled(!(parsed.items.length > 0 && parsed.errors.length === 0))
    })
  }
  override onClose(): void {
    this.contentEl.empty()
  }
}

/**
 * A character's Born / Died as typed (#59): an ISO date (`1984-06-12`), a
 * Gregorian year with its era (`85000 BC`), or a year in one of the project's
 * calendars (`8325 VC`), always saved as Gregorian. Empty is fine.
 */
function lifeDateInput(text: string, calendars: readonly Calendar[]): { ok: true; value: string | undefined } | { ok: false; error: string } {
  const v = text.trim()
  if (!v) return { ok: true, value: undefined }
  if (isPartialDate(v)) return { ok: true, value: toPartialDate(v) }
  const r = parseYear(v, calendars)
  if (r.ok) return { ok: true, value: storeGregorian(r.value.astro, r.value.approx) }
  return { ok: false, error: 'Use a year or date: 1984, 1984-06, 1984-06-12, 85000 BC' + (calendars.length ? `, or a year in ${calendars.map((x) => x.short).join(', ')}.` : '.') }
}

/** What a Born / Died value is in every calendar, under the field (#59). */
function lifeDateDesc(value: string, calendars: readonly Calendar[]): string {
  // A date with its month or day shows them (#104); other calendars show the year.
  const span = cardSpan({ date: value }, calendars)
  if (!span) return ''
  const lines = spanLines(span, calendars)
  // Nothing to add for a plain date in a project with no calendars.
  if (lines.length < 2 && /^\d{4}(-\d{2}){0,2}$/.test(value)) return ''
  return `Saved as ${value}: ${lines.map((l) => l.text).join(' · ')}`
}

import { browser, expect } from '@wdio/globals'
import { command, freshStart, openBoard, zyxErrors } from '../helpers'

/** The project views other than the board each open from their command and draw something. */
describe('Project views', function () {
  before(async function () {
    await freshStart()
    await openBoard()
  })

  it('shows the characters view', async function () {
    await command('show-characters')
    const view = browser.$('.workspace-leaf.mod-active .zyx-plot')
    await expect(view.$('.entity-list')).toExist()
    await expect(view.$('.entity-list*=Jonathan Harker')).toExist()
  })

  it('shows the timeline view', async function () {
    await command('show-timeline')
    const view = browser.$('.workspace-leaf.mod-active .zyx-plot')
    await expect(view.$('.entity-list')).toExist()
  })

  it('shows the family tree', async function () {
    await command('show-family')
    const view = browser.$('.workspace-leaf.mod-active .family-view')
    await expect(view).toExist()
    // Dracula has families, so the tree draws people (not the empty state).
    await expect(view.$$('.name')).toBeElementsArrayOfSize({ gte: 2 })
  })

  it('opens project settings', async function () {
    await command('project-settings')
    await expect(browser.$('.modal-container')).toBeDisplayed()
    await browser.keys('Escape')
    await browser.$('.modal-container').waitForExist({ reverse: true })
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})

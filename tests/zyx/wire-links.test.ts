// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { wireLinks } from '../../src/plugin/notes'
import { installDomHelpers } from './obsidian-stub'

// Obsidian's Node.instanceOf, which wireLinks uses for popout windows (#51).
installDomHelpers()

/** A rendered note body, as Obsidian's renderer draws internal and external links. */
function body(): HTMLElement {
  const el = document.createElement('div')
  el.innerHTML =
    '<p>See <a class="internal-link" data-href="lucy-dies#The end" href="lucy-dies#The end"><span>Lucy</span></a>' +
    ' and <a class="external-link" href="https://example.com">a site</a>.</p>'
  document.body.append(el)
  return el
}

describe('wireLinks (Issue #3)', () => {
  it('a click on an internal link follows it, and stops the browser navigating', () => {
    const el = body()
    const calls: Array<[string, boolean]> = []
    wireLinks(el, (linktext, newTab) => calls.push([linktext, newTab]))
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    el.querySelector('a.internal-link span')!.dispatchEvent(event)
    expect(calls).toEqual([['lucy-dies#The end', false]])
    expect(event.defaultPrevented).toBe(true)
  })

  it('Ctrl + click and middle click open a new tab', () => {
    const el = body()
    const calls: Array<[string, boolean]> = []
    wireLinks(el, (linktext, newTab) => calls.push([linktext, newTab]))
    const link = el.querySelector('a.internal-link')!
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
    link.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))
    link.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 2 }))
    expect(calls).toEqual([
      ['lucy-dies#The end', true],
      ['lucy-dies#The end', true]
    ])
  })

  it('leaves external links and plain text alone', () => {
    const el = body()
    const calls: string[] = []
    wireLinks(el, (linktext) => calls.push(linktext))
    // Note whether wireLinks cancelled the click, then cancel it here so jsdom
    // doesn't try to navigate to the site.
    let prevented: boolean | null = null
    const record = (e: Event): void => {
      prevented = e.defaultPrevented
      e.preventDefault()
    }
    document.addEventListener('click', record)
    el.querySelector('a.external-link')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    document.removeEventListener('click', record)
    el.querySelector('p')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(calls).toEqual([])
    expect(prevented).toBe(false)
  })
})

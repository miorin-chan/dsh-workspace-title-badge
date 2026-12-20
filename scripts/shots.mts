import assert from 'node:assert/strict'
import { byLabel, bySel, byText, startDemoConversation, type Page, type Pilot } from '@miorin/dsh-plugin-shots'

const badge = bySel('[data-session-workspace-label]')
const action = bySel('[data-session-workspace-menu]')
const header = `(${badge})?.closest('[class*="headerActions"]')?.parentElement`
const breadcrumb = `(${header})?.querySelector('nav')`
const rename = byText('重命名', '[role="menuitem"]')
const menu = `(${rename})?.closest('[role="menu"]')`

async function showBadge(page: Page) {
  if (await page.eval(`Boolean(${badge})`)) return
  await startDemoConversation(page)
  assert.equal(await page.eval(`Boolean(${badge})`), false, 'Grouped sessions should not have a workspace badge')
  const options = byLabel('视图选项')
  assert.equal(typeof await page.click(options), 'object', 'Could not open sidebar view options')
  const flat = byText('单列表', '[role^="menuitem"]')
  await page.waitFor(`Boolean(${flat})`)
  assert.equal(typeof await page.click(flat), 'object', 'Could not switch to a flat session list')
  await page.waitFor(`(${badge})?.innerText.trim() === '演示工作区'`)
}

const pilot: Pilot = {
  scenes: [
    {
      id: 'entry',
      async capture(page) {
        await showBadge(page)
        const witness = await page.waitFor(`(() => {
          const badge = ${badge}
          const nav = (${header})?.querySelector('nav')
          const title = nav?.innerText.trim()
          const workspace = badge?.innerText.trim()
          const menuLabel = (${action})?.getAttribute('aria-label')
          if (title !== '发布前检查' || workspace !== '演示工作区' || !badge.querySelector('svg') || !menuLabel
            || nav.getBoundingClientRect().left >= badge.getBoundingClientRect().left) return false
          return { title, workspace, menuLabel }
        })()`)
        return { finder: header, frame: [breadcrumb, badge], padding: 8, witness }
      },
    },
    {
      id: 'main',
      async capture(page) {
        await showBadge(page)
        await page.hover(badge)
        await page.waitFor(`(() => { const button = ${action}; return button && getComputedStyle(button).opacity === '1' })()`)
        assert.equal(typeof await page.click(action), 'object', 'Could not open the header workspace menu')
        const witness = await page.waitFor(`(() => {
          const popup = ${menu}
          if (!popup || (${action})?.getAttribute('aria-expanded') !== 'true') return false
          const items = [...popup.querySelectorAll('[role="menuitem"]')].map(item => item.innerText.trim())
          if (!items.includes('重命名') || items.some(item => item.startsWith('删除'))) return false
          return { workspace: (${badge}).innerText.trim(), items }
        })()`)
        return { finder: menu, frame: [breadcrumb, badge, menu], padding: 10, witness }
      },
    },
  ],
}

export default pilot

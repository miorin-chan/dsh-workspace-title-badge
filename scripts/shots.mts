import assert from 'node:assert/strict'
import { byLabel, bySel, byText, fixtureText, startDemoConversation, workspaceName, type Page, type Pilot, type SceneContext } from '@miorin/dsh-plugin-shots'

const badge = bySel('[data-session-workspace-label]')
const action = bySel('[data-session-workspace-menu]')
const header = `(${badge})?.closest('[class*="headerActions"]')?.parentElement`
const breadcrumb = `(${header})?.querySelector('nav')`
const menuFor = (rename: string) => `(${byText(rename, '[role="menuitem"]')})?.closest('[role="menu"]')`

async function showBadge(page: Page, { locale, pick }: SceneContext) {
  if (await page.eval(`Boolean(${badge})`)) return
  await startDemoConversation(page, locale)
  assert.equal(await page.eval(`Boolean(${badge})`), false, 'Grouped sessions should not have a workspace badge')
  const options = byLabel(pick('视图选项', 'View options'))
  assert.equal(typeof await page.click(options), 'object', 'Could not open sidebar view options')
  const flat = byText(pick('单列表', 'In one list'), '[role^="menuitem"]')
  await page.waitFor(`Boolean(${flat})`)
  assert.equal(typeof await page.click(flat), 'object', 'Could not switch to a flat session list')
  await page.waitFor(`(${badge})?.innerText.trim() === ${JSON.stringify(workspaceName(locale))}`)
}

const pilot: Pilot = {
  locales: ['zh', 'en'],
  scenes: [
    {
      id: 'entry',
      async capture(page, context) {
        const { locale } = context
        await showBadge(page, context)
        const witness = await page.waitFor(`(() => {
          const badge = ${badge}
          const nav = (${header})?.querySelector('nav')
          const title = nav?.innerText.trim()
          const workspace = badge?.innerText.trim()
          const menuLabel = (${action})?.getAttribute('aria-label')
          if (title !== ${JSON.stringify(fixtureText(locale).title)} || workspace !== ${JSON.stringify(workspaceName(locale))} || !badge.querySelector('svg') || !menuLabel
            || nav.getBoundingClientRect().left >= badge.getBoundingClientRect().left) return false
          return { title, workspace, menuLabel }
        })()`)
        return { finder: header, frame: [breadcrumb, badge], padding: 8, witness }
      },
    },
    {
      id: 'main',
      async capture(page, context) {
        const rename = context.pick('重命名', 'Rename')
        const menu = menuFor(rename)
        await showBadge(page, context)
        await page.hover(badge)
        await page.waitFor(`(() => { const button = ${action}; return button && getComputedStyle(button).opacity === '1' })()`)
        assert.equal(typeof await page.click(action), 'object', 'Could not open the header workspace menu')
        const witness = await page.waitFor(`(() => {
          const popup = ${menu}
          if (!popup || (${action})?.getAttribute('aria-expanded') !== 'true') return false
          const items = [...popup.querySelectorAll('[role="menuitem"]')].map(item => item.innerText.trim())
          if (!items.includes(${JSON.stringify(rename)}) || items.some(item => item.startsWith(${JSON.stringify(context.pick('删除', 'Delete'))}))) return false
          return { workspace: (${badge}).innerText.trim(), items }
        })()`)
        return { finder: menu, frame: [breadcrumb, badge, menu], padding: 10, witness }
      },
    },
  ],
}

export default pilot

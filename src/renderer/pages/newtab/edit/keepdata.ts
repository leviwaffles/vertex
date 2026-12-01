// Removing the last Bible widget that shows some of your content asks whether to keep that content.
// Keeping is the default; "Delete" happens in main once Undo can no longer bring the widget back.
import { vx } from '../../../common/vx'
import { h } from '../../../common/dom'

/** Ask if needed. False: the removal was cancelled. */
export async function askKeepData(ids: string[]): Promise<boolean> {
  let what = ''
  try {
    what = await vx.invoke('bible.leaving', ids)
  } catch {
    return true // can't tell: keep everything
  }
  if (!what) return true
  return new Promise((resolve) => {
    const dlg = h('dialog.card.w-dialog', { 'aria-label': 'Keep your Bible data?' }) as HTMLDialogElement
    const done = (ok: boolean) => {
      resolve(ok)
      dlg.close()
    }
    const drop = async () => {
      await vx.invoke('bible.dropWith', ids).catch(() => undefined)
      done(true)
    }
    dlg.append(
      h(
        'div.add-form',
        h('h3', 'Keep your Bible data?'),
        h('p.wk-sub', `No other widget shows your ${what}. Kept, it comes back when you add the widget again. Deleting happens after 15 minutes, so you can still undo.`),
        h(
          'div.row',
          h('button.btn', { type: 'button', onclick: () => done(false) }, 'Cancel'),
          h('button.btn.danger', { type: 'button', onclick: drop }, 'Delete it too'),
          h('button.btn.primary', { type: 'button', autofocus: true, onclick: () => done(true) }, 'Keep')
        )
      )
    )
    dlg.addEventListener('close', () => {
      resolve(false)
      setTimeout(() => dlg.remove(), 0)
    })
    document.body.append(dlg)
    dlg.showModal()
  })
}

// Settings › Bible: how scripture looks everywhere, and export / import of your own Bible data.
import { vx } from '../../common/vx'
import { h } from '../../common/dom'
import { fillVerses, scriptureClass } from '../../common/scripture'
import { KIND_NAMES, BIBLE_KINDS, describeCounts } from '@shared/bible/userdata'
import { TRANSLATIONS, TRANSLATION_IDS, type BibleInfo } from '@shared/bible/types'
import { button, ctx, group, row, segmented, select, toast, toggle } from './controls'
import '../../common/scripture.css'

let info: BibleInfo | null = null
let offData: (() => void) | undefined

/** A verse in the chosen translation and look (John 8:12: words of Jesus and other words). */
function sample(): HTMLElement {
  const b = ctx.settings.bible
  const el = h('blockquote', { class: scriptureClass(b), 'aria-label': 'Sample: John chapter 8, verse 12' })
  const cite = h('p.muted.small', `John 8:12 · ${TRANSLATIONS[b.translation].short}`)
  void vx
    .invoke('bible.chapter', b.translation, 'John', 8)
    .then((c) => fillVerses(el, c.verses.slice(11, 12), b))
    .catch(() => (cite.textContent = 'The sample couldn’t be read.'))
  return h('div.pad', { dataset: { key: 'sample' } }, el, cite)
}

/** Merge or replace? Null: cancelled. */
function importDlg(found: string, skipped: number, mine: string): Promise<'merge' | 'replace' | null> {
  return new Promise((resolve) => {
    const dlg = h('dialog.card.dlg', { 'aria-label': 'Import Bible data' }) as HTMLDialogElement
    const done = (r: 'merge' | 'replace' | null) => {
      resolve(r)
      dlg.close()
    }
    dlg.append(
      h('h3', 'Import this Bible data?'),
      h('p.muted', `The file has ${found || 'nothing in it'}.${skipped ? ` ${skipped} ${skipped === 1 ? 'entry isn’t' : 'entries aren’t'} valid and will be left out.` : ''}`),
      h('p.muted', mine ? `You have ${mine}. Merge keeps both. Replace removes what you have now.` : 'You have no Bible data yet.'),
      h(
        'div.dlg-actions',
        h('button.btn', { onclick: () => done(null) }, 'Cancel'),
        mine ? h('button.btn.danger', { onclick: () => done('replace') }, 'Replace') : null,
        h('button.btn.primary', { onclick: () => done('merge'), autofocus: true }, mine ? 'Merge' : 'Import')
      )
    )
    dlg.addEventListener('close', () => {
      resolve(null)
      setTimeout(() => dlg.remove(), 0)
    })
    document.body.append(dlg)
    dlg.showModal()
  })
}

async function importData(): Promise<void> {
  try {
    const r = await vx.invoke('bible.importPick')
    if (!r) return
    const counts = await vx.invoke('bible.counts')
    const how = await importDlg(describeCounts(r.counts), r.skipped, counts ? describeCounts(counts) : '')
    if (!how) return
    const now = await vx.invoke('bible.importApply', r.token, how)
    toast(now ? `Imported. You now have ${now}.` : 'Imported')
  } catch (e) {
    toast(message(e))
  }
}

// "Error invoking remote method 'vx:invoke': Error: …" -> the message itself.
const message = (e: unknown) => (e as Error).message.replace(/^.*?Error: /, '')

export function bible(): HTMLElement {
  const b = ctx.settings.bible
  const red = row('Words of Jesus in red', toggle('bible.redLetter'), { key: 'red', help: 'Where the translation marks them (BSB, KJV and WEB do; ASV doesn’t).' })
  // (.row is a flex box, so the hidden attribute alone wouldn't hide it.)
  const showRed = (i: BibleInfo | null) => (red.style.display = i?.translations.find((t) => t.id === b.translation)?.redLetter ? '' : 'none')
  showRed(info)
  if (!info)
    void vx.invoke('bible.info').then((i) => {
      info = i
      showRed(i)
    })

  const counts = h('p.note', { 'aria-live': 'polite' })
  const exp = button('Export…', async () => {
    try {
      if (await vx.invoke('bible.export')) toast('Bible data saved')
    } catch (e) {
      toast(message(e))
    }
  }) as HTMLButtonElement
  const imp = button('Import…', importData) as HTMLButtonElement
  const count = async () => {
    const c = await vx.invoke('bible.counts')
    exp.disabled = imp.disabled = !c
    counts.textContent = c
      ? describeCounts(c) || `Nothing here yet. Your ${BIBLE_KINDS.map((k) => KIND_NAMES[k][1]).join(', ')} will be kept here.`
      : 'Bible data isn’t available in a private window.'
  }
  void count()
  offData?.()
  offData = vx.on('bibleData', () => {
    if (counts.isConnected) void count()
  })

  return h(
    'div',
    group(
      'Reading',
      'reading',
      row('Default translation', select('bible.translation', TRANSLATION_IDS.map((t) => ({ value: t, label: TRANSLATIONS[t].name }))), { key: 'translation', help: 'Widgets can choose their own.' }),
      row('“b” in the address bar', toggle('bible.keyword'), { key: 'keyword', help: 'Type b and a space, then a reference or words (b john 3:16), to search with Scripture Search on your new tab.' })
    ),
    group(
      'Scripture text',
      'text',
      row('Font', segmented('bible.font', [{ value: 'mono', label: 'Plex Mono' }, { value: 'serif', label: 'Plex Serif' }]), { key: 'font', help: 'For scripture only. Everything else stays in Plex Mono.' }),
      row('Verse numbers', segmented('bible.verseNumbers', [{ value: 'superscript', label: 'Raised' }, { value: 'inline', label: 'In line' }, { value: 'hidden', label: 'Hidden' }]), { key: 'numbers' }),
      red,
      sample()
    ),
    group(
      'Your Bible data',
      'data',
      counts,
      row('All of it, in one file', h('div.inline', exp, imp), { key: 'file', help: 'Highlights, notes, saved verses, prayers, reading plans and memory verses. They stay on this computer, and removing a widget keeps them. The full Vertex backup doesn’t include them.' })
    )
  )
}

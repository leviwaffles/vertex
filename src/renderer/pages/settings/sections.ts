// Every settings section. Each returns a fresh element built from the current settings.
import { vx } from '../../common/vx'
import { h, clear, debounce, syncRange } from '../../common/dom'
import { icons } from '../../common/icons'
import { BackgroundRenderer } from '../../common/background'
import { ctx, get, set, row, group, toggle, segmented, select, slider, textInput, colorPicker, button, toast, prompt, confirmDlg } from './controls'
import { ACTIONS, AI_MODELS, BUILTIN_THEMES, DEFAULT_BACKGROUND, DEFAULT_NEVER_SEND, PEEK_KEYS, SEARCH_ENGINES } from '@shared/defaults'
import { activeTheme, allPalettes, allThemes, findPalette, resolveTheme, activeBackground } from '@shared/theme'
import { ACCENT_ROLES, ROLE_LABELS, type AccentIndex, type LoginSummary, type ExtensionInfo, type BackgroundSettings, type ColorTokens, type Palette, type PermissionKind, type ShapeStyle, type SiteSettings, type Theme, type ToolbarButton } from '@shared/types'
import { encodeThemeCode, decodeThemeCode } from '@shared/themecode'
import { eventToShortcut, findConflicts, normalizeShortcut } from '@shared/shortcuts'
import { harmoniousAccents, oklchToHex, onColor } from '@shared/color'
import { HARMONIES, coolorsLink, generatePalette, parseColorList, type Harmony } from '@shared/palettegen'
import { mulberry32, uid } from '@shared/random'
import { cleanPalette, cleanTheme } from '@shared/settings'
import type { AiKeyStatus, ImportSource, SystemInfo, UpdateStatus } from '@shared/ipc'
import type { BoardsDoc } from '@shared/widgets/model'
import { PERMISSION_LABELS, widgetDef, type WidgetPermission } from '@shared/widgets/catalog'
import type { WidgetPermState } from '@shared/ipc'
import { glassGroup } from './glass'
import { uploadImage, wallpaperGroup } from './wallpaper'

export type Rerender = () => void
let rerender: Rerender = () => {}
export const setRerender = (fn: Rerender) => (rerender = fn)

// ---------------- helpers for forking built-ins ----------------
function globalPalette(): Palette {
  return findPalette(ctx.settings, ctx.settings.accents.activePaletteId)
}

async function editPalette(mut: (p: Palette) => Palette): Promise<void> {
  const s = ctx.settings
  const p = globalPalette()
  if (p.builtIn || !s.palettes.some((x) => x.id === p.id)) {
    const copy = mut({ ...p, id: uid('pal'), name: `${p.name} (custom)`, builtIn: undefined, roles: { ...p.roles }, accents: [...p.accents] as Palette['accents'], bgMix: [...p.bgMix] as Palette['bgMix'] })
    await set('palettes', [...s.palettes, copy])
    await set('accents.activePaletteId', copy.id)
  } else {
    await set('palettes', s.palettes.map((x) => (x.id === p.id ? mut({ ...x, roles: { ...x.roles }, accents: [...x.accents] as Palette['accents'], bgMix: [...x.bgMix] as Palette['bgMix'] }) : x)))
  }
}

async function editTheme(mut: (t: Theme) => Theme): Promise<void> {
  const s = ctx.settings
  const t = activeTheme(s)
  if (t.builtIn || !s.themes.some((x) => x.id === t.id)) {
    const copy = mut({ ...t, id: uid('th'), name: `${t.name} (custom)`, builtIn: undefined, light: { ...t.light }, dark: { ...t.dark } })
    await set('themes', [...s.themes, copy])
    await set('appearance.themeId', copy.id)
  } else {
    await set('themes', s.themes.map((x) => (x.id === t.id ? mut({ ...x, light: { ...x.light }, dark: { ...x.dark } }) : x)))
  }
}

function swatches(colors: string[], size = 14): HTMLElement {
  return h('span.mini-sw', ...colors.map((c) => h('i', { style: `background:${c};width:${size}px;height:${size}px` })))
}

function themeCard(t: Theme, activeId: string, dark: boolean): HTMLElement {
  const tok = dark ? t.dark : t.light
  const pal = findPalette(ctx.settings, t.paletteId)
  const card = h(
    `button.theme-card${t.id === activeId ? '.on' : ''}`,
    { title: `Apply ${t.name}`, onclick: () => vx.invoke('action.run', 'theme.apply', t.id) },
    h(
      'div.tc-prev',
      { style: `background:${tok.background};border-color:${tok.border}` },
      h('div.tc-bar', { style: `background:${tok.surface};border-color:${tok.border}` }, h('i', { style: `background:${pal.accents[0]}` })),
      h('div.tc-lines', h('i', { style: `background:${tok.text}` }), h('i', { style: `background:${tok.textSecondary};width:60%` })),
      h('div.tc-acc', ...pal.accents.map((c) => h('i', { style: `background:${c}` })))
    ),
    h('span.tc-name', t.name)
  )
  if (!t.builtIn) {
    card.append(
      h('span.tc-del', {
        title: 'Delete theme',
        html: icons.close,
        onclick: async (e: MouseEvent) => {
          e.stopPropagation()
          if (!(await confirmDlg('Delete theme?', `“${t.name}” will be removed.`, 'Delete', true))) return
          await set('themes', ctx.settings.themes.filter((x) => x.id !== t.id))
          if (ctx.settings.appearance.themeId === t.id) await set('appearance.themeId', 'paper')
        }
      })
    )
  }
  return card
}

function surpriseTheme(): void {
  const rand = mulberry32(Date.now() % 1e9)
  const hue = rand() * 360
  const accents = harmoniousAccents(rand)
  const L = (l: number, c: number, hh = hue) => oklchToHex({ l, c, h: hh })
  const light: ColorTokens = { background: L(0.985, 0.012), surface: L(0.998, 0.004), text: L(0.18, 0.02), textSecondary: L(0.48, 0.02), border: L(0.91, 0.015) }
  const dark: ColorTokens = { background: L(0.17, 0.012), surface: L(0.21, 0.014), text: L(0.93, 0.012), textSecondary: L(0.7, 0.015), border: L(0.29, 0.015) }
  const n = ctx.settings.themes.filter((t) => t.name.startsWith('Surprise')).length + 1
  const palette: Palette = { id: uid('pal'), name: `Surprise ${n}`, accents, mode: 'three', roles: { ...globalPalette().roles }, bgMix: [0.5, 0.3, 0.2] }
  const styles: ShapeStyle[] = ['vertices', 'circles', 'triangles', 'hexagons', 'arcs', 'blobs', 'dots', 'topo', 'mixed']
  const theme: Theme = { id: uid('th'), name: `Surprise ${n}`, light, dark, paletteId: palette.id, background: { style: styles[Math.floor(rand() * styles.length)], seed: Math.floor(rand() * 1e6) } }
  void (async () => {
    await set('palettes', [...ctx.settings.palettes, palette])
    await set('themes', [...ctx.settings.themes, theme])
    await vx.invoke('action.run', 'theme.apply', theme.id)
    toast(`Applied “${theme.name}” — saved in your themes`)
  })()
}

// ---------------- Appearance ----------------
export function appearance(): HTMLElement {
  const s = ctx.settings
  const t = activeTheme(s)
  const themesWrap = h('div.theme-grid', ...allThemes(s).map((x) => themeCard(x, s.appearance.themeId, resolveTheme(s, false).dark)))
  const tokenEditor = (mode: 'light' | 'dark') => {
    const tok = t[mode]
    const labels: [keyof ColorTokens, string][] = [['background', 'Background'], ['surface', 'Surface (cards, toolbar)'], ['text', 'Text'], ['textSecondary', 'Secondary text'], ['border', 'Borders']]
    return h(
      'div.tokens',
      h('h4', mode === 'light' ? 'Light' : 'Dark'),
      ...labels.map(([k, label]) =>
        row(label, colorPicker(tok[k], (c) => void editTheme((th) => ({ ...th, [mode]: { ...th[mode], [k]: c } })), { swatches: false }))
      )
    )
  }
  const codeOut = h('input.input', { readonly: true, placeholder: 'Click “Copy code” to generate', style: 'flex:1' }) as HTMLInputElement
  const codeIn = h('input.input', { placeholder: 'Paste a theme code (VX1-…)', style: 'flex:1' }) as HTMLInputElement
  return h(
    'div',
    group(
      'Mode',
      'mode',
      row('Light or dark', segmented('appearance.mode', [{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'auto', label: 'Auto' }, { value: 'scheduled', label: 'Scheduled' }]), { help: 'Auto follows Windows. Scheduled switches at the times below.' }),
      s.appearance.mode === 'scheduled'
        ? row('Dark from / light from', h('div.inline', h('input.input', { type: 'time', value: s.appearance.darkFrom, onchange: (e: Event) => set('appearance.darkFrom', (e.target as HTMLInputElement).value) }), h('span.muted', 'to'), h('input.input', { type: 'time', value: s.appearance.lightFrom, onchange: (e: Event) => set('appearance.lightFrom', (e.target as HTMLInputElement).value) })))
        : null
    ),
    group(
      'Themes',
      'themes',
      h('div.pad', themesWrap),
      row(
        'Make it yours',
        h(
          'div.inline',
          button('Surprise me', surpriseTheme),
          button('Save current as theme', async () => {
            const name = await prompt('Name this theme', `${t.name} copy`)
            if (!name) return
            const copy: Theme = { ...t, id: uid('th'), name, builtIn: undefined, paletteId: s.accents.activePaletteId, background: { ...s.background } }
            await set('themes', [...ctx.settings.themes, copy])
            await set('appearance.themeId', copy.id)
            toast('Theme saved')
          }),
          button('Export JSON', async () => {
            const json = JSON.stringify({ vertexTheme: 1, theme: t, palette: globalPalette(), background: s.background }, null, 2)
            if (await vx.invoke('file.saveJson', `${t.name}.vertex-theme.json`, json)) toast('Theme exported')
          }),
          button('Import JSON', async () => {
            const text = await vx.invoke('file.openJson')
            if (!text) return
            try {
              const raw = JSON.parse(text)
              const th = cleanTheme(raw.theme)
              const pal = raw.palette ? cleanPalette(raw.palette) : null
              if (!th) throw new Error()
              await importBundle(th, pal, raw.background)
            } catch {
              toast('That file isn’t a Vertex theme')
            }
          })
        ),
        { key: 'surprise' }
      )
    ),
    group('Theme colors', 'tokens', h('p.note', t.builtIn ? `Editing a built-in theme saves your changes as a new custom theme.` : `Editing “${t.name}”.`), h('div.token-cols', tokenEditor('light'), tokenEditor('dark'))),
    t.builtIn ? null : themeBoardGroup(t),
    group(
      'Share',
      'themecode',
      row(
        'Theme code',
        h(
          'div.inline.grow',
          codeOut,
          button('Copy code', async () => {
            const code = await encodeThemeCode({ theme: t, palette: globalPalette(), background: s.background })
            codeOut.value = code
            await navigator.clipboard.writeText(code).catch(() => {})
            toast('Theme code copied')
          })
        ),
        { help: 'A short string with your colors, accents and background. Anyone can paste it into Vertex.' }
      ),
      row(
        'Load a code',
        h(
          'div.inline.grow',
          codeIn,
          button('Load', async () => {
            try {
              const b = await decodeThemeCode(codeIn.value)
              await importBundle(b.theme, b.palette, b.background)
              codeIn.value = ''
            } catch (e) {
              toast((e as Error).message)
            }
          })
        )
      )
    ),
    group(
      'Text',
      'font',
      row('UI scale', slider('appearance.uiScale', 0.8, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`, { onRelease: true }), { help: 'Scales tabs, toolbars, menus and Vertex pages. Applies when you let go.' }),
      row('Font', segmented('appearance.font', [{ value: 'system', label: 'System (Segoe UI)' }, { value: 'plex', label: 'IBM Plex Mono' }]), { help: 'Used for tabs, menus, settings and the AI panel. The new tab clock and code always use IBM Plex Mono.' }),
      row('Font weight', segmented('appearance.fontWeight', [{ value: 300, label: 'Light' }, { value: 400, label: 'Regular' }, { value: 500, label: 'Medium' }]))
    ),
    group('Motion', 'motion', row('Reduce motion', segmented('appearance.reduceMotion', [{ value: 'system', label: 'Follow Windows' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]))),
    group(
      'Reader mode',
      'reader',
      row('Font', segmented('reader.font', [{ value: 'serif', label: 'Serif' }, { value: 'sans', label: 'Sans' }, { value: 'mono', label: 'Plex Mono' }]), { help: 'Reader mode (F9) shows just the article, in your theme.' }),
      row('Text size', slider('reader.size', 14, 26, 1, (v) => `${v}px`)),
      row('Line width', segmented('reader.width', [{ value: 'narrow', label: 'Narrow' }, { value: 'medium', label: 'Medium' }, { value: 'wide', label: 'Wide' }]))
    ),
    group(
      'Window',
      'titlebar',
      row('Title bar buttons', segmented('appearance.titleBarButtons', [{ value: 'native', label: 'Native (snap layouts)' }, { value: 'custom', label: 'Custom' }]), {
        help: 'Native buttons are recolored to match your theme and keep the Windows 11 snap layout menu on hover. Custom buttons are fully Vertex-styled; use Win+Z for snap layouts.'
      })
    ),
    group('Custom CSS', 'customcss', h('div.pad', cssEditor()))
  )
}

async function importBundle(theme: Theme, palette: Palette | null, background?: Partial<BackgroundSettings>): Promise<void> {
  const s = ctx.settings
  const pal = palette ? { ...palette, id: uid('pal'), builtIn: undefined } : null
  const th: Theme = { ...theme, id: uid('th'), builtIn: undefined, paletteId: pal?.id ?? theme.paletteId, background: background ?? theme.background }
  if (pal) await set('palettes', [...s.palettes, pal])
  await set('themes', [...ctx.settings.themes, th])
  await vx.invoke('action.run', 'theme.apply', th.id)
  toast(`Loaded “${th.name}”`)
}

function cssEditor(): HTMLElement {
  const host = h('div.css-editor')
  const status = h('span.muted', { style: 'font-size:12px' }, 'Applies live to tabs, toolbars, menus and Vertex pages.')
  const save = debounce((v: string) => set('appearance.customCss', v), 300)
  void Promise.all([import('codemirror'), import('@codemirror/lang-css'), import('@codemirror/view')]).then(([cm, css, view]) => {
    const ed = new cm.EditorView({
      doc: get<string>('appearance.customCss'),
      extensions: [
        cm.basicSetup,
        css.css(),
        view.EditorView.updateListener.of((u) => u.docChanged && save(u.state.doc.toString())),
        view.EditorView.theme({ '&': { fontFamily: 'IBM Plex Mono', fontSize: '12.5px', background: 'var(--surface)', color: 'var(--text)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }, '.cm-gutters': { background: 'var(--bg)', color: 'var(--text-2)', border: '0' }, '.cm-content': { caretColor: 'var(--text)', minHeight: '160px' }, '.cm-activeLine': { background: 'var(--hover)' }, '.cm-activeLineGutter': { background: 'var(--hover)' } })
      ],
      parent: host
    })
    host.append(
      h(
        'div.inline',
        { style: 'margin-top:8px' },
        status,
        h('div', { style: 'flex:1' }),
        button('Reset CSS', () => {
          ed.dispatch({ changes: { from: 0, to: ed.state.doc.length, insert: '' } })
          void set('appearance.customCss', '')
        })
      )
    )
  })
  return host
}

// ---------------- Accents ----------------
export function accents(): HTMLElement {
  const s = ctx.settings
  const p = globalPalette()
  const single = p.mode === 'single'
  const accentRow = (i: 0 | 1 | 2) =>
    row(`Accent ${i + 1}`, colorPicker(p.accents[i], (c) => void editPalette((x) => ({ ...x, accents: x.accents.map((a, k) => (k === i ? c : a)) as Palette['accents'] }))), { stack: true })
  const roleRows = ACCENT_ROLES.map((r) =>
    row(
      ROLE_LABELS[r],
      h(
        'div.role-pick',
        ...([1, 2, 3] as AccentIndex[]).map((n) =>
          h(`button.role-sw${p.roles[r] === n && !single ? '.on' : ''}`, {
            style: `--c:${p.accents[n - 1]}`,
            disabled: single && n !== 1,
            title: `Accent ${n}`,
            'aria-label': `${ROLE_LABELS[r]}: accent ${n}`,
            onclick: () => editPalette((x) => ({ ...x, roles: { ...x.roles, [r]: n } }))
          }, String(n))
        )
      )
    )
  )
  const mixRow = (i: 0 | 1 | 2) => {
    const input = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(p.bgMix[i]) }) as HTMLInputElement
    const out = h('span.val', `${Math.round(p.bgMix[i] * 100)}%`)
    input.style.setProperty('--fill', `${p.bgMix[i] * 100}%`)
    input.addEventListener('input', () => {
      input.style.setProperty('--fill', `${Number(input.value) * 100}%`)
      out.textContent = `${Math.round(Number(input.value) * 100)}%`
    })
    input.addEventListener('change', () => editPalette((x) => ({ ...x, bgMix: x.bgMix.map((m, k) => (k === i ? Number(input.value) : m)) as Palette['bgMix'] })))
    return row(`Accent ${i + 1} in shapes`, h('div.slider', h('span.dotc', { style: `background:${p.accents[i]}` }), input, out))
  }
  const preset = (label: string, mix: [number, number, number]) => button(label, () => editPalette((x) => ({ ...x, bgMix: mix })), 'small')
  return h(
    'div',
    group(
      'Accent mode',
      'mode',
      row('Accents', h('div.seg', ...(['single', 'three'] as const).map((m) => h(`button${p.mode === m ? '.on' : ''}`, { onclick: () => editPalette((x) => ({ ...x, mode: m })) }, m === 'single' ? 'Single accent' : 'Three accents'))), {
        help: 'Single: Accent 1 is used everywhere. Three: assign an accent to each role below.'
      }),
      row('Palette in use', h('span', h('b', p.name), ' ', swatches(p.accents)))
    ),
    group(
      'Palette generator',
      'generator',
      h('p.note', 'Press Space for new colors that go together. Lock the ones you like, then Apply. You can also paste a coolors.co link.'),
      h('div.pad', paletteGenerator(p))
    ),
    group('Accent colors', 'colors', accentRow(0), single ? null : accentRow(1), single ? null : accentRow(2)),
    group('Accent roles', 'roles', single ? h('p.note', 'Switch to “Three accents” to assign accents to roles.') : null, ...roleRows),
    group(
      'Geometric background shapes',
      'shapes',
      h('p.note', 'How much of each accent appears in the new tab background.'),
      mixRow(0),
      single ? null : mixRow(1),
      single ? null : mixRow(2),
      single ? null : row('Presets', h('div.inline', preset('1 only', [1, 0, 0]), preset('2 only', [0, 1, 0]), preset('3 only', [0, 0, 1]), preset('Even mix', [1, 1, 1])))
    ),
    group(
      'Palettes',
      'palettes',
      h('div.pal-list', ...allPalettes(s).map((x) => paletteRow(x, x.id === s.accents.activePaletteId))),
      row(
        'Manage',
        h(
          'div.inline',
          button('Save current as palette', async () => {
            const name = await prompt('Name this palette', `${p.name} copy`)
            if (!name) return
            const copy = { ...p, id: uid('pal'), name, builtIn: undefined }
            await set('palettes', [...ctx.settings.palettes, copy])
            await set('accents.activePaletteId', copy.id)
          }),
          button('Export', async () => {
            if (await vx.invoke('file.saveJson', `${p.name}.vertex-palette.json`, JSON.stringify({ vertexPalette: 1, palette: p }, null, 2))) toast('Palette exported')
          }),
          button('Import', async () => {
            const text = await vx.invoke('file.openJson')
            if (!text) return
            try {
              const pal = cleanPalette(JSON.parse(text).palette ?? JSON.parse(text))
              if (!pal) throw new Error()
              const copy = { ...pal, id: uid('pal'), builtIn: undefined }
              await set('palettes', [...ctx.settings.palettes, copy])
              await set('accents.activePaletteId', copy.id)
              toast(`Imported “${copy.name}”`)
            } catch {
              toast('That file isn’t a Vertex palette')
            }
          })
        )
      )
    ),
    group('Dark mode', 'contrast', row('Adjust accents for contrast in dark mode', toggle('accents.adjustDarkContrast'), { help: 'Lightens very dark accents (like navy) just enough to stay readable on dark backgrounds.' }))
  )
}

// ---------------- Palette generator ----------------
// Kept outside the section so it survives the re-render that follows every settings change.
const gen = {
  colors: [] as string[],
  locked: [false, false, false],
  harmony: 'auto' as Harmony,
  history: [] as string[][],
  selected: 0,
  extras: [] as string[],
  fromPalette: '' // palette id the colors were loaded from
}
let genHost: HTMLElement | null = null
let genDraw: (() => void) | null = null

function generateNow(): void {
  gen.history.push([...gen.colors])
  if (gen.history.length > 50) gen.history.shift()
  gen.colors = generatePalette(Math.random, gen.harmony, gen.colors, gen.locked)
  genDraw?.()
}

document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.ctrlKey || e.altKey || e.metaKey || !genHost?.isConnected) return
  if ((e.target as Element).closest('input, textarea, select, [contenteditable]')) return
  e.preventDefault() // also stops a focused button from clicking a second time
  if (!e.repeat) generateNow()
})

function paletteGenerator(p: Palette): HTMLElement {
  if (gen.fromPalette !== p.id || gen.colors.length !== 3) {
    gen.colors = [...p.accents]
    gen.fromPalette = p.id
    gen.history = []
  }
  const host = h('div.gen')
  genHost = host
  const draw = () => {
    const changed = gen.colors.some((c, i) => c.toUpperCase() !== p.accents[i].toUpperCase())
    const cols = h(
      'div.gen-cols',
      ...gen.colors.map((c, i) => {
        const fg = onColor(c)
        const picker = h('input', { type: 'color', value: c.length === 7 ? c.toLowerCase() : '#000000', 'aria-label': `Pick accent ${i + 1}` }) as HTMLInputElement
        picker.addEventListener('input', () => {
          gen.colors[i] = picker.value.toUpperCase()
          col.style.background = gen.colors[i]
          hex.textContent = gen.colors[i]
        })
        picker.addEventListener('change', () => draw())
        const hex = h('label.gen-hex', { title: 'Pick a color' }, c.toUpperCase(), picker)
        const col = h(
          `div.gen-col${gen.selected === i ? '.sel' : ''}${gen.locked[i] ? '.locked' : ''}`,
          { style: `background:${c};color:${fg}`, onclick: (e: MouseEvent) => {
            if ((e.target as Element).closest('button, label')) return
            gen.selected = i
            draw()
          } },
          h('span.gen-label', `Accent ${i + 1}`),
          hex,
          h(
            'div.gen-acts',
            h('button.gen-btn', {
              title: gen.locked[i] ? 'Unlock: let Generate change this color' : 'Lock: keep this color when generating',
              'aria-pressed': String(gen.locked[i]),
              html: gen.locked[i] ? icons.lock : icons.unlock,
              onclick: () => {
                gen.locked[i] = !gen.locked[i]
                draw()
              }
            }),
            h('button.gen-btn', {
              title: 'Copy hex',
              html: icons.copy,
              onclick: async () => {
                await navigator.clipboard.writeText(gen.colors[i]).catch(() => {})
                toast(`Copied ${gen.colors[i]}`)
              }
            })
          )
        )
        return col
      })
    )
    const harmony = h('select.input', { 'aria-label': 'Color harmony', onchange: (e: Event) => (gen.harmony = (e.target as HTMLSelectElement).value as Harmony) }, ...HARMONIES.map((x) => h('option', { value: x.id, selected: x.id === gen.harmony }, x.label))) as HTMLSelectElement
    const paste = h('input.input', { placeholder: 'Paste a coolors.co link or hex codes', 'aria-label': 'Paste colors' }) as HTMLInputElement
    const takePaste = () => {
      const found = parseColorList(paste.value)
      if (!found.length) {
        if (paste.value.trim()) toast('No colors found in that text')
        return
      }
      gen.history.push([...gen.colors])
      // Fill unlocked slots in order; anything left over becomes a chip you can swap in.
      const queue = [...found]
      gen.colors = gen.colors.map((c, i) => (gen.locked[i] ? c : queue.shift() ?? c))
      gen.extras = found
      paste.value = ''
      draw()
    }
    paste.addEventListener('paste', () => setTimeout(takePaste, 0))
    paste.addEventListener('keydown', (e) => e.key === 'Enter' && takePaste())
    host.replaceChildren(
      cols,
      h(
        'div.gen-bar',
        h('button.btn.primary', { onclick: generateNow, title: 'Generate (Space)' }, h('span', { html: icons.shuffle, style: 'width:14px;display:grid' }), 'Generate'),
        h('span.gen-hint', 'or press Space'),
        harmony,
        h('button.icon-btn', {
          title: 'Undo',
          'aria-label': 'Undo',
          html: icons.undo,
          disabled: !gen.history.length,
          onclick: () => {
            const last = gen.history.pop()
            if (last) gen.colors = last
            draw()
          }
        }),
        h('div', { style: 'flex:1' }),
        changed ? h('button.btn.small.ghost', { onclick: () => ((gen.history.push([...gen.colors]), (gen.colors = [...p.accents])), draw()) }, 'Reset') : null,
        h('button.btn.small', {
          onclick: async () => {
            const name = await prompt('Name this palette', 'Generated')
            if (!name) return
            const copy: Palette = { ...p, id: uid('pal'), name, builtIn: undefined, roles: { ...p.roles }, bgMix: [...p.bgMix] as Palette['bgMix'], accents: [...gen.colors] as Palette['accents'] }
            await set('palettes', [...ctx.settings.palettes, copy])
            gen.fromPalette = copy.id
            await set('accents.activePaletteId', copy.id)
            toast(`Saved “${name}”`)
          }
        }, 'Save as new'),
        h('button.btn.small.primary', {
          disabled: !changed,
          onclick: async () => {
            const colors = [...gen.colors] as Palette['accents']
            await editPalette((x) => ({ ...x, accents: colors }))
            // editPalette may have forked a starter palette into a new one; follow it.
            gen.fromPalette = ctx.settings.accents.activePaletteId
            toast('Accents applied')
          }
        }, 'Apply')
      ),
      h(
        'div.gen-paste',
        paste,
        h('button.btn.small', { onclick: takePaste }, 'Use'),
        h('a', { href: coolorsLink(gen.colors), target: '_blank', title: 'Open these colors on coolors.co' }, 'Open on coolors.co')
      ),
      gen.extras.length
        ? h(
            'div.gen-extras',
            h('span.muted', `Pasted colors: click one to put it in Accent ${gen.selected + 1}`),
            ...gen.extras.map((c) =>
              h('button.gen-chip', {
                style: `background:${c}`,
                title: c,
                'aria-label': `Use ${c}`,
                onclick: () => {
                  gen.history.push([...gen.colors])
                  gen.colors[gen.selected] = c
                  gen.selected = (gen.selected + 1) % 3
                  draw()
                }
              })
            ),
            h('button.btn.small.ghost', { onclick: () => ((gen.extras = []), draw()) }, 'Clear')
          )
        : ''
    )
  }
  genDraw = draw
  draw()
  return host
}

function paletteRow(p: Palette, on: boolean): HTMLElement {
  const el = h(`div.pal-row${on ? '.on' : ''}`, swatches(p.accents, 18), h('span.pal-name', p.name, p.builtIn ? h('span.muted', ' · starter') : null), h('div', { style: 'flex:1' }))
  if (!on) el.append(button('Use', () => set('accents.activePaletteId', p.id), 'small'))
  else el.append(h('span.badge-on', 'In use'))
  if (!p.builtIn) {
    el.append(
      h('button.icon-btn', {
        title: 'Rename',
        html: icons.settings,
        onclick: async () => {
          const name = await prompt('Rename palette', p.name)
          if (name) await set('palettes', ctx.settings.palettes.map((x) => (x.id === p.id ? { ...x, name } : x)))
        }
      }),
      h('button.icon-btn', {
        title: 'Delete',
        html: icons.trash,
        onclick: async () => {
          if (!(await confirmDlg('Delete palette?', `“${p.name}” will be removed.`, 'Delete', true))) return
          if (on) await set('accents.activePaletteId', 'vertex')
          await set('palettes', ctx.settings.palettes.filter((x) => x.id !== p.id))
        }
      })
    )
  }
  return el
}

// ---------------- Background ----------------
const STYLES: { id: ShapeStyle; label: string }[] = [
  { id: 'vertices', label: 'Vertices' },
  { id: 'circles', label: 'Circles' },
  { id: 'triangles', label: 'Triangles' },
  { id: 'hexagons', label: 'Hexagons' },
  { id: 'squares', label: 'Squares' },
  { id: 'lines', label: 'Lines' },
  { id: 'arcs', label: 'Arcs' },
  { id: 'blobs', label: 'Soft blobs' },
  { id: 'dots', label: 'Dot grid' },
  { id: 'topo', label: 'Topographic' },
  { id: 'mixed', label: 'Mixed' }
]

const thumbRenderers: BackgroundRenderer[] = []

/** The new tab page fills the same tab area as this page, so this is its size. */
export function newTabSize(): { w: number; h: number } {
  return { w: Math.max(640, window.innerWidth), h: Math.max(400, window.innerHeight) }
}

function bgThumb(bg: BackgroundSettings): HTMLCanvasElement {
  const c = h('canvas.thumb') as HTMLCanvasElement
  const r = new BackgroundRenderer(c)
  // A miniature of your real new tab page in this style (same size and seed, scaled down).
  r.virtualSize = newTabSize()
  r.reduceMotion = true
  const theme = resolveTheme(ctx.settings, matchMedia('(prefers-color-scheme: dark)').matches)
  requestAnimationFrame(() => r.update({ ...bg, animate: false }, { accents: theme.accents.accents, mix: theme.accents.bgMix, dark: theme.dark, bg: theme.tokens.background }))
  thumbRenderers.push(r)
  return c
}

export function background(): HTMLElement {
  thumbRenderers.splice(0).forEach((r) => r.destroy())
  const s = ctx.settings
  const bg = s.background
  const b = (k: keyof BackgroundSettings) => `background.${k}`
  const pct = (v: number) => `${Math.round(v * 100)}%`
  const px = (v: number) => `${v}px`
  const styleGrid = h(
    'div.style-grid',
    ...STYLES.map((st) =>
      h(`button.style-card${bg.style === st.id && bg.kind === 'generated' ? '.on' : ''}`, { onclick: async () => {
        await set('background', { ...ctx.settings.background, style: st.id, kind: 'generated' })
      } }, bgThumb({ ...bg, style: st.id, kind: 'generated' }), h('span', st.label))
    )
  )
  const seedInput = h('input.input', { type: 'number', value: String(bg.seed), style: 'width:120px' }) as HTMLInputElement
  seedInput.addEventListener('change', () => set('background.seed', Math.max(0, Math.floor(Number(seedInput.value) || 0))))
  const favs = h(
    'div.fav-grid',
    ...s.backgroundFavorites.map((f) =>
      h(
        'div.fav',
        h('button.fav-apply', { title: `Apply ${f.name}`, onclick: () => set('background', { ...f.settings }) }, bgThumb(f.settings), h('span', f.name)),
        h('button.icon-btn.fav-del', { title: 'Remove', html: icons.close, onclick: () => set('backgroundFavorites', ctx.settings.backgroundFavorites.filter((x) => x.id !== f.id)) })
      )
    )
  )
  return h(
    'div',
    wallpaperGroup(),
    group('Style', 'style', h('div.pad', styleGrid), row('Shape color', segmented('background.colorMode', [{ value: 'accents', label: 'My accents' }, { value: 'white', label: 'White' }]), { help: 'Which accents and how much of each is set under Accents → Geometric background shapes.' })),
    group(
      'Shape',
      'sliders',
      row('Density', slider(b('density'), 0, 1, 0.01, pct)),
      row('Smallest size', slider(b('sizeMin'), 4, 120, 1, px)),
      row('Largest size', slider(b('sizeMax'), 4, 240, 1, px)),
      row('Rotation', slider(b('rotation'), 0, 180, 1, (v) => `±${v}°`)),
      row('Faintest', slider(b('intensityMin'), 0.05, 1, 0.01, pct)),
      row('Strongest', slider(b('intensityMax'), 0.05, 1, 0.01, pct)),
      row('Blur', slider(b('blur'), 0, 24, 1, px)),
      row('Spacing', slider(b('spacing'), 0, 1, 0.01, pct)),
      bg.style === 'vertices' ? row('Connection distance', slider(b('connectDistance'), 40, 320, 1, px)) : null,
      row('Line thickness', slider(b('lineWidth'), 0.5, 4, 0.1, (v) => `${v.toFixed(1)}px`)),
      row('Reset shape', button('Defaults', () => set('background', { ...DEFAULT_BACKGROUND, style: bg.style, seed: bg.seed, imagePath: bg.imagePath, kind: bg.kind }), 'small'))
    ),
    group(
      'Seed',
      'seed',
      row('Seed', h('div.inline', seedInput, button('Reshuffle', () => set('background.seed', Math.floor(Math.random() * 1_000_000))), button('♥ Save to favorites', async () => {
        const name = await prompt('Name this background', `${STYLES.find((x) => x.id === bg.style)?.label} ${bg.seed}`)
        if (name) await set('backgroundFavorites', [...ctx.settings.backgroundFavorites, { id: uid('fav'), name, settings: { ...ctx.settings.background } }])
      })), { help: 'The same seed always draws the same picture.' }),
      row('New background every day', toggle('background.daily'))
    ),
    s.backgroundFavorites.length ? group('Favorites', 'favorites', h('div.pad', favs)) : null,
    group('Motion', 'animate', row('Slow drift animation', toggle('background.animate'), { help: 'Vertices drift gently; connections form and fade as they move. Paused when reduce motion is on.' })),
    group(
      'Your own image',
      'image',
      row(
        'Image',
        h(
          'div.inline',
          button('Upload image…', uploadImage),
          bg.kind === 'image' ? button('Use generated background', () => set('background.kind', 'generated')) : null,
          bg.imagePath && bg.kind !== 'image' ? button('Use uploaded image', () => set('background.kind', 'image')) : null
        )
      ),
      row('Filter', segmented('background.imageFilter', [{ value: 'none', label: 'None' }, { value: 'tint', label: 'Accent tint' }, { value: 'duotone', label: 'Duotone' }])),
      row('Filter strength', slider(b('imageFilterStrength'), 0, 1, 0.01, pct))
    )
  )
}

// ---------------- Layout ----------------
const TOOLBAR_LABELS: Record<ToolbarButton, string> = {
  back: 'Back', forward: 'Forward', reload: 'Reload', home: 'Home', address: 'Address bar', bookmark: 'Bookmarks', downloads: 'Downloads', adblock: 'Ad blocker', split: 'Split view', workspaces: 'Workspaces', zen: 'Zen mode', settings: 'Settings', menu: 'Menu', ai: 'AI panel'
}

function toolbarEditor(): HTMLElement {
  const cur = [...ctx.settings.layout.toolbar]
  const all = Object.keys(TOOLBAR_LABELS) as ToolbarButton[]
  const used = h('div.tb-list', { 'aria-label': 'In the toolbar' })
  const avail = h('div.tb-list.avail', { 'aria-label': 'Available' })
  let drag: ToolbarButton | null = null
  const save = (list: ToolbarButton[]) => set('layout.toolbar', list.includes('address') ? list : [...list, 'address'])
  const chip = (b: ToolbarButton, inUse: boolean) => {
    const el = h(`div.tb-chip${b === 'address' ? '.wide' : ''}`, { draggable: 'true', title: inUse ? 'Drag to reorder · double-click to remove' : 'Drag into the toolbar · double-click to add' }, h('span', { html: icons.drag, style: 'width:14px;display:grid;opacity:.5' }), TOOLBAR_LABELS[b])
    el.addEventListener('dragstart', (e) => {
      drag = b
      e.dataTransfer!.effectAllowed = 'move'
    })
    el.addEventListener('dblclick', () => {
      if (b === 'address') return
      save(inUse ? cur.filter((x) => x !== b) : [...cur, b])
    })
    if (inUse) {
      el.addEventListener('dragover', (e) => {
        e.preventDefault()
        el.classList.add('drop')
      })
      el.addEventListener('dragleave', () => el.classList.remove('drop'))
      el.addEventListener('drop', (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (!drag) return
        const list = cur.filter((x) => x !== drag)
        list.splice(list.indexOf(b), 0, drag)
        save(list)
      })
    }
    return el
  }
  cur.forEach((b) => used.append(chip(b, true)))
  all.filter((b) => !cur.includes(b)).forEach((b) => avail.append(chip(b, false)))
  used.addEventListener('dragover', (e) => e.preventDefault())
  used.addEventListener('drop', (e) => {
    e.preventDefault()
    if (drag && !cur.includes(drag)) save([...cur, drag])
  })
  avail.addEventListener('dragover', (e) => e.preventDefault())
  avail.addEventListener('drop', (e) => {
    e.preventDefault()
    if (drag && drag !== 'address') save(cur.filter((x) => x !== drag))
  })
  return h('div.tb-editor', h('div.muted.small', 'In the toolbar'), used, h('div.muted.small', 'Available'), avail)
}

export function layout(): HTMLElement {
  return h(
    'div',
    group(
      'Tabs',
      'tabs',
      row('Tab position', segmented('layout.tabPosition', [{ value: 'top', label: 'Top' }, { value: 'left', label: 'Left sidebar' }, { value: 'right', label: 'Right sidebar' }, { value: 'hidden', label: 'Hidden' }]), { help: 'Hidden shows the tabs when you hover over the title bar.' }),
      row('Hover previews', toggle('advanced.hoverPreviews'))
    ),
    group('Address bar', 'address', row('Address bar position', segmented('layout.addressBar', [{ value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }, { value: 'merged', label: 'Merged with tabs' }]))),
    group(
      'Shape',
      'shape',
      row('Density', segmented('layout.density', [{ value: 'compact', label: 'Compact' }, { value: 'comfortable', label: 'Comfortable' }, { value: 'spacious', label: 'Spacious' }]), { key: 'density' }),
      row('Corner radius', slider('layout.radius', 0, 20, 1, (v) => `${v}px`)),
      row('Elevation', slider('layout.elevation', 0, 4, 1, (v) => ['None', 'Subtle', 'Soft', 'Medium', 'Strong'][v]))
    ),
    group('Toolbar', 'toolbar', h('div.pad', toolbarEditor()), row('Bookmarks bar', toggle('layout.bookmarksBar'), { key: 'bookmarksbar' })),
    group('Site icons', 'icons', row('Themed site icons', toggle('icons.themed'), { help: 'Redraws site icons as monochrome glyphs in your “Themed site icons” accent, like themed app icons. Keep a site’s original icon under Advanced → Site settings.' }))
  )
}

// ---------------- Workspaces ----------------
export function workspaces(): HTMLElement {
  const s = ctx.settings
  const pals = [{ value: '', label: 'Use global palette' }, ...allPalettes(s).map((p) => ({ value: p.id, label: p.name }))]
  const list = s.workspaces.map((w, i) => {
    const name = h('input.input', { value: w.name, style: 'width:180px' }) as HTMLInputElement
    name.addEventListener('change', () => set('workspaces', ctx.settings.workspaces.map((x) => (x.id === w.id ? { ...x, name: name.value.trim() || x.name } : x))))
    const pal = h('select.input', ...pals.map((o) => h('option', { value: o.value }, o.label))) as HTMLSelectElement
    pal.value = w.paletteId ?? ''
    pal.addEventListener('change', () => set('workspaces', ctx.settings.workspaces.map((x) => (x.id === w.id ? { ...x, paletteId: pal.value || undefined } : x))))
    const bgSel = h('select.input', h('option', { value: '' }, 'Use global background'), ...STYLES.map((st) => h('option', { value: st.id }, st.label))) as HTMLSelectElement
    bgSel.value = w.background?.style ?? ''
    bgSel.addEventListener('change', () =>
      set('workspaces', ctx.settings.workspaces.map((x) => (x.id === w.id ? { ...x, background: bgSel.value ? { style: bgSel.value as ShapeStyle, seed: x.background?.seed ?? Math.floor(Math.random() * 1e6) } : undefined } : x)))
    )
    const iso = h('input', { type: 'checkbox', checked: w.isolated }) as HTMLInputElement
    iso.addEventListener('change', () => set('workspaces', ctx.settings.workspaces.map((x) => (x.id === w.id ? { ...x, isolated: iso.checked } : x))))
    return h(
      'div.ws-card.card',
      h('div.ws-head', h('span.ws-num', String(i + 1)), name, h('span.muted.small', `Ctrl+Alt+${i + 1}`), h('div', { style: 'flex:1' }), w.id === s.activeWorkspaceId ? h('span.badge-on', 'Active') : button('Switch', () => vx.invoke('action.run', 'workspace.switch', w.id), 'small'), s.workspaces.length > 1 ? h('button.icon-btn', { title: 'Delete workspace', html: icons.trash, onclick: async () => {
        if (!(await confirmDlg('Delete workspace?', `“${w.name}” and its pinned sites will be removed. Open tabs move to the remaining workspace when you switch.`, 'Delete', true))) return
        const rest = ctx.settings.workspaces.filter((x) => x.id !== w.id)
        if (ctx.settings.activeWorkspaceId === w.id) await vx.invoke('action.run', 'workspace.switch', rest[0].id)
        await set('workspaces', rest)
      } }) : null),
      h('div.ws-grid', h('label', 'Palette', pal), h('label', 'Background', bgSel), h('label.ws-iso', h('span.toggle', iso, h('span')), h('span', 'Isolated (own cookies and logins)'))),
      h('div.muted.small', `${w.pinned.length} pinned site${w.pinned.length === 1 ? '' : 's'} — edit them on the new tab page or under New Tab.`)
    )
  })
  return h(
    'div',
    group(
      'Workspaces',
      'list',
      h('p.note', 'Each workspace keeps its own tabs, palette, background and pinned sites. Switch from the title bar, the sidebar, Ctrl+Alt+1–9 or the command palette (Ctrl+K).'),
      h('div.pad.ws-list', ...list),
      row('Add', button('New workspace', async () => {
        const name = await prompt('Workspace name', ['School', 'Projects', 'Work', 'Reading'][ctx.settings.workspaces.length % 4])
        if (name) await set('workspaces', [...ctx.settings.workspaces, { id: uid('ws'), name, pinned: [], isolated: false }])
      }, 'primary'))
    )
  )
}

// ---------------- New tab ----------------

/** Which board new tabs open on (the Boards panel on a new tab has the same controls plus the rest). */
function boardsGroup(): HTMLElement {
  const rows = h('div.card.rows', h('div.row', h('div.label', h('div', 'Loading…'))))
  const el = h('section.group', { dataset: { key: 'boards' } }, h('h3', 'Boards'), rows)
  const draw = (doc: BoardsDoc) => {
    const o = doc.openOn
    const save = (openOn: BoardsDoc['openOn']) =>
      vx.invoke('board.meta', { openOn }).then(async () => draw((await vx.invoke('board.doc')).doc))
    const pick = (value: string | undefined, onPick: (id: string) => void) => {
      const s = h('select.input', ...doc.boards.map((b) => h('option', { value: b.id }, b.name))) as HTMLSelectElement
      s.value = value && doc.boards.some((b) => b.id === value) ? value : doc.boards[0].id
      s.addEventListener('change', () => onPick(s.value))
      return s
    }
    const modes = h('div.seg', { role: 'radiogroup' })
    for (const m of [{ value: 'last', label: 'Last used' }, { value: 'fixed', label: 'One board' }, { value: 'schedule', label: 'By time of day' }] as const) {
      modes.append(
        h(`button${o.mode === m.value ? '.on' : ''}`, {
          role: 'radio',
          'aria-checked': String(o.mode === m.value),
          onclick: () =>
            void save(
              m.value === 'last'
                ? { mode: 'last' }
                : m.value === 'fixed'
                  ? { mode: 'fixed', boardId: o.boardId ?? doc.boards[0].id }
                  : { mode: 'schedule', schedule: o.schedule?.length ? o.schedule : [{ from: '08:00', boardId: doc.boards[0].id }] }
            )
        }, m.label)
      )
    }
    clear(rows)
    rows.append(
      h('p.note', `You have ${doc.boards.length} board${doc.boards.length === 1 ? '' : 's'}. Add, rename, share, import and export them from a new tab: press Ctrl+E, then Boards. Switch boards with the dots at the bottom of a new tab or Alt+1–9.`),
      row('New tabs open on', modes)
    )
    if (o.mode === 'fixed') rows.append(row('Board', pick(o.boardId, (id) => void save({ mode: 'fixed', boardId: id }))))
    if (o.mode === 'schedule') {
      const sched = [...(o.schedule ?? [])]
      sched.forEach((s, i) => {
        const time = h('input.input', { type: 'time', value: s.from, style: 'width:120px' }) as HTMLInputElement
        time.addEventListener('change', () => {
          if (/^\d\d:\d\d$/.test(time.value)) void save({ mode: 'schedule', schedule: sched.map((x, j) => (j === i ? { ...x, from: time.value } : x)) })
        })
        rows.append(
          row(
            `From ${s.from}`,
            h(
              'div.inline',
              time,
              pick(s.boardId, (id) => void save({ mode: 'schedule', schedule: sched.map((x, j) => (j === i ? { ...x, boardId: id } : x)) })),
              h('button.icon-btn', { title: 'Remove', html: icons.close, disabled: sched.length <= 1, onclick: () => void save({ mode: 'schedule', schedule: sched.filter((_, j) => j !== i) }) })
            )
          )
        )
      })
      rows.append(row('', button('Add a time', () => save({ mode: 'schedule', schedule: [...sched, { from: '18:00', boardId: doc.boards[0].id }] }), 'small')))
    }
  }
  void vx.invoke('board.doc').then(({ doc }) => draw(doc))
  return el
}

/** Widget location: search a city (Open-Meteo, no key) or clear it. Used by Sun and moon (and Weather later). */
function locationRow(): HTMLElement {
  const cur = () => ctx.settings.widgetGlobals.location
  const shown = h('div.wk-loc', cur().label || 'Not set')
  const input = h('input.input', { placeholder: 'Search a city', 'aria-label': 'Search a city', spellcheck: 'false', style: 'flex:1' }) as HTMLInputElement
  const results = h('div.list.loc-results')
  const save = (loc: { label: string; lat: number; lon: number; timezone: string }) => {
    set('widgetGlobals.location', loc)
    shown.textContent = loc.label || 'Not set'
    clear(results)
    input.value = ''
  }
  let seq = 0
  const search = debounce(async () => {
    const q = input.value.trim()
    const my = ++seq
    if (q.length < 2) return clear(results)
    try {
      const places = await vx.invoke('geo.search', q)
      if (my !== seq) return
      clear(results)
      if (!places.length) results.append(h('div.li', h('div.main', h('div.s', 'No places found'))))
      for (const p of places) results.append(h('button.li.pick', { type: 'button', onclick: () => save(p) }, h('div.main', h('div.t', p.label), h('div.s', `${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}${p.timezone ? ' · ' + p.timezone : ''}`))))
    } catch {
      if (my === seq) {
        clear(results)
        results.append(h('div.li', h('div.main', h('div.s', 'City search isn’t reachable right now'))))
      }
    }
  }, 300)
  input.addEventListener('input', search)
  const el = h('div', { dataset: { key: 'location' } }, row('Location', h('div.inline.grow', shown, input, button('Clear', () => save({ label: '', lat: 0, lon: 0, timezone: '' }), 'small')), { help: 'For Sun and moon (and Weather). Searching sends the city name to Open-Meteo’s free geocoding service.' }), results)
  return el
}

/** What widgets were allowed or blocked, and which hosts on your own network widgets may reach. */
let offWidgetPerms: (() => void) | null = null
function widgetPermsGroup(): HTMLElement {
  const rows = h('div.card.rows', h('div.row', h('div.label', h('div', 'Loading…'))))
  const el = h('section.group', { dataset: { key: 'widget-perms' } }, h('h3', 'Widget permissions'), rows)
  const draw = (st: WidgetPermState) => {
    clear(rows)
    rows.append(h('p.note', 'Widgets ask before they use anything sensitive (your tabs, history, microphone, notifications, system info). Widgets that use the internet can only reach the sites they’re built for, or addresses you type into their settings.'))
    const types = Object.entries(st.grants).filter(([, g]) => Object.keys(g).length)
    if (!types.length) rows.append(row('No answers saved yet', h('span')))
    for (const [type, g] of types) {
      const name = widgetDef(type)?.name ?? type
      const desc = (Object.entries(g) as [WidgetPermission, 'allow' | 'deny'][]).map(([p, a]) => `${a === 'allow' ? 'Allowed' : 'Blocked'}: ${PERMISSION_LABELS[p].toLowerCase()}`).join(' · ')
      rows.append(row(name, button('Reset', () => void vx.invoke('wperm.reset', type), 'small'), { help: desc }))
    }
    if (types.length > 1) rows.append(row('', button('Reset all', () => void vx.invoke('wperm.reset', null), 'small')))
    // Hosts on your own network
    const input = h('input.input', { placeholder: 'nas.local or 192.168.1.20', style: 'flex:1', spellcheck: 'false', 'aria-label': 'Host on your network' }) as HTMLInputElement
    const add = async () => {
      const v = input.value.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/:].*$/, '')
      if (!v) return
      const next = await vx.invoke('wperm.localHosts', [...st.localHosts, v])
      if (!next.includes(v)) toast('That doesn’t look like a host name or address')
      input.value = ''
    }
    input.addEventListener('keydown', (e) => e.key === 'Enter' && void add())
    rows.append(
      row('Your own network', h('div.inline.grow', input, button('Allow', () => void add(), 'small')), {
        help: 'Widgets can’t reach this computer or devices on your network unless you list them here (for a home dashboard, say). Plain http is allowed only for these.'
      }),
      ...st.localHosts.map((host) => row(host, button('Remove', () => void vx.invoke('wperm.localHosts', st.localHosts.filter((x) => x !== host)), 'small')))
    )
  }
  void vx.invoke('wperm.state').then(draw)
  offWidgetPerms?.()
  offWidgetPerms = vx.on('widgetPerms', (st) => el.isConnected && draw(st))
  return el
}

/** A custom theme can carry a board and widget style, so sharing the theme shares the whole look. */
function themeBoardGroup(t: Theme): HTMLElement {
  const rows = h('div.card.rows', h('div.row', h('div.label', h('div', 'Loading…'))))
  const el = h('section.group', { dataset: { key: 'theme-board' } }, h('h3', 'Board and widget style'), rows)
  void vx.invoke('board.doc').then(({ doc }) => {
    const pick = h('select.input', ...doc.boards.map((b) => h('option', { value: b.id }, b.name))) as HTMLSelectElement
    rows.append(
      h('p.note', 'Optional. A theme with widget style restyles your widgets while it’s active; a theme with a board lets anyone who uses it (or its theme code) add that board.'),
      row(
        'Widget style',
        h(
          'div.inline',
          button(t.widgetStyle ? 'Replace with my current defaults' : 'Use my current widget style', () => editTheme((x) => ({ ...x, widgetStyle: { ...doc.styleDefaults } })), 'small'),
          t.widgetStyle ? button('Remove', () => editTheme((x) => ({ ...x, widgetStyle: undefined })), 'small') : null
        ),
        { help: t.widgetStyle ? `This theme sets: ${Object.entries(t.widgetStyle).map(([k, v]) => `${k} ${v}`).join(', ')}.` : 'Not set: widgets use Settings › New Tab › Widget style defaults.' }
      ),
      row(
        'Board',
        h(
          'div.inline',
          pick,
          button(t.board ? 'Replace' : 'Attach', () => {
            const b = doc.boards.find((x) => x.id === pick.value)
            if (b) void editTheme((x) => ({ ...x, board: b })).then(() => toast(`“${b.name}” is now part of this theme`))
          }, 'small')
        ),
        { help: t.board ? `Carries “${t.board.name}” (${t.board.widgets.length} widgets, no widget data).` : 'No board attached.' }
      )
    )
    if (t.board) {
      const tb = t.board
      rows.append(
        row(
          '',
          h(
            'div.inline',
            button('Add this theme’s board to my boards', async () => {
              try {
                // Themes come from files too, so the board comes in like any import.
                await vx.invoke('board.importRaw', { vertexBoards: 1, boards: [tb] })
                toast(`Added “${tb.name}” to your boards`)
              } catch (err) {
                toast(err instanceof Error ? err.message : 'Couldn’t add the board')
              }
            }, 'small'),
            button('Remove board from theme', () => editTheme((x) => ({ ...x, board: undefined })), 'small')
          )
        )
      )
    }
  })
  return el
}

/**
 * Global widget style: what every widget uses unless its own Style tab overrides it. Stored with the
 * boards (boards.json), so it goes through the board IPC rather than settings.
 */
function widgetStyleDefaults(): HTMLElement {
  const rows = h('div.card.rows', h('div.row', h('div.label', h('div', 'Loading…'))))
  const el = h('section.group', { dataset: { key: 'widget-style' } }, h('h3', 'Widget style defaults'), rows)
  type D = BoardsDoc['styleDefaults']
  const save = (patch: Partial<D>, cur: D) => void vx.invoke('board.meta', { styleDefaults: { ...cur, ...patch } })
  const seg = <T extends string>(cur: D, key: keyof D, options: { value: T; label: string }[]) => {
    const box = h('div.seg', { role: 'radiogroup' })
    for (const o of options) {
      const btn = h(`button${cur[key] === o.value ? '.on' : ''}`, { role: 'radio', 'aria-checked': String(cur[key] === o.value) }, o.label)
      btn.addEventListener('click', () => {
        box.querySelectorAll('button').forEach((b) => {
          b.classList.toggle('on', b === btn)
          b.setAttribute('aria-checked', String(b === btn))
        })
        cur = { ...cur, [key]: o.value }
        save({ [key]: o.value } as Partial<D>, cur)
      })
      box.append(btn)
    }
    return box
  }
  const range = (cur: D, key: 'radius' | 'padding' | 'border' | 'elevation' | 'shadowStrength' | 'opacity' | 'textScale', min: number, max: number, step: number, fmt: (v: number) => string) => {
    const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': key }) as HTMLInputElement
    input.value = String(cur[key])
    const out = h('span.val', fmt(cur[key]))
    syncRange(input)
    const commit = debounce((v: number) => save({ [key]: v } as Partial<D>, cur), 150)
    input.addEventListener('input', () => {
      syncRange(input)
      out.textContent = fmt(Number(input.value))
      cur = { ...cur, [key]: Number(input.value) }
      commit(Number(input.value))
    })
    return h('div.slider', input, out)
  }
  const draw = (d: D) => {
    const ro = h('input', { type: 'checkbox', checked: d.readability, role: 'switch' }) as HTMLInputElement
    ro.addEventListener('change', () => save({ readability: ro.checked }, d))
    clear(rows)
    rows.append(
      row('Surface', seg(d, 'surface', [{ value: 'solid', label: 'Solid' }, { value: 'soft', label: 'Soft' }, { value: 'glass', label: 'Glass' }, { value: 'outline', label: 'Outline' }, { value: 'ghost', label: 'Ghost' }]), { help: 'Ghost has no card: content floats on the background.' }),
      row('Corner radius', range(d, 'radius', 0, 40, 1, (v) => `${v}px`)),
      row('Padding', range(d, 'padding', 0, 48, 1, (v) => `${v}px`)),
      row('Border', range(d, 'border', 0, 4, 1, (v) => `${v}px`)),
      row('Shadow size', range(d, 'elevation', 0, 6, 1, (v) => ['None', 'Low', 'Medium', 'High', 'Very high', 'Huge', 'Floating'][v] ?? String(v))),
      row('Shadow darkness', range(d, 'shadowStrength', 0, 3, 0.1, (v) => `${Math.round(v * 100)}%`)),
      row('Shadow color', seg(d, 'shadowColor', [{ value: 'black', label: 'Black' }, { value: 'accent', label: 'Accent' }]), { help: 'Accent tints the shadow with each widget’s accent color.' }),
      row('Shadow direction', seg(d, 'shadowDir', [{ value: 'below', label: 'Below' }, { value: 'around', label: 'All around' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }])),
      row('Opacity', range(d, 'opacity', 0.2, 1, 0.05, (v) => `${Math.round(v * 100)}%`)),
      row('Text size', range(d, 'textScale', 0.6, 2, 0.05, (v) => `${Math.round(v * 100)}%`)),
      row('Keep text readable', h('label.toggle', ro, h('span')), { help: 'A soft shadow behind text on Ghost and Glass widgets over a busy background.' })
    )
  }
  void vx.invoke('board.doc').then(({ doc }) => draw(doc.styleDefaults))
  return el
}

export function newtab(): HTMLElement {
  const s = ctx.settings
  const ws = s.workspaces.find((w) => w.id === s.activeWorkspaceId) ?? s.workspaces[0]
  const pinnedList = h(
    'div.list.pins',
    ...ws.pinned.map((p) =>
      h('div.li', h('div.main', h('div.t', p.title), h('div.s', p.url)), h('button.icon-btn', { title: 'Remove', html: icons.trash, onclick: () => set('workspaces', ctx.settings.workspaces.map((x) => (x.id === ws.id ? { ...x, pinned: x.pinned.filter((y) => y.id !== p.id) } : x))) }))
    )
  )
  const nu = h('input.input', { placeholder: 'https://example.com', style: 'flex:1' }) as HTMLInputElement
  return h(
    'div',
    group(
      'Widgets',
      'widgets',
      h('p.note', 'To arrange, add or style widgets, open a new tab and press Ctrl+E (or right-click the page, or hover the bottom-right corner and click the grid button). Each widget has its own settings there.'),
      row('Your name', textInput('widgetGlobals.name', { live: true, width: '240px' }), { help: 'Used by widgets such as Greeting ({name}).' }),
      locationRow(),
      row('24-hour time', toggle('widgetGlobals.hour24')),
      row('Units', segmented('widgetGlobals.units', [{ value: 'metric', label: 'Metric' }, { value: 'imperial', label: 'Imperial' }])),
      row('Week starts on', segmented('widgetGlobals.weekStart', [{ value: 'monday', label: 'Monday' }, { value: 'sunday', label: 'Sunday' }]))
    ),
    glassGroup(),
    widgetStyleDefaults(),
    boardsGroup(),
    widgetPermsGroup(),
    group(
      'Peek at the background',
      'peek',
      row('Hold this key on a new tab', select('newTab.peekKey', PEEK_KEYS), { help: 'Hides every widget while you hold it.' })
    ),
    group(
      'Widget notifications',
      'notify',
      row('Timers', toggle('newTab.notify.timers')),
      row('Pomodoro', toggle('newTab.notify.pomodoro')),
      row('Deadlines that are coming up', toggle('newTab.notify.deadlines'), { help: 'Each Deadlines widget chooses when: the day before, that morning or an hour before.' })
    ),
    group(
      'Board on top of any page',
      'overlay',
      row('Shortcut', h('kbd', s.shortcuts['view.board'] || 'Not set'), { help: 'Shows this workspace’s board over the page you’re on. Change the shortcut in Settings › Shortcuts (“Board on top of the page”). Esc closes it.' })
    ),
    group(
      'Quick capture',
      'capture',
      h('p.note', 'In the command palette (' + (s.shortcuts['palette.open'] || 'Ctrl+K') + '), type “todo buy milk”, “note call Ana” or “timer 10m”. It goes to the first To-do, Notes or Timer widget on your board, or adds one. You can also type “add weather”, “customize” or a board’s name.')
    ),
    group('Clean mode', 'clean', row('Only the background and search bar', toggle('newTab.clean'))),
    group(
      `Pinned sites — ${ws.name}`,
      'pinned',
      h('div.pad', pinnedList),
      row('Add site', h('div.inline.grow', nu, button('Add', () => {
        let u = nu.value.trim()
        if (!u) return
        if (!/^[a-z]+:\/\//i.test(u)) u = 'https://' + u
        try {
          const url = new URL(u)
          void set('workspaces', ctx.settings.workspaces.map((x) => (x.id === ws.id ? { ...x, pinned: [...x.pinned, { id: uid('p'), title: url.hostname.replace(/^www\./, ''), url: url.href }] } : x)))
        } catch {
          toast('That doesn’t look like a web address')
        }
      })))
    )
  )
}

// ---------------- Privacy ----------------
const ago = (t: number) => {
  if (!t) return 'never'
  const m = Math.round((Date.now() - t) / 60000)
  if (m < 2) return 'just now'
  if (m < 90) return `${m} minutes ago`
  const hrs = Math.round(m / 60)
  return hrs < 36 ? `${hrs} hours ago` : `${Math.round(hrs / 24)} days ago`
}

function threatStatusRow(): HTMLElement {
  const text = h('span.muted', 'Checking…')
  const btn = button('Update now', async () => {
    btn.setAttribute('disabled', '')
    text.textContent = 'Downloading lists…'
    const ok = await vx.invoke('threats.update')
    if (!ok) toast('Couldn’t download the lists. Check your connection.')
    await show()
    btn.removeAttribute('disabled')
  }, 'small')
  const show = async () => {
    const st = await vx.invoke('threats.status')
    text.textContent = st.updatedAt
      ? `${st.phishing.toLocaleString()} phishing and ${st.malware.toLocaleString()} malware sites · updated ${ago(st.updatedAt)}`
      : st.updating
        ? 'Downloading lists…'
        : 'Lists not downloaded yet'
  }
  void show()
  return row('Lists', h('div.inline', text, btn), { key: 'threatLists' })
}

// ---------------- Passwords ----------------
let offPasswords: (() => void) | undefined
export function passwords(): HTMLElement {
  const listHost = h('div')
  const search = h('input.input', { type: 'search', placeholder: 'Search passwords', 'aria-label': 'Search passwords', style: 'width:240px' }) as HTMLInputElement
  let all: LoginSummary[] = []
  const draw = () => {
    const q = search.value.trim().toLowerCase()
    const shown = all.filter((l) => !q || l.origin.toLowerCase().includes(q) || l.username.toLowerCase().includes(q))
    if (!all.length) return listHost.replaceChildren(h('p.note', 'No saved passwords yet. On a sign-in page, click the key in the address bar to save or fill one.'))
    if (!shown.length) return listHost.replaceChildren(h('p.note', 'No matches.'))
    listHost.replaceChildren(
      ...shown.map((l) =>
        h(
          'div.row.pw-row',
          h('div.label', h('div', l.origin.replace(/^https:\/\//, '')), h('div.help', l.username || '(no username)', l.lastUsed ? ` · last used ${ago(l.lastUsed)}` : '')),
          h(
            'div.inline',
            button('Copy password', async () => toast((await vx.invoke('passwords.copy', l.id)) ? 'Copied. The clipboard clears in 30 seconds.' : 'Couldn’t read this password'), 'small'),
            h('button.icon-btn', {
              title: 'Delete',
              'aria-label': `Delete password for ${l.origin}`,
              html: icons.trash,
              onclick: async () => {
                if (!(await confirmDlg('Delete this password?', `${l.username || 'The sign-in'} for ${l.origin} will be removed from Vertex.`, 'Delete', true))) return
                await vx.invoke('passwords.remove', l.id)
                toast('Password deleted')
              }
            })
          )
        )
      )
    )
  }
  search.addEventListener('input', draw)
  const load = async () => {
    all = await vx.invoke('passwords.list')
    draw()
  }
  void load()
  offPasswords?.()
  offPasswords = vx.on('passwords', (l) => {
    all = l
    if (listHost.isConnected) draw()
  })
  return h(
    'div',
    group(
      'Saving',
      'offer',
      row('Offer to save and fill passwords', toggle('privacy.passwords'), {
        help: 'A key appears in the address bar on sign-in pages. Passwords are encrypted with your Windows account and only filled when you click Fill, on the exact site they were saved for.'
      })
    ),
    group('Saved passwords', 'list', h('div.pad.inline', search, h('div', { style: 'flex:1' }), button('Delete all', async () => {
      if (!(await confirmDlg('Delete all saved passwords?', 'Every saved sign-in will be removed from Vertex. This can’t be undone.', 'Delete all', true))) return
      await vx.invoke('passwords.remove', 'all')
      toast('All passwords deleted')
    }, 'small danger')), listHost)
  )
}

let offExtensions: (() => void) | undefined
export function extensions(): HTMLElement {
  const listHost = h('div')
  const draw = (list: ExtensionInfo[]) => {
    if (!list.length) return listHost.replaceChildren(h('p.note', { style: 'padding:14px 16px' }, 'No extensions yet. Open the Chrome Web Store, pick an extension and click “Add to Chrome”; Vertex shows what it can access before anything is installed.'))
    listHost.replaceChildren(
      ...list.map((e) => {
        const sw = h('label.toggle', { title: e.enabled ? 'Turn off' : 'Turn on' }) as HTMLElement
        const input = h('input', { type: 'checkbox', checked: e.enabled, disabled: !!e.pending, role: 'switch', 'aria-label': `${e.name} on or off` }) as HTMLInputElement
        input.addEventListener('change', () => void vx.invoke('extensions.setEnabled', e.id, input.checked))
        sw.append(input, h('span'))
        const access = e.access.length ? e.access : ['No access to your data or websites']
        return h(
          'div.row.ext-row',
          h(
            'div.label',
            h('div', e.name, h('span.ext-ver', ` ${e.version}`)),
            e.description ? h('div.help', e.description) : null,
            h('ul.ext-access', ...access.map((a) => h('li', a))),
            e.commands?.length && e.enabled
              ? h(
                  'div.ext-keys',
                  ...e.commands.map((c) => {
                    const btn = h(`button.kbd-btn${c.conflict ? '.conflict' : ''}`, { title: c.conflict ?? 'Click to change' }, c.shortcut || '—')
                    btn.addEventListener('click', () =>
                      capture(btn, (sc) => vx.invoke('extensions.setShortcut', e.id, c.name, sc).catch((err: Error) => toast(err.message.replace(/^.*Error: /, ''))))
                    )
                    return h('div.ext-key', h('span', c.description), btn, c.conflict ? h('span.ext-clash', c.conflict) : null)
                  })
                )
              : null,
            e.pending
              ? h(
                  'div.ext-pending',
                  h('b', 'Needs your approval: '),
                  e.pending.length ? `it now also asks to ${e.pending.map((p) => p.charAt(0).toLowerCase() + p.slice(1)).join('; ')}. ` : 'it wasn’t installed through Vertex. ',
                  'It stays off until you approve it.',
                  h('div.inline', { style: 'margin-top:8px' }, button('Approve', () => vx.invoke('extensions.approve', e.id), 'small primary'))
                )
              : null
          ),
          h(
            'div.inline',
            e.hasOptions && e.loaded ? button('Options', () => vx.invoke('extensions.options', e.id), 'small') : null,
            h('button.icon-btn', {
              title: 'Remove',
              'aria-label': `Remove ${e.name}`,
              html: icons.trash,
              onclick: async () => {
                if (!(await confirmDlg(`Remove “${e.name}”?`, 'The extension and its data are deleted from Vertex.', 'Remove', true))) return
                await vx.invoke('extensions.remove', e.id)
                toast('Extension removed')
              }
            }),
            sw
          )
        )
      })
    )
  }
  void vx.invoke('extensions.list').then(draw)
  offExtensions?.()
  offExtensions = vx.on('extensions', (l) => listHost.isConnected && draw(l))
  return h(
    'div',
    group(
      'Extensions',
      'enabled',
      row('Turn on extensions', toggle('extensions.enabled'), {
        help: 'Chrome Web Store extensions (Manifest V3). They never run in private windows or isolated workspaces, and can’t see Vertex’s own pages or the AI panel.'
      }),
      row('Get extensions', button('Open Chrome Web Store', () => vx.invoke('extensions.openStore'), 'small'), {
        help: 'Click “Add to Chrome” on an extension’s page. Vertex asks before installing and lists what it can access. Some extensions use Chrome features Vertex doesn’t have yet and may not work fully.'
      })
    ),
    group('Installed', 'list', listHost),
    h(
      'p.note',
      { style: 'padding:0 4px' },
      'Extensions can read and change the pages they have access to. Only install ones you trust. Updates come from the Chrome Web Store automatically; an update that asks for more access stays off until you approve it.'
    )
  )
}

let offAiKey: (() => void) | undefined
export function ai(): HTMLElement {
  // ---- API keys (encrypted in main; this page only learns their names and last four characters) ----
  const keyState = h('div.help')
  const keyList = h('div.keylist', { role: 'radiogroup', 'aria-label': 'Saved API keys' })
  const keyInput = h('input.input', { type: 'password', placeholder: 'Paste a Gemini API key', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Gemini API key', style: 'width:250px' }) as HTMLInputElement
  const nameInput = h('input.input', { placeholder: 'Name (optional)', maxlength: '40', 'aria-label': 'Name for this key', style: 'width:150px' }) as HTMLInputElement
  const keyRow = (k: AiKeyStatus['keys'][number], active: boolean, only: boolean) => {
    const name = h('input.input.kname', { value: k.name, maxlength: '40', 'aria-label': `Name of key ending ${k.hint}` }) as HTMLInputElement
    name.addEventListener('change', () => (name.value.trim() ? void vx.invoke('ai.key.rename', k.id, name.value) : (name.value = k.name)))
    name.addEventListener('keydown', (e) => e.key === 'Enter' && name.blur())
    const test = button('Test', async () => {
      test.setAttribute('disabled', '')
      const r = await vx.invoke('ai.key.test', k.id).finally(() => test.removeAttribute('disabled'))
      toast(`${k.name}: ${r.message}`)
    }, 'small')
    const remove = button('Remove', async () => {
      const msg = only ? 'The AI panel stops working until you add a key again.' : active ? 'Vertex switches to another saved key.' : 'It’s deleted from this computer.'
      if (!(await confirmDlg(`Remove “${k.name}”?`, msg, 'Remove', true))) return
      await vx.invoke('ai.key.clear', k.id)
      toast(`Removed “${k.name}”`)
    }, 'small danger')
    return h(
      `div.keyrow${active ? '.on' : ''}`,
      h('label.kuse', h('input', { type: 'radio', name: 'aikey', checked: active, 'aria-label': `Use ${k.name}`, onchange: () => void vx.invoke('ai.key.select', k.id).then(() => toast(`Using “${k.name}”`)) })),
      name,
      h('span.khint.muted', { title: 'Last four characters' }, `…${k.hint}`),
      active ? h('span.kbadge', 'In use') : null,
      h('span.grow'),
      test,
      remove
    )
  }
  const drawKey = (k: AiKeyStatus) => {
    keyState.textContent = !k.encryption
      ? 'Secure storage isn’t available, so Vertex can’t store a key.'
      : k.keys.length
        ? k.keys.length > 1
          ? 'Pick the key the AI panel uses here or in the panel itself. Each key is encrypted with your Windows account.'
          : 'Saved and encrypted with your Windows account. Add another to switch between them.'
        : 'No key yet.'
    keyList.replaceChildren(...k.keys.map((x) => keyRow(x, x.id === k.active, k.keys.length === 1)))
    keyList.hidden = !k.keys.length
  }
  void vx.invoke('ai.key.status').then(drawKey)
  offAiKey?.()
  offAiKey = vx.on('aiKey', drawKey)
  const saveKey = async () => {
    const r = await vx.invoke('ai.key.set', keyInput.value, nameInput.value)
    toast(r.message)
    if (r.ok) keyInput.value = nameInput.value = ''
  }
  keyInput.addEventListener('keydown', (e) => e.key === 'Enter' && void saveKey())
  nameInput.addEventListener('keydown', (e) => e.key === 'Enter' && void saveKey())

  // ---- "Get a key with Google": AI Studio in a tab, then one click to take the copied key ----
  const connectBox = h('div.pad.connect', { style: 'display:none' })
  const connectBtn = button('Get a key with Google', async () => {
    await vx.invoke('ai.key.connect')
    showConnect(false)
  }, 'small primary')
  const useBtn = button('Use this key', async () => {
    const r = await vx.invoke('ai.key.useClipboard')
    toast(r.ok ? 'Gemini key saved and removed from the clipboard.' : r.message)
    if (r.ok) stopConnect()
  }, 'small primary')
  const showConnect = (found: boolean) => {
    connectBox.style.display = ''
    connectBox.replaceChildren(
      found
        ? h('div.inline.wrap', h('span', { html: icons.check, style: 'width:16px;display:grid;color:var(--a-controls)' }), h('span', 'Found a Gemini key on your clipboard.'), useBtn)
        : h(
            'ol.steps',
            h('li', 'In the AI Studio tab, sign in with your Google account.'),
            h('li', 'Click ', h('b', 'Create API key'), ' (let it create a project if it asks).'),
            h('li', 'Click ', h('b', 'Copy'), ' next to the new key, then come back to this tab.')
          )
    )
  }
  let connectTimer: ReturnType<typeof setInterval> | undefined
  const stopConnect = () => {
    clearInterval(connectTimer)
    connectTimer = undefined
    connectBox.style.display = 'none'
    document.removeEventListener('visibilitychange', checkClipboard)
  }
  // Only while this page is on screen, and only during the flow (main enforces a 15-minute window).
  const checkClipboard = async () => {
    if (document.hidden || !connectBox.isConnected) return
    const r = await vx.invoke('ai.key.clipboard')
    if (!r.active) return stopConnect()
    showConnect(r.found)
  }
  connectBtn.addEventListener('click', () => {
    clearInterval(connectTimer)
    connectTimer = setInterval(() => void checkClipboard(), 1500)
    document.addEventListener('visibilitychange', checkClipboard)
  })

  // ---- model: a listed one or any id you type ----
  const cur = get<string>('ai.model')
  const listed = AI_MODELS.some((m) => m.id === cur)
  const modelSel = h('select.input', ...AI_MODELS.map((m) => h('option', { value: m.id }, m.label)), h('option', { value: '__custom' }, 'Other model…')) as HTMLSelectElement
  const custom = h('input.input', { placeholder: 'e.g. gemini-3.8-flash', value: listed ? '' : cur, style: 'width:220px', 'aria-label': 'Model id' }) as HTMLInputElement
  modelSel.value = listed ? cur : '__custom'
  custom.style.display = listed ? 'none' : ''
  modelSel.addEventListener('change', () => {
    custom.style.display = modelSel.value === '__custom' ? '' : 'none'
    if (modelSel.value !== '__custom') void set('ai.model', modelSel.value)
    else custom.focus()
  })
  custom.addEventListener('change', () => {
    const id = custom.value.trim()
    if (!/^[a-z0-9][a-z0-9.\-]{1,62}$/i.test(id)) return toast('Model ids look like “gemini-3.8-flash”.')
    void set('ai.model', id)
  })

  // ---- never-send list ----
  const listHost = h('div.ns-list')
  const addInput = h('input.input', { placeholder: 'example.com, *bank*, */checkout*', style: 'flex:1', 'aria-label': 'Add a site pattern' }) as HTMLInputElement
  const drawList = () => {
    const list = get<string[]>('ai.neverSend')
    listHost.replaceChildren(
      ...list.map((p) =>
        h('span.ns-chip', p, h('button', { title: `Remove ${p}`, 'aria-label': `Remove ${p}`, html: icons.close, onclick: () => void set('ai.neverSend', get<string[]>('ai.neverSend').filter((x) => x !== p)).then(drawList) }))
      )
    )
    if (!list.length) listHost.append(h('p.note', 'Empty: every site can be sent when you choose to.'))
  }
  const add = () => {
    const parts = addInput.value.split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter(Boolean)
    if (!parts.length) return
    void set('ai.neverSend', [...get<string[]>('ai.neverSend'), ...parts]).then(drawList)
    addInput.value = ''
  }
  addInput.addEventListener('keydown', (e) => e.key === 'Enter' && add())
  drawList()

  return h(
    'div',
    group(
      'AI features',
      'enabled',
      row('Turn on AI features', toggle('ai.enabled'), {
        help: 'The AI panel (Ctrl+Shift+A) answers questions about the page you’re on using Google’s Gemini. Turning this off hides the panel and its toolbar button everywhere.'
      })
    ),
    group(
      'Gemini API key',
      'key',
      row('Get a key with Google', connectBtn, {
        help: 'Opens Google AI Studio in a new tab. Sign in with your Google account, create a key, click Copy, then come back here. Free, and takes about a minute.'
      }),
      connectBox,
      h('div.pad', keyState, keyList),
      row('Add a key', h('div.inline.wrap', keyInput, nameInput, button('Save', saveKey, 'small')), {
        stack: true,
        help: 'Paste a key, give it a name if you like (Work, Personal…), and it’s used from then on. Each key is encrypted with your Windows account and stored in its own file. It’s never in settings.json or settings backups, and Vertex’s pages never see it.'
      }),
      h(
        'div.pad.help',
        h('a', { href: '#', onclick: (e: Event) => (e.preventDefault(), vx.invoke('tab.open', 'https://ai.google.dev/gemini-api/docs/api-key')) }, 'How Gemini API keys work'),
        ' · Usage may be billed or rate-limited by Google according to your key’s plan.'
      )
    ),
    group(
      'Model and analysis',
      'model',
      row('Model', h('div.inline', modelSel, custom), { help: 'Flash is fast and capable for most pages. Any Gemini model id from Google’s model list works too.' }),
      row('Answers', segmented('ai.speed', [{ value: 'quick', label: 'Quick' }, { value: 'thorough', label: 'Thorough' }]), {
        help: 'Quick asks the model to think less before it writes, so answers start sooner (like Chrome’s quick replies). Thorough lets it take its time.'
      }),
      row('Default analysis mode', segmented('ai.defaultMode', [{ value: 'text', label: 'Text' }, { value: 'visual', label: 'Visual' }, { value: 'both', label: 'Text + Visual' }]), {
        key: 'mode',
        help: 'What the panel prepares to send: the page’s readable text, a screenshot of what’s visible, or both. You can switch per message, and nothing is sent until you press send.'
      })
    ),
    group(
      'Privacy',
      'private',
      row('Allow the AI panel in private windows', toggle('ai.allowPrivate'), { help: 'Off by default, so private browsing never reaches Gemini.' }),
      row('Never send these sites', null, {
        key: 'neverSend',
        stack: true,
        help: 'Pages matching any pattern are never attached, even if you ask. A plain domain covers its subdomains; * matches anything; patterns with “/” match the path too (*/login* catches sign-in pages). Use the eye button in the panel to add the current site.'
      }),
      h('div.pad', listHost, h('div.inline', { style: 'margin-top:10px' }, addInput, button('Add', add, 'small'), button('Restore defaults', () => void set('ai.neverSend', [...DEFAULT_NEVER_SEND]).then(drawList), 'small ghost')))
    )
  )
}

export function privacy(): HTMLElement {
  const kinds = { history: true, cookies: false, cache: true, downloads: false }
  const checks = (Object.keys(kinds) as (keyof typeof kinds)[]).map((k) => {
    const c = h('input.check', { type: 'checkbox', checked: kinds[k] }) as HTMLInputElement
    c.addEventListener('change', () => (kinds[k] = c.checked))
    return h('label.inline', c, { history: 'Browsing history', cookies: 'Cookies and site data (signs you out)', cache: 'Cached images and files', downloads: 'Download list' }[k])
  })
  const range = h('select.input', h('option', { value: '3600000' }, 'Last hour'), h('option', { value: '86400000' }, 'Last 24 hours'), h('option', { value: '604800000' }, 'Last 7 days'), h('option', { value: '0' }, 'All time')) as HTMLSelectElement
  return h(
    'div',
    group(
      'Dangerous sites',
      'safeBrowsing',
      row('Block known phishing and malware sites', toggle('privacy.safeBrowsing'), {
        help: 'Checks every site against public lists of phishing pages (OpenPhish, PhishTank, IPThreat) and malware hosts (abuse.ch URLhaus). The lists are downloaded twice a day and checked on your computer; the sites you visit are never sent anywhere.'
      }),
      threatStatusRow()
    ),
    group('Ad and tracker blocking', 'adblock', row('Block ads and trackers', toggle('privacy.adblock'), { help: 'Uses Ghostery’s open-source filter lists. Turn it off for a single site from the shield in the toolbar.' })),
    group(
      'Time on sites',
      'siteTime',
      row('Record time on sites for new tab widgets', toggle('privacy.siteTime'), {
        help: 'Only once you allow a widget like Browsing receipt or Usage chart to use it. Counts the site in front while Vertex is focused and you’re active; kept only on this computer, never in private windows. Clearing browsing history clears it too.'
      })
    ),
    group(
      'Signals and cookies',
      'signals',
      row('Send Global Privacy Control', toggle('privacy.globalPrivacyControl')),
      row('Send Do Not Track', toggle('privacy.doNotTrack')),
      row('Block third-party cookies', toggle('privacy.blockThirdPartyCookies'), { key: 'cookies', help: 'Can break sign-in on some sites.' })
    ),
    group(
      'Startup and memory',
      'session',
      row('On startup', select('privacy.sessionRestore', [{ value: 'last', label: 'Restore last session' }, { value: 'ask', label: 'Ask me' }, { value: 'off', label: 'Open a new tab' }])),
      row('Put inactive tabs to sleep after', select('privacy.tabSleepMinutes' as never, [{ value: '0', label: 'Never' }, { value: '10', label: '10 minutes' }, { value: '30', label: '30 minutes' }, { value: '60', label: '1 hour' }, { value: '240', label: '4 hours' }] as never, (v) => set('privacy.tabSleepMinutes', Number(v))), { key: 'sleep', help: 'Sleeping tabs free their memory and reload when you open them.' }),
      row('Ask where to save each download', toggle('privacy.askWhereToSave'), { key: 'downloads' }),
      row('Approve each download', toggle('privacy.approveDownloads'), {
        key: 'approveDownloads',
        help: 'Before a download saves anything, see its name, size, type and where it comes from, with a warning for files that can run programs. Then save or cancel.'
      })
    ),
    group(
      'Clear browsing data',
      'clear',
      h('div.pad.clear-grid', ...checks),
      row('Time range', h('div.inline', range, button('Clear data', async () => {
        const list = (Object.keys(kinds) as (keyof typeof kinds)[]).filter((k) => kinds[k])
        if (!list.length) return
        if (!(await confirmDlg('Clear browsing data?', `This removes ${list.join(', ')} from ${range.selectedOptions[0].text.toLowerCase()}.`, 'Clear', true))) return
        await vx.invoke('privacy.clear', list, range.value === '0' ? 0 : Date.now() - Number(range.value))
        toast('Browsing data cleared')
      }, 'danger')))
    )
  )
}

// ---------------- Search ----------------
export function search(): HTMLElement {
  const s = ctx.settings
  const opts = [...Object.entries(SEARCH_ENGINES).map(([k, v]) => ({ value: k, label: v.name })), { value: 'custom', label: 'Custom' }]
  return h(
    'div',
    group(
      'Search engine',
      'engine',
      row('Default engine', segmented('search.engine', opts as { value: string; label: string }[])),
      s.search.engine === 'custom' ? row('Custom search URL', textInput('search.customUrl', { placeholder: 'https://example.com/search?q=%s', width: '360px', validate: (v) => v.includes('%s') && /^https?:\/\//.test(v) }), { help: 'Use %s where the search words go.' }) : null
    )
  )
}

// ---------------- Shortcuts ----------------
export function shortcuts(): HTMLElement {
  const s = ctx.settings
  const conflicts = findConflicts(s.shortcuts)
  const conflictIds = new Set(Object.values(conflicts).flat())
  const cats = [...new Set(ACTIONS.map((a) => a.category))]
  return h(
    'div',
    h('div.inline', { style: 'margin-bottom:12px' }, h('p.note', { style: 'margin:0;flex:1' }, 'Click a shortcut, then press the new keys. Backspace clears it, Esc cancels.'), button('Reset all', () => set('shortcuts', Object.fromEntries(ACTIONS.map((a) => [a.id, a.shortcut]))), 'small')),
    ...cats.map((cat) =>
      group(
        cat,
        cat.toLowerCase(),
        ...ACTIONS.filter((a) => a.category === cat).map((a) => {
          const cur = s.shortcuts[a.id] ?? ''
          const btn = h(`button.kbd-btn${conflictIds.has(a.id) ? '.conflict' : ''}`, { title: conflictIds.has(a.id) ? 'This shortcut is used more than once' : 'Click to change' }, cur || '—')
          btn.addEventListener('click', () => capture(btn, (sc) => set(`shortcuts.${a.id}`, sc)))
          return row(a.label, h('div.inline', btn, cur !== a.shortcut ? h('button.icon-btn', { title: `Reset to ${a.shortcut || 'none'}`, html: icons.reload, onclick: () => set(`shortcuts.${a.id}`, a.shortcut) }) : null))
        })
      )
    )
  )
}

/** Click-then-press key capture; `onSet("")` clears the shortcut. */
function capture(btn: HTMLElement, onSet: (shortcut: string) => unknown): void {
  btn.textContent = 'Press keys…'
  btn.classList.add('capturing')
  void vx.invoke('shortcuts.capture', true)
  const done = () => {
    window.removeEventListener('keydown', onKey, true)
    void vx.invoke('shortcuts.capture', false)
    btn.classList.remove('capturing')
  }
  const onKey = (e: KeyboardEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') {
      done()
      rerender()
      return
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      done()
      void onSet('')
      return
    }
    const sc = eventToShortcut(e)
    if (!sc || ['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return
    done()
    void onSet(normalizeShortcut(sc))
  }
  window.addEventListener('keydown', onKey, true)
  btn.addEventListener('blur', () => {
    if (btn.classList.contains('capturing')) {
      done()
      rerender()
    }
  }, { once: true })
}

// ---------------- Advanced ----------------
const PERMS: { kind: PermissionKind; label: string }[] = [
  { kind: 'media', label: 'Camera & mic' },
  { kind: 'geolocation', label: 'Location' },
  { kind: 'notifications', label: 'Notifications' },
  { kind: 'clipboard-read', label: 'Clipboard' },
  { kind: 'display-capture', label: 'Screen sharing' }
]

function siteEditor(host: string, site: SiteSettings): HTMLElement {
  const upd = (patch: Partial<SiteSettings>) => vx.invoke('site.set', host, { ...ctx.settings.sites[host], ...patch })
  const chk = (key: 'forceDark' | 'blocked' | 'originalIcon', label: string) => {
    const i = h('input.check', { type: 'checkbox', checked: !!site[key] }) as HTMLInputElement
    i.addEventListener('change', () => upd({ [key]: i.checked || undefined }))
    return h('label.inline', i, label)
  }
  const ad = h('input.check', { type: 'checkbox', checked: site.adblock !== false }) as HTMLInputElement
  ad.addEventListener('change', () => upd({ adblock: ad.checked ? undefined : false }))
  const zoom = h('select.input', ...[0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].map((z) => h('option', { value: String(z) }, `${Math.round(z * 100)}%`))) as HTMLSelectElement
  zoom.value = String(site.zoom ?? 1)
  zoom.addEventListener('change', () => upd({ zoom: Number(zoom.value) === 1 ? undefined : Number(zoom.value) }))
  const css = h('textarea.input', { rows: '3', placeholder: '/* CSS injected into this site */', spellcheck: 'false', style: 'width:100%;font-size:12px' }) as HTMLTextAreaElement
  css.value = site.css ?? ''
  css.addEventListener('change', () => upd({ css: css.value || undefined }))
  const perms = h(
    'div.perm-grid',
    ...PERMS.map((p) => {
      const s = h('select.input', h('option', { value: 'ask' }, 'Ask'), h('option', { value: 'allow' }, 'Allow'), h('option', { value: 'deny' }, 'Block')) as HTMLSelectElement
      s.value = site.permissions?.[p.kind] ?? 'ask'
      s.addEventListener('change', () => upd({ permissions: { ...ctx.settings.sites[host]?.permissions, [p.kind]: s.value as 'allow' | 'deny' | 'ask' } }))
      return h('label', p.label, s)
    })
  )
  return h(
    'details.site.card',
    h('summary', h('b', host), h('span.muted.small', describeSite(site))),
    h('div.site-body', h('div.inline.wrap', h('label.inline', 'Zoom', zoom), h('label.inline', ad, 'Block ads'), chk('forceDark', 'Force dark mode'), chk('originalIcon', 'Keep original icon'), chk('blocked', 'Block this site')), perms, appsRow(host, site, upd), css, h('div.inline', h('div', { style: 'flex:1' }), button('Remove site settings', () => vx.invoke('site.set', host, null), 'small danger')))
  )
}

/** App links this site may open without asking, each removable. */
function appsRow(host: string, site: SiteSettings, upd: (p: Partial<SiteSettings>) => unknown): HTMLElement | null {
  const apps = site.apps ?? []
  if (!apps.length) return null
  void host
  return h(
    'div.inline.wrap',
    h('span.muted.small', 'Opens apps without asking:'),
    ...apps.map((a) => h('span.ns-chip', `${a}:`, h('button', { title: `Ask again before opening ${a}: links`, 'aria-label': `Ask again before opening ${a}: links`, html: icons.close, onclick: () => void upd({ apps: apps.filter((x) => x !== a).length ? apps.filter((x) => x !== a) : undefined }) })))
  )
}

function describeSite(s: SiteSettings): string {
  const parts: string[] = []
  if (s.blocked) parts.push('blocked')
  if (s.zoom) parts.push(`${Math.round(s.zoom * 100)}%`)
  if (s.forceDark) parts.push('dark')
  if (s.adblock === false) parts.push('ads allowed')
  if (s.css) parts.push('custom CSS')
  if (s.originalIcon) parts.push('original icon')
  if (s.apps?.length) parts.push(`opens ${s.apps.join(', ')}`)
  const p = Object.entries(s.permissions ?? {}).filter(([, v]) => v !== 'ask')
  if (p.length) parts.push(p.map(([k, v]) => `${k}: ${v}`).join(', '))
  return parts.length ? ' · ' + parts.join(' · ') : ''
}

/** Windows sends you to Default Apps; on Linux Vertex makes itself the default and says how it went. */
function defaultBrowserRow(info: SystemInfo): HTMLElement {
  const linux = info.platform.startsWith('linux')
  const title = (on: boolean) => (on ? 'Vertex is your default browser' : 'Vertex is not your default browser')
  const out = h('span.muted.small')
  const r = row(
    title(info.isDefaultBrowser),
    info.isDefaultBrowser
      ? h('span.badge-on', 'Default')
      : h(
          'div.inline.wrap',
          button(linux ? 'Make default' : 'Make default…', async () => {
            const res = await vx.invoke('defaultBrowser.open')
            if (!res) return
            out.textContent = res.message
            if (res.ok) r.replaceWith(row(title(true), h('span.badge-on', 'Default')))
          }, 'primary'),
          out
        ),
    { help: linux ? 'Adds Vertex to your app menu and asks your desktop to make it the web browser.' : 'Windows asks you to confirm this in Settings → Default apps. Pick Vertex for web browser there.' }
  )
  return r
}

export function advanced(info: SystemInfo): HTMLElement {
  const s = ctx.settings
  const hostIn = h('input.input', { placeholder: 'example.com', style: 'flex:1' }) as HTMLInputElement
  const importBox = h('div.pad')
  void vx.invoke('import.sources').then((sources: ImportSource[]) => {
    if (!sources.length) {
      importBox.append(h('p.note', 'No other browsers were found on this computer (Chrome, Edge, Brave, Chromium or Firefox).'))
      return
    }
    const sel = h('select.input', ...sources.map((x, i) => h('option', { value: String(i) }, x.label))) as HTMLSelectElement
    const bm = h('input.check', { type: 'checkbox', checked: true }) as HTMLInputElement
    const hi = h('input.check', { type: 'checkbox', checked: true }) as HTMLInputElement
    const out = h('span.muted.small')
    importBox.append(
      h('div.inline.wrap', sel, h('label.inline', bm, 'Bookmarks'), h('label.inline', hi, 'History'), button('Import', async () => {
        out.textContent = 'Importing…'
        try {
          const r = await vx.invoke('import.run', sources[Number(sel.value)], { bookmarks: bm.checked, history: hi.checked })
          out.textContent = `Imported ${r.bookmarks} bookmarks and ${r.history} history entries.`
        } catch (e) {
          out.textContent = `Import failed: ${(e as Error).message}`
        }
      }, 'primary')),
      out
    )
  })
  const langs = h('input.input', { value: s.advanced.spellcheckLanguages.join(', '), style: 'width:220px' }) as HTMLInputElement
  langs.addEventListener('change', () => set('advanced.spellcheckLanguages', langs.value.split(/[\s,]+/).filter(Boolean)))
  return h(
    'div',
    group(
      'Site settings',
      'sites',
      h('div.pad.sites', ...Object.entries(s.sites).sort(([a], [b]) => a.localeCompare(b)).map(([host, site]) => siteEditor(host, site)), Object.keys(s.sites).length ? null : h('p.note', 'No site-specific settings yet. Zoom, permissions and toggles you change for a site appear here.')),
      row('Add a site', h('div.inline.grow', hostIn, button('Add', () => {
        const host = hostIn.value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '')
        if (host) void vx.invoke('site.set', host, ctx.settings.sites[host] ?? {})
        hostIn.value = ''
      })))
    ),
    group('Import', 'import', h('p.note', 'Bring bookmarks and history over from Chrome, Edge, Brave, Chromium or Firefox. Passwords and cookies are not imported.'), importBox),
    group('Default browser', 'default', defaultBrowserRow(info)),
    group(
      'Backup',
      'backup',
      row('Everything (themes, palettes, workspaces, shortcuts, site settings, new tab)', h('div.inline', button('Export all…', async () => {
        if (await vx.invoke('settings.export')) toast('Backup saved')
      }), button('Import all…', async () => {
        try {
          const r = await vx.invoke('settings.importPick')
          if (!r) return
          if (!(await confirmDlg('Import this backup?', `It will replace: ${r.sections.join(', ')}.`, 'Import'))) return
          await vx.invoke('settings.importApply', r.token)
          toast('Backup imported')
        } catch (e) {
          toast((e as Error).message)
        }
      })))
    ),
    group(
      'Browsing',
      'browsing',
      row('Home page', textInput('advanced.homePage', { width: '280px', placeholder: 'vertex://newtab' }), { key: 'home' }),
      row('Spellcheck languages', langs, { key: 'spellcheck', help: 'Comma-separated, e.g. en-US, es' }),
      row('Check for updates automatically', toggle('advanced.checkUpdates'))
    ),
    group('Reset', 'reset', row('Reset everything', button('Reset all settings…', async () => {
      if (await confirmDlg('Reset everything?', 'All settings, themes, palettes and workspaces return to their defaults. Bookmarks and history are kept.', 'Reset everything', true)) {
        await vx.invoke('settings.reset', 'all')
        toast('All settings reset')
      }
    }, 'danger')))
  )
}

/**
 * Security fixes reach Vertex only through a newer Electron. Chrome ships them every few weeks, so a
 * build older than ~6 weeks is probably missing some.
 */
export const ENGINE_STALE_DAYS = 45
function engineAge(info: SystemInfo): HTMLElement {
  const days = Math.floor((Date.now() - info.builtAt) / 86400000)
  const stale = days >= ENGINE_STALE_DAYS
  return group(
    'Browser engine',
    'engine',
    row(
      stale ? 'Time to update Electron' : 'Engine is recent',
      h(`span.${stale ? 'badge-warn' : 'muted'}`, days <= 0 ? 'built today' : `built ${days} day${days === 1 ? '' : 's'} ago`),
      {
        help: stale
          ? `This build’s Chromium ${info.versions.chrome.split('.')[0]} is over ${ENGINE_STALE_DAYS} days old and likely missing security fixes. Update Electron and rebuild (README → Update Electron).`
          : 'Vertex gets Chromium security fixes when it’s rebuilt with a newer Electron. You’ll see a reminder here after 45 days.'
      }
    )
  )
}

// ---------------- About ----------------
export function about(info: SystemInfo): HTMLElement {
  const upd = h('div.inline')
  const render = (u: UpdateStatus) =>
    upd.replaceChildren(
      h('span.muted', { style: 'flex:1' }, u.state === 'disabled' ? u.message ?? '' : u.state === 'checking' ? 'Checking…' : u.state === 'downloading' ? `Downloading ${u.version ?? ''}…` : u.state === 'ready' ? `Version ${u.version} is ready` : u.state === 'none' ? 'Up to date' : u.state === 'error' ? `Error: ${u.message}` : ''),
      u.state === 'ready' ? button('Restart to update', () => vx.invoke('updates.install'), 'primary small') : button('Check now', () => vx.invoke('updates.check'), 'small')
    )
  void vx.invoke('updates.status').then(render)
  vx.on('updates', render)
  return h(
    'div',
    group('Vertex', 'version', row('Version', h('span', info.appVersion)), row('Electron', h('span', info.versions.electron)), row('Chromium', h('span', info.versions.chrome)), row('Node.js', h('span', info.versions.node)), row('Data folder', h('span.muted.small', info.userData))),
    engineAge(info),
    group('Updates', 'updates', h('div.pad', upd)),
    group('More', 'more', row('About page', button('Open', () => vx.invoke('action.run', 'open.about'), 'small')))
  )
}

export const SECTION_RESET: Record<string, string[]> = {
  appearance: ['appearance', 'themes'],
  accents: ['accents', 'palettes'],
  background: ['background', 'backgroundFavorites'],
  layout: ['layout', 'icons'],
  workspaces: ['workspaces', 'activeWorkspaceId'],
  newtab: ['newTab'],
  bible: ['bible'],
  privacy: ['privacy'],
  search: ['search'],
  shortcuts: ['shortcuts'],
  advanced: ['sites', 'advanced']
}

export { BUILTIN_THEMES, activeBackground, clear }

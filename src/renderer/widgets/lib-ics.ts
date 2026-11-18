// Calendar feeds for the Agenda widget: parse iCalendar text with ical.js (the maintained Mozilla
// library) and expand recurring events into the window we show, with time zones handled by the
// feed's own VTIMEZONE definitions (or UTC / floating times). Loaded only with the Agenda widget.
import ICAL from 'ical.js'

export interface AgendaEvent {
  uid: string
  title: string
  start: Date
  end: Date
  allDay: boolean
  location: string
  feed: number
}

const MAX_PER_FEED = 500

/** All event occurrences overlapping [from, to) in one feed's text. */
export function eventsBetween(text: string, from: Date, to: Date, feed = 0): AgendaEvent[] {
  const comp = new ICAL.Component(ICAL.parse(text))
  // Register the feed's time zones so TZID references resolve correctly.
  for (const tz of comp.getAllSubcomponents('vtimezone')) {
    try {
      ICAL.TimezoneService.register(tz)
    } catch {
      /* duplicate or malformed: skip */
    }
  }
  const out: AgendaEvent[] = []
  const vevents = comp.getAllSubcomponents('vevent')
  // Overrides (RECURRENCE-ID) are attached to their master event.
  const masters = new Map<string, InstanceType<typeof ICAL.Event>>()
  const exceptions: InstanceType<typeof ICAL.Event>[] = []
  for (const ve of vevents) {
    const ev = new ICAL.Event(ve)
    if (ev.isRecurrenceException()) exceptions.push(ev)
    else masters.set(ev.uid, ev)
  }
  for (const ex of exceptions) masters.get(ex.uid)?.relateException(ex)
  const fromT = ICAL.Time.fromJSDate(from, true)
  const push = (title: string, uid: string, s: InstanceType<typeof ICAL.Time>, e: InstanceType<typeof ICAL.Time>, location: string) => {
    const start = s.toJSDate()
    const end = e.toJSDate()
    if (end > from && start < to) out.push({ uid, title: title || '(No title)', start, end, allDay: s.isDate, location, feed })
  }
  for (const ev of masters.values()) {
    if (out.length >= MAX_PER_FEED) break
    if (!ev.startDate) continue
    if (!ev.isRecurring()) {
      push(ev.summary, ev.uid, ev.startDate, ev.endDate ?? ev.startDate, ev.location ?? '')
      continue
    }
    const it = ev.iterator()
    let next: InstanceType<typeof ICAL.Time> | null
    let guard = 0
    while ((next = it.next()) && guard++ < 2000) {
      if (next.compare(fromT) < 0) {
        // Skip ahead cheaply: only details for occurrences that might overlap.
        const d = ev.getOccurrenceDetails(next)
        if (d.endDate.toJSDate() <= from) continue
      }
      const d = ev.getOccurrenceDetails(next)
      if (d.startDate.toJSDate() >= to) break
      push(d.item.summary, `${ev.uid}@${next.toString()}`, d.startDate, d.endDate, d.item.location ?? '')
      if (out.length >= MAX_PER_FEED) break
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime())
}

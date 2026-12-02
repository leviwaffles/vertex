// Verse of the Day: a curated list of 377 references (references only: the text comes from the bundled
// translations). Every entry is one verse or a few verses of one chapter, present in all four bundled
// translations (tests/unit/bible-votd.test.ts and scripts/check-votd.mjs check that). Pure.
import { parseReference, type BibleRef } from './reference'

// One book per line; entries separated by ";". Canonical order, so the day's verse moves through the Bible.
const LIST = `
Gen 1:1; Gen 1:27; Gen 1:31; Gen 2:7; Gen 12:2; Gen 15:6; Gen 18:14; Gen 28:15; Gen 50:20
Exod 3:14; Exod 14:14; Exod 15:2; Exod 20:3; Exod 33:14; Exod 34:6
Lev 19:18
Num 6:24-26; Num 23:19
Deut 6:4-5; Deut 7:9; Deut 8:3; Deut 30:19; Deut 31:6; Deut 31:8; Deut 33:27
Josh 1:8; Josh 1:9; Josh 24:15
Ruth 1:16
1 Sam 2:2; 1 Sam 12:24; 1 Sam 16:7
2 Sam 22:2; 2 Sam 22:31
1 Kgs 8:56
1 Chr 16:11; 1 Chr 16:34; 1 Chr 29:11
2 Chr 7:14; 2 Chr 16:9
Neh 9:6
Esth 4:14
Job 1:21; Job 12:10; Job 19:25; Job 23:10; Job 42:2
Ps 1:1-2; Ps 4:8; Ps 5:3; Ps 5:11; Ps 8:1; Ps 8:3-4; Ps 9:1; Ps 9:9-10; Ps 16:8; Ps 16:11; Ps 18:2; Ps 18:30; Ps 19:1; Ps 19:14; Ps 20:7; Ps 23:1; Ps 23:4; Ps 23:6; Ps 24:1; Ps 25:4-5; Ps 27:1; Ps 27:4; Ps 27:14; Ps 28:7; Ps 29:11; Ps 30:5; Ps 31:24; Ps 32:8; Ps 33:4; Ps 34:4; Ps 34:8; Ps 34:18; Ps 36:5; Ps 37:4; Ps 37:5; Ps 37:7; Ps 37:23-24; Ps 40:1; Ps 42:1; Ps 42:11; Ps 46:1; Ps 46:10; Ps 51:10; Ps 51:12; Ps 55:22; Ps 56:3; Ps 57:10; Ps 61:2; Ps 62:1; Ps 62:8; Ps 63:1; Ps 63:3; Ps 68:19; Ps 73:26; Ps 84:10; Ps 84:11; Ps 86:5; Ps 90:2; Ps 90:12; Ps 91:1; Ps 91:2; Ps 91:11; Ps 92:1; Ps 95:6; Ps 96:1; Ps 100:4; Ps 100:5; Ps 103:1-2; Ps 103:8; Ps 103:12; Ps 107:1; Ps 112:7; Ps 116:1; Ps 118:24; Ps 119:11; Ps 119:105; Ps 119:114; Ps 121:1-2; Ps 121:8; Ps 126:5; Ps 127:1; Ps 130:5; Ps 136:1; Ps 138:8; Ps 139:14; Ps 139:23-24; Ps 143:8; Ps 145:3; Ps 145:9; Ps 145:18; Ps 146:5; Ps 147:3; Ps 150:6
Prov 3:5-6; Prov 4:23; Prov 9:10; Prov 10:12; Prov 11:25; Prov 12:25; Prov 15:1; Prov 16:3; Prov 16:9; Prov 16:24; Prov 17:17; Prov 18:10; Prov 18:24; Prov 19:21; Prov 22:6; Prov 27:17; Prov 30:5; Prov 31:30
Eccl 3:1; Eccl 3:11; Eccl 4:9; Eccl 12:13
Isa 6:8; Isa 9:6; Isa 12:2; Isa 25:1; Isa 26:3; Isa 26:4; Isa 30:15; Isa 30:18; Isa 40:8; Isa 40:29; Isa 40:31; Isa 41:10; Isa 41:13; Isa 43:2; Isa 43:18-19; Isa 43:25; Isa 46:4; Isa 49:16; Isa 53:5; Isa 54:10; Isa 55:6; Isa 55:8-9; Isa 55:11; Isa 58:11; Isa 60:1; Isa 64:8; Isa 65:24
Jer 15:16; Jer 17:7; Jer 29:11; Jer 29:13; Jer 31:3; Jer 32:17; Jer 33:3
Lam 3:22-23; Lam 3:25
Ezek 36:26
Dan 12:3
Hos 6:3
Joel 2:13
Amos 5:24
Mic 6:8; Mic 7:7; Mic 7:18
Nah 1:7
Zeph 3:17
Zech 4:6
Mal 3:6
Matt 4:4; Matt 4:19; Matt 5:3; Matt 5:6; Matt 5:8; Matt 5:9; Matt 5:14; Matt 5:16; Matt 6:6; Matt 6:21; Matt 6:33; Matt 6:34; Matt 7:7; Matt 7:12; Matt 11:28; Matt 11:29; Matt 18:20; Matt 19:26; Matt 22:37; Matt 24:35; Matt 25:40; Matt 28:19; Matt 28:20
Mark 9:23; Mark 10:27; Mark 10:45; Mark 11:24; Mark 12:30; Mark 16:15
Luke 1:37; Luke 1:46-47; Luke 2:10-11; Luke 2:14; Luke 6:31; Luke 6:36; Luke 6:38; Luke 9:23; Luke 11:9; Luke 12:32; Luke 15:10; Luke 19:10
John 1:1; John 1:4; John 1:5; John 1:12; John 1:14; John 3:16; John 3:17; John 3:30; John 4:24; John 6:35; John 6:68; John 8:12; John 8:32; John 10:10; John 10:11; John 11:25; John 13:34; John 13:35; John 14:1; John 14:6; John 14:27; John 15:5; John 15:12; John 15:13; John 16:33; John 20:29
Acts 1:8; Acts 4:12; Acts 16:31; Acts 17:28; Acts 20:35
Rom 1:16; Rom 5:8; Rom 6:23; Rom 8:1; Rom 8:18; Rom 8:28; Rom 8:31; Rom 8:37; Rom 8:38-39; Rom 10:9; Rom 10:17; Rom 12:1; Rom 12:2; Rom 12:12; Rom 12:21; Rom 15:13
1 Cor 2:9; 1 Cor 10:13; 1 Cor 10:31; 1 Cor 13:4; 1 Cor 13:13; 1 Cor 15:57; 1 Cor 15:58; 1 Cor 16:14
2 Cor 1:3-4; 2 Cor 4:16; 2 Cor 4:18; 2 Cor 5:7; 2 Cor 5:17; 2 Cor 9:7; 2 Cor 9:8; 2 Cor 12:9
Gal 2:20; Gal 5:1; Gal 5:22-23; Gal 6:2; Gal 6:9
Eph 2:8-9; Eph 2:10; Eph 3:20-21; Eph 4:29; Eph 4:32; Eph 6:10
Phil 1:6; Phil 1:21; Phil 2:3; Phil 3:13-14; Phil 4:4; Phil 4:6; Phil 4:7; Phil 4:8; Phil 4:13; Phil 4:19
Col 2:6-7; Col 3:2; Col 3:15; Col 3:23-24
1 Thess 5:11; 1 Thess 5:16-18
2 Thess 3:3
1 Tim 4:12; 1 Tim 6:6
2 Tim 1:7; 2 Tim 3:16-17; 2 Tim 4:7
Heb 4:12; Heb 4:16; Heb 10:23; Heb 11:1; Heb 11:6; Heb 12:2; Heb 13:5; Heb 13:8
Jas 1:2-3; Jas 1:5; Jas 1:17; Jas 1:22; Jas 4:8; Jas 5:16
1 Pet 4:8; 1 Pet 5:7
2 Pet 1:3; 2 Pet 3:9
1 John 1:9; 1 John 3:1; 1 John 3:18; 1 John 4:7; 1 John 4:18; 1 John 4:19; 1 John 5:14
Jude 1:24-25
Rev 1:8; Rev 3:20; Rev 21:4; Rev 21:5
`

export const VOTD_REFS: readonly string[] = LIST.split(/[;\n]/)
  .map((s) => s.trim())
  .filter(Boolean)

export interface VotdRef {
  book: string
  chapter: number
  verse: number
  /** Last verse, same chapter. */
  end: number
}

/** A list entry as book, chapter and verses (null for anything that isn't one span of one chapter). */
export function votdRef(text: string): VotdRef | null {
  const r: BibleRef | null = parseReference(text)
  const s = r?.spans.length === 1 ? r.spans[0] : null
  if (!r || !s || s.verse === null || s.endChapter !== s.chapter) return null
  return { book: r.book, chapter: s.chapter, verse: s.verse, end: s.endVerse ?? s.verse }
}

/** Day number of a local date (days since 1970-01-01 in local time, so it changes at local midnight). */
export function localDayNumber(d: Date): number {
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)
}

/** Day of the year, 1 to 366. */
export function dayOfYear(d: Date): number {
  return localDayNumber(d) - localDayNumber(new Date(d.getFullYear(), 0, 1)) + 1
}

/** Today's entry (the brief's dayOfYear % 377), and `next` steps on for the day's alternates. */
export function votdIndex(d: Date, next = 0, n = VOTD_REFS.length): number {
  return (((dayOfYear(d) + next) % n) + n) % n
}

/** "Random from my saved verses": the same pick all day, a different order every day. */
export function savedIndex(d: Date, next: number, n: number): number {
  if (n <= 0) return 0
  // A fixed shuffle of the day number (Knuth's multiplicative hash), then step through.
  const seed = Math.imul(localDayNumber(d) + 1, 2654435761) >>> 0
  return (seed + next) % n
}

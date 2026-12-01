// The 66 books in canonical order: OSIS id, full name, chapter count and common abbreviations.
// The name and the OSIS id are always accepted too; matching ignores case, spaces and periods.

export interface BibleBook {
  /** 1 to 66. */
  order: number
  osis: string
  name: string
  chapters: number
  testament: 'OT' | 'NT'
  /** The abbreviation shown in chips. */
  short: string
  abbr: string[]
}

// osis | name | chapters | abbreviations (the first is the one shown)
const TABLE = `
Gen|Genesis|50|Gen Ge Gn
Exod|Exodus|40|Ex Exo
Lev|Leviticus|27|Lev Le Lv
Num|Numbers|36|Num Nu Nm Nb
Deut|Deuteronomy|34|Deut De Deu Dt
Josh|Joshua|24|Josh Jos Jsh
Judg|Judges|21|Judg Jdg Jg Jdgs
Ruth|Ruth|4|Ruth Ru Rth Rut
1Sam|1 Samuel|31|1Sam 1Sa 1S 1Sm
2Sam|2 Samuel|24|2Sam 2Sa 2S 2Sm
1Kgs|1 Kings|22|1Kgs 1Ki 1Kin 1Kg 1K
2Kgs|2 Kings|25|2Kgs 2Ki 2Kin 2Kg 2K
1Chr|1 Chronicles|29|1Chr 1Ch 1Chron
2Chr|2 Chronicles|36|2Chr 2Ch 2Chron
Ezra|Ezra|10|Ezra Ezr
Neh|Nehemiah|13|Neh Ne
Esth|Esther|10|Esth Est Es
Job|Job|42|Job Jb
Ps|Psalms|150|Ps Psa Psalm Pss Pslm Psm
Prov|Proverbs|31|Prov Pro Prv Pr Proverb
Eccl|Ecclesiastes|12|Eccl Ecc Ec Eccles Qoh
Song|Song of Solomon|8|Song SS SoS Sng Songs SongOfSongs Canticles Cant
Isa|Isaiah|66|Isa Is
Jer|Jeremiah|52|Jer Je Jr
Lam|Lamentations|5|Lam La
Ezek|Ezekiel|48|Ezek Eze Ezk
Dan|Daniel|12|Dan Da Dn
Hos|Hosea|14|Hos Ho
Joel|Joel|3|Joel Joe Jl
Amos|Amos|9|Amos Am Amo
Obad|Obadiah|1|Obad Ob Oba
Jonah|Jonah|4|Jonah Jon Jnh
Mic|Micah|7|Mic Mi Mc
Nah|Nahum|3|Nah Na
Hab|Habakkuk|3|Hab Hb
Zeph|Zephaniah|3|Zeph Zep Zp
Hag|Haggai|2|Hag Hg
Zech|Zechariah|14|Zech Zec Zc
Mal|Malachi|4|Mal Ml
Matt|Matthew|28|Matt Mt Mat
Mark|Mark|16|Mark Mk Mrk Mar
Luke|Luke|24|Luke Lk Luk
John|John|21|John Jn Jhn Joh
Acts|Acts|28|Acts Ac Act ActsOfTheApostles
Rom|Romans|16|Rom Ro Rm
1Cor|1 Corinthians|16|1Cor 1Co
2Cor|2 Corinthians|13|2Cor 2Co
Gal|Galatians|6|Gal Ga
Eph|Ephesians|6|Eph Ephes
Phil|Philippians|4|Phil Php Pp Philip
Col|Colossians|4|Col
1Thess|1 Thessalonians|5|1Thess 1Th 1Thes
2Thess|2 Thessalonians|3|2Thess 2Th 2Thes
1Tim|1 Timothy|6|1Tim 1Ti 1Tm
2Tim|2 Timothy|4|2Tim 2Ti 2Tm
Titus|Titus|3|Titus Tit Ti
Phlm|Philemon|1|Phlm Phm Philem Pm
Heb|Hebrews|13|Heb
Jas|James|5|Jas Jam Jms Jm
1Pet|1 Peter|5|1Pet 1Pe 1Pt 1P
2Pet|2 Peter|3|2Pet 2Pe 2Pt 2P
1John|1 John|5|1John 1Jn 1Jhn 1Jo 1Joh
2John|2 John|1|2John 2Jn 2Jhn 2Jo 2Joh
3John|3 John|1|3John 3Jn 3Jhn 3Jo 3Joh
Jude|Jude|1|Jude Jud
Rev|Revelation|22|Rev Re Rv Apocalypse Revelations RevelationOfJohn
`

/** "1 Sam." -> "1sam" */
export const bookKey = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '')

export const BOOKS: readonly BibleBook[] = TABLE.trim()
  .split('\n')
  .map((row, i) => {
    const [osis, name, chapters, abbr] = row.split('|')
    const list = abbr.split(' ')
    return { order: i + 1, osis, name, chapters: Number(chapters), testament: i < 39 ? 'OT' : 'NT', short: list[0].replace(/^([123])/, '$1 '), abbr: list }
  })

const byOsis = new Map(BOOKS.map((b) => [b.osis, b]))
export const bookByOsis = (osis: string): BibleBook | undefined => byOsis.get(osis)

const byKey = new Map<string, BibleBook>()
for (const b of BOOKS) for (const k of [b.name, b.osis, ...b.abbr]) byKey.set(bookKey(k), b)

/** A book by name, abbreviation or OSIS id, or by the start of its name (3+ letters) if only one fits. */
export function findBook(text: string): BibleBook | null {
  const k = bookKey(text)
  const exact = byKey.get(k)
  if (exact) return exact
  if (k.replace(/^\d/, '').length < 3) return null
  const starts = BOOKS.filter((b) => bookKey(b.name).startsWith(k))
  return starts.length === 1 ? starts[0] : null
}

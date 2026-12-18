/**
 * Lectura de la zona MRZ (las líneas con «<<<» del pie de un documento de
 * identidad o del pasaporte), según el documento 9303 de la OACI. Sin
 * librerías: el texto llega del OCR (`ocr.ts`) o escrito a mano.
 *
 * - TD1 (3 líneas de 30): DNI español, TIE (NIE), carte d'identité
 *   biométrique argelina y la mayoría de los documentos de identidad.
 * - TD2 (2 líneas de 36): algunos documentos de identidad antiguos.
 * - TD3 (2 líneas de 44): pasaportes.
 *
 * Cada dato numérico lleva su dígito de control (pesos 7, 3, 1): si cuadran
 * todos, la lectura es fiable (`valid`). El OCR confunde a veces O con 0 o
 * I con 1, así que en las posiciones que solo pueden ser cifras se corrige.
 */

export type MrzFormat = "TD1" | "TD2" | "TD3"

export type MrzResult = {
  format: MrzFormat
  /** «ID», «IR», «P<»… */
  document_code: string
  /** País que lo expide (ISO 3166 alfa-3: ESP, DZA…). */
  issuing_country: string
  document_number: string
  /** Datos opcionales (en el DNI español, el número de DNI con su letra). En la CNI argelina va vacío: el NIN se escribe aparte (`nin.ts`). */
  personal_number: string | null
  surname: string
  given_names: string
  nationality: string
  /** AAAA-MM-DD, o null si la fecha no es válida. */
  birth_date: string | null
  sex: "M" | "F" | null
  expiry_date: string | null
  checks: { document_number: boolean; birth_date: boolean; expiry_date: boolean; composite: boolean }
  /** Cuadran todos los dígitos de control. */
  valid: boolean
}

const charValue = (c: string): number => {
  if (c >= "0" && c <= "9") return c.charCodeAt(0) - 48
  if (c >= "A" && c <= "Z") return c.charCodeAt(0) - 55
  return 0
}

/** Dígito de control de la OACI (pesos 7, 3, 1). */
export function checkDigit(value: string): string {
  const weights = [7, 3, 1]
  let sum = 0
  for (let i = 0; i < value.length; i++) sum += charValue(value[i]) * weights[i % 3]
  return String(sum % 10)
}

/** `<` vale 0 como dígito de control cuando el campo está vacío. */
const checks = (value: string, digit: string) => checkDigit(value) === (digit === "<" ? "0" : digit)

const DIGIT_FIX: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", L: "1", Z: "2", S: "5", G: "6", B: "8" }
/** En las posiciones que solo pueden ser cifras, corrige las confusiones típicas del OCR. */
const digits = (value: string) => value.replace(/[A-Z]/g, (c) => DIGIT_FIX[c] ?? c)
const digitOrFiller = (c: string) => (c === "<" ? c : digits(c))
const LETTER_FIX: Record<string, string> = { "0": "O", "1": "I", "2": "Z", "5": "S", "6": "G", "8": "B" }
/** En los códigos de país (solo letras), al revés. */
const letters = (value: string) => value.replace(/[0-9]/g, (c) => LETTER_FIX[c] ?? c)

const clean = (value: string) => value.replace(/<+$/g, "").replace(/</g, " ").trim()

function parseName(field: string): { surname: string; given_names: string } {
  const [surname, ...rest] = field.split("<<")
  return { surname: clean(surname ?? ""), given_names: clean(rest.join("<<")) }
}

/** AAMMDD → AAAA-MM-DD. Nacimiento: siglo pasado si el año aún no ha llegado; caducidad: siempre 20xx. */
function parseDate(yymmdd: string, kind: "birth" | "expiry", now = new Date()): string | null {
  if (!/^\d{6}$/.test(yymmdd)) return null
  const yy = Number(yymmdd.slice(0, 2))
  const mm = Number(yymmdd.slice(2, 4))
  const dd = Number(yymmdd.slice(4, 6))
  const current = now.getUTCFullYear() % 100
  const year = kind === "birth" ? (yy > current ? 1900 + yy : 2000 + yy) : 2000 + yy
  const date = new Date(Date.UTC(year, mm - 1, dd))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== mm - 1 || date.getUTCDate() !== dd) return null
  return date.toISOString().slice(0, 10)
}

const sexOf = (c: string): "M" | "F" | null => (c === "M" ? "M" : c === "F" ? "F" : null)

function parseTd1([l1, l2, l3]: string[], now?: Date): MrzResult {
  let number = l1.slice(5, 14)
  let numberCheck = digitOrFiller(l1[14])
  let optional1 = l1.slice(15, 30)
  // Número largo: sigue en los datos opcionales y su dígito de control va al final.
  if (l1[14] === "<" && /[A-Z0-9]/.test(optional1[0] ?? "")) {
    const end = optional1.indexOf("<")
    const tail = end === -1 ? optional1 : optional1.slice(0, end)
    number += tail.slice(0, -1)
    numberCheck = digitOrFiller(tail.slice(-1))
    optional1 = end === -1 ? "" : optional1.slice(end)
  }
  const birth = digits(l2.slice(0, 6))
  const birthCheck = digitOrFiller(l2[6])
  const expiry = digits(l2.slice(8, 14))
  const expiryCheck = digitOrFiller(l2[14])
  const composite = digitOrFiller(l2[29])
  const compositeValue = l1.slice(5, 30) + birth + birthCheck + expiry + expiryCheck + l2.slice(18, 29)
  const personal = [clean(optional1), clean(l2.slice(18, 29))].filter(Boolean).join(" ")
  const c = {
    document_number: checks(number, numberCheck),
    birth_date: checks(birth, birthCheck),
    expiry_date: checks(expiry, expiryCheck),
    composite: checks(compositeValue, composite),
  }
  return {
    format: "TD1",
    document_code: clean(l1.slice(0, 2)) || l1.slice(0, 1),
    issuing_country: clean(letters(l1.slice(2, 5))),
    document_number: clean(number),
    personal_number: personal || null,
    ...parseName(l3),
    nationality: clean(letters(l2.slice(15, 18))),
    birth_date: parseDate(birth, "birth", now),
    sex: sexOf(l2[7]),
    expiry_date: parseDate(expiry, "expiry", now),
    checks: c,
    valid: Object.values(c).every(Boolean),
  }
}

/** TD2 (36) y TD3 (44) tienen la misma segunda línea, salvo la longitud de los datos opcionales. */
function parseTwoLines([l1, l2]: string[], format: "TD2" | "TD3", now?: Date): MrzResult {
  const len = format === "TD3" ? 44 : 36
  const number = l2.slice(0, 9)
  const numberCheck = digitOrFiller(l2[9])
  const birth = digits(l2.slice(13, 19))
  const birthCheck = digitOrFiller(l2[19])
  const expiry = digits(l2.slice(21, 27))
  const expiryCheck = digitOrFiller(l2[27])
  const optional = format === "TD3" ? l2.slice(28, 42) : l2.slice(28, 35)
  const composite = digitOrFiller(l2[len - 1])
  const compositeValue = number + numberCheck + birth + birthCheck + expiry + expiryCheck + l2.slice(28, len - 1)
  const c = {
    document_number: checks(number, numberCheck),
    birth_date: checks(birth, birthCheck),
    expiry_date: checks(expiry, expiryCheck),
    composite: checks(compositeValue, composite),
  }
  // En el TD3 hay además un dígito de control de los datos opcionales.
  if (format === "TD3" && !checks(optional, digitOrFiller(l2[42]))) c.composite = false
  return {
    format,
    document_code: clean(l1.slice(0, 2)) || l1.slice(0, 1),
    issuing_country: clean(letters(l1.slice(2, 5))),
    document_number: clean(number),
    personal_number: clean(optional) || null,
    ...parseName(l1.slice(5, len)),
    nationality: clean(letters(l2.slice(10, 13))),
    birth_date: parseDate(birth, "birth", now),
    sex: sexOf(l2[20]),
    expiry_date: parseDate(expiry, "expiry", now),
    checks: c,
    valid: Object.values(c).every(Boolean),
  }
}

/** Una línea del OCR tal como puede ser de la MRZ: mayúsculas, sin espacios, «<» bien escritos. */
function normalizeLine(line: string): string {
  return line
    .toUpperCase()
    .replace(/[«‹＜≤]/g, "<")
    .replace(/\s+/g, "")
    .replace(/[^A-Z0-9<]/g, "")
    .replace(/[<KL]{4,}/g, fillerRun)
    // Una K o L suelta entre dos tiras de «<» es relleno mal leído («ABDEL<<<K<<<»).
    .replace(/<<[KL](?=<<)/g, "<<<")
}

/**
 * Con la lista de caracteres permitidos, Tesseract lee a veces los «<» de
 * relleno como K o L («<<<<<L<KLLLLLKLK»). En una tira de 4 o más que solo
 * tiene «<», K y L, las K y L que van entre «<» son relleno. Las que van
 * pegadas a otra letra o cifra al principio o al final de la tira son de la
 * palabra («HALL<<ANNA», «WILL<<<») y se dejan. Una tira de 6 o más K y L
 * sin ningún «<» es relleno entero: ningún nombre es así.
 */
function fillerRun(run: string, offset: number, line: string): string {
  if ((run.match(/[KL]/g)?.length ?? 0) < 2) return run
  if (!run.includes("<")) return run.length >= 6 ? "<".repeat(run.length) : run
  const before = offset > 0 ? line[offset - 1] : ""
  const after = line[offset + run.length] ?? ""
  const head = /[A-Z0-9]/.test(before) ? run.match(/^[KL]*/)![0] : ""
  const tail = /[A-Z0-9]/.test(after) ? run.match(/[KL]*$/)![0] : ""
  return head + "<".repeat(run.length - head.length - tail.length) + tail
}

/**
 * Formas posibles de una línea con su longitud: los «<» del final que sobran
 * o faltan son lo más habitual; si sobra un carácter, también la línea sin
 * cada uno de ellos (el OCR a veces ve uno de más, como «UTO0D» por «UTOD»).
 */
function fits(line: string, len: number): string[] {
  if (line.length === len) return [line]
  const out = new Set<string>()
  if (line.length > len) {
    const trimmed = line.replace(/<+$/, (m) => m.slice(0, Math.max(0, m.length - (line.length - len))))
    if (trimmed.length === len) out.add(trimmed)
    // El relleno de más puede ir antes del último dígito de control (segunda línea del TD1).
    const inner = line.replace(/<+(?=[0-9]$)/, (m) => m.slice(0, Math.max(0, m.length - (line.length - len))))
    if (inner.length === len) out.add(inner)
    if (line.length === len + 1) for (let i = 0; i < line.length; i++) out.add(line.slice(0, i) + line.slice(i + 1))
  } else if (len - line.length <= 3 && /<$/.test(line)) {
    out.add(line.padEnd(len, "<"))
  }
  return [...out]
}

/** Todas las combinaciones de las formas de cada línea (como mucho unas miles). */
function combos(options: string[][]): string[][] {
  return options.reduce<string[][]>((acc, opts) => acc.flatMap((prefix) => opts.map((o) => [...prefix, o])), [[]])
}

/**
 * Una línea candidata: solo A-Z, 0-9 y <, y con relleno o con una longitud
 * cercana a la de una línea MRZ (30, 36 o 44); con los campos opcionales
 * llenos, una línea válida puede no tener ningún «<».
 */
const looksLikeMrz = (line: string) =>
  line.length >= 26 && /^[A-Z0-9<]+$/.test(line) && (line.includes("<") || [30, 36, 44].some((len) => Math.abs(line.length - len) <= 1))

/**
 * Busca la MRZ en un texto (el del OCR, con más cosas alrededor, o el que
 * escribe Smayta a mano) y la lee. Si hay varias lecturas posibles, se queda
 * con la que más dígitos de control cumple. null si no hay ninguna.
 */
export function findMrz(text: string, now?: Date): MrzResult | null {
  const lines = text.split(/\r?\n/).map(normalizeLine).filter(looksLikeMrz)
  const candidates: MrzResult[] = []
  for (let i = 0; i < lines.length; i++) {
    const three = lines.slice(i, i + 3)
    if (three.length === 3) {
      for (const fitted of combos(three.map((l) => fits(l, 30)))) {
        // «D»: carné de conducir con MRZ (Argelia, «DL»).
        if (/^[AICD]/.test(fitted[0])) candidates.push(parseTd1(fitted, now))
      }
    }
    const two = lines.slice(i, i + 2)
    if (two.length === 2) {
      for (const [format, len] of [["TD3", 44], ["TD2", 36]] as const) {
        for (const fitted of combos(two.map((l) => fits(l, len)))) {
          if (/^[PAIC]/.test(fitted[0])) candidates.push(parseTwoLines(fitted, format, now))
        }
      }
    }
  }
  if (!candidates.length) return null
  // A igualdad de dígitos de control, la primera (la que menos se ha tocado).
  const score = (r: MrzResult) => Object.values(r.checks).filter(Boolean).length
  return candidates.reduce((best, r) => (score(r) > score(best) ? r : best))
}

/**
 * El número del documento que se compara con el NIF de la persona o la
 * tienda: en el DNI español va en los datos opcionales (el número del TD1
 * es el del soporte); en el resto, el número del documento.
 */
export function identityNumberOf(r: Pick<MrzResult, "issuing_country" | "document_code" | "document_number" | "personal_number">): string {
  if (r.issuing_country === "ESP" && r.document_code.startsWith("I") && r.personal_number) {
    const dni = r.personal_number.split(" ")[0]
    if (/^[0-9XYZ][0-9]{7}[A-Z]$/.test(dni)) return dni
  }
  return r.document_number
}

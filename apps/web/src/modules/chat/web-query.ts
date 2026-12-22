// The gate on what may leave as a search query (docs/adr/0098 section 2). It runs before any
// call, so it holds whoever asked for the query, a web page included.

const MIN_CHARS = 3;
const MAX_CHARS = 120;

const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const ADDRESS = /@|:\/\/|www\./i;
// A look-alike letter would carry a word past the list below.
const OTHER_SCRIPT = /[^\P{L}\p{Script=Latin}]/u;

// The only figures a query may hold: share and unit tickers by B3's class suffixes, B3, quarters
// and the years a market question names, each as a whole word.
const ALLOWED_FIGURES =
  /(?<![\p{L}\p{N}]|\p{N}[.,])(?:[A-Z][A-Z0-9][A-Z]{2}(?:[3-8]|11|3[1-9])|B3|[1-4][TQ]\d{2}(?:\d{2})?|20[1-3]\d)(?![\p{L}\p{N}]|[.,]\p{N})/gu;

// "um" and "uma" are articles, and unaccented "nos" is "in the": both are left to pass.
const PERSONAL_WORDS = new Set(
  (
    "eu meu meus minha minhas nosso nossa nossos nossas " +
    "comprei vendi lancei tenho paguei investi montei possuo possuir possui possuimos " +
    "compramos vendemos temos lancamos montamos pagamos " +
    "i my mine we our bought sold own owns paid " +
    "dois duas tres quatro cinco seis sete oito nove " +
    "dez onze doze treze quatorze catorze quinze dezesseis dezessete dezoito dezenove " +
    "vinte trinta quarenta cinquenta sessenta setenta oitenta noventa cem cento " +
    "mil milhao milhoes bilhao bilhoes " +
    "two three four five six seven eight nine ten " +
    "eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen " +
    "twenty thirty forty fifty sixty seventy eighty ninety " +
    "duzia duzias dezena dezenas centena centenas milhar milhares meia one dozen dozens half " +
    "hundred hundreds thousand thousands million millions billion billions"
  ).split(" "),
);
const NOS_WITH_ACCENT = /(?<![\p{L}\p{N}])nós(?![\p{L}\p{N}])/iu;
const NAME_PARTICLES = new Set(["da", "de", "do", "das", "dos", "e"]);
// A year followed by one of these is a quantity ("2030 opções").
const COUNTED_YEAR =
  /20\d{2}\s+(?:de\s+)?(?:acao|acoes|opcao|opcoes|papel|papeis|lotes?|contratos?|cotas?|units?|reais|calls?|puts?)\b/;
const HUNDREDS = /^(?:duzent|trezent|quatrocent|quinhent|seiscent|setecent|oitocent|novecent)/;

function folded(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function wordsOf(text: string): string[] {
  return folded(text).match(/[\p{L}\p{N}]+/gu) ?? [];
}

function holds(words: readonly string[], sought: readonly string[]): boolean {
  if (sought.length === 0) return false;
  return words.some((_, start) => sought.every((word, index) => words[start + index] === word));
}

function withoutParticles(words: readonly string[]): string[] {
  return words.filter((word) => !NAME_PARTICLES.has(word));
}

function namesAccount(words: readonly string[], [name = "", email = ""]: readonly string[]) {
  const nameWords = withoutParticles(wordsOf(name));
  // Also covers a name of words too short to count one by one.
  if (holds(withoutParticles(words), nameWords)) return true;
  const telling = new Set(nameWords.filter((word) => word.length >= 3));
  if ([...telling].filter((word) => words.includes(word)).length >= 2) return true;
  const localWords = wordsOf(email.split("@")[0] ?? "");
  // A local part this short is an ordinary word of a query ("da").
  const localPart = localWords.join("").length >= 3 ? localWords : [];
  return holds(words, wordsOf(email)) || holds(words, localPart);
}

export function checkSearchQuery(query: string, identity: readonly string[]): boolean {
  const normalized = query.normalize("NFKC").trim();
  if (normalized.length < MIN_CHARS || normalized.length > MAX_CHARS) return false;
  if (UNPRINTABLE.test(normalized) || ADDRESS.test(normalized)) return false;
  if (OTHER_SCRIPT.test(normalized)) return false;
  if (/\p{N}/u.test(normalized.replace(ALLOWED_FIGURES, " "))) return false;
  if (COUNTED_YEAR.test(folded(normalized))) return false;
  if (NOS_WITH_ACCENT.test(normalized)) return false;
  const words = wordsOf(normalized);
  if (words.some((word) => PERSONAL_WORDS.has(word) || HUNDREDS.test(word))) return false;
  return !namesAccount(words, identity);
}

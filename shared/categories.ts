export const CATEGORIES = [
  "Food",
  "Groceries",
  "Transport",
  "Shopping",
  "Bills",
  "Subscriptions",
  "Fun",
  "Health",
  "Travel",
  "Study",
  "Other",
] as const;
export type Category = (typeof CATEGORIES)[number];

/** Corrections he has made: word to category. These always win. */
export type CategoryRules = Readonly<Record<string, Category>>;

const WORDS: Record<Exclude<Category, "Other">, string> = {
  Food: `shawarma biryani karak chai tea coffee lunch dinner breakfast snack snacks burger pizza
    zomato swiggy talabat deliveroo noon-food mess canteen restaurant cafe dosa idli parotta porotta
    mandi falafel juice kfc mcdonalds starbucks samosa thali food icecream dessert`,
  Groceries: `lulu carrefour grocery groceries supermarket spinneys nesto viva union-coop bigbasket
    blinkit zepto instamart dmart vegetables fruits milk eggs bread water`,
  Transport: `careem uber ola rapido auto rickshaw taxi cab metro bus nol salik petrol fuel diesel
    parking train toll fastag rta hala`,
  Shopping: `shoes shirt clothes jeans dress amazon flipkart myntra noon namshi ikea zara hm
    decathlon headphones charger gift watch bag`,
  Bills: `dewa sewa addc fewa etisalat du rent electricity recharge jio airtel vi wifi internet
    broadband phone gas chiller laundry`,
  Subscriptions: `netflix spotify youtube prime icloud chatgpt claude hotstar shahid osn disney
    subscription membership`,
  Fun: `movie cinema vox pvr game games ps5 ps4 xbox steam concert bowling cricket football arcade party`,
  Health: `pharmacy medicine medicines doctor hospital clinic dentist gym protein haircut salon barber`,
  Travel: `flight flights hotel visa airbnb emirates flydubai indigo airindia makemytrip booking luggage`,
  Study: `book books course udemy coursera tuition exam fees stationery pen notebook printout college`,
};

const BUILT_IN = new Map<string, Category>(
  Object.entries(WORDS).flatMap(([category, words]) =>
    words.split(/\s+/).map((word) => [word, category as Category] as const),
  ),
);

const FILLER = new Set(["a", "an", "and", "at", "for", "from", "in", "my", "of", "on", "the", "to", "with"]);

export function noteWords(note: string): string[] {
  return note.toLowerCase().match(/[\p{L}\p{M}\p{N}]+(?:[-'][\p{L}\p{M}\p{N}]+)*/gu) ?? [];
}

const learned = (rules: CategoryRules, word: string) =>
  Object.hasOwn(rules, word) ? rules[word] : undefined;

export function guessCategory(note: string, rules: CategoryRules = {}): Category {
  // A whole shop name, remembered from a statement.
  const whole = learned(rules, note.trim().toLowerCase());
  if (whole) return whole;
  const words = noteWords(note);
  for (const word of words) {
    const category = learned(rules, word);
    if (category) return category;
  }
  for (const word of words) {
    const category = BUILT_IN.get(word);
    if (category) return category;
  }
  return "Other";
}

/** The word a correction should be remembered for, or null if there is nothing useful. */
export function wordToRemember(note: string, rules: CategoryRules = {}): string | null {
  const words = noteWords(note).filter((word) => !FILLER.has(word) && !/^\d+$/.test(word));
  return (
    words.find((word) => learned(rules, word)) ?? words.find((word) => BUILT_IN.has(word)) ?? words[0] ?? null
  );
}

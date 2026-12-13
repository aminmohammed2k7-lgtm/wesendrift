const MONTHS_EN = [
  "Meskerem",
  "Tikimt",
  "Hidar",
  "Tahsas",
  "Tir",
  "Yekatit",
  "Megabit",
  "Miazia",
  "Ginbot",
  "Sene",
  "Hamle",
  "Nehase",
  "Pagume",
];

const MONTHS_AM = [
  "መስከረም",
  "ጥቅምት",
  "ኅዳር",
  "ታኅሣሥ",
  "ጥር",
  "የካቲት",
  "መጋቢት",
  "ሚያዝያ",
  "ግንቦት",
  "ሰኔ",
  "ሐምሌ",
  "ነሐሴ",
  "ጳጉሜ",
];

export type EthiopianDate = { year: number; month: number; day: number };

function gregorianToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
}

export function gregorianToEthiopian(iso: string): EthiopianDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const jdn = gregorianToJdn(year, month, day);
  const epoch = 1723856;
  let r = (jdn - epoch) % 1461;
  if (r < 0) r += 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const ethYear = 4 * Math.floor((jdn - epoch) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460);
  const ethMonth = Math.floor(n / 30) + 1;
  const ethDay = (n % 30) + 1;
  if (ethMonth < 1 || ethMonth > 13) return null;
  return { year: ethYear, month: ethMonth, day: ethDay };
}

export function formatEthiopian(iso: string, lang: "en" | "am"): string {
  const date = gregorianToEthiopian(iso);
  if (!date) return "";
  const month = (lang === "am" ? MONTHS_AM : MONTHS_EN)[date.month - 1];
  return lang === "am" ? `${month} ${date.day}፣ ${date.year} ዓ.ም.` : `${month} ${date.day}, ${date.year} EC`;
}

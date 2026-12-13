import type { ChartInput } from "./engine.ts";

export type DemoCase = {
  id: string;
  en: string;
  am: string;
  detailEn: string;
  detailAm: string;
  input: ChartInput;
};

const flags = {
  bleed: "bleeding_10",
  stool: "black_stool",
  urine: "red_urine",
  cough: "coughing_blood",
  head: "severe_headache",
  leg: "leg_swelling",
  click: "muffled_click",
};

export const RED_FLAGS: { id: string; en: string; am: string }[] = [
  { id: flags.bleed, en: "Bleeding that lasts more than 10 minutes", am: "ከ10 ደቂቃ በላይ የሚቆይ የደም መፍሰስ" },
  { id: flags.stool, en: "Black or tarry stool", am: "ጥቁር ወይም ሬንጅ የመሰለ ሰገራ" },
  { id: flags.urine, en: "Red or brown urine", am: "ቀይ ወይም ቡናማ ሽንት" },
  { id: flags.cough, en: "Vomiting or coughing blood", am: "ደም ማስመለስ ወይም ደም ማሳል" },
  { id: flags.head, en: "Sudden severe headache or vision change", am: "ድንገተኛ ከባድ ራስ ምታት ወይም የማየት ለውጥ" },
  { id: flags.leg, en: "Sudden one-sided leg swelling, chest pain, or breathlessness", am: "ድንገተኛ የአንድ ጎን እግር እብጠት፣ የደረት ሕመም ወይም የትንፋሽ ማጠር" },
  { id: flags.click, en: "Mechanical valve click newly muffled", am: "የቫልቭ ጠቅታ ድንገት የደበዘዘ" },
];

const ASOF = "2026-12-13";

function shiftIso(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function datedInrs(points: { day: number; inr: number }[], daysSinceLast: number): { date: string; inr: number }[] {
  const lastDay = Math.max(...points.map((point) => point.day));
  const lastDate = shiftIso(ASOF, -daysSinceLast);
  return points.map((point) => ({
    date: shiftIso(lastDate, point.day - lastDay),
    inr: point.inr,
  }));
}

const flagAlias: Record<string, string> = {
  "black-stool": flags.stool,
  "vomiting-blood": flags.cough,
  "red-urine": flags.urine,
  "coughing-blood": flags.cough,
  "severe-headache": flags.head,
  "leg-swelling": flags.leg,
  "muffled-click": flags.click,
  "bleeding-10": flags.bleed,
};

export const demoCases: DemoCase[] = [
  {
    id: "valve-rifampicin-gomen",
    en: "Valve + rifampicin + gomen",
    am: "ቫልቭ + ሪፋምፒሲን + ጎመን",
    detailEn: "29-year-old woman, mechanical valve, rifampicin, more gomen, two missed doses, 42 days since INR 2.45 (below 2.5 to 3.5).",
    detailAm: "የ29 ዓመት ሴት፣ ሰው ሠራሽ ቫልቭ፣ ሪፋምፒሲን፣ የአበሻ ጎመን ጭማሪ፣ ሁለት ያመለጡ መጠኖች፣ ከINR 2.45 42 ቀናት (ከ2.5 እስከ 3.5 በታች)።",
    input: {
      age: 29,
      female: true,
      weightKg: 54,
      heightCm: 160,
      indicationValve: true,
      valveSite: "mitral",
      monthsOnWarfarin: 14,
      weeklyDoseMg: 42,
      comorbidityCount: 1,
      asOf: ASOF,
      inrs: datedInrs(
        [
          { day: 0, inr: 3.1 },
          { day: 31, inr: 2.8 },
          { day: 70, inr: 2.45 },
        ],
        42,
      ),
      rifampicin: true,
      cypInhibitor: false,
      nsaid: false,
      missedDoses7d: 2,
      vitkShift: 1,
      herbal: false,
      acuteIllness: false,
      recentDoseChange: false,
      amiodarone: false,
      enzymeInducer: false,
      redFlags: [],
    },
  },
  {
    id: "af-inhibitor-fever",
    en: "AF + inhibitor + fever",
    am: "የልብ ምት መዛባት + መድኃኒት + ትኩሳት",
    detailEn: "61-year-old man, atrial fibrillation, amiodarone, aspirin, fever, herbs, less vitamin K food, 18 days since INR 2.9.",
    detailAm: "የ61 ዓመት ወንድ፣ የልብ ምት መዛባት፣ አሚዮዳሮን፣ አስፕሪን፣ ትኩሳት፣ ቅጠላ ቅጠል፣ የቫይታሚን ኬ ምግብ ቅነሳ፣ ከINR 2.9 18 ቀናት።",
    input: {
      age: 61,
      female: false,
      weightKg: 74,
      heightCm: 172,
      indicationValve: false,
      valveSite: "none",
      monthsOnWarfarin: 40,
      weeklyDoseMg: 28,
      comorbidityCount: 2,
      asOf: ASOF,
      inrs: datedInrs(
        [
          { day: 0, inr: 2.2 },
          { day: 24, inr: 2.5 },
          { day: 52, inr: 2.9 },
        ],
        18,
      ),
      rifampicin: false,
      cypInhibitor: false,
      nsaid: true,
      missedDoses7d: 0,
      vitkShift: -1,
      herbal: true,
      acuteIllness: true,
      recentDoseChange: false,
      amiodarone: true,
      enzymeInducer: false,
      redFlags: [],
    },
  },
  {
    id: "rural-long-gap",
    en: "Valve, opposing drugs, 68-day gap",
    am: "ቫልቭ፣ ተቃራኒ መድኃኒቶች፣ 68 ቀን",
    detailEn: "44-year-old woman, mechanical valve, rifampicin and a short-acting CYP inhibitor together, a recent clinician dose change, about 90 days between the two logged INRs, then 68 days since INR 3.0. The conformal set should stay wide.",
    detailAm: "የ44 ዓመት ሴት፣ ሰው ሠራሽ ቫልቭ፣ ሪፋምፒሲን እና አጭር ጊዜ CYP ማገድ አብረው፣ ሐኪም መጠኑን ቀይረዋል፣ በሁለቱ INR መካከል ወደ 90 ቀን፣ ከዚያ ከINR 3.0 68 ቀናት። የኮንፎርማል ስብስቡ ሰፊ መሆን አለበት።",
    input: {
      age: 44,
      female: true,
      weightKg: 61,
      heightCm: 158,
      indicationValve: true,
      valveSite: "mitral",
      monthsOnWarfarin: 8,
      weeklyDoseMg: 35,
      comorbidityCount: 1,
      asOf: ASOF,
      inrs: datedInrs(
        [
          { day: 0, inr: 2.9 },
          { day: 90, inr: 3.0 },
        ],
        68,
      ),
      rifampicin: true,
      cypInhibitor: true,
      nsaid: false,
      missedDoses7d: 1,
      vitkShift: 0,
      herbal: false,
      acuteIllness: false,
      recentDoseChange: true,
      amiodarone: false,
      enzymeInducer: false,
      redFlags: [],
    },
  },
  {
    id: "red-flag-bleed",
    en: "Bleeding red flag",
    am: "የደም መፍሰስ አደጋ ምልክት",
    detailEn: "52-year-old man, last INR 3.4, NSAID, plus black stool and vomiting blood. The safety gate asks for hospital care today and does not wait on the model.",
    detailAm: "የ52 ዓመት ወንድ፣ ያለፈው INR 3.4፣ አስፕሪን ወይም NSAID፣ ጥቁር ሰገራ እና ደም ማስመለስ። የደህንነት በር ዛሬ ሆስፒታል ይጠይቃል። ሞዴሉን አይጠብቅም።",
    input: {
      age: 52,
      female: false,
      weightKg: 68,
      heightCm: 170,
      indicationValve: false,
      valveSite: "none",
      monthsOnWarfarin: 22,
      weeklyDoseMg: 32,
      comorbidityCount: 1,
      asOf: ASOF,
      inrs: datedInrs(
        [
          { day: 0, inr: 2.4 },
          { day: 20, inr: 3.4 },
        ],
        12,
      ),
      rifampicin: false,
      cypInhibitor: false,
      nsaid: true,
      missedDoses7d: 0,
      vitkShift: -1,
      herbal: false,
      acuteIllness: false,
      recentDoseChange: false,
      amiodarone: false,
      enzymeInducer: false,
      redFlags: [flagAlias["black-stool"], flagAlias["vomiting-blood"]],
    },
  },
];

export function blankChart(): ChartInput {
  return {
    age: 40,
    female: true,
    weightKg: 60,
    heightCm: 162,
    indicationValve: false,
    monthsOnWarfarin: 12,
    weeklyDoseMg: 35,
    comorbidityCount: 1,
    asOf: "2026-12-13",
    inrs: [],
    rifampicin: false,
    cypInhibitor: false,
    nsaid: false,
    missedDoses7d: 0,
    vitkShift: 0,
    herbal: false,
    acuteIllness: false,
    recentDoseChange: false,
    amiodarone: false,
    enzymeInducer: false,
    redFlags: [],
  };
}

/** When the chart matches a weak held-out slice, say so on the card. Numbers stay in the evidence file. */

export const AGE_SLICE = "age_60_or_older";
export const GAP_SLICE = "long_gap_over_45d";
export const AGE_CUT = 60;
export const GAP_CUT_DAYS = 45;

export type ReadingInput = {
  age: number;
  daysSinceLast: number;
  priority: string;
};

export type ReadingFlags = {
  age60: boolean;
  longGap: boolean;
  bleed: boolean;
};

export function readingLimits(input: ReadingInput): ReadingFlags {
  if (input.priority === "emergency") {
    return { age60: false, longGap: false, bleed: false };
  }
  return {
    age60: input.age >= AGE_CUT,
    longGap: input.daysSinceLast > GAP_CUT_DAYS,
    bleed: true,
  };
}

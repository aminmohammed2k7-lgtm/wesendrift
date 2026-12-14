import { useEffect, useMemo, useRef, useState } from "react";
import { formatEthiopian } from "./calendar.ts";
import { demoCases, RED_FLAGS, type DemoCase } from "./cases.ts";
import {
  FEATURE_LABELS,
  infer,
  ruleCodes,
  ttrReport,
  valveSiteOf,
  targetsFor,
  type Bundle,
  type ChartInput,
  type InferenceResult,
  type RuleCode,
  type ValveSite,
} from "./engine.ts";
import { copy, type Copy, type Lang } from "./i18n.ts";
import { AGE_SLICE, GAP_SLICE, readingLimits } from "./limits.ts";
import { pinPriority, sortPins, type PinnedChart } from "./roster.ts";
import { csvCell, exportJson, loadChart, loadRoster, parseImport, pinChart, removePin, saveChart, wipeChart } from "./storage.ts";
import { assessForm, clampInt, rawFromChart, type FormRaw } from "./validate.ts";

type Metric = {
  n?: number;
  auroc: number | null;
  prAuc?: number | null;
  brier?: number;
  ece?: number | null;
};

type Evidence = {
  simulator: {
    nPatients: number;
    nTransitions: number;
    meanRosendaalTtr: number;
    fractionSubtherapeutic: number;
    fractionInRange: number;
    fractionSupratherapeutic: number;
    label: string;
  };
  modelB: {
    low: Metric;
    high: Metric & {
      sensitivityAt025?: number;
      sensitivityAt035?: number;
      sensitivityAt060?: number;
      specificityAt025?: number;
      specificityAt035?: number;
      specificityAt060?: number;
    };
    oorDecomposed: Metric;
    baselines: {
      naiveHeuristic: { auroc: number | null };
      logisticRegression: Metric;
      directGbdt: Metric;
      mlp32x16: Metric;
      shuffledLabelNull: {
        auroc: number | null;
        meanAuroc?: number | null;
        stdAuroc?: number | null;
        permutationSeeds?: number;
        singleSeedAuroc?: number | null;
        minAuroc?: number | null;
        maxAuroc?: number | null;
      };
    };
    conformal: {
      qHat: number;
      empiricalCoverage: number;
      averageSetSize: number;
      multiStateFraction: number;
    };
    reliabilityLow: { vennAbers: { lo: number; hi: number; n: number; confidence: number; observed: number }[] };
    fairness: {
      slice: string;
      n: number;
      auroc: number | null;
      ece: number | null;
      postHocPlatt?: { method: string; auroc: number | null; ece: number | null; nCalibration: number };
    }[];
    treeShapMaxAbsError: number;
    disclaimer: string;
  };
  modelA: {
    nWithRecordedDose: number;
    nAnalyzed: number;
    label: string;
    whyClinicalOnlyIsDeployed: string;
    clinicalOnly: Metric & { sensitivityAt060?: number };
    withDoseUpperBound: Metric;
    ancestryOnClinicalModel: { race: string; n: number; auroc: number | null; ece: number | null }[];
    alleleCounts: { n: number; cyp2c9_star5: number; cyp2c9_star6: number; cyp2c9_star8: number; cyp2c9_star11: number; note: string };
    rawRowsCommitted: boolean;
  };
  eicuDemo: {
    status: string;
    database: string;
    setting: string;
    nStays: number;
    nPairs: number;
    meanGapDays: number;
    oor: Metric;
    meanConformalSetSize: number;
    multiStateFraction: number;
    imputation: string;
  };
  gates: { name: string; passed: boolean; detail: string }[];
};

function pct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "n/a";
  return `${(value * 100).toFixed(digits)}%`;
}

function num(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "n/a";
  return value.toFixed(digits);
}

function rangeText(lo: number, hi: number, joinWord: string): string {
  const a = num(lo, 2);
  const b = num(hi, 2);
  return a === b ? a : `${a} ${joinWord} ${b}`;
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function shiftGap(input: ChartInput, days: number): ChartInput {
  const series = [...input.inrs].sort((a, b) => a.date.localeCompare(b.date));
  const last = series[series.length - 1];
  if (!last) return input;
  return { ...input, asOf: addDays(last.date, clampInt(days, 0, 120)) };
}

function dualDate(iso: string, lang: Lang): string {
  const eth = formatEthiopian(iso, lang);
  if (!eth) return iso;
  return lang === "am" ? `${eth} (${iso})` : `${iso} (${eth})`;
}

function validDateLabel(iso: string, lang: Lang): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !Number.isFinite(Date.parse(iso))) return "";
  return dualDate(iso, lang);
}

const RULE_KEY: Record<RuleCode, keyof Copy> = {
  emergency: "ruleEmergency",
  "no-inr": "ruleNoInr",
  "invalid-inr": "ruleInvalid",
  below: "ruleBelow",
  above: "ruleAbove",
  "long-gap": "ruleLong",
  trigger: "ruleTrigger",
  steady: "ruleSteady",
};

function RuleCard({ t, codes, alert }: { t: Copy; codes: RuleCode[]; alert: boolean }) {
  const emergency = codes.includes("emergency");
  return (
    <div className={`banner rule-card ${emergency ? "banner-emergency" : "banner-soon"}`} role={alert ? "alert" : undefined}>
      <p className="eyebrow">{t.ruleTitle}</p>
      <ul className="rule-list">
        {codes.map((code) => (
          <li key={code}>{t[RULE_KEY[code]]}</li>
        ))}
      </ul>
    </div>
  );
}

function TtrBlock({ t, lang, report }: { t: Copy; lang: Lang; report: ReturnType<typeof ttrReport> }) {
  const span =
    report.firstDate && report.lastDate
      ? `${dualDate(report.firstDate, lang)} ${t.rangeJoin} ${dualDate(report.lastDate, lang)}`
      : "";
  const pctText = report.ttr === null ? "" : `${(report.ttr * 100).toFixed(0)}%`;
  return (
    <div className="ttr-block">
      <p className="ttr-context">{t.ethiopiaTtr}</p>
      {report.ttr !== null ? (
        <p className="muted">
          {t.ttrHist} ({span}): {pctText}.
        </p>
      ) : report.excludedGaps > 0 ? (
        <p className="ttr">{t.ttrNoneLeft}</p>
      ) : (
        <p className="ttr">{t.needTwo}</p>
      )}
      {report.openDays !== null && report.openDays > 0 ? (
        <p className="muted">
          {report.openDays} {report.openDays === 1 ? t.ttrOpenOne : t.ttrOpenCount}
        </p>
      ) : null}
      {report.excludedGaps === 1 ? <p className="ttr-badge">{t.ttrExcludedOne}</p> : null}
      {report.excludedGaps > 1 ? (
        <p className="ttr-badge">
          {report.excludedGaps} {t.ttrExcludedMany}
        </p>
      ) : null}
    </div>
  );
}

export function WesenApp() {
  const [lang, setLang] = useState<Lang>("en");
  const [tab, setTab] = useState<"chart" | "whatif" | "evidence" | "book">("chart");
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadTick, setLoadTick] = useState(0);
  const [chart, setChart] = useState<ChartInput>(demoCases[0].input);
  const [raw, setRaw] = useState<FormRaw>(() => rawFromChart(demoCases[0].input));
  const [activeCase, setActiveCase] = useState(demoCases[0].id);
  const [note, setNote] = useState("");
  const [noteBad, setNoteBad] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [pins, setPins] = useState<PinnedChart[]>([]);
  const [online, setOnline] = useState(true);
  const [whatMissed, setWhatMissed] = useState(demoCases[0].input.missedDoses7d);
  const [whatVitk, setWhatVitk] = useState<-1 | 0 | 1>(demoCases[0].input.vitkShift);
  const [whatHerbal, setWhatHerbal] = useState(demoCases[0].input.herbal);
  const [whatDays, setWhatDays] = useState(42);
  const t = copy[lang];
  const langRef = useRef(lang);
  langRef.current = lang;
  const userEdited = useRef(false);
  const announceSave = useRef(false);

  function setGapDays(days: number) {
    setWhatDays(clampInt(days, 0, 120));
  }

  useEffect(() => {
    document.documentElement.lang = lang === "am" ? "am" : "en";
  }, [lang]);

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoadFailed(false);
    Promise.all([fetch("/models/wesendrift-v1.json"), fetch("/models/evidence-v1.json")])
      .then(async ([modelRes, evidenceRes]) => {
        if (!modelRes.ok || !evidenceRes.ok) throw new Error("missing");
        const model = (await modelRes.json()) as Bundle;
        const audit = (await evidenceRes.json()) as Evidence;
        if (!cancelled) {
          setBundle(model);
          setEvidence(audit);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [loadTick]);

  useEffect(() => {
    let cancelled = false;
    loadChart()
      .then((saved) => {
        if (cancelled || userEdited.current) return;
        if (saved && Array.isArray(saved.inrs) && saved.inrs.length > 0) {
          setChart(saved);
          setActiveCase("saved");
          setWhatMissed(saved.missedDoses7d);
          setWhatVitk(saved.vitkShift);
          setWhatHerbal(saved.herbal);
          const ordered = [...saved.inrs].sort((a, b) => a.date.localeCompare(b.date));
          const last = ordered[ordered.length - 1];
          setRaw(rawFromChart(saved));
          if (last) {
            const ms = Date.parse(saved.asOf) - Date.parse(last.date);
            if (Number.isFinite(ms)) setGapDays(ms / 86400000);
          }
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setHydrated(true);
      });
    loadRoster()
      .then((saved) => {
        if (!cancelled) setPins(saved);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const id = window.setTimeout(() => {
      saveChart(chart)
        .then(() => {
          if (!announceSave.current) {
            announceSave.current = true;
            return;
          }
          setNote(copy[langRef.current].saved);
          setNoteBad(false);
        })
        .catch(() => undefined);
    }, 400);
    return () => window.clearTimeout(id);
  }, [chart, hydrated]);

  const messages = useMemo(
    () => ({
      age: t.errAge,
      weight: t.errWeight,
      height: t.errHeight,
      months: t.errMonths,
      comorbid: t.errComorbid,
      dose: t.errDose,
      missed: t.errMissed,
      date: t.errDate,
      inr: t.errInr,
    }),
    [t],
  );
  const assessed = useMemo(() => assessForm(chart, raw, messages), [chart, raw, messages]);
  const scored = assessed.chart;

  useEffect(() => {
    if (!scored) return;
    setChart((current) => (JSON.stringify(current) === JSON.stringify(scored) ? current : scored));
  }, [scored]);

  const result = useMemo(() => (bundle && scored && scored.inrs.length ? infer(bundle, scored) : null), [bundle, scored]);
  const hypothetical = useMemo(() => {
    if (!bundle || !scored) return null;
    const next = shiftGap(
      { ...scored, missedDoses7d: whatMissed, vitkShift: whatVitk, herbal: whatHerbal },
      whatDays,
    );
    return next.inrs.length ? infer(bundle, next) : null;
  }, [bundle, scored, whatDays, whatHerbal, whatMissed, whatVitk]);

  function touch() {
    userEdited.current = true;
  }

  function editRaw(update: (current: FormRaw) => FormRaw) {
    touch();
    setActiveCase("custom");
    setRaw(update);
  }

  function applyCase(item: DemoCase) {
    touch();
    setChart(item.input);
    setRaw(rawFromChart(item.input));
    setActiveCase(item.id);
    setWhatMissed(item.input.missedDoses7d);
    setWhatVitk(item.input.vitkShift);
    setWhatHerbal(item.input.herbal);
    const ordered = [...item.input.inrs].sort((a, b) => a.date.localeCompare(b.date));
    const last = ordered[ordered.length - 1];
    if (last) {
      const ms = Date.parse(item.input.asOf) - Date.parse(last.date);
      if (Number.isFinite(ms)) setGapDays(ms / 86400000);
    }
    setTab("chart");
  }

  function patch(partial: Partial<ChartInput>) {
    touch();
    setActiveCase("custom");
    setChart((current) => ({ ...current, ...partial }));
  }

  function setSite(site: ValveSite) {
    patch({ valveSite: site, indicationValve: site !== "none" });
  }

  const site = valveSiteOf(scored ?? chart);
  const band = targetsFor(site);
  const ttr = scored ? ttrReport(scored.inrs, band.low, band.high, scored.asOf) : null;
  const codes = ruleCodes(chart);

  return (
    <div className={`wd ${lang === "am" ? "wd-am" : ""} ${tab === "chart" && (result || !scored) ? "has-stick" : ""}`}>
      <a className="skip" href="#main">
        {t.skip}
      </a>
      <header className="top">
        <div className="brand">
          <span className="mark" aria-hidden="true" />
          <div>
            <h1 className="brand-name">
              {t.brand}{" "}
              {lang === "am" ? (
                <span className="brand-am" lang="en">
                  WesenDrift
                </span>
              ) : (
                <span className="brand-am" lang="am">
                  {t.brandMark}
                </span>
              )}
            </h1>
          </div>
        </div>
        <div className="top-actions">
          <p className={`pill ${online ? "pill-on sr-only" : "pill-off"}`}>{online ? t.online : t.offlineNow}</p>
          <p className="pill pill-warn">{t.nonDosing}</p>
          <div className="lang" role="group" aria-label={t.langGroup}>
            <button type="button" lang="en" className={lang === "en" ? "on" : ""} aria-pressed={lang === "en"} aria-label="English" onClick={() => setLang("en")}>
              EN
            </button>
            <button type="button" lang="am" className={lang === "am" ? "on" : ""} aria-pressed={lang === "am"} aria-label="Amharic" onClick={() => setLang("am")}>
              አማርኛ
            </button>
          </div>
        </div>
        <p className="tag">{t.tagline}</p>
      </header>

      <div className="flow">
      <p className="safety" role="note">
        {t.safetyBanner}
      </p>
      <section className="cases" aria-label={t.cases}>
        <h2>{t.cases}</h2>
        <div className="case-row">
          {demoCases.map((item) => (
            <button
              key={item.id}
              type="button"
              className={activeCase === item.id ? "case on" : "case"}
              aria-pressed={activeCase === item.id}
              onClick={() => applyCase(item)}
            >
              <strong>{lang === "am" ? item.am : item.en}</strong>
            </button>
          ))}
        </div>
      </section>
      <p className="case-detail">
        {activeCase === "saved" ? t.caseSaved : activeCase === "custom" ? t.caseCustom : lang === "am" ? demoCases.find((item) => item.id === activeCase)?.detailAm : demoCases.find((item) => item.id === activeCase)?.detailEn}
      </p>
      <p className="kpi-note">{t.kpiNote}</p>
      <section className="kpis" aria-label={t.kpiLabel}>
        <div className="kpi-row">
          <article>
            <strong>{t.kpiTtr}</strong>
            <span className="kpi-repeat">{t.cited}</span>
          </article>
          <article>
            <strong>{t.kpiGap}</strong>
            <span className="kpi-repeat">{t.cited}</span>
          </article>
          <article>
            <strong>{t.kpiZero}</strong>
            <span>{t.kpiLocal}</span>
          </article>
        </div>
      </section>
      <details className="scope">
        <summary>{t.scopeSummary}</summary>
        <p>{t.scopeBody}</p>
      </details>

      <div className={`status-line ${bundle && !loadFailed ? "ready" : ""}`} role="status" aria-live="polite">
        {loadFailed ? (
          <>
            <span>{t.loadErr}</span>
            <button type="button" onClick={() => setLoadTick((tick) => tick + 1)}>
              {t.retry}
            </button>
          </>
        ) : (
          <span>{bundle ? t.modelReady : t.loading}</span>
        )}
      </div>

      <nav className="tabs" role="tablist" aria-label={t.sections}>
        {(["chart", "whatif", "evidence", "book"] as const).map((id, index, ids) => (
          <button
            key={id}
            id={`tab-${id}`}
            type="button"
            role="tab"
            className={tab === id ? "on" : ""}
            aria-selected={tab === id}
            aria-controls={id === "chart" ? "chart" : `panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={(event) => {
              const key = event.key;
              let next = index;
              if (key === "ArrowRight") next = (index + 1) % ids.length;
              else if (key === "ArrowLeft") next = (index - 1 + ids.length) % ids.length;
              else if (key === "Home") next = 0;
              else if (key === "End") next = ids.length - 1;
              else return;
              event.preventDefault();
              const target = ids[next];
              setTab(target);
              requestAnimationFrame(() => document.getElementById(`tab-${target}`)?.focus());
            }}
          >
            {t[id]}
          </button>
        ))}
      </nav>
      {note ? (
        <p className={noteBad ? "note-banner field-err" : "note-banner"} role={noteBad ? "alert" : "status"}>
          {note}
        </p>
      ) : null}

      <main id="main" tabIndex={-1}>
      {tab === "chart" ? (
        <div className="layout" id="chart" role="tabpanel" aria-labelledby="tab-chart" tabIndex={-1}>
          <fieldset className="panel reds" id="emergency" tabIndex={-1}>
            <legend>{t.redTitle}</legend>
            <p>{t.redHint}</p>
            <div className="red-grid">
              {RED_FLAGS.map((flag) => (
                <Check
                  key={flag.id}
                  label={lang === "am" ? flag.am : flag.en}
                  checked={chart.redFlags.includes(flag.id)}
                  onChange={(on) => {
                    const redFlags = on ? [...chart.redFlags, flag.id] : chart.redFlags.filter((id) => id !== flag.id);
                    patch({ redFlags });
                  }}
                />
              ))}
            </div>
          </fieldset>
          <section className="panel result">
            <RuleCard t={t} codes={codes} alert={!result && codes.includes("emergency")} />
            {result ? (
              <ResultView t={t} lang={lang} result={result} age={scored?.age ?? chart.age} evidence={evidence} />
            ) : null}
            {!scored ? <p className="field-err" role="status">{t.scoreHeld}</p> : null}
            {scored && !bundle && !loadFailed ? <LoadingPanel busy /> : null}
            {loadFailed && !result ? (
              <p className="field-err" role="alert">
                {t.loadErr}{" "}
                <button type="button" onClick={() => setLoadTick((tick) => tick + 1)}>
                  {t.retry}
                </button>
              </p>
            ) : null}
            {ttr ? <TtrBlock t={t} lang={lang} report={ttr} /> : null}
          </section>

          <form
            className="panel intake"
            onSubmit={(event) => {
              event.preventDefault();
            }}
          >
            <h2>{t.patient}</h2>
            <div className="log-head">
              <h3>{t.inrLog}</h3>
              <button
                type="button"
                onClick={() => editRaw((current) => ({ ...current, inrs: [...current.inrs, { date: current.asOf || chart.asOf, inr: "2.5" }] }))}
              >
                {t.addInr}
              </button>
            </div>
            <Sparkline points={scored?.inrs ?? []} low={band.low} high={band.high} t={t} />
            {raw.inrs.length === 0 ? <p className="empty-inr" role="status">{t.emptyInr}</p> : null}
            <ul className="inr-list">
              {raw.inrs.map((point, index) => (
                <li key={`${point.date}-${index}`}>
                  <label>
                    {t.inrDate}
                    <input
                      type="date"
                      value={point.date}
                      aria-invalid={assessed.errors.inrs?.[index]?.date ? true : undefined}
                      aria-describedby={assessed.errors.inrs?.[index]?.date ? `err-date-${index}` : undefined}
                      onChange={(e) => {
                        const inrs = raw.inrs.map((row, i) => (i === index ? { ...row, date: e.target.value } : row));
                        editRaw((current) => ({ ...current, inrs }));
                      }}
                    />
                    {assessed.errors.inrs?.[index]?.date ? (
                      <small id={`err-date-${index}`} className="field-err">{assessed.errors.inrs[index]?.date}</small>
                    ) : null}
                    <span className="eth-date">{validDateLabel(point.date, lang)}</span>
                  </label>
                  <label>
                    {t.inrValue}
                    <input
                      type="number"
                      min={0.5}
                      max={12}
                      step={0.1}
                      value={point.inr}
                      aria-invalid={assessed.errors.inrs?.[index]?.inr ? true : undefined}
                      aria-describedby={assessed.errors.inrs?.[index]?.inr ? `err-inr-${index}` : undefined}
                      onChange={(e) => {
                        const inrs = raw.inrs.map((row, i) => (i === index ? { ...row, inr: e.target.value } : row));
                        editRaw((current) => ({ ...current, inrs }));
                      }}
                    />
                    {assessed.errors.inrs?.[index]?.inr ? (
                      <small id={`err-inr-${index}`} className="field-err">{assessed.errors.inrs[index]?.inr}</small>
                    ) : null}
                  </label>
                  <button
                    type="button"
                    className="remove-inr"
                    aria-label={`${t.remove} INR ${point.inr} (${point.date})`}
                    onClick={() => editRaw((current) => ({ ...current, inrs: current.inrs.filter((_, i) => i !== index) }))}
                  >
                    {t.remove}
                  </button>
                </li>
              ))}
            </ul>

            <h3>{t.triggers}</h3>
            <Check label={t.rif} checked={chart.rifampicin} onChange={(v) => patch({ rifampicin: v })} />
            <Check label={t.cyp} checked={chart.cypInhibitor} onChange={(v) => patch({ cypInhibitor: v })} />
            <Check label={t.amio} checked={chart.amiodarone} onChange={(v) => patch({ amiodarone: v })} />
            <Check label={t.inducer} checked={chart.enzymeInducer} onChange={(v) => patch({ enzymeInducer: v })} />
            <Check label={t.nsaid} checked={chart.nsaid} onChange={(v) => patch({ nsaid: v })} />
            <p className="hint">{t.nsaidNote}</p>
            <Check label={t.herbal} checked={chart.herbal} onChange={(v) => patch({ herbal: v })} />
            <Check label={t.illness} checked={chart.acuteIllness} onChange={(v) => patch({ acuteIllness: v })} />
            <Check label={t.doseChange} checked={chart.recentDoseChange} onChange={(v) => patch({ recentDoseChange: v })} />
            <label>
              {t.missed}
              <input
                type="number"
                min={0}
                max={7}
                value={raw.missedDoses7d}
                aria-invalid={assessed.errors.missedDoses7d ? true : undefined}
                aria-describedby={assessed.errors.missedDoses7d ? "err-missed" : undefined}
                onChange={(e) => editRaw((current) => ({ ...current, missedDoses7d: e.target.value }))}
              />
              {assessed.errors.missedDoses7d ? <small id="err-missed" className="field-err">{assessed.errors.missedDoses7d}</small> : null}
            </label>
            <label>
              {t.vitk}
              <select value={String(chart.vitkShift)} onChange={(e) => patch({ vitkShift: Number(e.target.value) as -1 | 0 | 1 })}>
                <option value="0">{t.vitkSteady}</option>
                <option value="1">{t.vitkUp}</option>
                <option value="-1">{t.vitkDown}</option>
              </select>
            </label>

            <fieldset>
              <legend>{t.targetLegend}</legend>
              <label className="check">
                <input type="radio" name="ind" checked={site === "mitral"} onChange={() => setSite("mitral")} /> {t.valve}
              </label>
              <label className="check">
                <input type="radio" name="ind" checked={site === "aortic"} onChange={() => setSite("aortic")} /> {t.aortic}
              </label>
              <label className="check">
                <input type="radio" name="ind" checked={site === "none"} onChange={() => setSite("none")} /> {t.af}
              </label>
            </fieldset>
            <label>
              <span id="dose-name">{t.dose}</span>
              <input
                id="weekly-dose"
                type="number"
                min={0}
                max={150}
                step={0.5}
                value={raw.weeklyDoseMg}
                aria-labelledby="dose-name"
                aria-invalid={assessed.errors.weeklyDoseMg ? true : undefined}
                aria-describedby={assessed.errors.weeklyDoseMg ? "dose-hint err-dose" : "dose-hint"}
                onChange={(e) => editRaw((current) => ({ ...current, weeklyDoseMg: e.target.value }))}
              />
              <small id="dose-hint">{t.doseHint}</small>
              {assessed.errors.weeklyDoseMg ? <small id="err-dose" className="field-err">{assessed.errors.weeklyDoseMg}</small> : null}
            </label>
            <label>
              {t.asof}
              <input
                type="date"
                value={raw.asOf}
                aria-invalid={assessed.errors.asOf ? true : undefined}
                aria-describedby={assessed.errors.asOf ? "err-asof" : undefined}
                onChange={(e) => editRaw((current) => ({ ...current, asOf: e.target.value }))}
              />
              {assessed.errors.asOf ? <small id="err-asof" className="field-err">{assessed.errors.asOf}</small> : null}
              <span className="eth-date">{validDateLabel(raw.asOf, lang)}</span>
            </label>

            <div className="grid2">
              <label>
                {t.age}
                <input
                  type="number"
                  min={1}
                  max={110}
                  value={raw.age}
                  aria-invalid={assessed.errors.age ? true : undefined}
                  aria-describedby={assessed.errors.age ? "err-age" : undefined}
                  onChange={(e) => editRaw((current) => ({ ...current, age: e.target.value }))}
                />
                {assessed.errors.age ? <small id="err-age" className="field-err">{assessed.errors.age}</small> : null}
              </label>
              <fieldset>
                <legend>{t.sex}</legend>
                <label className="check">
                  <input type="radio" name="sex" checked={chart.female} onChange={() => patch({ female: true })} /> {t.female}
                </label>
                <label className="check">
                  <input type="radio" name="sex" checked={!chart.female} onChange={() => patch({ female: false })} /> {t.male}
                </label>
              </fieldset>
              <label>
                {t.weight}
                <input
                  type="number"
                  min={10}
                  max={250}
                  value={raw.weightKg}
                  aria-invalid={assessed.errors.weightKg ? true : undefined}
                  aria-describedby={assessed.errors.weightKg ? "err-weight" : undefined}
                  onChange={(e) => editRaw((current) => ({ ...current, weightKg: e.target.value }))}
                />
                {assessed.errors.weightKg ? <small id="err-weight" className="field-err">{assessed.errors.weightKg}</small> : null}
              </label>
              <label>
                {t.height}
                <input
                  type="number"
                  min={50}
                  max={240}
                  value={raw.heightCm}
                  aria-invalid={assessed.errors.heightCm ? true : undefined}
                  aria-describedby={assessed.errors.heightCm ? "err-height" : undefined}
                  onChange={(e) => editRaw((current) => ({ ...current, heightCm: e.target.value }))}
                />
                {assessed.errors.heightCm ? <small id="err-height" className="field-err">{assessed.errors.heightCm}</small> : null}
              </label>
              <label>
                {t.months}
                <input
                  type="number"
                  min={0}
                  max={240}
                  value={raw.monthsOnWarfarin}
                  aria-invalid={assessed.errors.monthsOnWarfarin ? true : undefined}
                  aria-describedby={assessed.errors.monthsOnWarfarin ? "err-months" : undefined}
                  onChange={(e) => editRaw((current) => ({ ...current, monthsOnWarfarin: e.target.value }))}
                />
                {assessed.errors.monthsOnWarfarin ? <small id="err-months" className="field-err">{assessed.errors.monthsOnWarfarin}</small> : null}
              </label>
              <label>
                {t.comorbid}
                <input
                  type="number"
                  min={0}
                  max={12}
                  value={raw.comorbidityCount}
                  aria-invalid={assessed.errors.comorbidityCount ? true : undefined}
                  aria-describedby={assessed.errors.comorbidityCount ? "err-comorbid" : undefined}
                  onChange={(e) => editRaw((current) => ({ ...current, comorbidityCount: e.target.value }))}
                />
                {assessed.errors.comorbidityCount ? <small id="err-comorbid" className="field-err">{assessed.errors.comorbidityCount}</small> : null}
              </label>
            </div>
          </form>
          {result || !scored ? (
            <div className={`action-stick banner-${result ? result.priority : "bad"}`} aria-hidden="true">
              <p>
                <strong>{result ? priorityCopy(t, result).title : t.scoreHeld}</strong>
                {result ? <span> {t.stickDose}</span> : null}
              </p>
              <a href="#emergency" tabIndex={-1}>
                {t.redTitle}
              </a>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "whatif" ? (
        <div id="panel-whatif" role="tabpanel" aria-labelledby="tab-whatif" tabIndex={-1}>
          {bundle && result && hypothetical ? (
            <section className="panel what">
              <h2>{t.whatif}</h2>
              <p>{t.whatLead}</p>
              <p className="muted">{t.apply}</p>
              <label>
                {t.missed}: {whatMissed}
                <input type="range" min={0} max={7} value={whatMissed} onChange={(e) => setWhatMissed(Number(e.target.value))} />
              </label>
              <label>
                {t.vitk}
                <select value={String(whatVitk)} onChange={(e) => setWhatVitk(Number(e.target.value) as -1 | 0 | 1)}>
                  <option value="0">{t.vitkSteady}</option>
                  <option value="1">{t.vitkUp}</option>
                  <option value="-1">{t.vitkDown}</option>
                </select>
              </label>
              <Check label={t.herbal} checked={whatHerbal} onChange={setWhatHerbal} />
              <label>
                {t.daysGap}: {whatDays}
                <input
                  type="range"
                  min={0}
                  max={120}
                  value={whatDays}
                  onChange={(e) => setGapDays(Number(e.target.value))}
                />
              </label>
              <div className="compare">
                <div>
                  <h3>{t.chart}</h3>
                  <ResultView t={t} lang={lang} result={result} age={scored?.age ?? chart.age} evidence={evidence} compact />
                </div>
                <div>
                  <h3>{t.whatif}</h3>
                  <ResultView t={t} lang={lang} result={hypothetical} age={scored?.age ?? chart.age} evidence={evidence} compact />
                </div>
              </div>
            </section>
          ) : (
            <LoadingPanel
              label={loadFailed ? t.loadErr : !bundle ? t.loading : !scored ? t.whatNeed : t.noInr}
              failed={loadFailed}
              busy={!bundle && !loadFailed}
              retryLabel={t.retry}
              onRetry={() => setLoadTick((tick) => tick + 1)}
            />
          )}
        </div>
      ) : null}

      {tab === "evidence" ? (
        <div id="panel-evidence" role="tabpanel" aria-labelledby="tab-evidence" tabIndex={-1}>
          <EvidencePanel t={t} lang={lang} evidence={evidence} failed={loadFailed} onRetry={() => setLoadTick((tick) => tick + 1)} />
        </div>
      ) : null}
      {tab === "book" ? (
        <div id="panel-book" role="tabpanel" aria-labelledby="tab-book" tabIndex={-1}>
        <Book
          t={t}
          lang={lang}
          chart={chart}
          result={result}
          evidence={evidence}
          onErase={async () => {
            await wipeChart();
            setNote(t.wiped);
            setNoteBad(false);
          }}
          pins={sortPins(pins, bundle)}
          bundle={bundle}
          canPin={Boolean(scored)}
          onPin={async (label) => {
            if (!scored) return;
            setPins(await pinChart(label, scored));
          }}
          onOpen={(item) => {
            touch();
            setChart(item.chart);
            setRaw(rawFromChart(item.chart));
            setActiveCase("saved");
            setWhatMissed(item.chart.missedDoses7d);
            setWhatVitk(item.chart.vitkShift);
            setWhatHerbal(item.chart.herbal);
            const ordered = [...item.chart.inrs].sort((a, b) => a.date.localeCompare(b.date));
            const last = ordered[ordered.length - 1];
            if (last) {
              const ms = Date.parse(item.chart.asOf) - Date.parse(last.date);
              if (Number.isFinite(ms)) setGapDays(ms / 86400000);
            }
            setTab("chart");
          }}
          onRemove={async (id) => {
            setPins(await removePin(id));
          }}
          onImport={(text) => {
            try {
              const next = parseImport(text);
              touch();
              setChart(next);
              setRaw(rawFromChart(next));
              setActiveCase("custom");
              setNoteBad(false);
            } catch {
              setNote(t.importErr);
              setNoteBad(true);
            }
          }}
        />
        </div>
      ) : null}
      </main>
      </div>
      <footer className="foot">{t.brand}</footer>
    </div>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}

function Sparkline({ points, low, high, t }: { points: ChartInput["inrs"]; low: number; high: number; t: Copy }) {
  const series = [...points].filter((p) => p.date && Number.isFinite(p.inr) && p.inr > 0 && p.inr <= 15).sort((a, b) => a.date.localeCompare(b.date));
  if (series.length === 0) return null;
  const w = 320;
  const h = 84;
  const min = Math.min(1, low - 0.4, ...series.map((p) => p.inr));
  const max = Math.max(high + 0.4, ...series.map((p) => p.inr));
  const x = (i: number) => (series.length === 1 ? w / 2 : (i / (series.length - 1)) * (w - 16) + 8);
  const y = (v: number) => h - 8 - ((v - min) / (max - min || 1)) * (h - 16);
  const d = series.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.inr).toFixed(1)}`).join(" ");
  const yLow = y(low);
  const yHigh = y(high);
  const summary = `${t.sparkLead} ${series.length} ${t.sparkPoints} ${series.map((p) => `${p.date} INR ${p.inr}`).join("; ")}. ${t.targetLegend} ${low} ${t.rangeJoin} ${high}.`;
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={summary}>
      <title>{summary}</title>
      <desc>{summary}</desc>
      <rect x="0" y={Math.min(yLow, yHigh)} width={w} height={Math.abs(yHigh - yLow)} className="band" />
      <path d={d} className="line" />
      {series.map((p, i) => (
        <circle key={p.date + i} cx={x(i)} cy={y(p.inr)} r="3.2" className={p.inr < low || p.inr > high ? "dot out" : "dot"} />
      ))}
    </svg>
  );
}

function priorityCopy(t: Copy, result: InferenceResult): { title: string; body: string } {
  if (result.priority === "emergency") return { title: t.emergency, body: t.emergencyBody };
  if (result.priority === "priority") return { title: t.priorityBand, body: result.sharp ? t.prioritySharpBody : t.priorityBody };
  if (result.priority === "soon") return { title: t.soon, body: t.soonBody };
  if (result.priority === "overdue") return { title: t.overdue, body: t.overdueBody };
  return { title: t.routine, body: t.routineBody };
}

function LimitNotes({
  t,
  age,
  days,
  priority,
  evidence,
}: {
  t: Copy;
  age: number;
  days: number;
  priority: string;
  evidence: Evidence | null;
}) {
  const flags = readingLimits({ age, daysSinceLast: days, priority });
  if (!flags.age60 && !flags.longGap && !flags.bleed) return null;
  const ageSlice = evidence?.modelB.fairness.find((row) => row.slice === AGE_SLICE);
  const gapSlice = evidence?.modelB.fairness.find((row) => row.slice === GAP_SLICE);
  const high = evidence?.modelB.high;
  return (
    <ul className="limits" aria-live="polite">
      {flags.age60 ? (
        <li>
          {ageSlice && ageSlice.auroc != null ? (
            <>
              {t.limitAgeLead} AUROC {num(ageSlice.auroc)}, ECE {num(ageSlice.ece)}. {t.limitAgeTail}
            </>
          ) : (
            t.limitAgePlain
          )}
        </li>
      ) : null}
      {flags.longGap ? (
        <li>
          {gapSlice && gapSlice.auroc != null ? (
            <>
              {t.limitGapLead} AUROC {num(gapSlice.auroc)}. {t.limitGapTail}
            </>
          ) : (
            t.limitGapPlain
          )}
        </li>
      ) : null}
      {flags.bleed ? (
        <li>
          {high?.sensitivityAt060 != null ? (
            <>
              {t.limitBleedLead} {pct(high.sensitivityAt060)} {t.atCut} 0.60
              {high.sensitivityAt025 != null ? `, ${pct(high.sensitivityAt025)} ${t.atCut} 0.25` : ""}. {t.limitBleedTail}
            </>
          ) : (
            t.limitBleedPlain
          )}
        </li>
      ) : null}
    </ul>
  );
}

function ResultView({
  t,
  lang,
  result,
  age,
  evidence,
  compact = false,
}: {
  t: Copy;
  lang: Lang;
  result: InferenceResult;
  age: number;
  evidence: Evidence | null;
  compact?: boolean;
}) {
  const text = priorityCopy(t, result);
  const label = (name: string) => FEATURE_LABELS[name]?.[lang] ?? name;
  const stateName = (id: string) => (id === "sub_therapeutic" ? t.setBelow : id === "supra_therapeutic" ? t.setAbove : t.setIn);
  return (
    <div>
      <div className={`banner banner-${result.priority}`} role={result.priority === "emergency" ? "alert" : "status"}>
        <p className="eyebrow">{t.priority}</p>
        <h2>{text.title}</h2>
        <ol className="action">
          <li>{text.body}</li>
          <li>{t.actionNoDose}</li>
          <li>{result.priority === "emergency" ? t.actionIgnoreMeters : t.actionSlice}</li>
        </ol>
      </div>
      <LimitNotes t={t} age={age} days={result.daysSinceLast} priority={result.priority} evidence={evidence} />
      {result.priority === "emergency" ? <p className="uncertain">{t.metersNotDecision}</p> : null}
      <div className="meters">
        <Meter title={t.clot} p={result.pLow} p0={result.p0Low} p1={result.p1Low} tone="clot" interval={t.interval} join={t.rangeJoin} />
        <Meter title={t.bleed} p={result.pHigh} p0={result.p0High} p1={result.p1High} tone="bleed" interval={t.interval} join={t.rangeJoin} />
      </div>
      <p className="muted">{t.headsNote}</p>
      {!compact ? <p className="muted">{t.modelBOnly}</p> : null}
      <p className="set">
        <span>{t.conformal}</span>
        <strong>{result.conformalSet.map(stateName).join(" + ")}</strong>
      </p>
      {result.uncertain ? <p className="uncertain">{t.uncertain}</p> : null}
      {result.pastFourWeeks && result.priority !== "emergency" ? <p className="uncertain">{t.pastFourWeeks}</p> : null}
      <p className={`sense ${result.heightened ? "hot" : ""}`}>
        <strong>{result.heightened ? t.heightened : t.standard}</strong>
        <span>
          {" "}
          {pct(result.sensitivityP)} ({rangeText(result.sensitivityP0, result.sensitivityP1, t.rangeJoin)})
        </span>
      </p>
      {!compact ? <p className="muted">{t.sensitivityNote}</p> : null}
      {!compact ? (
        <>
          <h3>{t.shap}</h3>
          <Waterfall rows={result.pLow >= result.pHigh ? result.shapLow : result.shapHigh} label={label} />
          <p className="muted">{t.shapNote}</p>
          <p className="latency">
            {t.latency}: {result.latencyMs.toFixed(1)} {t.ms}
          </p>
        </>
      ) : null}
    </div>
  );
}

function Meter({ title, p, p0, p1, tone, interval, join }: { title: string; p: number; p0: number; p1: number; tone: string; interval: string; join: string }) {
  return (
    <article className={`meter ${tone}`}>
      <h3>{title}</h3>
      <p className="big">{pct(p, 0)}</p>
      <div className="track" aria-hidden="true">
        <span className="range" style={{ left: `${p0 * 100}%`, width: `${Math.max(2, (p1 - p0) * 100)}%` }} />
        <span className="markpoint" style={{ left: `${p * 100}%` }} />
      </div>
      <p className="muted">
        {interval} {rangeText(p0, p1, join)}
      </p>
    </article>
  );
}

function Waterfall({ rows, label }: { rows: { name: string; value: number }[]; label: (name: string) => string }) {
  const max = Math.max(0.2, ...rows.map((row) => Math.abs(row.value)));
  return (
    <ul className="waterfall">
      {rows.map((row) => (
        <li key={row.name}>
          <span>{label(row.name)}</span>
          <span className="barwrap" aria-hidden="true">
            <span className={row.value >= 0 ? "bar up" : "bar down"} style={{ width: `${(Math.abs(row.value) / max) * 100}%` }} />
          </span>
          <span className="val">{row.value >= 0 ? "+" : ""}{row.value.toFixed(2)}</span>
        </li>
      ))}
    </ul>
  );
}

function LoadingPanel({
  label = "",
  failed = false,
  busy = false,
  retryLabel,
  onRetry,
}: {
  label?: string;
  failed?: boolean;
  busy?: boolean;
  retryLabel?: string;
  onRetry?: () => void;
}) {
  return (
    <section className="panel skeleton" role={failed ? "alert" : label ? "status" : undefined} aria-busy={busy ? true : undefined}>
      {label ? <p>{label}</p> : null}
      {failed && onRetry ? (
        <button type="button" onClick={onRetry}>
          {retryLabel}
        </button>
      ) : busy ? (
        <>
          <div className="sk-line" />
          <div className="sk-line short" />
          <div className="sk-line" />
        </>
      ) : null}
    </section>
  );
}

function modelRowLabel(name: string, t: Copy): string {
  if (name === "directional low") return t.rowLow;
  if (name === "directional high") return t.rowHigh;
  if (name === "fused out of range") return t.rowOor;
  if (name === "naive heuristic") return t.rowNaive;
  if (name === "logistic regression") return t.rowLogit;
  if (name === "direct gradient boosting") return t.rowDirect;
  if (name === "mlp 32x16") return t.rowMlp;
  if (name === "shuffled label null") return t.rowNull;
  return name;
}

function sliceLabel(id: string, t: Copy): string {
  if (id === "female") return t.female;
  if (id === "male") return t.male;
  if (id === "age_under_40") return t.sliceUnder40;
  if (id === "age_60_or_older") return t.sliceAge60;
  if (id === "valve") return t.sliceValve;
  if (id === "non_valve") return t.sliceNonValve;
  if (id === "long_gap_over_45d") return t.sliceGap;
  if (id === "latent_vkorc1_d36y") return t.sliceVkor;
  if (id === "latent_cyp2c9_reduced") return t.sliceCyp;
  return id;
}

function gateLabel(name: string, t: Copy): string {
  if (name === "simulator_ttr_band") return t.gateTtr;
  if (name === "no_patient_overlap") return t.gateOverlap;
  if (name === "shuffled_null") return t.gateNull;
  if (name === "treeshap_additivity") return t.gateShap;
  if (name === "conformal_coverage") return t.gateCover;
  if (name === "low_auroc_floor") return t.gateLow;
  if (name === "high_auroc_floor") return t.gateHigh;
  if (name === "oor_ece") return t.gateEce;
  if (name === "shuffled_null_multiseed") return t.gateNullMany;
  return name;
}

function raceLabel(race: string, t: Copy): string {
  if (race === "Black or African American") return t.ancestryBlack;
  if (race === "White") return t.ancestryWhite;
  if (race === "Asian") return t.ancestryAsian;
  if (race === "Unknown") return t.ancestryUnknown;
  return race;
}

function EvidencePanel({
  t,
  lang,
  evidence,
  failed,
  onRetry,
}: {
  t: Copy;
  lang: Lang;
  evidence: Evidence | null;
  failed: boolean;
  onRetry: () => void;
}) {
  if (!evidence) {
    return <LoadingPanel label={failed ? t.loadErr : t.evidenceLoading} failed={failed} busy={!failed} retryLabel={t.retry} onRetry={onRetry} />;
  }
  const b = evidence.modelB;
  const rows: { name: string; auroc: number | null; prAuc?: number | null; brier?: number; ece?: number | null }[] = [
    { name: "directional low", ...b.low },
    { name: "directional high", ...b.high },
    { name: "fused out of range", ...b.oorDecomposed },
    { name: "naive heuristic", auroc: b.baselines.naiveHeuristic.auroc },
    { name: "logistic regression", ...b.baselines.logisticRegression },
    { name: "direct gradient boosting", ...b.baselines.directGbdt },
    { name: "mlp 32x16", ...b.baselines.mlp32x16 },
    { name: "shuffled label null", auroc: b.baselines.shuffledLabelNull.auroc },
  ];
  const sim = evidence.simulator;
  const alleles = evidence.modelA.alleleCounts;
  const nullSingle = num(b.baselines.shuffledLabelNull.singleSeedAuroc ?? b.baselines.shuffledLabelNull.auroc);
  const nullText =
    b.baselines.shuffledLabelNull.meanAuroc == null
      ? `${t.nullSingle} ${nullSingle}.`
      : `${t.nullSingle} ${nullSingle}. ${b.baselines.shuffledLabelNull.permutationSeeds} ${t.nullFurther} ${num(b.baselines.shuffledLabelNull.meanAuroc)}, ${t.nullSdWord} ${num(b.baselines.shuffledLabelNull.stdAuroc)}, ${t.nullRangeWord} ${num(b.baselines.shuffledLabelNull.minAuroc)} ${t.rangeJoin} ${num(b.baselines.shuffledLabelNull.maxAuroc)}. ${t.nullTail}`;
  const black = evidence.modelA.ancestryOnClinicalModel.find((row) => row.race === "Black or African American");
  const white = evidence.modelA.ancestryOnClinicalModel.find((row) => row.race === "White");
  const asian = evidence.modelA.ancestryOnClinicalModel.find((row) => row.race === "Asian");
  const ratio = black?.ece && white?.ece ? black.ece / white.ece : null;
  return (
    <section className="panel evidence">
      <h2>{t.evidence}</h2>
      <p>{t.evidenceLead}</p>
      <p>{t.disclosureLead}</p>
      <p className="banner banner-bad">
        {t.cannotTransport} {t.eicuOor} {num(evidence.eicuDemo.oor.auroc)}.
      </p>
      <h3>{t.deployTitle}</h3>
      <ul className="deploy">
        <li>{t.deployWho}</li>
        <li>{t.deployWhere}</li>
        <li>{t.deployDo}</li>
        <li>{t.deployDont}</li>
      </ul>
      <h3>{t.validatedTitle}</h3>
      <ul className="deploy">
        <li>{t.validatedPapers}</li>
        <li>{t.validatedA}</li>
        <li>{t.validatedNot}</li>
      </ul>
      <p className="badges">
        <span>{t.simBadge}</span>
        <span>{t.realBadge}</span>
      </p>
      <p className="muted">
        {t.simLabel}. {t.simPatients} {sim.nPatients}, {t.simTransitions} {sim.nTransitions}, {t.simMeanTtr} {pct(sim.meanRosendaalTtr)}. {t.simMix} {t.simBelow} {pct(sim.fractionSubtherapeutic, 0)}, {t.simIn} {pct(sim.fractionInRange, 0)}, {t.simAbove} {pct(sim.fractionSupratherapeutic, 0)}.
      </p>
      <p className="swipe-cue">{t.swipe}</p>
      <div className="table-wrap">
        <table>
          <caption>{t.tableHeld}</caption>
          <thead>
            <tr>
              <th>{t.colModel}</th>
              <th>{t.colAuroc}</th>
              <th>{t.colPr}</th>
              <th>{t.colBrier}</th>
              <th>{t.colEce}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name}>
                <th scope="row">{modelRowLabel(row.name, t)}</th>
                <td>{num(row.auroc)}</td>
                <td>{num(row.prAuc)}</td>
                <td>{num(row.brier)}</td>
                <td>{num(row.ece)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>{t.mlpNote}</p>
      <p>{nullText}</p>
      {b.high.sensitivityAt025 != null ? (
        <p>
          {t.bleedSens} {pct(b.high.sensitivityAt025)} {t.atCut} 0.25, {pct(b.high.sensitivityAt035)} {t.atCut} 0.35, {t.bleedAnd} {pct(b.high.sensitivityAt060)} {t.atCut} 0.60. {t.bleedSpec} {pct(b.high.specificityAt025)}, {pct(b.high.specificityAt035)}, {pct(b.high.specificityAt060)}. {t.bleedMiss}
        </p>
      ) : null}
      <p>
        {t.confQ} {num(b.conformal.qHat)}, {t.confCov} {pct(b.conformal.empiricalCoverage)}, {t.confSize} {num(b.conformal.averageSetSize, 2)}, {t.confMulti} {pct(b.conformal.multiStateFraction)}. {t.shapErr} {b.treeShapMaxAbsError.toExponential(2)}. {t.modelBOnly}
      </p>
      <Reliability bins={b.reliabilityLow.vennAbers} t={t} />
      <h3>{t.fairTitle}</h3>
      <p className="swipe-cue">{t.swipe}</p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t.colSlice}</th>
              <th>{t.colN}</th>
              <th>{t.colAuroc}</th>
              <th>{t.colEce}</th>
            </tr>
          </thead>
          <tbody>
            {b.fairness.map((row) => (
              <tr key={row.slice} className={row.auroc !== null && row.auroc < 0.7 ? "hard" : ""}>
                <th scope="row">{sliceLabel(row.slice, t)}</th>
                <td>{row.n}</td>
                <td>{num(row.auroc)}</td>
                <td>{num(row.ece)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {b.fairness
        .filter((row) => row.postHocPlatt)
        .map((row) => (
          <p key={`${row.slice}-platt`}>
            {t.plattOn} {sliceLabel(row.slice, t)}: {t.plattCal} {row.postHocPlatt?.nCalibration}, {t.plattEce} {num(row.ece)} {t.rangeJoin} {num(row.postHocPlatt?.ece)}, {t.plattStays} {num(row.postHocPlatt?.auroc)}. {lang === "en" ? row.postHocPlatt?.method : t.plattMethod}
          </p>
        ))}
      <h3>{t.modelATitle}</h3>
      <p>{lang === "en" ? evidence.modelA.whyClinicalOnlyIsDeployed : t.whyClinical}</p>
      <p>
        {t.modelAAnalyzed} {evidence.modelA.nAnalyzed} {t.modelAOf} {evidence.modelA.nWithRecordedDose} {t.modelARows} {evidence.modelA.rawRowsCommitted ? t.modelAYes : t.modelANo}. {t.modelALabelWord} {lang === "en" ? evidence.modelA.label : t.modelADoseLabel}. {t.modelAHeld} {num(evidence.modelA.clinicalOnly.auroc)}, ECE {num(evidence.modelA.clinicalOnly.ece)}, {t.modelASens} {pct(evidence.modelA.clinicalOnly.sensitivityAt060)}. {t.modelALeak} {num(evidence.modelA.withDoseUpperBound.auroc)} {t.modelALeakTail}
      </p>
      <p>
        {t.ancestryLead} {t.ancestryBlack} {num(black?.ece)} (n {black?.n ?? "n/a"}), {t.ancestryWhite} {num(white?.ece)}, {t.ancestryAsian} {num(asian?.ece)}. {t.ancestryBlack} ECE {t.ancestryIs} {ratio === null ? "n/a" : ratio.toFixed(2)} {t.ancestryTimes}
      </p>
      <p className="muted">
        {t.alleleLead} {alleles.n}): *5 {alleles.cyp2c9_star5}, *6 {alleles.cyp2c9_star6}, *8 {alleles.cyp2c9_star8}, *11 {alleles.cyp2c9_star11}. {lang === "en" ? alleles.note : t.alleleNote}
      </p>
      <p className="swipe-cue">{t.swipe}</p>
      <div className="table-wrap">
        <table>
          <caption>{t.tableAncestry}</caption>
          <thead>
            <tr>
              <th>{t.colGroup}</th>
              <th>{t.colN}</th>
              <th>{t.colAuroc}</th>
              <th>{t.colEce}</th>
            </tr>
          </thead>
          <tbody>
            {evidence.modelA.ancestryOnClinicalModel.map((row) => (
              <tr key={row.race}>
                <th scope="row">{raceLabel(row.race, t)}</th>
                <td>{row.n}</td>
                <td>{num(row.auroc)}</td>
                <td>{num(row.ece)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>{t.eicuTitle}</h3>
      <p>
        {evidence.eicuDemo.database}. {lang === "en" ? evidence.eicuDemo.setting : t.eicuSetting}. {t.eicuStatus} {evidence.eicuDemo.status === "scored" ? t.eicuScored : evidence.eicuDemo.status}. {t.eicuStays} {evidence.eicuDemo.nStays}, {t.eicuPairs} {evidence.eicuDemo.nPairs}, {t.eicuGap} {num(evidence.eicuDemo.meanGapDays, 2)} {t.eicuDays}. {t.eicuOor} {num(evidence.eicuDemo.oor.auroc)}. {t.eicuSet} {num(evidence.eicuDemo.meanConformalSetSize, 2)}, {t.eicuMulti} {pct(evidence.eicuDemo.multiStateFraction)}.
      </p>
      <p className="muted">{lang === "en" ? evidence.eicuDemo.imputation : t.eicuImpute}</p>
      {lang === "am" ? (
        <p className="muted">
          {t.fileEnglish} {evidence.eicuDemo.imputation}
        </p>
      ) : null}
      <h3>{t.planTitle}</h3>
      {lang === "am" ? <p>{t.planStatus}</p> : null}
      <div lang="en">
        <p>{copy.en.planStatus}</p>
        <details className="scope">
          <summary>{copy.en.planFold}</summary>
          <ol className="deploy">
            <li>{copy.en.plan1}</li>
            <li>{copy.en.plan2}</li>
            <li>{copy.en.plan3}</li>
            <li>{copy.en.plan4}</li>
            <li>{copy.en.plan5}</li>
            <li>{copy.en.plan6}</li>
            <li>{copy.en.plan7}</li>
          </ol>
        </details>
      </div>
      <h3>{t.gatesTitle}</h3>
      <p className="muted">{t.gateFile}</p>
      <p className="muted">{t.gateNullBand}</p>
      <ul>
        {evidence.gates.map((gate) => (
          <li key={gate.name}>
            {gate.passed ? t.gatePass : t.gateFail} {gateLabel(gate.name, t)}: {gate.detail}
          </li>
        ))}
      </ul>
      <p className="muted">{t.sliceNote}</p>
      <h3>{t.cannot}</h3>
      <ul>
        <li>{t.cannot1}</li>
        <li>{t.cannot2}</li>
        <li>{t.cannot3}</li>
        <li>{t.cannot4}</li>
      </ul>
    </section>
  );
}

function Reliability({ bins, t }: { bins: { lo: number; hi: number; n: number; confidence: number; observed: number }[]; t: Copy }) {
  const used = bins.filter((bin) => bin.n > 0);
  const w = 280;
  const h = 180;
  const pad = 28;
  const x = (v: number) => pad + v * (w - pad * 2);
  const y = (v: number) => h - pad - v * (h - pad * 2);
  return (
    <figure>
      <figcaption>{t.reliCaption}</figcaption>
      <svg viewBox={`0 0 ${w} ${h}`} className="reli" role="img" aria-label={t.reliLabel}>
        <title>{t.reliCaption}</title>
        <line x1={pad} y1={h - pad} x2={w - pad} y2={pad} className="diag" />
        {used.map((bin) => (
          <circle key={bin.lo} cx={x(bin.confidence)} cy={y(bin.observed)} r={4 + Math.sqrt(bin.n) / 8} className="rel" />
        ))}
      </svg>
    </figure>
  );
}

function rosterState(bundle: Bundle | null, chart: ChartInput, t: Copy): string {
  const priority = pinPriority(bundle, chart);
  if (priority) return bandName(priority, t);
  return chart.inrs.length > 0 ? t.pinWait : t.pinUnscored;
}

function bandName(priority: string | null, t: Copy): string {
  if (priority === "emergency") return t.emergency;
  if (priority === "priority") return t.priorityBand;
  if (priority === "soon") return t.soon;
  if (priority === "overdue") return t.overdue;
  if (priority === "routine") return t.routine;
  return t.pinUnscored;
}

function Book({
  t,
  lang,
  chart,
  result,
  evidence,
  pins,
  bundle,
  canPin,
  onErase,
  onImport,
  onPin,
  onOpen,
  onRemove,
}: {
  t: Copy;
  lang: Lang;
  chart: ChartInput;
  result: InferenceResult | null;
  evidence: Evidence | null;
  pins: PinnedChart[];
  bundle: Bundle | null;
  canPin: boolean;
  onErase: () => void;
  onImport: (text: string) => void;
  onPin: (label: string) => Promise<void>;
  onOpen: (item: PinnedChart) => void;
  onRemove: (id: string) => Promise<void>;
}) {
  const text = result ? priorityCopy(t, result) : null;
  const [armErase, setArmErase] = useState(false);
  const [pinLabel, setPinLabel] = useState("");
  const [pinErr, setPinErr] = useState(false);
  const site = valveSiteOf(chart);
  const band = targetsFor(site);
  const report = ttrReport(chart.inrs, band.low, band.high, chart.asOf);
  const csv = ["date,inr", ...[...chart.inrs].sort((a, b) => a.date.localeCompare(b.date)).map((row) => `${csvCell(row.date)},${csvCell(row.inr)}`)].join("\n");
  return (
    <section className="panel book" id="print-card">
      <h2>{t.book}</h2>
      <p>{t.guideLead}</p>
      <h3>{t.pinList}</h3>
      <p>{t.pinLead}</p>
      <form
        className="pin-form"
        onSubmit={(event) => {
          event.preventDefault();
          const label = pinLabel.trim();
          if (!label || !canPin) {
            setPinErr(true);
            return;
          }
          setPinErr(false);
          void onPin(label).then(() => setPinLabel(""));
        }}
      >
        <label>
          {t.pinLabel}
          <input
            value={pinLabel}
            maxLength={40}
            aria-invalid={pinErr ? true : undefined}
            aria-describedby={pinErr ? "pin-err" : undefined}
            onChange={(event) => {
              setPinLabel(event.target.value);
              setPinErr(false);
            }}
          />
        </label>
        <button type="submit" disabled={!canPin} aria-describedby={!canPin ? "pin-blocked" : undefined}>
          {t.pin}
        </button>
        {!canPin ? (
          <p id="pin-blocked" className="muted">
            {t.pinBlocked}
          </p>
        ) : null}
        {pinErr ? (
          <p id="pin-err" className="field-err" role="alert">
            {t.pinNeed}
          </p>
        ) : null}
      </form>
      {pins.length === 0 ? (
        <p className="muted">{t.pinEmpty}</p>
      ) : (
        <ul className="roster" aria-label={t.pinList}>
          {pins.map((item) => {
            const ordered = [...item.chart.inrs].sort((a, b) => a.date.localeCompare(b.date));
            const last = ordered[ordered.length - 1];
            return (
              <li key={item.id}>
                <strong>{item.label}</strong>
                <span>{rosterState(bundle, item.chart, t)}</span>
                <span>{last ? `INR ${last.inr} (${last.date})` : t.emptyInr}</span>
                <button type="button" aria-label={`${t.pinOpen}: ${item.label}`} onClick={() => onOpen(item)}>
                  {t.pinOpen}
                </button>
                <button type="button" aria-label={`${t.pinRemove}: ${item.label}`} onClick={() => void onRemove(item.id)}>
                  {t.pinRemove}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="safety">{t.safety}</p>
      {text ? (
        <div className={`banner banner-${result?.priority}`}>
          <h3>{text.title}</h3>
          <p>{text.body}</p>
        </div>
      ) : (
        <RuleCard t={t} codes={ruleCodes(chart)} alert={false} />
      )}
      {result ? (
        <LimitNotes t={t} age={chart.age} days={result.daysSinceLast} priority={result.priority} evidence={evidence} />
      ) : null}
      <p>
        {t.age} {chart.age}. {chart.female ? t.female : t.male}. {t.dose} {chart.weeklyDoseMg} mg.
      </p>
      <TtrBlock t={t} lang={lang} report={report} />
      <ul>
        {[...chart.inrs]
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((row) => (
            <li key={row.date + row.inr}>
              {dualDate(row.date, lang)}: INR {row.inr}
            </li>
          ))}
      </ul>
      {chart.inrs.length === 0 ? <p className="empty-inr" role="status">{t.emptyInr}</p> : null}
      <h3>{t.foods}</h3>
      <p>{t.foodBody}</p>
      <p className="muted">{lang === "am" ? copy.en.foodBody : copy.am.foodBody}</p>
      <div className="row-actions">
        <button type="button" onClick={() => window.print()}>
          {t.print}
        </button>
        <button
          type="button"
          disabled={chart.inrs.length === 0}
          aria-describedby={chart.inrs.length === 0 ? "export-held" : undefined}
          onClick={() => {
            const blob = new Blob([exportJson(chart)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "wesendrift-chart.json";
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          {t.export}
        </button>
        <label className="file">
          {t.import}
          <input
            type="file"
            accept="application/json"
            onChange={async (event) => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              input.value = "";
              if (!file) return;
              onImport(await file.text());
            }}
          />
        </label>
        <button
          type="button"
          className={armErase ? "danger armed" : "danger"}
          aria-describedby={armErase ? "erase-hint" : undefined}
          onClick={() => {
            if (!armErase) {
              setArmErase(true);
              return;
            }
            setArmErase(false);
            onErase();
          }}
        >
          {armErase ? t.eraseNow : t.erase}
        </button>
        {armErase ? (
          <button type="button" onClick={() => setArmErase(false)}>
            {t.eraseCancel}
          </button>
        ) : null}
      </div>
      {armErase ? (
        <p id="erase-hint" className="field-err" role="status">
          {t.eraseHint}
        </p>
      ) : null}
      {chart.inrs.length === 0 ? <p id="export-held" className="field-err">{t.exportHeld}</p> : null}
      <pre className="csv">{csv}</pre>
    </section>
  );
}

/**
 * Which monthly-report summary sentence carries a giving figure.
 *
 * The monthly report is readable by anyone with `analytics`; the giving numbers
 * in it are for `taxData`, a narrower group. reports.ts therefore deletes the
 * giving section before answering — and has to delete one summary SENTENCE too,
 * because the summary is prose and the figure is written into it.
 *
 * That makes the redaction depend on the sentence's wording, which is a trap:
 * rewording the sentence silently stops the filter matching and the figure
 * reaches everyone who can open the report. (It nearly did. The sentence was
 * reworded from "was given online" to "was given through the website" — to stop
 * implying it included Colorado Gives, which is also online — and the filter was
 * an inline regex for the old wording.)
 *
 * So the pattern lives in its own leaf module, imported by the builder and by
 * the redactor, and pinned by test/report-giving-redaction.test.ts.
 *
 * BOTH wordings are matched deliberately. Reports written before December 2026
 * are already stored, with their sentences as prose; narrowing this to the new
 * wording would un-redact every one of them.
 *
 * In src/lib rather than beside the function because the Functions' own modules
 * import each other without file extensions — fine once esbuild has bundled
 * them, impossible for `node --test` to resolve — and a safeguard that cannot be
 * tested is not one.
 */
export const GIVING_SENTENCE_PATTERN = /was given (online|through the website)/;

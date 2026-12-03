import type { ReportEnvelope } from "../../../models/report";
import { PREDEFINED_BASE_KEYS, resolveBaseFieldLabel } from "../../../models/report";
import { effectiveBandStyleFor, isDefaultBandStyle, parseReportLayout, resolveEffectiveReportTemplate } from "../report_layout";
import type { RepeatedFieldRow } from "./report_page_bands";

/**
 * The printable text of a general-data value, or `null` when the field has nothing to print
 * (Céluma 1.4, #44: an empty field is omitted — label and placeholder — instead of printing
 * "Sin especificar"). Missing, `null` and blank or whitespace-only text are empty; a number (`0`
 * included) or a boolean (`false` included) is a meaningful value and is printed as stored. Shared by
 * the general-data block and the repeated band so both always agree on which fields appear. It only
 * decides what is drawn: stored values are never rewritten.
 */
export function baseFieldDisplayValue(raw: unknown): string | null {
    if (typeof raw === "string") return raw.trim() === "" ? null : raw;
    if (typeof raw === "number") return Number.isFinite(raw) ? String(raw) : null;
    if (typeof raw === "boolean") return String(raw);
    return null;
}

/**
 * The visible PREDEFINED fields that repeat on every page after the first (Céluma 1.4, #15), with
 * their stored values, in the report's display order. Visibility, label and order are exactly the
 * ones the body uses; a hidden field never repeats and a custom field is never repeatable. A field
 * with no printable value is left out (#44), so a band whose values are all empty is not drawn.
 *
 * Céluma 1.5 (#97): the structure is the report's effective one (`resolveEffectiveReportTemplate`:
 * frozen template + the report's own additions, order and repetition choices), and each row carries
 * its resolved band formatting only when it differs from the renderer default, so a report with no
 * formatting configured draws exactly the band it drew before.
 */
export function resolveRepeatedFieldRows(report: ReportEnvelope, snapshotTemplate: unknown): RepeatedFieldRow[] {
    const contentData = report.report ?? { base: {}, sections: {} };
    const tmpl = resolveEffectiveReportTemplate(snapshotTemplate, contentData);
    const layout = parseReportLayout(contentData);
    return tmpl.base_order
        .map((key): RepeatedFieldRow | null => {
            const field = tmpl.base[key];
            if (!field?.is_visible || !PREDEFINED_BASE_KEYS.has(key)) return null;
            if ((field as { is_custom?: boolean }).is_custom === true) return null;
            if (field.repeat_on_every_page !== true) return null;
            const value = baseFieldDisplayValue(contentData.base?.[key]?.value);
            if (value === null) return null;
            const { style } = effectiveBandStyleFor(key, snapshotTemplate, layout);
            const row: RepeatedFieldRow = { key, label: resolveBaseFieldLabel(key, field), value: value.trim() };
            if (!isDefaultBandStyle(style)) row.style = style;
            return row;
        })
        .filter((row): row is RepeatedFieldRow => row !== null);
}

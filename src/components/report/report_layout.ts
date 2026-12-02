/**
 * Céluma 1.5 (#97): report-level structure and continuation-band formatting.
 *
 * A V2 report renders from the clinical template frozen into its own `rendering_snapshot.template`
 * (never rewritten). What an author may change for ONE report lives next to the content, in the
 * report body:
 *
 * - **Order** of base fields and sections: the body's existing `base_order` / `section_order`
 *   (already honoured by the renderer; until #97 the editor simply copied the template's order).
 * - **`report_layout`** (this module), an optional, versioned block:
 *   - `added_base`: keys of base fields this report adds — a predefined field the frozen template
 *     hides or does not declare, or a report-only custom `text`/`numeric` field (`rpt_base_…`);
 *   - `added_sections`: keys of report-only custom sections (`rpt_section_…`, `text`, `richtext`,
 *     `table` or `numeric`);
 *   - `repeat`: an explicit per-report choice to repeat (`true`) or not (`false`) an eligible
 *     predefined field on pages 2+; absent = the frozen template's choice;
 *   - `band_style`: per-field formatting of that field in the continuation band, one entry per
 *     property; absent property = inherit.
 *   The definitions (label, type, content/value) of added items are the body's own `base[key]` /
 *   `sections[key]` entries, exactly like every other field of the body.
 *
 * Template defaults for the band live in the template itself (`template_json.base[key].band_style`)
 * and are therefore frozen with the snapshot. Precedence is resolved per property:
 * report override → captured template default → renderer default (`BAND_STYLE_DEFAULTS`, the compact
 * 8 pt band accepted on 2026-10-21). A body without `report_layout` renders exactly like before #97.
 *
 * The backend validates the same shape and limits (`app/services/report_layout.py`); this parser is
 * deliberately tolerant (an invalid entry is ignored) because it also reads stored, frozen bodies.
 */
import type {
    ReportBaseFieldConfig,
    ReportSectionConfig,
    ReportTemplateJSON,
    TemplateOrderInput,
} from "../../models/report";
import {
    DEFAULT_BASE_FIELDS,
    PREDEFINED_BASE_KEYS,
    normalizeReportTemplateJSON,
    resolveDisplayOrder,
} from "../../models/report";
import { RICH_TEXT_BASE_SIZE_PT, RICH_TEXT_SIZES_PT } from "./rich_text_formats";

export const REPORT_LAYOUT_KEY = "report_layout";
export const REPORT_LAYOUT_VERSION = 1;

/** Safe limits (mirrored by the backend). */
export const MAX_ADDED_BASE_FIELDS = 10;
export const MAX_ADDED_SECTIONS = 10;
export const MAX_ADDED_LABEL_LENGTH = 80;

export const ADDED_BASE_KEY_PATTERN = /^rpt_base_[a-z0-9]{8,32}$/;
export const ADDED_SECTION_KEY_PATTERN = /^rpt_section_[a-z0-9]{8,32}$/;

export type AddedBaseFieldType = "text" | "numeric";
export type AddedSectionType = "text" | "richtext" | "table" | "numeric";
export const ADDED_BASE_FIELD_TYPES: readonly AddedBaseFieldType[] = ["text", "numeric"];
export const ADDED_SECTION_TYPES: readonly AddedSectionType[] = ["text", "richtext", "table", "numeric"];

// ---------------------------------------------------------------------------
// Continuation-band formatting
// ---------------------------------------------------------------------------

/**
 * Sizes offered for a repeated field: the report's own rich-text size list (#60), 8–16 pt. The band
 * renders at 8 pt when nothing is chosen, as it always did.
 */
export const BAND_STYLE_SIZES_PT: readonly number[] = [...new Set([...RICH_TEXT_SIZES_PT, RICH_TEXT_BASE_SIZE_PT])]
    .sort((a, b) => a - b);

/** One label/value pair's formatting. Every property is optional: absent = inherit. */
export interface BandStyle {
    size_pt?: number;
    /** `true` draws the value bold as well; the label is always bold (the band's label marker). */
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
}
export type BandStyleProperty = keyof BandStyle;
export const BAND_STYLE_PROPERTIES: readonly BandStyleProperty[] = ["size_pt", "bold", "italic", "underline"];

export type ResolvedBandStyle = Required<BandStyle>;

/** The renderer default: the compact band accepted in the 2026-10-21 visual review. */
export const BAND_STYLE_DEFAULTS: ResolvedBandStyle = Object.freeze({
    size_pt: 8,
    bold: false,
    italic: false,
    underline: false,
});

export type BandStyleSource = "report" | "template" | "default";

export interface ResolvedBandStyleWithSources {
    style: ResolvedBandStyle;
    source: Record<BandStyleProperty, BandStyleSource>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** A valid band style with only the properties that are set to a valid value (tolerant reader). */
export function parseBandStyle(raw: unknown): BandStyle {
    if (!isRecord(raw)) return {};
    const out: BandStyle = {};
    if (typeof raw.size_pt === "number" && BAND_STYLE_SIZES_PT.includes(raw.size_pt)) out.size_pt = raw.size_pt;
    for (const prop of ["bold", "italic", "underline"] as const) {
        if (typeof raw[prop] === "boolean") out[prop] = raw[prop] as boolean;
    }
    return out;
}

export function isEmptyBandStyle(style: BandStyle | null | undefined): boolean {
    return !style || BAND_STYLE_PROPERTIES.every((p) => style[p] === undefined);
}

/** The template's default band style of a field (`template_json.base[key].band_style`). */
export function templateBandStyle(field: unknown): BandStyle {
    return isRecord(field) ? parseBandStyle(field.band_style) : {};
}

/** Per-property precedence: report override → captured template default → renderer default. */
export function resolveBandStyle(
    reportOverride: BandStyle | null | undefined,
    templateDefault: BandStyle | null | undefined,
): ResolvedBandStyleWithSources {
    const style = { ...BAND_STYLE_DEFAULTS } as ResolvedBandStyle;
    const source = {} as Record<BandStyleProperty, BandStyleSource>;
    for (const prop of BAND_STYLE_PROPERTIES) {
        const fromReport = reportOverride?.[prop];
        const fromTemplate = templateDefault?.[prop];
        if (fromReport !== undefined) {
            (style as Record<string, unknown>)[prop] = fromReport;
            source[prop] = "report";
        } else if (fromTemplate !== undefined) {
            (style as Record<string, unknown>)[prop] = fromTemplate;
            source[prop] = "template";
        } else {
            source[prop] = "default";
        }
    }
    return { style, source };
}

export function isDefaultBandStyle(style: ResolvedBandStyle): boolean {
    return BAND_STYLE_PROPERTIES.every((p) => style[p] === BAND_STYLE_DEFAULTS[p]);
}

// ---------------------------------------------------------------------------
// The report_layout block
// ---------------------------------------------------------------------------

export interface ReportLayout {
    added_base: string[];
    added_sections: string[];
    repeat: Record<string, boolean>;
    band_style: Record<string, BandStyle>;
}

export function emptyReportLayout(): ReportLayout {
    return { added_base: [], added_sections: [], repeat: {}, band_style: {} };
}

function uniqueStrings(raw: unknown, keyPattern?: (k: string) => boolean): string[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const k of raw) {
        if (typeof k !== "string" || seen.has(k)) continue;
        if (keyPattern && !keyPattern(k)) continue;
        seen.add(k);
        out.push(k);
    }
    return out;
}

/** Reads `report_layout` from a report body. Absent, wrong version or malformed → empty layout. */
export function parseReportLayout(body: unknown): ReportLayout {
    const raw = isRecord(body) ? body[REPORT_LAYOUT_KEY] : undefined;
    if (!isRecord(raw) || raw.version !== REPORT_LAYOUT_VERSION) return emptyReportLayout();
    const repeat: Record<string, boolean> = {};
    if (isRecord(raw.repeat)) {
        for (const [k, v] of Object.entries(raw.repeat)) if (typeof v === "boolean") repeat[k] = v;
    }
    const band_style: Record<string, BandStyle> = {};
    if (isRecord(raw.band_style)) {
        for (const [k, v] of Object.entries(raw.band_style)) {
            const parsed = parseBandStyle(v);
            if (!isEmptyBandStyle(parsed)) band_style[k] = parsed;
        }
    }
    return {
        added_base: uniqueStrings(raw.added_base, (k) => PREDEFINED_BASE_KEYS.has(k) || ADDED_BASE_KEY_PATTERN.test(k))
            .slice(0, MAX_ADDED_BASE_FIELDS),
        added_sections: uniqueStrings(raw.added_sections, (k) => ADDED_SECTION_KEY_PATTERN.test(k))
            .slice(0, MAX_ADDED_SECTIONS),
        repeat,
        band_style,
    };
}

export function isEmptyReportLayout(layout: ReportLayout): boolean {
    return layout.added_base.length === 0
        && layout.added_sections.length === 0
        && Object.keys(layout.repeat).length === 0
        && Object.keys(layout.band_style).length === 0;
}

/**
 * The canonical stored form: `undefined` when nothing is customized (so a body without overrides is
 * saved exactly as before #97), otherwise only the non-empty members, band styles with only the
 * properties that are set, in a stable property order.
 */
export function serializeReportLayout(layout: ReportLayout): Record<string, unknown> | undefined {
    if (isEmptyReportLayout(layout)) return undefined;
    const out: Record<string, unknown> = { version: REPORT_LAYOUT_VERSION };
    if (layout.added_base.length) out.added_base = [...layout.added_base];
    if (layout.added_sections.length) out.added_sections = [...layout.added_sections];
    if (Object.keys(layout.repeat).length) out.repeat = { ...layout.repeat };
    const styles: Record<string, BandStyle> = {};
    for (const [k, v] of Object.entries(layout.band_style)) {
        if (isEmptyBandStyle(v)) continue;
        const s: BandStyle = {};
        for (const p of BAND_STYLE_PROPERTIES) if (v[p] !== undefined) (s as Record<string, unknown>)[p] = v[p];
        styles[k] = s;
    }
    if (Object.keys(styles).length) out.band_style = styles;
    return out;
}

// ---------------------------------------------------------------------------
// Effective structure
// ---------------------------------------------------------------------------

/** A predefined base field whose value comes from the order or the server (never typed). */
export function isPredefinedBaseKey(key: string, field: unknown): boolean {
    return PREDEFINED_BASE_KEYS.has(key) && !(isRecord(field) && field.is_custom === true);
}

/** Predefined fields an author may add: hidden or not declared in the frozen template. */
export function addablePredefinedBaseKeys(frozenTemplate: TemplateOrderInput | null | undefined, layout: ReportLayout): string[] {
    const base = (frozenTemplate?.base ?? {}) as Record<string, ReportBaseFieldConfig | undefined>;
    return [...PREDEFINED_BASE_KEYS].filter((k) => {
        if (layout.added_base.includes(k)) return false;
        const field = base[k];
        return !field || field.is_visible !== true;
    });
}

/** A fresh, stable id for a report-only field or section (never reused for another item). */
export function newAddedKey(kind: "base" | "section", existing: Iterable<string>): string {
    const taken = new Set(existing);
    for (;;) {
        const bytes = new Uint8Array(6);
        globalThis.crypto.getRandomValues(bytes);
        const suffix = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
        const key = `rpt_${kind}_${suffix}`;
        if (!taken.has(key)) return key;
    }
}

function addedBaseDefinition(key: string, frozen: ReportBaseFieldConfig | undefined, saved: unknown): ReportBaseFieldConfig | null {
    if (PREDEFINED_BASE_KEYS.has(key)) {
        // A predefined field keeps the definition (label) its template gave it, made visible; one the
        // template never declared takes the system default label. Never custom, never typed.
        const source = frozen ?? DEFAULT_BASE_FIELDS[key];
        if (!source || (source as { is_custom?: boolean }).is_custom === true) return null;
        const { repeat_on_every_page: _r, ...rest } = source as ReportBaseFieldConfig & { repeat_on_every_page?: boolean };
        void _r;
        const repeat = (source as { repeat_on_every_page?: boolean }).repeat_on_every_page === true;
        return { ...rest, is_visible: true, ...(repeat ? { repeat_on_every_page: true } : {}) } as ReportBaseFieldConfig;
    }
    if (frozen !== undefined || !ADDED_BASE_KEY_PATTERN.test(key) || !isRecord(saved)) return null;
    const type = saved.type;
    const label = typeof saved.label === "string" ? saved.label.trim() : "";
    if (!ADDED_BASE_FIELD_TYPES.includes(type as AddedBaseFieldType) || !label) return null;
    return { is_visible: true, label, value: "", type: type as AddedBaseFieldType, is_custom: true };
}

function addedSectionDefinition(key: string, frozen: ReportSectionConfig | undefined, saved: unknown): ReportSectionConfig | null {
    if (frozen !== undefined || !ADDED_SECTION_KEY_PATTERN.test(key) || !isRecord(saved)) return null;
    const type = saved.type;
    const label = typeof saved.label === "string" ? saved.label.trim() : "";
    if (!ADDED_SECTION_TYPES.includes(type as AddedSectionType) || !label) return null;
    return { is_visible: true, label, type: type as AddedSectionType, content: "", is_custom: true } as ReportSectionConfig;
}

/**
 * The structure a V2 report renders: its frozen template, plus the items the report adds, in the
 * report's own order, with the report's repetition choices applied. With no `report_layout` this
 * is exactly `normalizeReportTemplateJSON(snapshotTemplate)` with the body's order (pre-#97
 * behaviour). The frozen template object itself is never mutated.
 */
export function resolveEffectiveReportTemplate(
    snapshotTemplate: unknown,
    body: { base?: Record<string, unknown>; sections?: Record<string, unknown>; base_order?: string[]; section_order?: string[] } | null | undefined,
): ReportTemplateJSON {
    const frozen = normalizeReportTemplateJSON(
        (isRecord(snapshotTemplate) ? snapshotTemplate : { base: {}, sections: {} }) as unknown as TemplateOrderInput,
    );
    const layout = parseReportLayout(body);
    const base: Record<string, ReportBaseFieldConfig> = { ...frozen.base };
    const sections: Record<string, ReportSectionConfig> = { ...frozen.sections };
    const savedBase = (body?.base ?? {}) as Record<string, unknown>;
    const savedSections = (body?.sections ?? {}) as Record<string, unknown>;

    for (const key of layout.added_base) {
        const def = addedBaseDefinition(key, frozen.base[key], savedBase[key]);
        if (def) base[key] = def;
    }
    for (const key of layout.added_sections) {
        const def = addedSectionDefinition(key, frozen.sections[key], savedSections[key]);
        if (def) sections[key] = def;
    }
    for (const [key, choice] of Object.entries(layout.repeat)) {
        const field = base[key];
        if (!field || !isPredefinedBaseKey(key, field) || field.is_visible !== true) continue;
        const { repeat_on_every_page: _r, ...rest } = field as ReportBaseFieldConfig & { repeat_on_every_page?: boolean };
        void _r;
        base[key] = (choice ? { ...rest, repeat_on_every_page: true } : rest) as ReportBaseFieldConfig;
    }

    const merged = { ...frozen, base, sections };
    const { baseOrder, sectionOrder } = resolveDisplayOrder(merged, body ?? undefined);
    return { ...merged, base_order: baseOrder, section_order: sectionOrder };
}

/** The effective band style of `key` for this report, with where each property came from. */
export function effectiveBandStyleFor(
    key: string,
    snapshotTemplate: unknown,
    layout: ReportLayout,
): ResolvedBandStyleWithSources {
    const frozenBase = isRecord(snapshotTemplate) && isRecord(snapshotTemplate.base) ? snapshotTemplate.base : {};
    return resolveBandStyle(layout.band_style[key], templateBandStyle(frozenBase[key]));
}

/** Spanish names used by both editors. */
export const BAND_STYLE_PROPERTY_LABELS: Record<BandStyleProperty, string> = {
    size_pt: "Tamaño",
    bold: "Negrita",
    italic: "Cursiva",
    underline: "Subrayado",
};

export function describeBandStyleValue(prop: BandStyleProperty, value: number | boolean): string {
    if (prop === "size_pt") return `${value} pt`;
    return value ? "Sí" : "No";
}

/** A short Spanish summary of the explicit values stored at a level ("10 pt · negrita"), or null. */
export function summarizeBandStyle(style: BandStyle | null | undefined): string | null {
    if (isEmptyBandStyle(style)) return null;
    const parts: string[] = [];
    if (style?.size_pt !== undefined) parts.push(`${style.size_pt} pt`);
    for (const prop of ["bold", "italic", "underline"] as const) {
        const v = style?.[prop];
        if (v === undefined) continue;
        parts.push(`${v ? "" : "sin "}${BAND_STYLE_PROPERTY_LABELS[prop].toLowerCase()}`);
    }
    return parts.join(" · ");
}

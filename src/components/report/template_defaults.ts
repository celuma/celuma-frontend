/**
 * Céluma 1.5 (#92) — fields that still hold their template defaults.
 *
 * # What this answers
 *
 * "Is the current value of this editable field equal to the default the
 * template put there when THIS report was created?" Equality only. It never
 * says whether anyone read or reviewed the field, and it never blocks: the
 * editor shows a quiet cue next to the field and one advisory line in the
 * #65 list before review. Unchanged content is allowed.
 *
 * # Baseline
 *
 * The comparison baseline is the report's own frozen clinical template,
 * `report.rendering_snapshot.template` inside the version's JSON body. The
 * backend builds it at creation from the order's effective template (hash
 * checked, `create_report`) and re-attaches it on every later content save,
 * amendments included (`_carry_forward_v2_metadata`). It holds the complete
 * `template_json` of that moment, defaults included, so an administrator who
 * edits the live template later cannot move it. Nothing here ever reads the
 * live template, the order's current template or `Report.template` (a client
 * echo) as a baseline.
 *
 * For a report that is not saved yet, the baseline is the template the
 * editor bootstrapped (`getReportTemplateById`), whose `template_hash` is
 * echoed on creation: the backend freezes exactly that structure or refuses
 * (409), so it is the snapshot-to-be.
 *
 * A body without a valid V2 snapshot (legacy formats, damaged data) has no
 * reliable baseline and gets no advisory at all — never a fallback to live
 * configuration.
 *
 * # Eligible fields
 *
 * Custom base fields (`is_custom`, `text`/`numeric`) and visible `text`,
 * `numeric` and `richtext` sections whose frozen default is not effectively
 * empty, and only while the editor shows the same field with the same type.
 * Excluded: predefined base fields (generated from the order or owned by the
 * server), tables, images, signature settings, the title, and keys that exist
 * only in saved content.
 *
 * # Normalization
 *
 * Scalars: line endings, Unicode NFC and surrounding whitespace.
 *
 * Rich text is compared as a canonical serialization of its DOM that removes
 * only what the editor itself adds or rewrites without changing meaning:
 * Quill's list marker placeholders and embed guard characters,
 * `contenteditable`/`spellcheck`, inter-block source whitespace (the same
 * rule the renderers apply), `<b>`/`<i>` aliases, attribute and class order,
 * non-breaking vs. ordinary spaces, an empty line written as `<p></p>` or
 * `<p><br></p>`, and top-level text Quill wraps into a paragraph. Everything
 * else is meaningful and kept: tags, classes (size, alignment, line spacing,
 * indentation), list kinds, links, sub/superscript, blank lines and text.
 * A #95 formula is compared by its LaTeX source (`data-value`, trimmed); the
 * KaTeX markup cached inside the span is ignored.
 */
import type { ReportBaseFieldCustom, ReportSectionText, ReportTemplateJSON } from "../../models/report";
import { resolveBaseOrder, resolveSectionOrder } from "../../models/report";
import { resolveReportSchemaVersion } from "./report_schema_version";
import { extractRenderingSnapshot } from "./versioned/report_snapshot_validation";
import { MARKER_SELECTOR, stripInterBlockWhitespace } from "./rich_text_render";
import { FORMULA_CLASS } from "./rich_text_formula";
import type { ReviewBlocker } from "../../lib/review_submission";

export type TemplateDefaultFieldType = "text" | "numeric" | "richtext";
export type TemplateDefaultScope = "base" | "section";

/** One eligible field of the frozen template and its canonical default. */
export interface TemplateDefaultField {
    id: string;
    scope: TemplateDefaultScope;
    key: string;
    type: TemplateDefaultFieldType;
    canonical: string;
}

export type TemplateDefaultBaseline = ReadonlyMap<string, TemplateDefaultField>;

/** A field whose current value equals its frozen default. */
export interface TemplateDefaultMatch {
    id: string;
    scope: TemplateDefaultScope;
    key: string;
    label: string;
}

export function templateDefaultFieldId(scope: TemplateDefaultScope, key: string): string {
    return `${scope}:${key}`;
}

/** DOM id of a field's cue, referenced by the field's `aria-describedby`. */
export function templateDefaultCueId(fieldId: string): string {
    return `template-default-cue-${fieldId.replace(/[^A-Za-z0-9_-]/g, "-")}`;
}

// ---------------------------------------------------------------------------
// Baseline
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * The frozen clinical template of a saved report body, or null when the body
 * has no reliable baseline (not V2, no snapshot, invalid snapshot).
 */
export function frozenTemplateOfReport(reportBody: unknown): Record<string, unknown> | null {
    let version: number;
    try {
        version = resolveReportSchemaVersion(reportBody);
    } catch {
        return null;
    }
    if (version !== 2) return null;
    const extracted = extractRenderingSnapshot(reportBody);
    if (!extracted.valid) return null;
    return isRecord(extracted.snapshot.template) ? extracted.snapshot.template : null;
}

/** Eligible fields of a frozen template with a non-empty default; null when there is no template. */
export function buildTemplateDefaultBaseline(template: unknown): TemplateDefaultBaseline | null {
    if (!isRecord(template)) return null;
    const fields = new Map<string, TemplateDefaultField>();

    const base = isRecord(template.base) ? template.base : {};
    for (const [key, raw] of Object.entries(base)) {
        if (!isRecord(raw) || raw.is_custom !== true) continue;
        const type = raw.type;
        if (type !== "text" && type !== "numeric") continue;
        if (typeof raw.value !== "string" || isEffectivelyEmpty(type, raw.value)) continue;
        const id = templateDefaultFieldId("base", key);
        fields.set(id, { id, scope: "base", key, type, canonical: canonicalValue(type, raw.value) });
    }

    const sections = isRecord(template.sections) ? template.sections : {};
    for (const [key, raw] of Object.entries(sections)) {
        if (!isRecord(raw)) continue;
        const type = raw.type;
        if (type !== "text" && type !== "numeric" && type !== "richtext") continue;
        if (typeof raw.content !== "string" || isEffectivelyEmpty(type, raw.content)) continue;
        const id = templateDefaultFieldId("section", key);
        fields.set(id, { id, scope: "section", key, type, canonical: canonicalValue(type, raw.content) });
    }

    return fields;
}

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

/** Scalar text without line-ending, Unicode-composition or surrounding-whitespace differences. */
export function canonicalScalar(value: string): string {
    return value.replace(/\r\n?/g, "\n").normalize("NFC").trim();
}

const TAG_ALIASES: Record<string, string> = { b: "strong", i: "em" };
/** Attributes the editor adds to its own DOM; they carry no content. */
const EDITOR_ATTRS = new Set(["contenteditable", "spellcheck"]);
const VOID_TAGS = new Set(["br", "hr", "img", "wbr"]);
/** Elements that are one line of Quill content: empty means a blank line. */
const LINE_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "pre", "blockquote"]);
const BLOCK_TAGS = new Set([...LINE_TAGS, "ol", "ul", "div", "table", "hr"]);

function escapeText(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(text: string): string {
    return escapeText(text).replace(/"/g, "&quot;");
}

function serializeText(text: string): string {
    return escapeText(text.replace(/\uFEFF/g, "").replace(/\u00A0/g, " ").normalize("NFC"));
}

function serializeNode(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) return serializeText(node.textContent ?? "");
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const el = node as Element;
    const rawTag = el.tagName.toLowerCase();

    // #95: a formula is its LaTeX source; the cached KaTeX drawing is not content.
    if (rawTag === "span" && el.classList.contains(FORMULA_CLASS)) {
        const latex = el.getAttribute("data-value");
        if (latex != null) return `<formula source="${escapeAttr(latex.trim())}"></formula>`;
    }

    const tag = TAG_ALIASES[rawTag] ?? rawTag;
    const attrs: string[] = [];
    for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (EDITOR_ATTRS.has(name)) continue;
        if (name === "class") {
            const classes = Array.from(new Set(attr.value.split(/\s+/).filter(Boolean))).sort();
            if (classes.length) attrs.push(`class="${escapeAttr(classes.join(" "))}"`);
            continue;
        }
        attrs.push(`${name}="${escapeAttr(attr.value)}"`);
    }
    attrs.sort();
    const open = attrs.length ? `<${tag} ${attrs.join(" ")}>` : `<${tag}>`;
    if (VOID_TAGS.has(tag)) return open;

    let inner = Array.from(el.childNodes).map(serializeNode).join("");
    if (LINE_TAGS.has(tag) && inner === "") inner = "<br>";
    return `${open}${inner}</${tag}>`;
}

function parseRichText(html: string): Element | null {
    if (typeof DOMParser === "undefined") return null;
    const parsed = new DOMParser().parseFromString(`<div id="celuma-defaults">${html}</div>`, "text/html");
    return parsed.getElementById("celuma-defaults");
}

/**
 * Canonical form of stored rich-text HTML for equality (see the module
 * docstring for what is and is not normalized). Pure; never used to render.
 */
export function canonicalRichText(html: string): string {
    if (!html) return "";
    const root = parseRichText(html);
    if (!root) return html.trim();

    root.querySelectorAll(MARKER_SELECTOR).forEach((marker) => marker.remove());
    stripInterBlockWhitespace(root);

    // Quill wraps top-level inline content into a paragraph when it loads it.
    const parts: string[] = [];
    let run: Node[] = [];
    const flush = () => {
        if (run.length === 0) return;
        const inner = run.map(serializeNode).join("");
        if (inner.trim() !== "") parts.push(`<p>${inner}</p>`);
        run = [];
    };
    for (const child of Array.from(root.childNodes)) {
        const isBlock = child.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((child as Element).tagName.toLowerCase());
        if (isBlock) {
            flush();
            parts.push(serializeNode(child));
        } else {
            run.push(child);
        }
    }
    flush();
    return parts.join("");
}

/** True when stored rich text holds no visible content: no text, formula, image or rule. */
export function isEffectivelyEmptyRichText(html: string): boolean {
    if (!html) return true;
    const root = parseRichText(html);
    if (!root) return html.trim() === "";
    if (root.querySelector(`span.${FORMULA_CLASS}, img, hr`)) return false;
    root.querySelectorAll(MARKER_SELECTOR).forEach((marker) => marker.remove());
    return (root.textContent ?? "").replace(/[\s\u00A0\uFEFF]/g, "") === "";
}

function isEffectivelyEmpty(type: TemplateDefaultFieldType, value: string): boolean {
    return type === "richtext" ? isEffectivelyEmptyRichText(value) : canonicalScalar(value) === "";
}

function canonicalValue(type: TemplateDefaultFieldType, value: string): string {
    return type === "richtext" ? canonicalRichText(value) : canonicalScalar(value);
}

/** Whether `current` (the editor's value) equals the field's frozen default. */
export function matchesTemplateDefault(field: TemplateDefaultField, current: unknown): boolean {
    if (typeof current !== "string") return false;
    if (isEffectivelyEmpty(field.type, current)) return false;
    return canonicalValue(field.type, current) === field.canonical;
}

export interface TemplateDefaultEditorState {
    /** The structure the editor shows (labels, order, visibility, types). */
    template: ReportTemplateJSON | null;
    baseValues: Record<string, string>;
    sectionContent: Record<string, unknown>;
}

/**
 * Editable fields whose current value equals the frozen default, in the
 * order the editor shows them (custom base fields, then sections).
 */
export function fieldsMatchingTemplateDefaults(
    baseline: TemplateDefaultBaseline | null,
    state: TemplateDefaultEditorState,
): TemplateDefaultMatch[] {
    const { template } = state;
    if (!baseline || baseline.size === 0 || !template) return [];
    const matches: TemplateDefaultMatch[] = [];

    for (const key of resolveBaseOrder(template)) {
        const field = baseline.get(templateDefaultFieldId("base", key));
        const shown = template.base[key] as ReportBaseFieldCustom | undefined;
        if (!field || !shown || shown.is_custom !== true || shown.type !== field.type) continue;
        if (matchesTemplateDefault(field, state.baseValues[key])) {
            matches.push({ id: field.id, scope: "base", key, label: shown.label || key });
        }
    }

    for (const key of resolveSectionOrder(template)) {
        const field = baseline.get(templateDefaultFieldId("section", key));
        const shown = template.sections[key] as ReportSectionText | undefined;
        if (!field || !shown || !shown.is_visible || shown.type !== field.type) continue;
        if (matchesTemplateDefault(field, state.sectionContent[key])) {
            matches.push({ id: field.id, scope: "section", key, label: shown.label || key });
        }
    }

    return matches;
}

// ---------------------------------------------------------------------------
// Copy
// ---------------------------------------------------------------------------

/** Text of the field-level cue. Equality, not a statement about review. */
export const TEMPLATE_DEFAULT_CUE = "Coincide con la plantilla";

/** Explanation shared by the cue's tooltip and the summary. */
export const TEMPLATE_DEFAULT_CUE_HELP =
    "El contenido es igual al predeterminado de la plantilla. Es solo un aviso: si es correcto para este caso, puedes enviarlo sin cambios.";

function spanishList(items: string[]): string {
    if (items.length <= 1) return items.join("");
    return `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}

/** The before-review advisory for the #65 list, or null when no field matches. */
export function templateDefaultsAdvisory(matches: TemplateDefaultMatch[]): ReviewBlocker | null {
    if (matches.length === 0) return null;
    const names = spanishList(matches.map((m) => `«${m.label}»`));
    const one = matches.length === 1;
    return {
        id: "template_defaults_unchanged",
        section: "template_defaults",
        severity: "warning",
        title: one ? "Un campo coincide con la plantilla" : `${matches.length} campos coinciden con la plantilla`,
        detail: one
            ? `${names} conserva el contenido predeterminado de la plantilla. Revísalo si el caso lo requiere; puedes enviar el reporte sin cambiarlo.`
            : `${names} conservan el contenido predeterminado de la plantilla. Revísalos si el caso lo requiere; puedes enviar el reporte sin cambiarlos.`,
    };
}

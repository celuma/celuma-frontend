/**
 * Céluma 1.5 (#92): comparison of editable fields with the defaults frozen in
 * the report's own template snapshot. Synthetic content only.
 */
import { describe, expect, it } from "vitest";
import {
    buildTemplateDefaultBaseline,
    canonicalRichText,
    canonicalScalar,
    fieldsMatchingTemplateDefaults,
    frozenTemplateOfReport,
    isEffectivelyEmptyRichText,
    matchesTemplateDefault,
    templateDefaultsAdvisory,
    type TemplateDefaultField,
} from "../../components/report/template_defaults";
import { typesetFormula } from "../../components/report/rich_text_formula";
import type { ReportTemplateJSON } from "../../models/report";

const SYNTHETIC_PRESENTATION = {
    paper: { size: "LETTER", orientation: "PORTRAIT", margins_cm: { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 } },
    header: { enabled: true, logo_storage_id: null, institution_name: "Laboratorio Sintético", subtitle: "", address: "", phone: "", email: "" },
    footer: { enabled: true, custom_text: "", show_page_number: true },
    style: { primary_color: "#49B6AD" },
    signer: { display_name: "", specialty: "", license_number: "", affiliation: "" },
};

const DEFAULT_MACRO = "<p>Se recibe fragmento <strong>sintético</strong> de 1 cm.</p>";

const TEMPLATE = {
    base: {
        order_code: { is_visible: true, label: "Código de orden", value: "" },
        lot: { is_visible: true, label: "Lote", value: "L-1", type: "text", is_custom: true },
        empty_custom: { is_visible: true, label: "Vacío", value: "  ", type: "text", is_custom: true },
    },
    sections: {
        section_macroscopic: { is_visible: true, label: "Macroscópica", type: "richtext", content: DEFAULT_MACRO },
        section_microscopic: { is_visible: true, label: "Microscópica", type: "richtext", content: "<p><br></p>" },
        notes: { is_visible: true, label: "Notas", type: "text", content: "Sin notas." },
        weight: { is_visible: true, label: "Peso", type: "numeric", content: "12" },
        findings: { is_visible: true, label: "Hallazgos", type: "table", content: "| a | b |\n| --- | --- |\n| 1 | 2 |" },
        images: { is_visible: true, label: "Imágenes", type: "images", content: [] },
    },
    base_order: ["order_code", "lot", "empty_custom"],
    section_order: ["section_macroscopic", "section_microscopic", "notes", "weight", "findings", "images"],
};

function v2Body(template: unknown) {
    return { ...TEMPLATE, schema_version: 2, rendering_snapshot: { schema_version: 2, template, presentation: SYNTHETIC_PRESENTATION } };
}

const field = (type: TemplateDefaultField["type"], value: string): TemplateDefaultField => ({
    id: "section:x",
    scope: "section",
    key: "x",
    type,
    canonical: type === "richtext" ? canonicalRichText(value) : canonicalScalar(value),
});

describe("#92 — baseline", () => {
    it("is read from the version's frozen snapshot only", () => {
        expect(frozenTemplateOfReport(v2Body(TEMPLATE))).toEqual(TEMPLATE);
    });

    it("has no baseline for legacy bodies, a missing snapshot or an invalid one", () => {
        expect(frozenTemplateOfReport({ ...TEMPLATE })).toBeNull();
        expect(frozenTemplateOfReport({ ...TEMPLATE, schema_version: 1 })).toBeNull();
        expect(frozenTemplateOfReport({ ...TEMPLATE, schema_version: 2 })).toBeNull();
        expect(frozenTemplateOfReport({ ...TEMPLATE, schema_version: 2, rendering_snapshot: { schema_version: 2, template: TEMPLATE } })).toBeNull();
        expect(frozenTemplateOfReport({ ...TEMPLATE, schema_version: 99 })).toBeNull();
        expect(frozenTemplateOfReport(null)).toBeNull();
        expect(buildTemplateDefaultBaseline(null)).toBeNull();
    });

    it("keeps eligible fields with a non-empty default and skips the rest", () => {
        const baseline = buildTemplateDefaultBaseline(TEMPLATE)!;
        expect([...baseline.keys()].sort()).toEqual(["base:lot", "section:notes", "section:section_macroscopic", "section:weight"]);
    });
});

describe("#92 — rich-text equality ignores only editor noise", () => {
    const same = (a: string, b: string) => expect(canonicalRichText(a)).toBe(canonicalRichText(b));
    const differs = (a: string, b: string) => expect(canonicalRichText(a)).not.toBe(canonicalRichText(b));

    it("treats Quill's rewrites of a loaded default as equal", () => {
        same("<p>Uno <b>dos</b> <i>tres</i></p>", "<p>Uno <strong>dos</strong> <em>tres</em></p>");
        same("<p>a</p>\n  <p>b</p>", "<p>a</p><p>b</p>");
        same("Texto sin párrafo", "<p>Texto sin párrafo</p>");
        same("<p></p><p>a</p>", "<p><br></p><p>a</p>");
        same("<p>a&nbsp;b</p>", "<p>a b</p>");
        same('<p class="ql-align-center ql-line-height-115">a</p>', '<p class="ql-line-height-115  ql-align-center">a</p>');
        same(
            '<ol><li data-list="bullet">a</li></ol>',
            '<ol><li data-list="bullet"><span class="ql-ui" contenteditable="false"></span>a</li></ol>',
        );
        same("<p>Composición</p>", "<p>Composición</p>");
    });

    it("compares formulas by their LaTeX source, never by the cached KaTeX markup", () => {
        const drawn = typesetFormula("\\frac{a}{b}");
        expect(drawn.ok).toBe(true);
        const cached = `<p>Índice <span class="ql-formula" data-value="\\frac{a}{b}" contenteditable="false">\uFEFF<span contenteditable="false">${drawn.ok ? drawn.html : ""}</span>\uFEFF</span></p>`;
        const stale = '<p>Índice <span class="ql-formula" data-value="\\frac{a}{b}"><span class="katex">viejo</span></span></p>';
        same(cached, stale);
        same(cached, '<p>Índice <span class="ql-formula" data-value=" \\frac{a}{b} "></span></p>');
        // Same cached drawing, different source: a real edit.
        differs(cached, cached.replace('data-value="\\frac{a}{b}"', 'data-value="\\frac{b}{a}"'));
    });

    it("keeps every change a plain-text comparison would miss", () => {
        const base = "<p>Margen libre</p>";
        const plain = (html: string) => new DOMParser().parseFromString(html, "text/html").body.textContent;
        const variants = [
            "<p><strong>Margen</strong> libre</p>",
            "<p><u>Margen</u> libre</p>",
            '<p class="ql-align-center">Margen libre</p>',
            '<p class="ql-line-height-2">Margen libre</p>',
            '<p><span class="ql-size-14pt">Margen</span> libre</p>',
            "<p>Margen <sup>libre</sup></p>",
            "<p>Margen <sub>libre</sub></p>",
            '<p><a href="https://example.invalid/a" rel="noopener noreferrer" target="_blank">Margen libre</a></p>',
            "<h2>Margen libre</h2>",
            '<ol><li data-list="bullet">Margen libre</li></ol>',
            "<p>Margen libre</p><p><br></p>",
        ];
        for (const variant of variants) {
            expect(plain(variant)).toBe(plain(base));
            differs(base, variant);
        }
        differs('<ol><li data-list="bullet">a</li></ol>', '<ol><li data-list="ordered">a</li></ol>');
        differs('<p><a href="https://example.invalid/a">x</a></p>', '<p><a href="https://example.invalid/b">x</a></p>');
        differs("<p>a  b</p>", "<p>a b</p>");
    });

    it("knows an effectively empty value", () => {
        expect(isEffectivelyEmptyRichText("")).toBe(true);
        expect(isEffectivelyEmptyRichText("<p><br></p>")).toBe(true);
        expect(isEffectivelyEmptyRichText('<p> &nbsp;</p><ol><li data-list="bullet"><span class="ql-ui"></span></li></ol>')).toBe(true);
        expect(isEffectivelyEmptyRichText('<p><span class="ql-formula" data-value="x"></span></p>')).toBe(false);
    });
});

describe("#92 — scalars", () => {
    it("ignores line endings, composition and surrounding whitespace only", () => {
        expect(matchesTemplateDefault(field("text", "Sin notas.\nFin"), "  Sin notas.\r\nFin \n")).toBe(true);
        expect(matchesTemplateDefault(field("text", "Sin notas."), "Sin notas")).toBe(false);
        expect(matchesTemplateDefault(field("numeric", "12"), "12")).toBe(true);
        expect(matchesTemplateDefault(field("numeric", "12"), "12.0")).toBe(false);
        expect(matchesTemplateDefault(field("text", "x"), undefined)).toBe(false);
        expect(matchesTemplateDefault(field("richtext", DEFAULT_MACRO), "<p><br></p>")).toBe(false);
    });
});

describe("#92 — fields the editor shows", () => {
    const editorTemplate = TEMPLATE as unknown as ReportTemplateJSON;
    const untouched = {
        template: editorTemplate,
        baseValues: { lot: "L-1", empty_custom: "  " },
        sectionContent: {
            section_macroscopic: DEFAULT_MACRO,
            section_microscopic: "<p><br></p>",
            notes: "Sin notas.",
            weight: "12",
            findings: TEMPLATE.sections.findings.content,
            images: [],
        },
    };

    it("lists untouched defaults in the editor's order with the editor's labels", () => {
        const matches = fieldsMatchingTemplateDefaults(buildTemplateDefaultBaseline(TEMPLATE), untouched);
        expect(matches.map((m) => m.label)).toEqual(["Lote", "Macroscópica", "Notas", "Peso"]);
    });

    it("an edit clears the match and restoring the default brings it back", () => {
        const baseline = buildTemplateDefaultBaseline(TEMPLATE);
        const edited = { ...untouched, sectionContent: { ...untouched.sectionContent, section_macroscopic: "<p>Se recibe fragmento sintético de 1 cm.</p>" } };
        expect(fieldsMatchingTemplateDefaults(baseline, edited).map((m) => m.key)).not.toContain("section_macroscopic");
        const restored = { ...edited, sectionContent: { ...edited.sectionContent, section_macroscopic: DEFAULT_MACRO } };
        expect(fieldsMatchingTemplateDefaults(baseline, restored).map((m) => m.key)).toContain("section_macroscopic");
    });

    it("skips hidden sections, changed types and fields without a frozen default", () => {
        const shown = {
            ...TEMPLATE,
            sections: {
                ...TEMPLATE.sections,
                notes: { ...TEMPLATE.sections.notes, is_visible: false },
                weight: { ...TEMPLATE.sections.weight, type: "text" },
                extra: { is_visible: true, label: "Extra", type: "text", content: "Sin notas." },
            },
            section_order: [...TEMPLATE.section_order, "extra"],
        } as unknown as ReportTemplateJSON;
        const matches = fieldsMatchingTemplateDefaults(buildTemplateDefaultBaseline(TEMPLATE), {
            ...untouched,
            template: shown,
            sectionContent: { ...untouched.sectionContent, extra: "Sin notas." },
        });
        expect(matches.map((m) => m.key)).toEqual(["lot", "section_macroscopic"]);
    });

    it("has nothing to say without a baseline", () => {
        expect(fieldsMatchingTemplateDefaults(null, untouched)).toEqual([]);
    });
});

describe("#92 — before-review summary", () => {
    it("is a non-blocking warning naming the fields", () => {
        expect(templateDefaultsAdvisory([])).toBeNull();
        const one = templateDefaultsAdvisory([{ id: "section:a", scope: "section", key: "a", label: "Diagnóstico" }])!;
        expect(one.severity).toBe("warning");
        expect(one.section).toBe("template_defaults");
        expect(one.title).toBe("Un campo coincide con la plantilla");
        expect(one.detail).toContain("«Diagnóstico» conserva el contenido predeterminado");
        const many = templateDefaultsAdvisory([
            { id: "section:a", scope: "section", key: "a", label: "A" },
            { id: "section:b", scope: "section", key: "b", label: "B" },
            { id: "base:c", scope: "base", key: "c", label: "C" },
        ])!;
        expect(many.title).toBe("3 campos coinciden con la plantilla");
        expect(many.detail).toContain("«A», «B» y «C» conservan");
        expect(many.detail).toContain("puedes enviar el reporte sin cambiarlos");
    });
});

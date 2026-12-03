/**
 * Céluma 1.5 (#97 refinement): fictional content for the clinical template editor's live preview
 * ("Plantillas de Reporte" → Editar). It ships in the production bundle like
 * `editor_preview_fixture.ts`, and like it never touches real patient data.
 *
 * Unlike that fixture (a fixed clinical structure used to preview a letterhead), this one takes the
 * template being edited — unsaved visibility, order, repetition and typography included — as the
 * report's frozen `rendering_snapshot.template`, and fills every visible field and section with
 * fictional values. The envelope then goes through `ReportRendererResolver`, the same renderer,
 * style resolution and pagination as the report preview, local print and the official PDF.
 *
 * The text sections carry enough fictional prose to reach a second page, so the continuation band
 * (pages 2+) can be previewed. A template without any text section may fit on one page; the
 * preview says so instead of inventing content the template does not have.
 */
import type { ReportContent, ReportEnvelope, ReportTemplateJSON } from "../../../models/report";
import { PREDEFINED_BASE_KEYS } from "../../../models/report";
import type { ReportPresentationSnapshotV2 } from "./versioned_report_types";

const ZERO_ID = "00000000-0000-0000-0000-000000000000";

/** Fictional values of the predefined fields (obviously sample data, never a real person). */
export const TEMPLATE_PREVIEW_SAMPLE_VALUES: Readonly<Record<string, string>> = Object.freeze({
    order_code: "EJEMPLO-0001",
    patient: "Paciente de Ejemplo Ficticio",
    study_type: "Histopatología (ejemplo)",
    patient_age: "52 años",
    requesting_physician: "Dra. Médica de Ejemplo, Dr. Médico Ficticio",
    expediente: "EXP-EJEMPLO-01",
    sample_codes: "EJEMPLO-0001-A, EJEMPLO-0001-B",
    reception_date: "01/12/2026",
    delivery_date: "03/12/2026",
});

/** The fictional value shown for a base field (custom fields get a typed placeholder). */
export function templatePreviewSampleValue(key: string, field?: { type?: string }): string {
    if (PREDEFINED_BASE_KEYS.has(key)) return TEMPLATE_PREVIEW_SAMPLE_VALUES[key] ?? "Valor de ejemplo";
    return field?.type === "numeric" ? "12" : "Valor de ejemplo";
}

const PARAGRAPH =
    "Texto de ejemplo para la vista previa de la plantilla. Es contenido ficticio, sin relación con ningún "
    + "paciente, que solo sirve para ver el tamaño de los campos, el orden de las secciones y la banda que se "
    + "repite en las páginas siguientes.";

function prose(paragraphs: number, start = 1): string {
    return Array.from({ length: paragraphs }, (_, i) => `<p>Párrafo ${start + i}. ${PARAGRAPH} ${PARAGRAPH}</p>`).join("");
}

/** A neutral presentation (no logo, no institution data) used when no letterhead version resolves. */
export const TEMPLATE_PREVIEW_FALLBACK_PRESENTATION: ReportPresentationSnapshotV2 = {
    paper: { size: "LETTER", orientation: "PORTRAIT", margins_cm: { top: 1.0, right: 1.0, bottom: 1.0, left: 1.0 } },
    header: {
        enabled: true,
        logo_storage_id: null,
        institution_name: "Laboratorio de ejemplo",
        subtitle: null,
        address: null,
        phone: null,
        email: null,
        logo_position: "LEFT",
        content_alignment: "CENTER",
        height_mm: null,
        logo_mode: "NONE",
    },
    footer: {
        enabled: true,
        custom_text: "Vista previa con datos ficticios.",
        show_page_number: true,
        logo_storage_id: null,
        logo_position: "LEFT",
        content_alignment: "CENTER",
        height_mm: null,
        logo_mode: "NONE",
    },
    style: { primary_color: "#4A4A4A", secondary_color: null, typography: undefined },
    signer: null,
};

/**
 * The envelope the template live preview renders: the edited (unsaved) template as the frozen
 * snapshot, plus a body with fictional values in the template's own order.
 */
export function buildTemplateLivePreviewEnvelope(
    template: ReportTemplateJSON,
    presentation: ReportPresentationSnapshotV2,
    resolved?: { header_logo_url?: string | null; footer_logo_url?: string | null } | null,
): ReportEnvelope {
    const base: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(template.base ?? {})) {
        if (!field) continue;
        base[key] = { ...field, value: field.is_visible ? templatePreviewSampleValue(key, field as { type?: string }) : "" };
    }

    // The first visible text section carries most of the prose so the document reaches page 2.
    const sections: Record<string, unknown> = {};
    let textSections = 0;
    const order = template.section_order ?? Object.keys(template.sections ?? {});
    for (const key of order) {
        const section = template.sections?.[key];
        if (!section) continue;
        let content: unknown = "";
        if (section.is_visible) {
            if (section.type === "richtext") {
                content = textSections === 0 ? prose(9) : prose(2, 10);
                textSections += 1;
            } else if (section.type === "text") {
                content = textSections === 0 ? `${PARAGRAPH} `.repeat(14) : PARAGRAPH;
                textSections += 1;
            } else if (section.type === "numeric") {
                content = "12";
            } else if (section.type === "images") {
                content = [];
            }
        }
        sections[key] = { ...section, content };
    }
    for (const [key, section] of Object.entries(template.sections ?? {})) {
        if (!(key in sections)) sections[key] = { ...section, content: section.type === "images" ? [] : "" };
    }

    const snapshotTemplate = JSON.parse(JSON.stringify(template)) as Record<string, unknown>;
    const report = {
        ...template,
        base,
        sections,
        schema_version: 2,
        rendering_snapshot: { schema_version: 2, template: snapshotTemplate, presentation },
    } as unknown as ReportContent;

    return {
        id: "template-preview",
        version_no: 1,
        status: "DRAFT",
        order_id: ZERO_ID,
        tenant_id: ZERO_ID,
        branch_id: ZERO_ID,
        title: "Vista previa de plantilla",
        published_at: null,
        created_by: ZERO_ID,
        signed_by: null,
        signed_at: null,
        template,
        report,
        schema_version: 2,
        resolved_resources: resolved?.header_logo_url || resolved?.footer_logo_url
            ? { header_logo_url: resolved.header_logo_url ?? null, footer_logo_url: resolved.footer_logo_url ?? null }
            : undefined,
    };
}

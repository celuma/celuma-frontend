/**
 * Céluma 1.5 (#97): report-level structure and continuation-band formatting — model and renderer.
 *
 * - Precedence per property: report override → captured template default → renderer default (8 pt).
 * - No `report_layout` and no template band style = exactly the pre-#97 structure, rows and band DOM.
 * - Additions render from the body's own definitions; the frozen template object is never mutated.
 * - Ineligible fields (custom, hidden) never repeat; hidden/empty fields stay omitted.
 *
 * jsdom has no layout engine: wrapping, measured band height and pagination are asserted in real
 * Chromium by tests-visual/report_layout_97.visual.spec.ts. Synthetic data only.
 */
import { describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { createRef } from "react";
import VersionedReportRendererV2, {
    type VersionedReportRendererV2Ref,
} from "../../components/report/versioned/versioned_report_renderer_v2";
import { buildRepeatedFieldsBand } from "../../components/report/versioned/report_page_bands";
import { resolveRepeatedFieldRows } from "../../components/report/versioned/repeated_fields";
import {
    BAND_STYLE_DEFAULTS,
    BAND_STYLE_SIZES_PT,
    addablePredefinedBaseKeys,
    newAddedKey,
    parseReportLayout,
    resolveBandStyle,
    resolveEffectiveReportTemplate,
    serializeReportLayout,
    summarizeBandStyle,
    ADDED_BASE_KEY_PATTERN,
    ADDED_SECTION_KEY_PATTERN,
} from "../../components/report/report_layout";
import { normalizeReportTemplateJSON, resolveDisplayOrder, type ReportEnvelope, type TemplateOrderInput } from "../../models/report";
import { buildCompositionReport, type CompositionScenario } from "../fixtures/reports/composition_scenarios";

const CUSTOM_BASE = "rpt_base_a1b2c3d4e5f6";
const CUSTOM_SECTION = "rpt_section_a1b2c3d4e5f6";

const snapshotOf = (r: ReportEnvelope) =>
    (r.report as unknown as { rendering_snapshot: { template: Record<string, unknown> } }).rendering_snapshot.template;

describe("band style precedence", () => {
    it("resolves each property independently: report, then template, then renderer default", () => {
        const { style, source } = resolveBandStyle({ bold: true }, { size_pt: 10, bold: false, italic: true });
        expect(style).toEqual({ size_pt: 10, bold: true, italic: true, underline: false });
        expect(source).toEqual({ size_pt: "template", bold: "report", italic: "template", underline: "default" });
    });

    it("nothing configured is the accepted compact band", () => {
        expect(resolveBandStyle(undefined, undefined).style).toEqual(BAND_STYLE_DEFAULTS);
        expect(BAND_STYLE_DEFAULTS.size_pt).toBe(8);
        expect(BAND_STYLE_SIZES_PT).toEqual([8, 9, 10, 11, 12, 14, 16]);
    });

    it("an explicit value equal to the default is stored and reported as the report's own", () => {
        const { style, source } = resolveBandStyle({ size_pt: 8, bold: false }, { size_pt: 12 });
        expect(style.size_pt).toBe(8);
        expect(source.size_pt).toBe("report");
        expect(source.bold).toBe("report");
        expect(summarizeBandStyle({ size_pt: 8, bold: false })).toBe("8 pt · sin negrita");
        expect(summarizeBandStyle({})).toBeNull();
    });
});

describe("report_layout parse / serialize", () => {
    it("empty layout is not written at all", () => {
        expect(serializeReportLayout(parseReportLayout({}))).toBeUndefined();
        expect(serializeReportLayout(parseReportLayout({ report_layout: { version: 1 } }))).toBeUndefined();
    });

    it("keeps only valid entries of a supported version, canonically", () => {
        const parsed = parseReportLayout({
            report_layout: {
                version: 1,
                added_base: ["expediente", "expediente", CUSTOM_BASE, "not a key"],
                added_sections: [CUSTOM_SECTION, "images"],
                repeat: { patient: true, order_code: "yes" },
                band_style: { patient: { size_pt: 10, bold: true, color: "red" }, order_code: { size_pt: 13 } },
            },
        });
        expect(parsed).toEqual({
            added_base: ["expediente", CUSTOM_BASE],
            added_sections: [CUSTOM_SECTION],
            repeat: { patient: true },
            band_style: { patient: { size_pt: 10, bold: true } },
        });
        expect(serializeReportLayout(parsed)).toEqual({
            version: 1,
            added_base: ["expediente", CUSTOM_BASE],
            added_sections: [CUSTOM_SECTION],
            repeat: { patient: true },
            band_style: { patient: { size_pt: 10, bold: true } },
        });
        expect(parseReportLayout({ report_layout: { version: 2, repeat: { patient: true } } }).repeat).toEqual({});
    });

    it("new ids are stable-looking, prefixed and never collide with existing keys", () => {
        const k = newAddedKey("base", []);
        expect(k).toMatch(ADDED_BASE_KEY_PATTERN);
        expect(newAddedKey("section", [k])).toMatch(ADDED_SECTION_KEY_PATTERN);
    });
});

describe("effective structure", () => {
    it("without overrides it is the frozen template in the body's order (pre-#97 parity)", () => {
        const r = buildCompositionReport({ repeat: ["patient"] });
        const snap = snapshotOf(r);
        const expected = normalizeReportTemplateJSON(snap as unknown as TemplateOrderInput);
        const order = resolveDisplayOrder(expected, r.report);
        expect(resolveEffectiveReportTemplate(snap, r.report)).toEqual({
            ...expected, base_order: order.baseOrder, section_order: order.sectionOrder,
        });
    });

    it("adds a hidden predefined field, a custom field and a section without touching the snapshot", () => {
        const r = buildCompositionReport({ extraBase: { expediente: "EXP-0097" } });
        const snap = snapshotOf(r) as { base: Record<string, Record<string, unknown>> };
        snap.base.expediente.is_visible = false;
        const before = JSON.stringify(snap);
        const body = r.report as unknown as Record<string, Record<string, unknown> | unknown>;
        (body.base as Record<string, unknown>)[CUSTOM_BASE] = { is_visible: true, label: "Lote", value: "L-1", type: "text", is_custom: true };
        (body.sections as Record<string, unknown>)[CUSTOM_SECTION] = { is_visible: true, label: "Comentario", type: "richtext", content: "<p>x</p>", is_custom: true };
        body.report_layout = { version: 1, added_base: ["expediente", CUSTOM_BASE], added_sections: [CUSTOM_SECTION] };
        body.base_order = [CUSTOM_BASE, ...(r.report.base_order ?? [])];
        body.section_order = [CUSTOM_SECTION, ...(r.report.section_order ?? [])];

        const eff = resolveEffectiveReportTemplate(snap, r.report);
        expect(eff.base.expediente.is_visible).toBe(true);
        expect(eff.base[CUSTOM_BASE]).toMatchObject({ label: "Lote", type: "text", is_custom: true });
        expect(eff.sections[CUSTOM_SECTION]).toMatchObject({ label: "Comentario", type: "richtext" });
        expect(eff.base_order[0]).toBe(CUSTOM_BASE);
        expect(eff.section_order[0]).toBe(CUSTOM_SECTION);
        expect(JSON.stringify(snap)).toBe(before);
    });

    it("ignores an addition whose body definition is invalid or collides with the template", () => {
        const r = buildCompositionReport({});
        const body = r.report as unknown as Record<string, unknown>;
        (body.base as Record<string, unknown>)[CUSTOM_BASE] = { label: "", type: "text", is_custom: true };
        (body.sections as Record<string, unknown>)[CUSTOM_SECTION] = { label: "Galería", type: "images", is_custom: true, content: [] };
        body.report_layout = { version: 1, added_base: [CUSTOM_BASE], added_sections: [CUSTOM_SECTION] };
        const eff = resolveEffectiveReportTemplate(snapshotOf(r), r.report);
        expect(eff.base[CUSTOM_BASE]).toBeUndefined();
        expect(eff.sections[CUSTOM_SECTION]).toBeUndefined();
    });

    it("only predefined fields that the frozen template hides or lacks can be added", () => {
        const keys = addablePredefinedBaseKeys(
            { base: { patient: { is_visible: true, label: "P", value: "" }, expediente: { is_visible: false, label: "E", value: "" } }, sections: {} },
            parseReportLayout({}),
        );
        expect(keys).toContain("expediente");
        expect(keys).toContain("sample_codes");
        expect(keys).not.toContain("patient");
    });
});

describe("repeated rows", () => {
    const envelope = (s: CompositionScenario) => buildCompositionReport({ extraBase: { expediente: "EXP-0097" }, ...s });

    it("rows without formatting carry no style (the band is drawn exactly as before)", () => {
        const r = envelope({ repeat: ["patient", "requesting_physician"] });
        const rows = resolveRepeatedFieldRows(r, snapshotOf(r));
        expect(rows.map((x) => x.key)).toEqual(["patient", "requesting_physician"]);
        rows.forEach((row) => expect(row.style).toBeUndefined());
    });

    it("report overrides set and clear repetition, never for custom or hidden fields", () => {
        const r = envelope({
            repeat: ["patient"],
            reportLayout: { version: 1, repeat: { patient: false, order_code: true, campo_propio: true } },
        });
        const snap = snapshotOf(r) as { base: Record<string, unknown> };
        snap.base.campo_propio = { is_visible: true, label: "Propio", value: "", type: "text", is_custom: true };
        (r.report.base as Record<string, unknown>).campo_propio = { value: "x" };
        expect(resolveRepeatedFieldRows(r, snap).map((x) => x.key)).toEqual(["order_code"]);

        const hidden = envelope({ reportLayout: { version: 1, repeat: { expediente: true } } });
        (snapshotOf(hidden) as { base: Record<string, { is_visible: boolean }> }).base.expediente.is_visible = false;
        expect(resolveRepeatedFieldRows(hidden, snapshotOf(hidden))).toEqual([]);
    });

    it("template defaults and report overrides coexist with default rows in one band", () => {
        const r = envelope({
            repeat: ["order_code", "patient", "requesting_physician"],
            templateBandStyle: { patient: { size_pt: 10 }, order_code: { italic: true } },
            reportLayout: { version: 1, band_style: { patient: { bold: true }, order_code: { italic: false } } },
        });
        const rows = resolveRepeatedFieldRows(r, snapshotOf(r));
        const byKey = Object.fromEntries(rows.map((row) => [row.key, row]));
        expect(byKey.patient.style).toEqual({ size_pt: 10, bold: true, italic: false, underline: false });
        // Explicit italic:false over the template's italic:true resolves to the default look.
        expect(byKey.order_code.style).toBeUndefined();
        expect(byKey.requesting_physician.style).toBeUndefined();

        const band = buildRepeatedFieldsBand(rows, { fontFamily: "Arial", fontSizePt: 8, color: "#000" });
        expect(band.style.fontSize).toBe("8pt");
        expect(band.style.alignItems).toBe("baseline");
        const patient = band.querySelector<HTMLElement>('[data-repeated-field="patient"]')!;
        expect(patient.dataset.bandStyle).toBe("custom");
        expect(patient.style.fontSize).toBe("10pt");
        expect(patient.style.fontWeight).toBe("bold");
        const plain = band.querySelector<HTMLElement>('[data-repeated-field="requesting_physician"]')!;
        expect(plain.getAttribute("style")).toBe("min-width: 0px; overflow-wrap: anywhere;");
        expect(plain.querySelector("b")?.textContent).toBe("Médico solicitante:");
    });

    it("a band without formatting is byte-identical to the pre-#97 builder output", () => {
        const r = envelope({ repeat: ["patient", "order_code"] });
        const band = buildRepeatedFieldsBand(resolveRepeatedFieldRows(r, snapshotOf(r)), { fontFamily: "Arial", fontSizePt: 8, color: "#000" });
        expect(band.style.alignItems).toBe("");
        band.querySelectorAll<HTMLElement>("[data-repeated-field]").forEach((item) => {
            expect(item.dataset.bandStyle).toBeUndefined();
            expect(item.getAttribute("style")).toBe("min-width: 0px; overflow-wrap: anywhere;");
        });
    });

    it("an empty value stays omitted whatever its formatting", () => {
        const r = envelope({ repeat: ["patient", "expediente"], reportLayout: { version: 1, band_style: { expediente: { size_pt: 16 } } } });
        (r.report.base as Record<string, { value: unknown }>).expediente.value = "  ";
        expect(resolveRepeatedFieldRows(r, snapshotOf(r)).map((x) => x.key)).toEqual(["patient"]);
    });
});

describe("V2 renderer", () => {
    function renderReport(report: ReportEnvelope) {
        cleanup();
        const ref = createRef<VersionedReportRendererV2Ref>();
        render(<VersionedReportRendererV2 report={report} ref={ref} signerLookup={[]} />);
        return ref.current?.getPages() ?? [];
    }

    it("prints additions in the report's order on page 1, with their own labels", () => {
        const r = buildCompositionReport({ figures: 0 });
        const body = r.report as unknown as Record<string, unknown>;
        (body.base as Record<string, unknown>)[CUSTOM_BASE] = { is_visible: true, label: "Lote sintético", value: "L-0097", type: "text", is_custom: true };
        (body.sections as Record<string, unknown>)[CUSTOM_SECTION] = { is_visible: true, label: "Comentario agregado", type: "richtext", content: "<p>Comentario sintético agregado.</p>", is_custom: true };
        body.report_layout = { version: 1, added_base: [CUSTOM_BASE], added_sections: [CUSTOM_SECTION] };
        body.base_order = [CUSTOM_BASE, ...(r.report.base_order ?? [])];
        body.section_order = [CUSTOM_SECTION, ...(r.report.section_order ?? [])];
        const text = renderReport(r).map((p) => p.textContent ?? "").join("\n");
        expect(text).toContain("Lote sintético: L-0097");
        expect(text.indexOf("Lote sintético")).toBeLessThan(text.indexOf("Paciente:"));
        expect(text).toContain("Comentario agregado");
        expect(text.indexOf("Comentario agregado")).toBeLessThan(text.indexOf("Microscópica breve sintética"));
    });

    it("the same report without overrides prints none of them", () => {
        const r = buildCompositionReport({ figures: 0 });
        const text = renderReport(r).map((p) => p.textContent ?? "").join("\n");
        expect(text).not.toContain("Lote sintético");
        expect(text).not.toContain("Comentario agregado");
    });
});

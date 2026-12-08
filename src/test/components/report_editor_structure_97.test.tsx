/**
 * Céluma 1.5 (#97): the report editor's "Estructura del reporte" panel.
 *
 * - Collapsed by default with a summary; expanding lists the report's base fields and sections.
 * - Add a hidden predefined field, a custom field and a section; reorder with the keyboard buttons
 *   (focus stays on the moved row); set/clear repetition; set/reset band formatting.
 * - The save carries the changes in the body (`base_order`/`section_order`, `report_layout`) and the
 *   frozen `rendering_snapshot.template` unchanged; reopening shows the saved choices; clearing every
 *   choice saves a body without `report_layout`.
 * - Read-only states show the structure without editing controls.
 *
 * Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import ReportEditor from "../../components/report/report_editor";
import * as reportService from "../../services/report_service";
import * as letterheadService from "../../services/report_letterhead_service";
import { useUserProfile } from "../../hooks/use_user_profile";
import type { ReportEnvelope, ReportStatus } from "../../models/report";

vi.mock("../../hooks/use_user_profile");
const mockedUseUserProfile = vi.mocked(useUserProfile);

const REPORT_ID = "00000000-0000-0000-0000-000000009701";
const ORDER_ID = "00000000-0000-0000-0000-000000009702";
const AUTHOR_ID = "00000000-0000-0000-0000-000000009703";

const PRESENTATION = {
    paper: { size: "LETTER", orientation: "PORTRAIT", margins_cm: { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 } },
    header: { enabled: true, logo_storage_id: null, institution_name: "Laboratorio Sintético", subtitle: "", address: "", phone: "", email: "" },
    footer: { enabled: true, custom_text: "", show_page_number: true },
    style: { primary_color: "#49B6AD" },
    signer: { display_name: "", specialty: "", license_number: "", affiliation: "" },
};

const FROZEN = {
    base: {
        order_code: { is_visible: true, label: "Código de orden", value: "" },
        patient: { is_visible: true, label: "Paciente", value: "", repeat_on_every_page: true, band_style: { size_pt: 9 } },
        expediente: { is_visible: false, label: "Expediente", value: "" },
    },
    sections: {
        section_macroscopic: { is_visible: true, label: "Descripción macroscópica", type: "richtext", content: "" },
        section_microscopic: { is_visible: true, label: "Descripción microscópica", type: "richtext", content: "" },
    },
    base_order: ["order_code", "patient", "expediente"],
    section_order: ["section_macroscopic", "section_microscopic"],
};

function body(extra: Record<string, unknown> = {}) {
    return {
        base: {
            order_code: { ...FROZEN.base.order_code, value: "ORD-97" },
            patient: { ...FROZEN.base.patient, value: "Paciente Sintético" },
            expediente: { ...FROZEN.base.expediente, value: "" },
        },
        sections: {
            section_macroscopic: { ...FROZEN.sections.section_macroscopic, content: "<p>Macro sintética.</p>" },
            section_microscopic: { ...FROZEN.sections.section_microscopic, content: "<p>Micro sintética.</p>" },
        },
        base_order: FROZEN.base_order,
        section_order: FROZEN.section_order,
        schema_version: 2,
        rendering_snapshot: { schema_version: 2, template: FROZEN, presentation: PRESENTATION },
        ...extra,
    };
}

function asAuthor() {
    const permissions = ["reports:read", "reports:create", "reports:edit", "reports:submit", "lab:read"];
    mockedUseUserProfile.mockReturnValue({
        profile: { id: AUTHOR_ID } as never,
        loading: false,
        authStatus: "authenticated",
        sessionExpired: false,
        error: null,
        canManageUsers: false,
        canManageBranches: false,
        canManageCatalog: false,
        canManageTenant: false,
        hasPermission: (p: string) => permissions.includes(p),
        hasRole: (r: string) => r === "pathologist",
        canActAsReviewer: () => false,
        isAssignedReviewer: () => false,
        canReopenApprovedReport: () => false,
    } as unknown as ReturnType<typeof useUserProfile>);
}

function fullResponse(reportBody: unknown, status: ReportStatus = "DRAFT") {
    return {
        order: {
            id: ORDER_ID, order_code: "ORD-97", status: "DIAGNOSIS", patient_id: "p1", tenant_id: "t1", branch_id: "b1",
            expediente: "EXP-97", reviewers: [{ id: "r1", name: "Dra. Revisora", email: "r1@lab.test", status: "pending", eligible: true }],
        },
        patient: { id: "p1", tenant_id: "t1", branch_id: "b1", patient_code: "PAT-97", first_name: "Paciente", last_name: "Sintético" },
        samples: [],
        report: {
            id: REPORT_ID, order_id: ORDER_ID, tenant_id: "t1", branch_id: "b1", created_by: AUTHOR_ID, version_no: 1,
            schema_version: 2, status, title: "Reporte sintético 97", published_at: null, signed_by: null, signed_at: null,
            template: FROZEN, report: reportBody,
        },
    } as never;
}

async function open(reportBody: unknown = body(), status: ReportStatus = "DRAFT") {
    asAuthor();
    vi.spyOn(reportService, "getReportFull").mockResolvedValue(fullResponse(reportBody, status));
    vi.spyOn(letterheadService, "listReportLetterheads").mockResolvedValue({ letterheads: [] });
    vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve({
        ok: true, status: 200, text: () => Promise.resolve("{}"), json: () => Promise.resolve({}),
    } as Response));
    const view = render(
        <MemoryRouter initialEntries={[`/reports/${REPORT_ID}`]}>
            <Routes>
                <Route path="/reports/:reportId" element={<ReportEditor />} />
            </Routes>
        </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getAllByDisplayValue("Reporte sintético 97").length).toBeGreaterThan(0));
    return view;
}

const panel = () => screen.getByTestId("report-structure-panel");

/**
 * The one button inside `container` whose accessible name — its `aria-label`, which every row action
 * of the panel sets — is exactly `name`. A direct attribute lookup: `getByRole(..., { name })` computes
 * the accessible name of every element in the mounted editor, ~100–200 ms per query in jsdom, and the
 * long flows here made those queries most of their run time (#144 CI timeouts).
 */
function namedButton(container: HTMLElement, name: string): HTMLButtonElement {
    const matches = Array.from(container.querySelectorAll<HTMLButtonElement>("button[aria-label]"))
        .filter((b) => b.getAttribute("aria-label") === name);
    if (matches.length !== 1) throw new Error(`expected one button named "${name}", found ${matches.length}`);
    return matches[0];
}

/** The one button inside `container` whose visible text is `text` (buttons without an aria-label). */
const textButton = (container: HTMLElement, text: string) => within(container).getByText(text).closest("button")!;

const PATIENT_FORMAT = "Formato de Paciente: primera página 12 pt; páginas siguientes 11 pt · negrita";
const ORDER_CODE_FORMAT = "Formato de Código de orden: páginas siguientes igual que la primera página";
const expand = () => fireEvent.click(screen.getByTestId("report-structure-toggle"));

async function pick(select: HTMLElement, optionText: string) {
    fireEvent.mouseDown(select.querySelector(".ant-select-selector")!);
    await waitFor(() => expect(document.querySelector(".ant-select-item-option")).toBeTruthy());
    const option = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option"))
        .reverse()
        .find((o) => (o.textContent ?? "").trim() === optionText);
    if (!option) throw new Error(`option not found: ${optionText}`);
    fireEvent.click(option);
}

async function save() {
    const spy = vi.spyOn(reportService, "saveReportVersion").mockResolvedValue(undefined);
    await act(async () => { fireEvent.click(screen.getByTestId("report-save-top")); });
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    return (spy.mock.calls[0][0] as ReportEnvelope).report as unknown as Record<string, unknown>;
}

beforeEach(() => {
    localStorage.setItem("tenant_id", "t1");
    localStorage.setItem("branch_id", "b1");
});

afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

describe("#97 — structure panel", () => {
    it("is collapsed with a summary, and lists the report's fields and sections when expanded", async () => {
        await open();
        expect(screen.getByTestId("report-structure-summary").textContent).toContain("sigue el orden, los campos y el formato de su plantilla");
        expect(within(panel()).queryByTestId("structure-base-order_code")).toBeNull();
        expand();
        expect(screen.getByTestId("report-structure-toggle").getAttribute("aria-expanded")).toBe("true");
        const rows = within(panel()).getAllByTestId(/^structure-base-/).map((r) => r.dataset.testid);
        // The hidden `expediente` is not listed until it is added.
        expect(rows).toEqual(["structure-base-order_code", "structure-base-patient"]);
        expect(within(panel()).getAllByTestId(/^structure-section-/).length).toBe(2);
    });

    it("keyboard reorder keeps focus on the moved row and saves the new order", async () => {
        await open();
        expand();
        const down = within(panel()).getByRole("button", { name: "Bajar el campo Código de orden" });
        down.focus();
        fireEvent.click(down);
        await waitFor(() => expect(within(panel()).getAllByTestId(/^structure-base-/)[0].dataset.testid).toBe("structure-base-patient"));
        // At the last position "Bajar" is disabled, so focus moves to "Subir" of the same field.
        expect(document.activeElement).toBe(within(panel()).getByRole("button", { name: "Subir el campo Código de orden" }));
        const sent = await save();
        expect(sent.base_order).toEqual(["patient", "order_code", "expediente"]);
        // Reordering alone is not a `report_layout` entry.
        expect(sent.report_layout).toBeUndefined();
        expect((sent.rendering_snapshot as { template: unknown }).template).toEqual(FROZEN);
    });

    it("adds fields and a section and saves them for this report only", async () => {
        await open();
        expand();

        // A hidden predefined field of the template.
        fireEvent.click(textButton(panel(), "Agregar campo"));
        await pick(screen.getByTestId("structure-add-field-choice"), "Expediente (del sistema)");
        fireEvent.click(screen.getByTestId("structure-add-field-confirm"));
        await waitFor(() => expect(within(panel()).getByTestId("structure-base-expediente")).toBeTruthy());

        // A custom field.
        fireEvent.click(textButton(panel(), "Agregar campo"));
        await pick(screen.getByTestId("structure-add-field-choice"), "Campo personalizado");
        fireEvent.change(screen.getByTestId("structure-add-field-label").querySelector("input") ?? screen.getByTestId("structure-add-field-label"), { target: { value: "Lote sintético" } });
        fireEvent.click(screen.getByTestId("structure-add-field-confirm"));
        await waitFor(() => expect(within(panel()).getByText("Lote sintético")).toBeTruthy());

        // A section.
        fireEvent.click(textButton(panel(), "Agregar sección"));
        fireEvent.change(screen.getByTestId("structure-add-section-label").querySelector("input") ?? screen.getByTestId("structure-add-section-label"), { target: { value: "Comentario adicional" } });
        fireEvent.click(screen.getByTestId("structure-add-section-confirm"));
        await waitFor(() => expect(within(panel()).getByText("Comentario adicional")).toBeTruthy());
        expect(screen.getByTestId("report-structure-summary").textContent).toContain("3 ajustes propios");

        const sent = await save();
        const layout = sent.report_layout as Record<string, unknown>;
        const customKey = (layout.added_base as string[]).find((k) => k.startsWith("rpt_base_"))!;
        const sectionKey = (layout.added_sections as string[])[0];
        expect(layout).toEqual({ version: 1, added_base: ["expediente", customKey], added_sections: [sectionKey] });
        expect(customKey).toMatch(/^rpt_base_[a-z0-9]{8,32}$/);
        expect(sectionKey).toMatch(/^rpt_section_[a-z0-9]{8,32}$/);
        expect((sent.base as Record<string, Record<string, unknown>>)[customKey]).toMatchObject({ label: "Lote sintético", type: "text", is_custom: true });
        expect((sent.base as Record<string, Record<string, unknown>>).expediente).toMatchObject({ is_visible: true, value: "EXP-97" });
        expect((sent.sections as Record<string, Record<string, unknown>>)[sectionKey]).toMatchObject({ label: "Comentario adicional", type: "richtext", is_custom: true });
        expect(sent.base_order).toEqual(["order_code", "patient", "expediente", customKey]);
        expect(sent.section_order).toEqual(["section_macroscopic", "section_microscopic", sectionKey]);
        // The frozen template is never the editor's copy.
        expect((sent.rendering_snapshot as { template: unknown }).template).toEqual(FROZEN);
    });

    it("sets repetition and page-by-page formatting and saves them for this report only", async () => {
        await open();
        expand();

        // Repetition: on for order_code (template: no), off then back to the template for patient (template: yes).
        await pick(within(panel()).getByTestId("structure-repeat-order_code"), "Página 1 y siguientes");
        await pick(within(panel()).getByTestId("structure-repeat-patient"), "Solo página 1");
        await pick(within(panel()).getByTestId("structure-repeat-patient"), "Según plantilla: página 1 y siguientes");

        // Formatting of the patient: the controls show the effective values; only built-in defaults
        // are marked as such, the template's 9 pt is shown plainly (#111).
        fireEvent.click(namedButton(panel(), "Formato de Paciente"));
        const firstSize = await screen.findByTestId("first-page-size_pt");
        expect(firstSize.textContent).toContain("10 pt (predeterminado)");
        expect(firstSize.textContent).not.toContain("Heredado");
        await pick(firstSize, "12 pt");
        expect(screen.getByTestId("first-page-preview").getAttribute("style")).toContain("font-size: 12pt");
        expect(screen.getByTestId("band-style-mode").textContent).toContain("Compacta (predeterminada)");
        const sizeSelect = screen.getByTestId("band-style-size_pt");
        expect(sizeSelect.textContent).toBe("Tamaño9 pt");
        await pick(sizeSelect, "11 pt");
        await pick(screen.getByTestId("band-style-bold"), "Sí");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        await waitFor(() => expect(namedButton(panel(), PATIENT_FORMAT)).toBeTruthy());

        // Order code follows its page-1 typography in the band (opt-in), and the dialog says so.
        fireEvent.click(namedButton(panel(), "Formato de Código de orden"));
        await pick(await screen.findByTestId("band-style-mode"), "Igual que la primera página");
        expect(screen.queryByTestId("band-style-size_pt")).toBeNull();
        expect(screen.getByTestId("band-style-follows").textContent).toContain("10 pt");
        expect(screen.getByTestId("band-style-preview").getAttribute("style")).toContain("font-size: 10pt");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        await waitFor(() => expect(namedButton(panel(), ORDER_CODE_FORMAT)).toBeTruthy());

        const sent = await save();
        expect(sent.report_layout).toEqual({
            version: 1,
            repeat: { order_code: true },
            band_style: { patient: { size_pt: 11, bold: true }, order_code: { match_first_page: true } },
            first_page_style: { patient: { size_pt: 12 } },
        });
        expect((sent.rendering_snapshot as { template: unknown }).template).toEqual(FROZEN);
    });

    it("reopening a saved customization shows every choice", async () => {
        // Exactly the shape the two saves above produce, combined (stable synthetic keys).
        const customKey = "rpt_base_0a1b2c3d4e5f";
        const sectionKey = "rpt_section_0a1b2c3d4e5f";
        const saved = body({
            base: {
                order_code: { ...FROZEN.base.order_code, value: "ORD-97" },
                patient: { ...FROZEN.base.patient, value: "Paciente Sintético" },
                expediente: { ...FROZEN.base.expediente, is_visible: true, value: "EXP-97" },
                [customKey]: { is_visible: true, label: "Lote sintético", value: "", type: "text", is_custom: true },
            },
            sections: {
                section_macroscopic: { ...FROZEN.sections.section_macroscopic, content: "<p>Macro sintética.</p>" },
                section_microscopic: { ...FROZEN.sections.section_microscopic, content: "<p>Micro sintética.</p>" },
                [sectionKey]: { is_visible: true, label: "Comentario adicional", type: "richtext", content: "", is_custom: true },
            },
            base_order: ["order_code", "patient", "expediente", customKey],
            section_order: ["section_macroscopic", "section_microscopic", sectionKey],
            report_layout: {
                version: 1,
                added_base: ["expediente", customKey],
                added_sections: [sectionKey],
                repeat: { order_code: true },
                band_style: { patient: { size_pt: 11, bold: true }, order_code: { match_first_page: true } },
                first_page_style: { patient: { size_pt: 12 } },
            },
        });
        await open(saved);
        // The summary counts the choices and the rows show them.
        expect(screen.getByTestId("report-structure-summary").textContent).toContain("7 ajustes propios");
        expand();
        expect(within(panel()).getAllByText("Agregado en este reporte").length).toBe(2);
        expect(within(panel()).getByText("Agregada en este reporte")).toBeTruthy();
        expect(within(panel()).getByTestId("structure-repeat-order_code").textContent).toContain("Página 1 y siguientes");
        expect(within(panel()).getByTestId("structure-repeat-patient").textContent).toContain("Plantilla: pág. 1 y siguientes");
        expect(namedButton(panel(), PATIENT_FORMAT)).toBeTruthy();
        expect(namedButton(panel(), ORDER_CODE_FORMAT)).toBeTruthy();
        // The custom field is editable like any other base field.
        expect(screen.getAllByText("Lote sintético").length).toBeGreaterThan(1);
    });

    it("reset and removal bring the body back to the template's structure", async () => {
        const reportBody = body({
            report_layout: {
                version: 1,
                added_base: ["expediente"],
                repeat: { order_code: true },
                band_style: { patient: { underline: true } },
                first_page_style: { patient: { size_pt: 14 } },
            },
        });
        (reportBody.base as Record<string, Record<string, unknown>>).expediente.is_visible = true;
        await open(reportBody);
        expand();
        fireEvent.click(namedButton(panel(), "Formato de Paciente: primera página 14 pt; páginas siguientes subrayado"));
        expect((await screen.findByTestId("first-page-size_pt")).textContent).toContain("14 pt");
        fireEvent.click(screen.getByTestId("band-style-reset"));
        expect(screen.getByTestId("first-page-size_pt").textContent).toContain("10 pt (predeterminado)");
        expect(screen.getByTestId("band-style-underline").textContent).toContain("No (predeterminado)");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        await waitFor(() => expect(namedButton(panel(), "Formato de Paciente")).toBeTruthy());
        await pick(within(panel()).getByTestId("structure-repeat-order_code"), "Según plantilla: solo página 1");
        fireEvent.click(namedButton(panel(), "Quitar el campo Expediente de este reporte"));
        await waitFor(() => expect(within(panel()).queryByTestId("structure-base-expediente")).toBeNull());
        expect(screen.getByTestId("report-structure-summary").textContent).toContain("sigue el orden");

        const sent = await save();
        expect(sent.report_layout).toBeUndefined();
        expect((sent.base as Record<string, Record<string, unknown>>).expediente.is_visible).toBe(false);
    });

    it("the band layout follows the frozen template unless this report overrides it, and resets", async () => {
        const reportBody = body({ rendering_snapshot: { schema_version: 2, template: { ...FROZEN, band_layout: "lines" }, presentation: PRESENTATION } });
        await open(reportBody);
        expand();
        const select = within(panel()).getByTestId("structure-band-layout");
        expect(select.textContent).toContain("Plantilla: Por líneas");
        await pick(select, "Continuo");
        expect(screen.getByTestId("report-structure-summary").textContent).toContain("1 ajuste propio");
        let sent = await save();
        expect(sent.report_layout).toEqual({ version: 1, band_layout: "continuous" });
        expect((sent.rendering_snapshot as { template: Record<string, unknown> }).template.band_layout).toBe("lines");

        await pick(within(panel()).getByTestId("structure-band-layout"), "Según plantilla: Por líneas");
        vi.mocked(reportService.saveReportVersion).mockClear();
        sent = await save();
        expect(sent.report_layout).toBeUndefined();
    });

    // ---- #111: simplified typography controls ----

    const FROZEN_MATCH = {
        ...FROZEN,
        base: { ...FROZEN.base, patient: { ...FROZEN.base.patient, band_style: { match_first_page: true }, first_page_style: { size_pt: 12 } } },
    };
    const matchBody = (extra: Record<string, unknown> = {}) =>
        body({ rendering_snapshot: { schema_version: 2, template: FROZEN_MATCH, presentation: PRESENTATION }, ...extra });

    it("#111 explicit Compacta wins over a template that follows page 1, and survives save/reopen", async () => {
        await open(matchBody());
        expand();
        fireEvent.click(namedButton(panel(), "Formato de Paciente"));
        const mode = await screen.findByTestId("band-style-mode");
        // The effective inherited choice is shown, with the template's page-1 size, not marked as default.
        expect(mode.textContent).toBe("TipografíaIgual que la primera página");
        expect(screen.getByTestId("first-page-size_pt").textContent).toBe("Tamaño12 pt");
        expect(screen.queryByTestId("band-style-size_pt")).toBeNull();
        expect(screen.getByTestId("band-style-preview").getAttribute("style")).toContain("font-size: 12pt");
        await pick(mode, "Compacta (predeterminada)");
        expect(screen.getByTestId("band-style-size_pt").textContent).toBe("Tamaño8 pt (predeterminado)");
        expect(screen.getByTestId("band-style-preview").getAttribute("style")).toContain("font-size: 8pt");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        await waitFor(() => expect(namedButton(panel(), "Formato de Paciente: páginas siguientes compacta")).toBeTruthy());
        const sent = await save();
        expect(sent.report_layout).toEqual({ version: 1, band_style: { patient: { match_first_page: false } } });
        expect((sent.rendering_snapshot as { template: unknown }).template).toEqual(FROZEN_MATCH);
    });

    it("#111 reopening the explicit Compacta shows it; a no-op apply keeps it; reset returns to the template", async () => {
        const saved = matchBody({ report_layout: { version: 1, band_style: { patient: { match_first_page: false } } } });
        await open(saved);
        expand();
        fireEvent.click(namedButton(panel(), "Formato de Paciente: páginas siguientes compacta"));
        expect((await screen.findByTestId("band-style-mode")).textContent).toBe("TipografíaCompacta (predeterminada)");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        let sent = await save();
        expect(sent.report_layout).toEqual({ version: 1, band_style: { patient: { match_first_page: false } } });

        fireEvent.click(namedButton(panel(), "Formato de Paciente: páginas siguientes compacta"));
        fireEvent.click(await screen.findByTestId("band-style-reset"));
        expect(screen.getByTestId("band-style-mode").textContent).toBe("TipografíaIgual que la primera página");
        expect(screen.getByTestId("first-page-size_pt").textContent).toBe("Tamaño12 pt");
        expect(screen.getByTestId("band-style-reset").closest("button")?.disabled).toBe(true);
        fireEvent.click(screen.getByTestId("band-style-apply"));
        await waitFor(() => expect(namedButton(panel(), "Formato de Paciente")).toBeTruthy());
        vi.mocked(reportService.saveReportVersion).mockClear();
        sent = await save();
        expect(sent.report_layout).toBeUndefined();
    });

    it("#111 opening and applying without edits keeps inheritance and explicit values untouched", async () => {
        // Explicit values equal to what the template gives, next to a field that only inherits.
        const layout = {
            version: 1,
            band_style: { patient: { size_pt: 9, match_first_page: false } },
            first_page_style: { patient: { size_pt: 10 } },
        };
        await open(body({ report_layout: layout }));
        expand();
        fireEvent.click(namedButton(panel(), "Formato de Paciente: primera página 10 pt; páginas siguientes compacta · 9 pt"));
        expect((await screen.findByTestId("band-style-size_pt")).textContent).toBe("Tamaño9 pt");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        fireEvent.click(namedButton(panel(), "Formato de Código de orden"));
        await waitFor(() => expect(screen.getByRole("dialog", { name: "Formato de Código de orden" })).toBeTruthy());
        fireEvent.click(screen.getByTestId("band-style-apply"));
        await waitFor(() => expect(namedButton(panel(), "Formato de Código de orden")).toBeTruthy());
        // Nothing changed, so nothing is pending.
        expect(document.body.textContent).not.toContain("Cambios sin guardar");
        const sent = await save();
        expect(sent.report_layout).toEqual(layout);
    });

    it("#111 «Igual que la primera página» hides the compact controls and follows a page-1 override", async () => {
        await open();
        expand();
        fireEvent.click(namedButton(panel(), "Formato de Paciente"));
        await pick(await screen.findByTestId("band-style-mode"), "Igual que la primera página");
        for (const prop of ["size_pt", "bold", "italic", "underline"]) expect(screen.queryByTestId(`band-style-${prop}`)).toBeNull();
        await pick(screen.getByTestId("first-page-size_pt"), "14 pt");
        expect(screen.getByTestId("band-style-follows").textContent).toContain("14 pt");
        expect(screen.getByTestId("band-style-preview").getAttribute("style")).toContain("font-size: 14pt");
        // Back to Compacta: the template's own 9 pt band again, now an explicit choice of this report.
        await pick(screen.getByTestId("band-style-mode"), "Compacta (predeterminada)");
        expect(screen.getByTestId("band-style-size_pt").textContent).toBe("Tamaño9 pt");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        await waitFor(() => expect(namedButton(panel(), "Formato de Paciente: primera página 14 pt; páginas siguientes compacta")).toBeTruthy());
        const sent = await save();
        expect(sent.report_layout).toEqual({
            version: 1,
            band_style: { patient: { match_first_page: false } },
            first_page_style: { patient: { size_pt: 14 } },
        });
    });

    it("#111 a value changed back to the template's is stored explicitly; reset restores inheritance", async () => {
        await open();
        expand();
        fireEvent.click(namedButton(panel(), "Formato de Paciente"));
        const size = await screen.findByTestId("band-style-size_pt");
        await pick(size, "12 pt");
        await pick(size, "9 pt");
        await pick(screen.getByTestId("first-page-size_pt"), "12 pt");
        await pick(screen.getByTestId("first-page-size_pt"), "10 pt (predeterminado)");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        const explicitName = "Formato de Paciente: primera página 10 pt; páginas siguientes 9 pt";
        await waitFor(() => expect(namedButton(panel(), explicitName)).toBeTruthy());
        let sent = await save();
        expect(sent.report_layout).toEqual({
            version: 1,
            band_style: { patient: { size_pt: 9 } },
            first_page_style: { patient: { size_pt: 10 } },
        });

        fireEvent.click(namedButton(panel(), explicitName));
        fireEvent.click(await screen.findByTestId("band-style-reset"));
        expect(screen.getByTestId("band-style-size_pt").textContent).toBe("Tamaño9 pt");
        expect(screen.getByTestId("first-page-size_pt").textContent).toBe("Tamaño10 pt (predeterminado)");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        await waitFor(() => expect(namedButton(panel(), "Formato de Paciente")).toBeTruthy());
        vi.mocked(reportService.saveReportVersion).mockClear();
        sent = await save();
        expect(sent.report_layout).toBeUndefined();
    });

    it("read-only states show the structure without editing controls", async () => {
        await open(body({ report_layout: { version: 1, repeat: { order_code: true } } }), "IN_REVIEW");
        expect(screen.getByTestId("report-structure-toggle").textContent).toContain("Ver estructura");
        expand();
        expect(within(panel()).queryByRole("button", { name: /Agregar campo/ })).toBeNull();
        expect(within(panel()).queryByRole("button", { name: /^Subir / })).toBeNull();
        const repeat = within(panel()).getByTestId("structure-repeat-order_code");
        expect((repeat.closest(".ant-select") ?? repeat).className).toContain("ant-select-disabled");
        expect(within(panel()).getByTestId("structure-band-layout").className).toContain("ant-select-disabled");
        // The format can still be read, never changed.
        fireEvent.click(within(panel()).getByRole("button", { name: "Formato de Paciente" }));
        expect((await screen.findByTestId("band-style-apply")).closest("button")?.disabled).toBe(true);
        expect(screen.getByTestId("first-page-size_pt").outerHTML).toContain("ant-select-disabled");
    });
});

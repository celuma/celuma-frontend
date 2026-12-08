/**
 * Céluma 1.5 (#97) — the template administrator sets the default formatting of a base field for NEW
 * reports: its page-1 size (any visible field, `template_json.base[key].first_page_style`) and, for a
 * repeated field, the continuation band (pages 2+, `band_style`), including the opt-in «Igual que la
 * primera página». Set, change and clear store only the chosen properties; nothing is stored when
 * nothing is chosen. Fields also reorder with keyboard buttons. Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ReportTemplates from "../../pages/report_templates";
import * as reportService from "../../services/report_service";
import * as letterheadService from "../../services/report_letterhead_service";

const TEMPLATE_ID = "00000000-0000-0000-0000-0000000000t7";

const TEMPLATE_JSON = {
    base: {
        order_code: { is_visible: true, label: "Código de orden", value: "" },
        patient: { is_visible: true, label: "Paciente", value: "", repeat_on_every_page: true },
        requesting_physician: { is_visible: true, label: "Médico solicitante", value: "" },
        lote: { is_visible: true, label: "Lote", value: "", type: "text", is_custom: true },
        expediente: { is_visible: false, label: "Expediente", value: "" },
    },
    sections: {},
    base_order: ["order_code", "patient", "requesting_physician", "lote", "expediente"],
    section_order: [],
};

function mockTemplate(templateJson: object = TEMPLATE_JSON) {
    vi.spyOn(reportService, "getReportTemplates").mockResolvedValue({
        templates: [{ id: TEMPLATE_ID, name: "Plantilla Formato", description: null, is_active: true, created_at: "2026-01-01T00:00:00Z" }],
    } as never);
    vi.spyOn(reportService, "getReportTemplateById").mockResolvedValue({
        id: TEMPLATE_ID, name: "Plantilla Formato", description: null, is_active: true,
        template_json: templateJson, template_hash: "hash", created_at: "2026-01-01T00:00:00Z",
    } as never);
    vi.spyOn(letterheadService, "listReportLetterheads").mockResolvedValue({ letterheads: [] } as never);
}

async function openTemplate() {
    render(
        <MemoryRouter initialEntries={["/config/report-templates"]}>
            <ReportTemplates />
        </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getAllByText("Plantilla Formato").length).toBeGreaterThan(0));
    const editIcon = document.querySelector(".anticon-edit");
    fireEvent.click(editIcon!.closest("button") ?? editIcon!);
    await waitFor(() => expect(document.body.textContent).toContain("Paciente"));
}

async function pick(select: HTMLElement, optionText: string) {
    fireEvent.mouseDown(select.querySelector(".ant-select-selector")!);
    await waitFor(() => expect(document.querySelector(".ant-select-item-option")).toBeTruthy());
    const option = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option"))
        .reverse()
        .find((o) => (o.textContent ?? "").trim() === optionText);
    if (!option) throw new Error(`option not found: ${optionText}`);
    fireEvent.click(option);
}

async function saveTemplate() {
    const update = vi.spyOn(reportService, "updateReportTemplate").mockResolvedValue({} as never);
    fireEvent.click(screen.getByText("Guardar Cambios"));
    await waitFor(() => expect(update).toHaveBeenCalled());
    return update.mock.calls[0][1].template_json as unknown as { base: Record<string, Record<string, unknown>>; base_order: string[] };
}

/**
 * The one button whose accessible name — its `aria-label`, which the row actions, the format button
 * ("Formato de {campo}" plus ": {resumen}" when something is stored) and the preview's page toggles
 * set — matches `name`. A direct attribute lookup: `getByRole(..., { name })` computes the accessible
 * name of every element on the page per query, 20–100 ms with the editor mounted and 350–480 ms once
 * the live preview has rendered a report, which made these flows the slowest of the suite (#144 CI
 * timeouts).
 */
function namedButton(name: string | RegExp): HTMLButtonElement {
    const matches = Array.from(document.querySelectorAll<HTMLButtonElement>("button[aria-label]"))
        .filter((b) => (typeof name === "string" ? b.getAttribute("aria-label") === name : name.test(b.getAttribute("aria-label") ?? "")));
    if (matches.length !== 1) throw new Error(`expected one button named ${String(name)}, found ${matches.length}`);
    return matches[0];
}
const formatButton = (label: string) => namedButton(new RegExp(`^Formato de ${label}(:|$)`));

beforeEach(() => {
    localStorage.setItem("tenant_id", "t1");
    localStorage.setItem("branch_id", "b1");
});
afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
});

describe("template configuration — continuation-band formatting (#97)", () => {
    it("is available for every visible field, never for a hidden one", async () => {
        mockTemplate();
        await openTemplate();
        expect(formatButton("Paciente").disabled).toBe(false);
        expect(formatButton("Código de orden").disabled).toBe(false);
        expect(formatButton("Lote").disabled).toBe(false);
        expect(formatButton("Expediente").disabled).toBe(true);
    });

    it("offers pages 2+ only while the field repeats; a custom field prints on page 1 only", async () => {
        mockTemplate();
        await openTemplate();
        fireEvent.click(formatButton("Código de orden"));
        expect(await screen.findByTestId("first-page-size_pt")).toBeTruthy();
        expect(screen.getByTestId("band-style-not-repeated")).toBeTruthy();
        expect(screen.queryByTestId("band-style-mode")).toBeNull();
        fireEvent.click(screen.getByTestId("band-style-apply"));

        fireEvent.click(formatButton("Lote"));
        expect(await screen.findByTestId("band-style-not-eligible")).toBeTruthy();
    });

    it("stores only the chosen properties, and the effective values mark the built-in defaults", async () => {
        mockTemplate();
        await openTemplate();
        fireEvent.click(formatButton("Paciente"));
        const size = await screen.findByTestId("band-style-size_pt");
        expect(size.textContent).toBe("Tamaño8 pt (predeterminado)");
        expect(screen.getByTestId("first-page-size_pt").textContent).toBe("Tamaño10 pt (predeterminado)");
        expect(screen.getByTestId("band-style-mode").textContent).toBe("TipografíaCompacta (predeterminada)");
        expect(screen.getByTestId("band-style-bold").textContent).toBe("NegritaNo (predeterminado)");
        await pick(size, "12 pt");
        await pick(screen.getByTestId("band-style-italic"), "Sí");
        expect(screen.getByTestId("band-style-preview").getAttribute("style")).toContain("font-size: 12pt");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        const saved = await saveTemplate();
        expect(saved.base.patient.band_style).toEqual({ size_pt: 12, italic: true });
        expect("band_style" in saved.base.order_code).toBe(false);
        expect("first_page_style" in saved.base.patient).toBe(false);
        expect(saved.base.patient.repeat_on_every_page).toBe(true);
    });

    it("a stored explicit value equal to the default survives a no-op apply", async () => {
        mockTemplate({
            ...TEMPLATE_JSON,
            base: {
                ...TEMPLATE_JSON.base,
                patient: { ...TEMPLATE_JSON.base.patient, band_style: { size_pt: 8, match_first_page: false }, first_page_style: { size_pt: 10 } },
            },
        });
        await openTemplate();
        fireEvent.click(formatButton("Paciente"));
        expect((await screen.findByTestId("band-style-size_pt")).textContent).toBe("Tamaño8 pt (predeterminado)");
        expect(screen.getByTestId("band-style-reset").closest("button")?.disabled).toBe(false);
        fireEvent.click(screen.getByTestId("band-style-apply"));
        const saved = await saveTemplate();
        expect(saved.base.patient.band_style).toEqual({ size_pt: 8, match_first_page: false });
        expect(saved.base.patient.first_page_style).toEqual({ size_pt: 10 });
    });

    it("a changed value equal to the default is stored explicitly", async () => {
        mockTemplate();
        await openTemplate();
        fireEvent.click(formatButton("Paciente"));
        const size = await screen.findByTestId("band-style-size_pt");
        await pick(size, "12 pt");
        await pick(size, "8 pt (predeterminado)");
        await pick(screen.getByTestId("band-style-mode"), "Igual que la primera página");
        await pick(screen.getByTestId("band-style-mode"), "Compacta (predeterminada)");
        expect(screen.getByTestId("band-style-reset").closest("button")?.disabled).toBe(false);
        fireEvent.click(screen.getByTestId("band-style-apply"));
        const saved = await saveTemplate();
        expect(saved.base.patient.band_style).toEqual({ size_pt: 8, match_first_page: false });
    });

    it("the typography selector offers exactly two choices; only Compacta is the default", async () => {
        mockTemplate();
        await openTemplate();
        fireEvent.click(formatButton("Paciente"));
        const mode = await screen.findByTestId("band-style-mode");
        fireEvent.mouseDown(mode.querySelector(".ant-select-selector")!);
        await waitFor(() => expect(document.querySelector(".ant-select-item-option")).toBeTruthy());
        const labels = Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => (o.textContent ?? "").trim());
        expect(labels).toEqual(["Compacta (predeterminada)", "Igual que la primera página"]);
        expect(mode.querySelector(".ant-select-clear")).toBeNull();
    });

    it("reopening a template that follows page 1 shows it, hides the compact controls and keeps it on a no-op apply", async () => {
        mockTemplate({
            ...TEMPLATE_JSON,
            base: { ...TEMPLATE_JSON.base, patient: { ...TEMPLATE_JSON.base.patient, band_style: { match_first_page: true }, first_page_style: { size_pt: 12 } } },
        });
        await openTemplate();
        fireEvent.click(formatButton("Paciente"));
        expect((await screen.findByTestId("band-style-mode")).textContent).toContain("Igual que la primera página");
        expect(screen.queryByTestId("band-style-size_pt")).toBeNull();
        expect(screen.queryByTestId("band-style-bold")).toBeNull();
        expect(screen.getByTestId("band-style-follows").textContent).toContain("12 pt");
        expect(screen.getByTestId("band-style-preview").getAttribute("style")).toContain("font-size: 12pt");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        const saved = await saveTemplate();
        expect(saved.base.patient.band_style).toEqual({ match_first_page: true });
        expect(saved.base.patient.first_page_style).toEqual({ size_pt: 12 });
    });

    it("reopening shows the stored values; changing and clearing them removes the key", async () => {
        mockTemplate({
            ...TEMPLATE_JSON,
            base: {
                ...TEMPLATE_JSON.base,
                patient: { ...TEMPLATE_JSON.base.patient, band_style: { size_pt: 10, bold: true }, first_page_style: { size_pt: 12 } },
            },
        });
        await openTemplate();
        expect(formatButton("Paciente").getAttribute("aria-label")).toBe("Formato de Paciente: primera página 12 pt; páginas siguientes 10 pt · negrita");
        fireEvent.click(formatButton("Paciente"));
        const size = await screen.findByTestId("band-style-size_pt");
        expect(size.textContent).toContain("10 pt");
        expect(screen.getByTestId("band-style-bold").textContent).toContain("Sí");
        expect(screen.getByTestId("first-page-size_pt").textContent).toContain("12 pt");
        fireEvent.click(screen.getByTestId("band-style-reset"));
        fireEvent.click(screen.getByTestId("band-style-apply"));
        const saved = await saveTemplate();
        expect("band_style" in saved.base.patient).toBe(false);
        expect("first_page_style" in saved.base.patient).toBe(false);
    });

    it("page-1 size applies to any visible field, repeated or not, custom included", async () => {
        mockTemplate();
        await openTemplate();
        fireEvent.click(formatButton("Código de orden"));
        await pick(await screen.findByTestId("first-page-size_pt"), "12 pt");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        fireEvent.click(formatButton("Lote"));
        await pick(await screen.findByTestId("first-page-size_pt"), "9 pt");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        const saved = await saveTemplate();
        expect(saved.base.order_code.first_page_style).toEqual({ size_pt: 12 });
        expect(saved.base.lote.first_page_style).toEqual({ size_pt: 9 });
        expect("band_style" in saved.base.order_code).toBe(false);
    });

    it("«Igual que la primera página» is opt-in, follows the page-1 size and drops the band's own values", async () => {
        mockTemplate({
            ...TEMPLATE_JSON,
            base: { ...TEMPLATE_JSON.base, patient: { ...TEMPLATE_JSON.base.patient, band_style: { size_pt: 9, italic: true } } },
        });
        await openTemplate();
        fireEvent.click(formatButton("Paciente"));
        await pick(await screen.findByTestId("first-page-size_pt"), "14 pt");
        // Still the compact band until the administrator opts in.
        expect(screen.getByTestId("band-style-preview").getAttribute("style")).toContain("font-size: 9pt");
        await pick(screen.getByTestId("band-style-mode"), "Igual que la primera página");
        expect(screen.getByTestId("band-style-follows").textContent).toContain("14 pt");
        expect(screen.getByTestId("band-style-preview").getAttribute("style")).toContain("font-size: 14pt");
        expect(screen.getByTestId("band-style-preview").getAttribute("style")).not.toContain("italic");
        // It follows page 1 as it changes.
        await pick(screen.getByTestId("first-page-size_pt"), "11 pt");
        expect(screen.getByTestId("band-style-preview").getAttribute("style")).toContain("font-size: 11pt");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        const saved = await saveTemplate();
        expect(saved.base.patient.band_style).toEqual({ match_first_page: true });
        expect(saved.base.patient.first_page_style).toEqual({ size_pt: 11 });
    });

    it("fields reorder with keyboard buttons", async () => {
        mockTemplate();
        await openTemplate();
        fireEvent.click(namedButton("Bajar Código de orden"));
        await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Bajar Código de orden"));
        const saved = await saveTemplate();
        expect(saved.base_order.slice(0, 3)).toEqual(["patient", "order_code", "requesting_physician"]);
    });

    it("the live preview renders the unsaved template with fictional values, page 1 and continuation", async () => {
        mockTemplate();
        await openTemplate();
        expect(screen.queryByTestId("template-live-preview")).toBeNull();
        fireEvent.click(screen.getByTestId("template-preview-toggle"));
        const preview = await screen.findByTestId("template-live-preview");
        expect(preview.textContent).toContain("Datos ficticios");
        await waitFor(() => expect(screen.getByTestId("template-preview-source").textContent).toContain("Membrete neutro"));
        fireEvent.click(namedButton("Ver las páginas siguientes"));
        expect(screen.getByTestId("template-preview-viewport").dataset.previewView).toBe("continuation");
        expect(namedButton("Ver las páginas siguientes").getAttribute("aria-pressed")).toBe("true");
    });

    it("the band layout is a template default: «Por líneas» is stored", async () => {
        mockTemplate();
        await openTemplate();
        const select = screen.getByTestId("template-band-layout");
        expect(select.textContent).toContain("Continuo");
        await pick(select, "Por líneas");
        const saved = await saveTemplate() as unknown as Record<string, unknown>;
        expect(saved.band_layout).toBe("lines");
    });

    it("the band layout reopens as stored, and «Continuo» removes the key", async () => {
        mockTemplate({ ...TEMPLATE_JSON, band_layout: "lines" });
        await openTemplate();
        expect(screen.getByTestId("template-band-layout").textContent).toContain("Por líneas");
        await pick(screen.getByTestId("template-band-layout"), "Continuo (predeterminado)");
        const saved = await saveTemplate() as unknown as Record<string, unknown>;
        expect("band_layout" in saved).toBe(false);
    });

});

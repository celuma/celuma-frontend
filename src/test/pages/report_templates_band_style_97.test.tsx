/**
 * Céluma 1.5 (#97) — the template administrator sets the default formatting of a repeated field in
 * the continuation band (pages 2+) for NEW reports: set, change and clear, saved as
 * `template_json.base[key].band_style` with only the chosen properties; nothing stored when nothing
 * is chosen. Fields also reorder with keyboard buttons. Synthetic data only.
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
    },
    sections: {},
    base_order: ["order_code", "patient", "requesting_physician"],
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

const formatButton = (label: string) => screen.getByRole("button", { name: `Formato de ${label} en páginas siguientes` });

beforeEach(() => {
    localStorage.setItem("tenant_id", "t1");
    localStorage.setItem("branch_id", "b1");
});
afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
});

describe("template configuration — continuation-band formatting (#97)", () => {
    it("is available only while the field repeats", async () => {
        mockTemplate();
        await openTemplate();
        expect((formatButton("Paciente") as HTMLButtonElement).disabled).toBe(false);
        expect((formatButton("Código de orden") as HTMLButtonElement).disabled).toBe(true);
    });

    it("stores only the chosen properties, and the inherited value names the renderer default", async () => {
        mockTemplate();
        await openTemplate();
        fireEvent.click(formatButton("Paciente"));
        const size = await screen.findByTestId("band-style-size_pt");
        expect(size.textContent).toContain("Heredado: 8 pt (predeterminado)");
        await pick(size, "12 pt");
        await pick(screen.getByTestId("band-style-italic"), "Sí");
        expect(screen.getByTestId("band-style-preview").getAttribute("style")).toContain("font-size: 12pt");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        const saved = await saveTemplate();
        expect(saved.base.patient.band_style).toEqual({ size_pt: 12, italic: true });
        expect("band_style" in saved.base.order_code).toBe(false);
        expect(saved.base.patient.repeat_on_every_page).toBe(true);
    });

    it("an explicit value equal to the default is kept distinct from inheriting it", async () => {
        mockTemplate();
        await openTemplate();
        fireEvent.click(formatButton("Paciente"));
        await pick(await screen.findByTestId("band-style-size_pt"), "8 pt");
        fireEvent.click(screen.getByTestId("band-style-apply"));
        const saved = await saveTemplate();
        expect(saved.base.patient.band_style).toEqual({ size_pt: 8 });
    });

    it("reopening shows the stored values; changing and clearing them removes the key", async () => {
        mockTemplate({
            ...TEMPLATE_JSON,
            base: { ...TEMPLATE_JSON.base, patient: { ...TEMPLATE_JSON.base.patient, band_style: { size_pt: 10, bold: true } } },
        });
        await openTemplate();
        expect(screen.getByRole("button", { name: "Formato de Paciente en páginas siguientes" })).toBeTruthy();
        fireEvent.click(formatButton("Paciente"));
        const size = await screen.findByTestId("band-style-size_pt");
        expect(size.textContent).toContain("10 pt");
        expect(screen.getByTestId("band-style-bold").textContent).toContain("Sí");
        fireEvent.click(screen.getByTestId("band-style-reset"));
        fireEvent.click(screen.getByTestId("band-style-apply"));
        const saved = await saveTemplate();
        expect("band_style" in saved.base.patient).toBe(false);
    });

    it("fields reorder with keyboard buttons", async () => {
        mockTemplate();
        await openTemplate();
        fireEvent.click(screen.getByRole("button", { name: "Bajar Código de orden" }));
        await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Bajar Código de orden"));
        const saved = await saveTemplate();
        expect(saved.base_order.slice(0, 3)).toEqual(["patient", "order_code", "requesting_physician"]);
    });
});

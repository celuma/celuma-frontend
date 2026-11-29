/**
 * Céluma 1.5 (#92): the editor flags editable fields whose value still equals
 * the default frozen in the report's own template snapshot.
 *
 *   - Untouched defaults show "Coincide con la plantilla" next to the field
 *     and one advisory line in the #65 list; an edit clears it, restoring the
 *     default shows it again, including after save and reopen.
 *   - The baseline is the version's `rendering_snapshot.template`, never the
 *     live template or `Report.template`; no snapshot means no advisory.
 *   - It never blocks: submission, blockers and read-only states behave as
 *     before, and the preview carries no trace of it.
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

const REPORT_ID = "00000000-0000-0000-0000-000000009201";
const ORDER_ID = "00000000-0000-0000-0000-000000009202";
const AUTHOR_ID = "00000000-0000-0000-0000-000000009203";

const PRESENTATION = {
    paper: { size: "LETTER", orientation: "PORTRAIT", margins_cm: { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 } },
    header: { enabled: true, logo_storage_id: null, institution_name: "Laboratorio Sintético", subtitle: "", address: "", phone: "", email: "" },
    footer: { enabled: true, custom_text: "", show_page_number: true },
    style: { primary_color: "#49B6AD" },
    signer: { display_name: "", specialty: "", license_number: "", affiliation: "" },
};

const MACRO_DEFAULT = "<p>Se recibe fragmento <strong>sintético</strong> de 1 cm.</p>";
const NOTES_DEFAULT = "Sin observaciones adicionales.";

/** The template as it was when the report was created (frozen into the snapshot). */
const FROZEN = {
    base: {
        order_code: { is_visible: true, label: "Código de orden", value: "" },
        lot: { is_visible: true, label: "Lote", value: "L-92", type: "text", is_custom: true },
    },
    sections: {
        section_macroscopic: { is_visible: true, label: "Macroscópica", type: "richtext", content: MACRO_DEFAULT },
        notes: { is_visible: true, label: "Notas", type: "text", content: NOTES_DEFAULT },
        section_microscopic: { is_visible: true, label: "Microscópica", type: "richtext", content: "" },
    },
    base_order: ["order_code", "lot"],
    section_order: ["section_macroscopic", "notes", "section_microscopic"],
};

/** The same template after an administrator edited its defaults. */
const LIVE_EDITED = {
    ...FROZEN,
    base: { ...FROZEN.base, lot: { ...FROZEN.base.lot, value: "L-NUEVO" } },
    sections: {
        ...FROZEN.sections,
        section_macroscopic: { ...FROZEN.sections.section_macroscopic, content: "<p>Texto nuevo de la plantilla.</p>" },
        notes: { ...FROZEN.sections.notes, content: "Notas nuevas de la plantilla." },
    },
};

type Values = { lot: string; macro: string; notes: string; micro?: string };
const UNTOUCHED: Values = { lot: "L-92", macro: MACRO_DEFAULT, notes: NOTES_DEFAULT, micro: "<p>Descripción sintética.</p>" };

function body(values: Values, { snapshot = true }: { snapshot?: boolean } = {}) {
    return {
        base: {
            order_code: { is_visible: true, label: "Código de orden", value: "ORD-92" },
            lot: { ...FROZEN.base.lot, value: values.lot },
        },
        sections: {
            section_macroscopic: { ...FROZEN.sections.section_macroscopic, content: values.macro },
            notes: { ...FROZEN.sections.notes, content: values.notes },
            section_microscopic: { ...FROZEN.sections.section_microscopic, content: values.micro ?? "" },
        },
        base_order: FROZEN.base_order,
        section_order: FROZEN.section_order,
        ...(snapshot
            ? { schema_version: 2, rendering_snapshot: { schema_version: 2, template: FROZEN, presentation: PRESENTATION } }
            : {}),
    };
}

type Reviewer = { id: string; name: string; email: string; status: string; eligible?: boolean };
const ACTIVE_REVIEWER: Reviewer = { id: "r1", name: "Dra. Revisora Sintética", email: "r1@lab.test", status: "pending", eligible: true };
const FORMER_REVIEWER: Reviewer = { id: "r2", name: "Dr. Exrevisor", email: "r2@lab.test", status: "pending", eligible: false };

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

interface FullOptions {
    status?: ReportStatus;
    reviewers?: Reviewer[];
    reportBody?: unknown;
    /** `Report.template`, the client echo column — deliberately not the baseline. */
    templateColumn?: unknown;
}

function fullResponse({ status = "DRAFT", reviewers = [ACTIVE_REVIEWER], reportBody = body(UNTOUCHED), templateColumn = FROZEN }: FullOptions = {}) {
    return {
        order: { id: ORDER_ID, order_code: "ORD-92", status: "DIAGNOSIS", patient_id: "p1", tenant_id: "t1", branch_id: "b1", reviewers },
        patient: { id: "p1", tenant_id: "t1", branch_id: "b1", patient_code: "PAT-92" },
        samples: [],
        report: {
            id: REPORT_ID,
            order_id: ORDER_ID,
            tenant_id: "t1",
            branch_id: "b1",
            created_by: AUTHOR_ID,
            version_no: 1,
            schema_version: 2,
            status,
            title: "Reporte sintético 92",
            published_at: null,
            signed_by: null,
            signed_at: null,
            template: templateColumn,
            report: reportBody,
        },
    } as never;
}

function mockRestOfTheEditor() {
    vi.spyOn(letterheadService, "listReportLetterheads").mockResolvedValue({ letterheads: [] });
    vi.spyOn(globalThis, "fetch").mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        const payload = url.includes("/tenants/") ? { reports_v2_enabled: false } : {};
        return Promise.resolve({
            ok: true,
            status: 200,
            text: () => Promise.resolve(JSON.stringify(payload)),
            json: () => Promise.resolve(payload),
        } as Response);
    });
}

async function open(options: FullOptions = {}) {
    asAuthor();
    const getFull = vi.spyOn(reportService, "getReportFull").mockResolvedValue(fullResponse(options));
    const liveTemplate = vi.spyOn(reportService, "getReportTemplateById").mockResolvedValue({
        id: "tpl-92", name: "Plantilla sintética", template_json: LIVE_EDITED, template_hash: "h-live",
    } as never);
    mockRestOfTheEditor();
    const view = render(
        <MemoryRouter initialEntries={[`/reports/${REPORT_ID}`]}>
            <Routes>
                <Route path="/reports/:reportId" element={<ReportEditor />} />
            </Routes>
        </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getAllByDisplayValue("Reporte sintético 92").length).toBeGreaterThan(0));
    return { ...view, getFull, liveTemplate };
}

const cue = (id: string) => screen.queryByTestId(`template-default-cue-${id}`);
const advisory = () => screen.queryByTestId("review-blocker-template_defaults_unchanged");
const fieldEl = (id: string) => document.querySelector<HTMLElement>(`[data-template-field="${id}"]`)!;
const notesArea = () => fieldEl("section:notes").querySelector("textarea")!;
const lotInput = () => fieldEl("base:lot").querySelector("input")!;

beforeEach(() => {
    localStorage.setItem("tenant_id", "t1");
    localStorage.setItem("branch_id", "b1");
});

afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

describe("#92 — untouched defaults", () => {
    it("flags each untouched field and lists them once before review", async () => {
        await open();
        expect(cue("section:section_macroscopic")?.textContent).toContain("Coincide con la plantilla");
        expect(cue("section:notes")).not.toBeNull();
        expect(cue("base:lot")).not.toBeNull();
        // An empty default is never a baseline.
        expect(cue("section:section_microscopic")).toBeNull();

        const item = advisory()!;
        expect(item.getAttribute("data-section")).toBe("template_defaults");
        expect(item.textContent).toContain("3 campos coinciden con la plantilla");
        expect(item.textContent).toContain("«Lote», «Macroscópica» y «Notas»");
        expect(within(screen.getByTestId("review-submission-blockers")).getByText("Revisa antes de enviar a revisión")).toBeTruthy();
        expect(within(item).getByLabelText("Aviso")).toBeTruthy();
    });

    it("describes the field group by its cue for assistive technology", async () => {
        await open();
        const group = fieldEl("section:notes");
        expect(group.getAttribute("role")).toBe("group");
        expect(group.getAttribute("aria-label")).toBe("Notas");
        const describedBy = group.getAttribute("aria-describedby")!;
        expect(document.getElementById(describedBy)?.textContent).toContain("Es solo un aviso");
        expect(lotInput().getAttribute("aria-describedby")).toBe(cue("base:lot")!.id);
    });

    it("«Ir al campo» focuses the first field that still matches", async () => {
        await open();
        fireEvent.click(within(advisory()!).getByRole("button", { name: "Ir al campo" }));
        expect(document.activeElement).toBe(lotInput());
    });

    it("is not part of the preview", async () => {
        const { container } = await open();
        const preview = container.querySelector(".re-preview-col")!;
        expect(preview).not.toBeNull();
        expect(preview.textContent).not.toContain("Coincide con la plantilla");
        expect(preview.querySelector("[data-testid^='template-default-cue']")).toBeNull();
    });
});

describe("#92 — edits, restoring and intentional equality", () => {
    it("an edit clears the cue and restoring the default brings it back", async () => {
        await open();
        fireEvent.change(notesArea(), { target: { value: "Observación sintética distinta." } });
        expect(cue("section:notes")).toBeNull();
        expect(fieldEl("section:notes").getAttribute("role")).toBeNull();
        expect(advisory()!.textContent).toContain("«Lote» y «Macroscópica»");

        fireEvent.change(notesArea(), { target: { value: NOTES_DEFAULT } });
        expect(cue("section:notes")).not.toBeNull();

        fireEvent.change(lotInput(), { target: { value: "L-93" } });
        expect(cue("base:lot")).toBeNull();
        fireEvent.change(lotInput(), { target: { value: "L-92" } });
        expect(cue("base:lot")).not.toBeNull();
    });

    it("whitespace or line-ending noise is not an edit", async () => {
        await open();
        fireEvent.change(notesArea(), { target: { value: `  ${NOTES_DEFAULT}\n` } });
        expect(cue("section:notes")).not.toBeNull();
    });

    it("unchanged content is allowed: submission goes through without any acknowledgement", async () => {
        await open();
        const submit = vi.spyOn(reportService, "submitReport").mockResolvedValue({ id: REPORT_ID, status: "IN_REVIEW", message: "Report submitted for review" });

        fireEvent.click(screen.getByText("Enviar a Revisión"));

        await waitFor(() => expect(submit).toHaveBeenCalledWith(REPORT_ID));
        await waitFor(() => expect(screen.queryByText("Enviar a Revisión")).toBeNull());
        // Read-only after submission: no cue, no list.
        expect(cue("section:notes")).toBeNull();
        expect(screen.queryByTestId("review-submission-blockers")).toBeNull();
    });
});

describe("#92 — save and reopen", () => {
    it("keeps the baseline across a save and flags restored defaults after reopening", async () => {
        const { unmount } = await open();
        fireEvent.change(notesArea(), { target: { value: "Observación sintética distinta." } });
        const save = vi.spyOn(reportService, "saveReportVersion").mockResolvedValue(undefined);

        await act(async () => { fireEvent.click(screen.getByTestId("report-save-top")); });
        await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
        const sent = save.mock.calls[0][0] as ReportEnvelope;
        // The saved body still carries the same frozen template.
        expect((sent.report.rendering_snapshot as { template: unknown }).template).toEqual(FROZEN);
        expect(cue("section:notes")).toBeNull();
        expect(cue("section:section_macroscopic")).not.toBeNull();
        unmount();

        // Reopen what was saved: the edited field stays clear, the untouched ones are flagged.
        await open({ reportBody: sent.report });
        expect(cue("section:notes")).toBeNull();
        expect(cue("section:section_macroscopic")).not.toBeNull();
        expect(cue("base:lot")).not.toBeNull();
    });

    it("a restored default saved and reopened is flagged again", async () => {
        await open({ reportBody: body({ ...UNTOUCHED, notes: NOTES_DEFAULT, macro: "<p>Se recibe fragmento <b>sintético</b> de 1 cm.</p>" }) });
        expect(cue("section:notes")).not.toBeNull();
        // `<b>` and `<strong>` are the same formatting.
        expect(cue("section:section_macroscopic")).not.toBeNull();
    });

    it("formatting-only edits of rich text count as edits", async () => {
        await open({ reportBody: body({ ...UNTOUCHED, macro: "<p>Se recibe fragmento sintético de 1 cm.</p>" }) });
        expect(cue("section:section_macroscopic")).toBeNull();
    });
});

describe("#92 — the baseline never moves", () => {
    it("follows the report's frozen snapshot after the administrator edits the template", async () => {
        // Saved content equals the NEW live defaults, and both the live template and the
        // `Report.template` column hold the edited version: none of it is a baseline.
        const { liveTemplate } = await open({
            templateColumn: LIVE_EDITED,
            reportBody: body({ lot: "L-NUEVO", macro: "<p>Texto nuevo de la plantilla.</p>", notes: NOTES_DEFAULT }),
        });
        expect(cue("base:lot")).toBeNull();
        expect(cue("section:section_macroscopic")).toBeNull();
        expect(cue("section:notes")).not.toBeNull();
        expect(liveTemplate).not.toHaveBeenCalled();
    });

    it("has no advisory without a frozen snapshot (legacy or damaged body)", async () => {
        await open({ reportBody: body(UNTOUCHED, { snapshot: false }) });
        expect(document.querySelector("[data-testid^='template-default-cue']")).toBeNull();
        expect(advisory()).toBeNull();
    });

    it("has no advisory when the snapshot is invalid", async () => {
        const damaged = { ...body(UNTOUCHED), rendering_snapshot: { schema_version: 2, template: FROZEN } };
        await open({ reportBody: damaged });
        expect(document.querySelector("[data-testid^='template-default-cue']")).toBeNull();
    });
});

describe("#92 — with the #65 readiness rules", () => {
    it("is listed after a real blocker and never replaces or relaxes it", async () => {
        await open({ reviewers: [FORMER_REVIEWER] });
        const submit = vi.spyOn(reportService, "submitReport");
        const list = screen.getByTestId("review-submission-blockers");
        const ids = within(list).getAllByRole("listitem").map((li) => li.getAttribute("data-testid"));
        expect(ids).toEqual(["review-blocker-reviewers_unavailable", "review-blocker-template_defaults_unchanged"]);
        expect(within(list).getByText("Antes de enviar a revisión")).toBeTruthy();

        fireEvent.click(screen.getByText("Enviar a Revisión"));

        expect(submit).not.toHaveBeenCalled();
    });

    it("shows nothing in a read-only report", async () => {
        await open({ status: "IN_REVIEW" });
        expect(document.querySelector("[data-testid^='template-default-cue']")).toBeNull();
        expect(advisory()).toBeNull();
    });
});

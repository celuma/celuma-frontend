/**
 * Céluma 1.5 (#97 refinement): live preview of the clinical template being edited, with fictional
 * values, page 1 and the continuation pages.
 *
 * It renders the unsaved template through `ReportRendererResolver` — the same renderer, style
 * resolution (page-1 size, continuation band, "Igual que la primera página") and pagination as the
 * report preview, local print and the official PDF — never a simplified copy. The whole document is
 * laid out normally (pagination measures real pages) and the chosen page is brought into a scaled
 * viewport, so the preview fits a narrow column.
 *
 * Presentation: the template's preferred letterhead, else the laboratory's default letterhead, in
 * its active version; without one, a neutral presentation (said on screen).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { EyeOutlined } from "@ant-design/icons";
import ActionButtonPanel from "../ui/action_button_panel";
import Panel from "../ui/panel";
import { tokens } from "../design/tokens";
import ReportRendererResolver from "./report_renderer_resolver";
import { useSettledValue } from "./use_settled_value";
import { getActiveReportLetterheadVersion, listReportLetterheads } from "../../services/report_letterhead_service";
import type { ReportTemplateJSON } from "../../models/report";
import type { ReportPresentationSnapshotV2 } from "./versioned/versioned_report_types";
import {
    TEMPLATE_PREVIEW_FALLBACK_PRESENTATION,
    buildTemplateLivePreviewEnvelope,
} from "./versioned/template_preview_fixture";

/** US Letter at 96 px/in, the size the renderer draws a page at. */
const PAGE_WIDTH_PX = 816;
const PAGE_HEIGHT_PX = 1056;
const PAGE_GAP_PX = 16;

type PageView = "first" | "continuation";

interface ResolvedPresentation {
    presentation: ReportPresentationSnapshotV2;
    resolved?: { header_logo_url?: string | null; footer_logo_url?: string | null } | null;
    letterheadName: string | null;
}

export interface TemplateLivePreviewProps {
    /** The template as currently edited (unsaved changes included). */
    template: ReportTemplateJSON;
    /** The template's preferred letterhead, if one is selected. */
    letterheadId?: string;
}

export default function TemplateLivePreview({ template, letterheadId }: TemplateLivePreviewProps) {
    const [view, setView] = useState<PageView>("first");
    const [presentation, setPresentation] = useState<ResolvedPresentation | null>(null);

    // ---- Presentation (letterhead) ----
    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                let id = letterheadId;
                let name: string | null = null;
                const { letterheads } = await listReportLetterheads();
                const chosen = id ? letterheads.find((l) => l.id === id) : letterheads.find((l) => l.is_default);
                if (chosen) { id = chosen.id; name = chosen.name; }
                const version = id ? await getActiveReportLetterheadVersion(id) : null;
                if (cancelled) return;
                if (version?.configuration) {
                    setPresentation({ presentation: version.configuration, resolved: version.resolved_resources, letterheadName: name });
                    return;
                }
            } catch {
                /* falls back to the neutral presentation below */
            }
            if (!cancelled) setPresentation({ presentation: TEMPLATE_PREVIEW_FALLBACK_PRESENTATION, letterheadName: null });
        })();
        return () => { cancelled = true; };
    }, [letterheadId]);

    // ---- The envelope, recomposed shortly after the last edit ----
    const { settled: settledTemplate } = useSettledValue(template, 250, 1200);
    const envelope = useMemo(
        () => (presentation ? buildTemplateLivePreviewEnvelope(settledTemplate, presentation.presentation, presentation.resolved) : null),
        [settledTemplate, presentation],
    );

    // ---- Fit one page into the available width ----
    const viewportRef = useRef<HTMLDivElement>(null);
    const docRef = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    useEffect(() => {
        const el = viewportRef.current;
        if (!el) return;
        const update = () => setWidth(el.clientWidth);
        update();
        if (typeof ResizeObserver === "undefined") return;
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const scale = width > 0 ? Math.min(1, width / PAGE_WIDTH_PX) : 0.5;

    // ---- Where each rendered page is (the renderer paginates asynchronously) ----
    const [pageTops, setPageTops] = useState<number[]>([]);
    const [hasBand, setHasBand] = useState(false);
    useEffect(() => {
        const doc = docRef.current;
        if (!doc) return;
        let frame = 0;
        const read = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                const host = doc.querySelector<HTMLElement>("[data-report-pages]");
                const pages = host
                    ? Array.from(host.children).filter((c): c is HTMLElement => c instanceof HTMLElement && c.getAttribute("aria-hidden") !== "true")
                    : [];
                setPageTops(pages.map((p) => p.offsetTop));
                setHasBand(pages.length > 1 && Boolean(pages[1].querySelector('[data-page-band="repeated-fields"]')));
            });
        };
        read();
        if (typeof MutationObserver === "undefined") return;
        const mo = new MutationObserver(read);
        mo.observe(doc, { childList: true, subtree: true });
        return () => { mo.disconnect(); cancelAnimationFrame(frame); };
    }, [envelope]);

    const pageCount = pageTops.length;
    const showIndex = view === "first" ? 0 : 1;
    const continuationMissing = view === "continuation" && pageCount > 0 && pageCount < 2;
    const top = pageTops[showIndex] ?? PAGE_GAP_PX;

    return (
        <section aria-labelledby="template-preview-title" data-testid="template-live-preview" style={{ display: "grid", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <div style={{ minWidth: 0 }}>
                    <h3 id="template-preview-title" style={{ margin: 0, fontSize: 16, fontWeight: 700, color: tokens.textPrimary, display: "flex", alignItems: "center", gap: 8 }}>
                        <EyeOutlined style={{ color: tokens.primary }} /> Vista previa
                    </h3>
                    <p style={{ margin: "2px 0 0", fontSize: 12, color: tokens.textSecondary }} data-testid="template-preview-source">
                        Datos ficticios · {presentation?.letterheadName ? `Membrete: ${presentation.letterheadName}` : "Membrete neutro (sin membrete activo)"}
                    </p>
                </div>
                <ActionButtonPanel
                    size="xsmall"
                    actions={[
                        { label: "Primera página", pressed: view === "first", active: view === "first", onClick: () => setView("first"), ariaLabel: "Ver la primera página" },
                        { label: "Páginas siguientes", pressed: view === "continuation", active: view === "continuation", onClick: () => setView("continuation"), ariaLabel: "Ver las páginas siguientes" },
                    ]}
                />
            </div>

            <div
                ref={viewportRef}
                data-testid="template-preview-viewport"
                data-preview-view={view}
                aria-label={view === "first" ? "Vista previa de la primera página" : "Vista previa de la página 2"}
                role="img"
                style={{
                    position: "relative",
                    width: "100%",
                    height: Math.round((PAGE_HEIGHT_PX + PAGE_GAP_PX * 2) * scale),
                    overflow: "hidden",
                    borderRadius: 12,
                    background: "#eef1f0",
                    border: "2px solid #e5e7eb",
                }}
            >
                <div
                    ref={docRef}
                    style={{
                        position: "relative",
                        width: PAGE_WIDTH_PX,
                        transformOrigin: "top left",
                        transform: `scale(${scale}) translateY(${-(top - PAGE_GAP_PX)}px)`,
                        pointerEvents: "none",
                    }}
                >
                    {envelope && <ReportRendererResolver report={envelope} />}
                </div>
                {continuationMissing && (
                    <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", padding: 24 }}>
                        <Panel style={{ maxWidth: 360, textAlign: "center", fontSize: 13, color: tokens.textSecondary }}>
                            Con el contenido de ejemplo este reporte cabe en una página. Agrega o muestra una sección de
                            texto para ver las páginas siguientes.
                        </Panel>
                    </div>
                )}
            </div>

            <p style={{ margin: 0, fontSize: 12, color: tokens.textSecondary, lineHeight: 1.45 }} data-testid="template-preview-notes">
                {view === "continuation" && pageCount > 1 && !hasBand
                    ? "Ningún campo con valor se repite, así que las páginas siguientes no llevan banda. "
                    : ""}
                Refleja los cambios sin guardar: campos visibles, orden, repetición y formato. Los valores son de
                ejemplo; imágenes y tablas no se incluyen.
            </p>
        </section>
    );
}

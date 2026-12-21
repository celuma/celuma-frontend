import { useEffect, useRef, useState, forwardRef, useImperativeHandle, type CSSProperties } from "react";
import type { ReportEnvelope, ReportSectionText, TemplateImageItem } from "../../../models/report";
import { normalizeReportTemplateJSON, PREDEFINED_BASE_KEYS, resolveBaseFieldLabel, resolveDisplayOrder, resolveSignatureMetadata } from "../../../models/report";
import { markdownTableToHtml } from "../table_utils";
import { isNotRendered, whenRendered } from "../when_rendered";
import {
    RICH_TEXT_CONTENT_CLASS,
    RICH_TEXT_CONTENT_CSS,
    normalizeRichTextForRender,
} from "../rich_text_render";
import SignatureBlock, { type SignatureBlockSigner } from "../signature_block";
import {
    LEGACY_LETTERHEAD_COLOR,
    LEGACY_LETTERHEAD_FOOTER_ADDRESS,
    LEGACY_LETTERHEAD_FOOTER_CONTACT,
    LEGACY_LETTERHEAD_LOGO_SRC,
    LEGACY_LETTERHEAD_PHYSICIAN_AFFILIATION,
    LEGACY_LETTERHEAD_PHYSICIAN_LICENSES,
    LEGACY_LETTERHEAD_PHYSICIAN_NAME,
    LEGACY_LETTERHEAD_PHYSICIAN_SPECIALTY,
} from "./legacy_letterhead_config";
import type { ReportRendererRef, SignerLookupEntry } from "./legacy_report_types";

/**
 * LegacyReportRendererV1 (Céluma 1.3 Phase 2, Block A, Story A4).
 *
 * This is the renderer that has produced every report in production to
 * date, extracted VERBATIM from its original location
 * (src/components/report/report_preview_pages.tsx) with no behavioral,
 * visual, or algorithmic changes — see legacy-renderer-contract.md for the
 * full list of what is frozen here and why. It is resolved for
 * schema_version absent/1 by ReportRendererResolver (Story A5).
 *
 * Do NOT optimize, refactor, restyle, or share its pagination algorithm with
 * any future renderer. Do NOT connect it to live Tenant/Branch data — its
 * institutional identity (legacy_letterhead_config.ts) is frozen historical
 * content, not live configuration.
 */

// Page layout constants (Letter size)
const PX_TO_MM = 0.264583;
const PAGE_W_MM = 215.9;
const PAGE_H_MM = 279.4;
const MARGIN_L_MM = 18;
const MARGIN_R_MM = 18;
const HEADER_H_MM = 28;
const FOOTER_H_MM = 20;

// Keys that are pre-populated from order/patient data (not custom).
// Céluma 1.3.1 manual-validation remediation (R3, CEL-131-04): imported from
// `models/report` instead of re-declared here. The local literal had gone
// stale against `DEFAULT_BASE_FIELDS` and was silently dropping
// `reception_date` / `delivery_date` from every Legacy report and PDF.

export type { SignerLookupEntry } from "./legacy_report_types";

interface LegacyReportRendererV1Props {
    report: ReportEnvelope;
    style?: CSSProperties;
    /** Candidates the signature block can use to resolve `report.signed_by`. */
    signerLookup?: SignerLookupEntry[];
}

export type LegacyReportRendererV1Ref = ReportRendererRef;

const LegacyReportRendererV1 = forwardRef<LegacyReportRendererV1Ref, LegacyReportRendererV1Props>(({ report, style, signerLookup }, ref) => {
    const previewHostRef = useRef<HTMLDivElement>(null);
    const hiddenSourceRef = useRef<HTMLDivElement>(null);

    useImperativeHandle(ref, () => ({
        getPages: () => {
            if (!previewHostRef.current) return [];
            return Array.from(previewHostRef.current.children).filter(
                (el) => el instanceof HTMLElement
            ) as HTMLElement[];
        },
    }), []);

    // #135: bumped when a preview that was hidden while due for pagination is shown again.
    const [shownVersion, setShownVersion] = useState(0);

    useEffect(() => {
        const host = previewHostRef.current;
        const sourceInDOM = hiddenSourceRef.current?.querySelector("#reporte-content") as HTMLElement | null;
        if (!host || !sourceInDOM) return;

        host.innerHTML = "";
        // #135: never paginate without layout; wait until the preview is shown.
        if (isNotRendered(host)) return whenRendered(host, () => setShownVersion((v) => v + 1));

        const contentWpx = Math.round((PAGE_W_MM - MARGIN_L_MM - MARGIN_R_MM) / PX_TO_MM);
        const contentHpx = Math.round((PAGE_H_MM - HEADER_H_MM - FOOTER_H_MM) / PX_TO_MM);

        const makePage = () => {
            const page = document.createElement("div");
            page.style.width = "8.5in";
            page.style.height = "11in";
            page.style.background = "#ffffff";
            page.style.backgroundColor = "#ffffff";
            page.style.boxShadow = "0 0 6px rgba(0,0,0,.2)";
            page.style.margin = "16px auto";
            page.style.position = "relative";
            page.style.overflow = "hidden";

            // Header
            const header = document.createElement("div");
            header.style.position = "absolute";
            header.style.top = "0";
            header.style.left = `${MARGIN_L_MM}mm`;
            header.style.right = `${MARGIN_R_MM}mm`;
            header.style.height = `${HEADER_H_MM}mm`;
            header.style.display = "flex";
            header.style.alignItems = "flex-end";
            header.style.paddingBottom = "4mm";
            header.style.color = LEGACY_LETTERHEAD_COLOR;
            header.style.fontWeight = "bold";
            header.style.fontSize = "8pt";
            header.style.fontFamily = "Arial, sans-serif";
            header.innerHTML = `
                <div>
                  <div>${LEGACY_LETTERHEAD_PHYSICIAN_NAME}</div>
                  <div>${LEGACY_LETTERHEAD_PHYSICIAN_SPECIALTY}</div>
                  <div>${LEGACY_LETTERHEAD_PHYSICIAN_AFFILIATION}</div>
                  <div>${LEGACY_LETTERHEAD_PHYSICIAN_LICENSES}</div>
                </div>
            `;

            // Body
            const body = document.createElement("div");
            body.style.position = "absolute";
            body.style.top = `${HEADER_H_MM}mm`;
            body.style.bottom = `${FOOTER_H_MM}mm`;
            body.style.left = `${MARGIN_L_MM}mm`;
            body.style.right = `${MARGIN_R_MM}mm`;
            body.style.overflow = "hidden";
            body.style.width = `${contentWpx}px`;
            body.style.height = `${contentHpx}px`;
            body.style.paddingTop = "4mm";
            body.style.boxSizing = "border-box";
            body.style.background = "#ffffff";
            body.style.backgroundColor = "#ffffff";
            body.style.fontFamily = "Arial, sans-serif";
            body.style.fontSize = "10pt";
            body.style.color = "#000000";

            // Footer
            const footer = document.createElement("div");
            footer.style.position = "absolute";
            footer.style.bottom = "0";
            footer.style.left = `${MARGIN_L_MM}mm`;
            footer.style.right = `${MARGIN_R_MM}mm`;
            footer.style.height = `${FOOTER_H_MM}mm`;
            footer.style.display = "flex";
            footer.style.alignItems = "center";
            footer.style.justifyContent = "space-between";
            footer.style.color = LEGACY_LETTERHEAD_COLOR;
            footer.style.fontSize = "7pt";
            footer.style.fontFamily = "Arial, sans-serif";
            footer.style.fontWeight = "bold";
            footer.innerHTML = `
                <img
                    src="${LEGACY_LETTERHEAD_LOGO_SRC}"
                    alt="Logo"
                    style="display:block; height: calc(${FOOTER_H_MM}mm - 4mm); width: auto; max-width: 35%; object-fit: contain;"
                />
                <div style="max-width:65%; text-align: right;">
                  ${LEGACY_LETTERHEAD_FOOTER_ADDRESS}<br/>
                  ${LEGACY_LETTERHEAD_FOOTER_CONTACT}
                </div>
            `;

            page.appendChild(header);
            page.appendChild(body);
            page.appendChild(footer);

            // CEL-131-09: the rich-text content rule travels INSIDE the page,
            // not in the document stylesheet, because `use_local_print.ts`
            // clones page elements into a bare iframe and a document-level
            // rule would not survive that copy.
            const richTextStyle = document.createElement("style");
            richTextStyle.textContent = RICH_TEXT_CONTENT_CSS;
            page.appendChild(richTextStyle);

            host.appendChild(page);
            return { page, body };
        };

        const work = sourceInDOM.cloneNode(true) as HTMLElement;
        const nodes = Array.from(work.childNodes);

        const fits = (container: HTMLElement, el: HTMLElement) => {
            container.appendChild(el);
            const ok = container.scrollHeight <= container.clientHeight;
            if (!ok) container.removeChild(el);
            return ok;
        };

        let { body } = makePage();

        nodes.forEach((node) => {
            if (node.nodeType === Node.TEXT_NODE) {
                const span = document.createElement("span");
                span.textContent = node.textContent || "";
                if (!fits(body, span)) {
                    ({ body } = makePage());
                    body.appendChild(span);
                }
                return;
            }

            const elem = node as HTMLElement;
            if (!(elem instanceof HTMLElement)) return;

            const block = elem.cloneNode(true) as HTMLElement;
            if (fits(body, block)) return;

            ({ body } = makePage());
            if (block.scrollHeight <= body.clientHeight) {
                body.appendChild(block);
                return;
            }

            // Split by children
            const shell = block.cloneNode(false) as HTMLElement;
            body.appendChild(shell);
            Array.from(block.childNodes).forEach((child) => {
                const c = child.cloneNode(true) as HTMLElement;
                if (!fits(body, c)) {
                    ({ body } = makePage());
                    body.appendChild(c);
                } else {
                    shell.appendChild(c);
                }
            });
        });
    }, [report, signerLookup, shownVersion]);

    // ---------------------------------------------------------------------------
    // Build content from new ReportTemplateJSON structure
    // ---------------------------------------------------------------------------

    const tmpl = normalizeReportTemplateJSON(report.template ?? { base: {}, sections: {} });
    const contentData = report.report ?? { base: {}, sections: {} };

    // Resolve effective order: content arrays take priority over template arrays (both fall back to Object.keys)
    const { baseOrder, sectionOrder } = resolveDisplayOrder(tmpl, contentData);

    // Signature metadata + signer display (T8). `contentData` is the saved JSON body
    // so it carries the `signature_url` that the backend embeds at sign time.
    const signatureMeta = resolveSignatureMetadata(contentData as { signatureMetadata?: ReportEnvelope["report"]["signatureMetadata"] });
    const signerEntry = report.signed_by
        ? signerLookup?.find((u) => u.id === report.signed_by)
        : undefined;
    const signerDisplay: SignatureBlockSigner | undefined = signerEntry
        ? { full_name: signerEntry.name }
        : undefined;

    // Base header rows: single list in resolved order (predefined + custom interleaved as configured)
    const orderedBaseRows = baseOrder
        .map((k) => {
            const v = tmpl.base[k];
            if (!v?.is_visible) return null;
            const isCustom = (v as { is_custom?: boolean }).is_custom === true;
            if (!PREDEFINED_BASE_KEYS.has(k) && !isCustom) return null;
            return {
                key: k,
                // R3: never print a raw snake_case key. The field's own label
                // wins (administrator customization is respected);
                // `DEFAULT_BASE_FIELDS` covers a predefined key whose stored
                // label is missing or blank.
                label: resolveBaseFieldLabel(k, v),
                value: (contentData.base[k]?.value as string) ?? "",
            };
        })
        .filter((row): row is { key: string; label: string; value: string } => row !== null);

    // Sections in resolved order
    const sections = sectionOrder
        .map((k) => {
            const v = tmpl.sections[k];
            if (!v?.is_visible) return null;
            const savedSection = contentData.sections[k];
            return { key: k, section: v, savedContent: savedSection };
        })
        .filter((row): row is { key: string; section: NonNullable<typeof tmpl.sections[string]>; savedContent: typeof contentData.sections[string] } => row !== null);


    return (
        <div style={style}>
            {/* Hidden source used for pagination */}
            <div
                ref={hiddenSourceRef}
                style={{ position: "fixed", left: "-10000px", top: 0, width: 0, height: 0, overflow: "hidden" }}
                aria-hidden
            >
                <div id="reporte-content" style={{ fontFamily: "Arial, sans-serif", fontSize: "10pt", color: "#000" }}>

                    {/* Base fields in template.base_order */}
                    <div style={{ marginBottom: 12 }}>
                        {orderedBaseRows.map(({ key, label, value }) => (
                            <p key={key} style={{ margin: "2px 0", fontSize: "10pt" }}>
                                <b>{label}:</b>{" "}
                                {value || <em style={{ color: "#888" }}>Sin especificar</em>}
                            </p>
                        ))}
                    </div>

                    <hr style={{ border: "none", borderTop: "1px solid #ccc", margin: "12px 0" }} />

                    {/* Dynamic sections — rendered in section_order; images are inline at their position */}
                    {sections.map(({ key, section, savedContent }) => {
                        const sectionHeader = (
                            <h3 style={{
                                margin: "0 0 6px 0",
                                fontSize: "11pt",
                                fontWeight: 700,
                                color: LEGACY_LETTERHEAD_COLOR,
                                borderBottom: "1px solid #e5e7eb",
                                paddingBottom: 3,
                            }}>
                                {section.label}
                            </h3>
                        );

                        if (section.type === "images") {
                            const images = (
                                savedContent && Array.isArray(savedContent.content)
                                    ? savedContent.content
                                    : []
                            ) as TemplateImageItem[];
                            if (images.length === 0) return null;
                            return (
                                <div key={key} style={{ marginBottom: 14 }}>
                                    <hr style={{ border: "none", borderTop: "1px solid #ccc", margin: "12px 0" }} />
                                    {sectionHeader}
                                    <div style={{
                                        display: "grid",
                                        gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                                        gap: 10,
                                    }}>
                                        {images.map((img, idx) => (
                                            <div key={img.id || idx} style={{
                                                border: "1px solid #e5e7eb",
                                                borderRadius: 6,
                                                overflow: "hidden",
                                                background: "#fff",
                                            }}>
                                                <img
                                                    src={img.url}
                                                    alt={img.caption || `Figura ${idx + 1}`}
                                                    style={{ width: "100%", height: 200, objectFit: "contain", background: "#fafafa", display: "block" }}
                                                    crossOrigin="anonymous"
                                                />
                                                <div style={{ padding: "5px 8px", fontSize: "9pt", borderTop: "1px solid #f0f0f0" }}>
                                                    <b>Figura {idx + 1}.</b>{" "}
                                                    {img.caption && img.caption.trim().length > 0
                                                        ? img.caption
                                                        : <em> </em>}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            );
                        }

                        const rawContent = savedContent
                            ? (savedContent as ReportSectionText).content || ""
                            : "";

                        if (!rawContent) return null;

                        if (section.type === "table") {
                            return (
                                <div key={key} style={{ marginBottom: 14 }}>
                                    {sectionHeader}
                                    <div
                                        style={{ fontSize: "10pt" }}
                                        dangerouslySetInnerHTML={{ __html: markdownTableToHtml(rawContent) }}
                                    />
                                </div>
                            );
                        }

                        return (
                            <div key={key} style={{ marginBottom: 14 }}>
                                {sectionHeader}
                                {/* CEL-131-09: Quill 2 stores bullet AND numbered
                                    lists as one <ol> with `data-list` items, which
                                    only the editor's own stylesheet renders
                                    correctly. `normalizeRichTextForRender` turns
                                    that into semantic <ul>/<ol> so this surface,
                                    the official PDF and the local print copy all
                                    agree with the editor. */}
                                <div
                                    className={RICH_TEXT_CONTENT_CLASS}
                                    style={{ fontSize: "10pt", lineHeight: 1.5 }}
                                    dangerouslySetInnerHTML={{ __html: normalizeRichTextForRender(rawContent) }}
                                />
                            </div>
                        );
                    })}

                    {/* Signature block (T8). Rendered last so the paginator places it after all sections. */}
                    <SignatureBlock
                        signatureMetadata={signatureMeta}
                        signedBy={signerDisplay}
                        signedAt={report.signed_at}
                    />

                </div>
            </div>

            {/* Visible preview pages (populated by the effect) */}
            <div ref={previewHostRef} />
        </div>
    );
});

LegacyReportRendererV1.displayName = "LegacyReportRendererV1";

export default LegacyReportRendererV1;

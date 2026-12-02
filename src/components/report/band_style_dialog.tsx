/**
 * Céluma 1.5 (#97): formatting of one base field, page by page, shared by the template editor
 * (defaults for new reports) and the report editor (overrides of this report).
 *
 * - **Primera página**: the font size of the field's `Label: value` row (bold label, regular value),
 *   for every visible base field, repeated or not. Unconfigured = 10 pt, as every report printed.
 * - **Páginas siguientes** (only while the field repeats): either the band's own compact formatting
 *   (size, bold value, italic, underline; unconfigured = 8 pt) or, opt-in, «Igual que la primera
 *   página», which follows the field's effective page-1 typography as it changes.
 *
 * Every choice has an explicit "inherit" option that names the value and where it comes from
 * ("Heredado: 9 pt (plantilla)"), distinct from choosing the same value explicitly, so resetting is
 * never confused with setting.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import CelumaModal from "../ui/celuma_modal";
import CelumaButton from "../ui/button";
import FloatingCaptionSelect from "../ui/floating_caption_select";
import Panel from "../ui/panel";
import { tokens } from "../design/tokens";
import {
    BAND_STYLE_PROPERTIES,
    BAND_STYLE_PROPERTY_LABELS,
    BAND_STYLE_SIZES_PT,
    describeBandStyleValue,
    isEmptyBandStyle,
    isEmptyFirstPageStyle,
    resolveBandStyle,
    resolveFirstPageStyle,
    type BandStyle,
    type BandStyleProperty,
    type BandStyleSource,
    type FirstPageStyle,
} from "./report_layout";

const INHERIT = "inherit";
const MODE_OWN = "own";
const MODE_MATCH = "match";

const SOURCE_NAMES: Record<BandStyleSource, string> = {
    report: "reporte",
    template: "plantilla",
    default: "predeterminado",
    first_page: "primera página",
};

export interface FieldFormatValue {
    firstPage: FirstPageStyle;
    band: BandStyle;
}

/** Whether the continuation section applies: a repeated predefined field, a predefined field that
 *  does not repeat (now), or a field that can never repeat (custom). */
export type ContinuationState = "repeats" | "not_repeated" | "not_eligible";

export interface BandStyleDialogProps {
    open: boolean;
    /** The field's label, e.g. "Paciente". */
    fieldLabel: string;
    /** A value to show in the previews (synthetic placeholder when the field has none yet). */
    sampleValue?: string;
    /** Where this dialog writes: the template's defaults or this report's overrides. */
    level: "template" | "report";
    /** The explicit values stored at this level. */
    value: FieldFormatValue;
    /** The level below (the captured template defaults when `level` is "report"; nothing for a template). */
    inheritedFrom?: FieldFormatValue;
    continuation: ContinuationState;
    readOnly?: boolean;
    onCancel: () => void;
    onApply: (next: FieldFormatValue) => void;
}

const EMPTY: FieldFormatValue = { firstPage: {}, band: {} };

function SectionHeader({ title, hint, action }: { title: string; hint: string; action?: ReactNode }) {
    return (
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
            <div style={{ minWidth: 0 }}>
                <h4 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: tokens.textPrimary }}>{title}</h4>
                <p style={{ margin: "2px 0 0", fontSize: 12, color: tokens.textSecondary, lineHeight: 1.4 }}>{hint}</p>
            </div>
            {action}
        </div>
    );
}

/** A white "paper" strip that draws the pair the way the document does. */
function PaperSample({ testId, style, label, value, caption }: { testId: string; style: CSSProperties; label: string; value: string; caption: string }) {
    return (
        <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: tokens.textSecondary, marginBottom: 4 }}>{caption}</div>
            <div
                data-testid={testId}
                style={{
                    fontFamily: "Arial, sans-serif",
                    color: "#000",
                    background: "#fff",
                    padding: "6px 8px",
                    borderRadius: 6,
                    border: "1px solid #e5e7eb",
                    lineHeight: 1.25,
                    overflowWrap: "anywhere",
                    ...style,
                }}
            >
                <b>{label}:</b> {value}
            </div>
        </div>
    );
}

export default function BandStyleDialog({
    open,
    fieldLabel,
    sampleValue,
    level,
    value,
    inheritedFrom = EMPTY,
    continuation,
    readOnly = false,
    onCancel,
    onApply,
}: BandStyleDialogProps) {
    const [draft, setDraft] = useState<FieldFormatValue>(value);
    // Start from the stored values each time the dialog opens (callers pass a fresh object per render).
    const wasOpen = useRef(false);
    useEffect(() => {
        if (open && !wasOpen.current) setDraft(value);
        wasOpen.current = open;
    }, [open, value]);

    const sample = sampleValue?.trim() || "Valor de ejemplo";

    // ---- Page 1 ----
    const inheritedFirst = useMemo(() => resolveFirstPageStyle(undefined, inheritedFrom.firstPage), [inheritedFrom]);
    const effectiveFirst = useMemo(() => resolveFirstPageStyle(draft.firstPage, inheritedFrom.firstPage), [draft.firstPage, inheritedFrom]);

    // ---- Pages 2+ ----
    const inheritedBand = useMemo(
        () => resolveBandStyle(undefined, inheritedFrom.band, effectiveFirst.size_pt),
        [inheritedFrom, effectiveFirst.size_pt],
    );
    // What each typographic property inherits while the band uses its own formatting.
    const inheritedOwn = useMemo(
        () => resolveBandStyle(undefined, { ...inheritedFrom.band, match_first_page: undefined }),
        [inheritedFrom],
    );
    const effectiveBand = useMemo(
        () => resolveBandStyle(draft.band, inheritedFrom.band, effectiveFirst.size_pt),
        [draft.band, inheritedFrom, effectiveFirst.size_pt],
    );

    const inheritName = (src: BandStyleSource) => SOURCE_NAMES[src];
    const sizeOptions = BAND_STYLE_SIZES_PT.map((pt) => ({ value: String(pt), label: `${pt} pt` }));

    const modeValue = draft.band.match_first_page === undefined ? INHERIT : draft.band.match_first_page ? MODE_MATCH : MODE_OWN;
    const setMode = (raw: string | undefined) => {
        setDraft((prev) => {
            if (!raw || raw === INHERIT) {
                const { match_first_page: _m, ...rest } = prev.band;
                void _m;
                return { ...prev, band: rest };
            }
            // Following page 1 makes the band's own properties unused, so they are not kept.
            if (raw === MODE_MATCH) return { ...prev, band: { match_first_page: true } };
            const own: BandStyle = prev.band.match_first_page === true ? {} : { ...prev.band };
            return { ...prev, band: { ...own, match_first_page: false } };
        });
    };
    const setBandProp = (prop: BandStyleProperty, raw: string | undefined) => {
        setDraft((prev) => {
            const next: BandStyle = { ...prev.band };
            if (!raw || raw === INHERIT) delete next[prop];
            else if (prop === "size_pt") next.size_pt = Number(raw);
            else next[prop] = raw === "true";
            return { ...prev, band: next };
        });
    };
    const setFirstSize = (raw: string | undefined) => {
        setDraft((prev) => ({ ...prev, firstPage: !raw || raw === INHERIT ? {} : { size_pt: Number(raw) } }));
    };

    const inheritedModeLabel = inheritedBand.matchFirstPage
        ? `Heredado: igual que la primera página (${inheritName(inheritedBand.matchSource)})`
        : `Heredado: formato propio (${inheritName(inheritedBand.matchSource)})`;

    const levelNote = level === "template"
        ? "Valores predeterminados para los reportes nuevos de esta plantilla. Los reportes ya creados conservan los valores que tenían al crearse."
        : "Solo para este reporte. Lo que dejes en «Heredado» sigue la plantilla con la que se creó el reporte.";
    const resetLabel = level === "template" ? "Restablecer predeterminados" : "Restablecer a la plantilla";
    const draftEmpty = isEmptyFirstPageStyle(draft.firstPage) && isEmptyBandStyle(draft.band);

    const s = effectiveBand.style;

    return (
        <CelumaModal
            title={`Formato de ${fieldLabel}`}
            open={open}
            onCancel={onCancel}
            width={720}
            destroyOnClose
            footer={[
                <CelumaButton
                    key="reset"
                    size="small"
                    disabled={readOnly || draftEmpty}
                    onClick={() => setDraft({ firstPage: {}, band: {} })}
                    data-testid="band-style-reset"
                >
                    {resetLabel}
                </CelumaButton>,
                <CelumaButton key="cancel" size="small" danger onClick={onCancel}>Cancelar</CelumaButton>,
                <CelumaButton
                    key="apply"
                    size="small"
                    type="primary"
                    disabled={readOnly}
                    onClick={() => onApply(draft)}
                    data-testid="band-style-apply"
                >
                    Aplicar
                </CelumaButton>,
            ]}
        >
            <div style={{ display: "grid", gap: 16 }}>
                <p style={{ margin: 0, fontSize: 13, color: tokens.textSecondary, lineHeight: 1.45 }}>{levelNote}</p>

                <Panel style={{ padding: 16 }} data-testid="field-format-first-page">
                    <SectionHeader
                        title="Primera página"
                        hint="El campo en los datos generales: etiqueta en negrita y valor normal."
                        action={(
                            <CelumaButton
                                size="xsmall"
                                disabled={readOnly || isEmptyFirstPageStyle(draft.firstPage)}
                                onClick={() => setFirstSize(INHERIT)}
                                data-testid="first-page-reset"
                                aria-label={`Restablecer el tamaño de ${fieldLabel} en la primera página`}
                            >
                                Restablecer
                            </CelumaButton>
                        )}
                    />
                    <FloatingCaptionSelect
                        label="Tamaño"
                        ariaLabel={`Tamaño de ${fieldLabel} en la primera página`}
                        value={draft.firstPage.size_pt === undefined ? INHERIT : String(draft.firstPage.size_pt)}
                        options={[
                            { value: INHERIT, label: `Heredado: ${inheritedFirst.size_pt} pt (${inheritName(inheritedFirst.source)})` },
                            ...sizeOptions,
                        ]}
                        disabled={readOnly}
                        onChange={setFirstSize}
                        data-testid="first-page-size_pt"
                    />
                    <PaperSample
                        testId="first-page-preview"
                        caption="Vista previa (página 1)"
                        style={{ fontSize: `${effectiveFirst.size_pt}pt` }}
                        label={fieldLabel}
                        value={sample}
                    />
                </Panel>

                <Panel style={{ padding: 16 }} data-testid="field-format-continuation">
                    <SectionHeader
                        title="Páginas siguientes"
                        hint="La banda compacta que repite el campo debajo del encabezado, de la página 2 en adelante."
                        action={continuation === "repeats" ? (
                            <CelumaButton
                                size="xsmall"
                                disabled={readOnly || isEmptyBandStyle(draft.band)}
                                onClick={() => setDraft((prev) => ({ ...prev, band: {} }))}
                                data-testid="band-style-section-reset"
                                aria-label={`Restablecer el formato de ${fieldLabel} en páginas siguientes`}
                            >
                                Restablecer
                            </CelumaButton>
                        ) : undefined}
                    />
                    {continuation === "not_eligible" && (
                        <p style={{ margin: 0, fontSize: 13, color: tokens.textSecondary }} data-testid="band-style-not-eligible">
                            Los campos personalizados se imprimen solo en la primera página.
                        </p>
                    )}
                    {continuation === "not_repeated" && (
                        <p style={{ margin: 0, fontSize: 13, color: tokens.textSecondary }} data-testid="band-style-not-repeated">
                            Este campo no se repite. Elige «Página 1 y siguientes» en su fila para configurar
                            aquí cómo se imprime de la página 2 en adelante.
                        </p>
                    )}
                    {continuation === "repeats" && (
                        <div style={{ display: "grid", gap: 12 }}>
                            <FloatingCaptionSelect
                                label="Tipografía"
                                ariaLabel={`Tipografía de ${fieldLabel} en páginas siguientes`}
                                value={modeValue}
                                options={[
                                    { value: INHERIT, label: inheritedModeLabel },
                                    { value: MODE_OWN, label: "Formato propio (compacto, 8 pt predeterminado)" },
                                    { value: MODE_MATCH, label: "Igual que la primera página" },
                                ]}
                                disabled={readOnly}
                                onChange={setMode}
                                data-testid="band-style-mode"
                            />
                            {effectiveBand.matchFirstPage ? (
                                <p style={{ margin: 0, fontSize: 13, color: tokens.textSecondary, lineHeight: 1.45 }} data-testid="band-style-follows">
                                    Sigue la primera página: {effectiveFirst.size_pt} pt, etiqueta en negrita y valor normal.
                                    Si cambias el tamaño de la primera página, la banda cambia con él.
                                </p>
                            ) : (
                                <div className="band-style-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
                                    {BAND_STYLE_PROPERTIES.map((prop) => {
                                        const stored = draft.band[prop];
                                        const inheritLabel = `Heredado: ${describeBandStyleValue(prop, inheritedOwn.style[prop])} (${inheritName(inheritedOwn.source[prop])})`;
                                        const explicit = prop === "size_pt"
                                            ? sizeOptions
                                            : [{ value: "true", label: "Sí" }, { value: "false", label: "No" }];
                                        return (
                                            <FloatingCaptionSelect
                                                key={prop}
                                                label={BAND_STYLE_PROPERTY_LABELS[prop]}
                                                ariaLabel={`${BAND_STYLE_PROPERTY_LABELS[prop]} de ${fieldLabel} en páginas siguientes`}
                                                value={stored === undefined ? INHERIT : String(stored)}
                                                options={[{ value: INHERIT, label: inheritLabel }, ...explicit]}
                                                disabled={readOnly}
                                                onChange={(v) => setBandProp(prop, v)}
                                                data-testid={`band-style-${prop}`}
                                            />
                                        );
                                    })}
                                </div>
                            )}
                            <PaperSample
                                testId="band-style-preview"
                                caption="Vista previa (página 2 y siguientes)"
                                style={{
                                    fontSize: `${s.size_pt}pt`,
                                    fontWeight: s.bold ? "bold" : undefined,
                                    fontStyle: s.italic ? "italic" : undefined,
                                    textDecoration: s.underline ? "underline" : undefined,
                                    borderBottom: "0.5px solid #9ca3af",
                                }}
                                label={fieldLabel}
                                value={sample}
                            />
                        </div>
                    )}
                </Panel>
            </div>
        </CelumaModal>
    );
}

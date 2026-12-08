/**
 * Céluma 1.5 (#97, simplified in #111): formatting of one base field, page by page, shared by the
 * template editor (defaults for new reports) and the report editor (overrides of this report).
 *
 * - **Primera página**: the font size of the field's `Label: value` row (bold label, regular value),
 *   for every visible base field, repeated or not. Built-in default 10 pt.
 * - **Páginas siguientes** (only while the field repeats): exactly two typography choices —
 *   «Compacta (predeterminada)», the band's own size and emphasis (built-in 8 pt, no emphasis), or
 *   «Igual que la primera página», which follows the field's effective page-1 typography as it
 *   changes and hides the compact controls.
 *
 * Every control shows the **effective** value (stored at this level, else inherited from the captured
 * template, else the built-in default). Only built-in defaults carry «(predeterminado)»; an inherited
 * template value is shown plainly, never as a default. There is no "inherit" entry: one
 * **Restablecer** action clears this level (a report goes back to its frozen template, a template to
 * the built-in defaults).
 *
 * Persistence (unchanged contract, ADR 0028 decisions 3 and 10; rules in `field_format_state.ts`): the
 * dialog writes the explicit values of its level only. A control left as it opened keeps exactly what
 * was stored, so applying an untouched dialog returns the stored value itself; a control the user
 * changes is stored explicitly, even when the chosen value equals what the level inherits; only
 * Restablecer clears the level back to inheritance. Choosing «Compacta» stores
 * `match_first_page: false` (wins over a template that follows page 1); choosing «Igual que la
 * primera página» drops the band's own values (unused).
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import CelumaModal from "../ui/celuma_modal";
import CelumaButton from "../ui/button";
import FloatingCaptionSelect from "../ui/floating_caption_select";
import Panel from "../ui/panel";
import { tokens } from "../design/tokens";
import {
    BAND_STYLE_DEFAULTS,
    BAND_STYLE_PROPERTIES,
    BAND_STYLE_PROPERTY_LABELS,
    BAND_STYLE_SIZES_PT,
    FIRST_PAGE_DEFAULT_SIZE_PT,
    firstPageTypography,
    isEmptyBandStyle,
    isEmptyFirstPageStyle,
    type BandStyleProperty,
    type ResolvedBandStyle,
} from "./report_layout";
import {
    EMPTY_FIELD_FORMAT,
    MODE_COMPACT,
    MODE_MATCH,
    TYPOGRAPHY_MODE_LABELS,
    fieldFormatFromState,
    initialFormatState,
    selectFormat,
    type FieldFormatValue,
    type FormatDialogState,
} from "./field_format_state";

export type { FieldFormatValue };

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

const EMPTY = EMPTY_FIELD_FORMAT;

function SectionHeader({ id, title, hint }: { id: string; title: string; hint: string }) {
    return (
        <div style={{ marginBottom: 12 }}>
            <h4 id={id} style={{ margin: 0, fontSize: 14, fontWeight: 700, color: tokens.textPrimary }}>{title}</h4>
            <p style={{ margin: "2px 0 0", fontSize: 12, color: tokens.textSecondary, lineHeight: 1.4 }}>{hint}</p>
        </div>
    );
}

/** A white "paper" strip that draws the pair the way the document does. */
function PaperSample({ testId, style, label, value, caption }: { testId: string; style: CSSProperties; label: string; value: string; caption: ReactNode }) {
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

const sizeOptions = (defaultPt: number) => BAND_STYLE_SIZES_PT.map((pt) => ({
    value: String(pt),
    label: pt === defaultPt ? `${pt} pt (predeterminado)` : `${pt} pt`,
}));

const emphasisOptions = (prop: Exclude<BandStyleProperty, "size_pt">) => [true, false].map((v) => ({
    value: String(v),
    label: `${v ? "Sí" : "No"}${BAND_STYLE_DEFAULTS[prop] === v ? " (predeterminado)" : ""}`,
}));

/** Teal keyboard focus ring for the dialog's buttons (the selects carry the shared field focus). */
const FOCUS_CSS = `
.celuma-field-format-btn.ant-btn:focus-visible {
    outline: 2px solid #1f7a75;
    outline-offset: 2px;
    box-shadow: 0 0 0 4px rgba(73,182,173,.20) !important;
}
`;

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
    const [state, setState] = useState<FormatDialogState>(() => initialFormatState(value, inheritedFrom));
    // Start from the stored values each time the dialog opens (callers pass a fresh object per render).
    const wasOpen = useRef(false);
    useEffect(() => {
        if (open && !wasOpen.current) setState(initialFormatState(value, inheritedFrom));
        wasOpen.current = open;
    }, [open, value, inheritedFrom]);

    const { current } = state;
    const next = useMemo(() => fieldFormatFromState(state), [state]);
    const sample = sampleValue?.trim() || "Valor de ejemplo";
    const update = (patch: Parameters<typeof selectFormat>[1]) => setState((prev) => selectFormat(prev, patch));
    const setOwn = (prop: BandStyleProperty, raw: string | undefined) => {
        if (raw === undefined) return;
        update({ own: { [prop]: prop === "size_pt" ? Number(raw) : raw === "true" } });
    };

    const bandStyle: ResolvedBandStyle = current.mode === MODE_MATCH ? firstPageTypography(current.firstSize) : current.own;
    const nothingStored = isEmptyFirstPageStyle(next.firstPage) && isEmptyBandStyle(next.band);

    const levelNote = level === "template"
        ? "Valores para los reportes nuevos de esta plantilla. Los reportes ya creados no cambian."
        : "Solo para este reporte. Lo que no cambies sigue la plantilla con la que se creó el reporte.";
    const resetName = level === "template"
        ? "Restablecer los valores predeterminados"
        : "Restablecer los valores de la plantilla";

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
                    className="celuma-field-format-btn"
                    disabled={readOnly || nothingStored}
                    onClick={() => setState(initialFormatState(EMPTY, inheritedFrom))}
                    aria-label={resetName}
                    title={resetName}
                    data-testid="band-style-reset"
                >
                    Restablecer
                </CelumaButton>,
                <CelumaButton key="cancel" size="small" danger className="celuma-field-format-btn" onClick={onCancel}>Cancelar</CelumaButton>,
                <CelumaButton
                    key="apply"
                    size="small"
                    type="primary"
                    className="celuma-field-format-btn"
                    disabled={readOnly}
                    onClick={() => onApply(next)}
                    data-testid="band-style-apply"
                >
                    Aplicar
                </CelumaButton>,
            ]}
        >
            <style>{FOCUS_CSS}</style>
            <div style={{ display: "grid", gap: 16 }}>
                <p style={{ margin: 0, fontSize: 13, color: tokens.textSecondary, lineHeight: 1.45 }}>{levelNote}</p>

                <Panel style={{ padding: 16 }} data-testid="field-format-first-page">
                    <section aria-labelledby="field-format-first-page-title">
                        <SectionHeader id="field-format-first-page-title" title="Primera página" hint="En los datos generales, con la etiqueta en negrita." />
                        <FloatingCaptionSelect
                            label="Tamaño"
                            ariaLabel={`Tamaño de ${fieldLabel} en la primera página`}
                            value={String(current.firstSize)}
                            options={sizeOptions(FIRST_PAGE_DEFAULT_SIZE_PT)}
                            allowClear={false}
                            disabled={readOnly}
                            onChange={(v) => { if (v !== undefined) update({ firstSize: Number(v) }); }}
                            data-testid="first-page-size_pt"
                        />
                        <PaperSample
                            testId="first-page-preview"
                            caption="Vista previa (página 1)"
                            style={{ fontSize: `${current.firstSize}pt` }}
                            label={fieldLabel}
                            value={sample}
                        />
                    </section>
                </Panel>

                <Panel style={{ padding: 16 }} data-testid="field-format-continuation">
                    <section aria-labelledby="field-format-continuation-title">
                        <SectionHeader id="field-format-continuation-title" title="Páginas siguientes" hint="Se repite debajo del encabezado desde la página 2." />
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
                                    value={current.mode}
                                    options={[
                                        { value: MODE_COMPACT, label: TYPOGRAPHY_MODE_LABELS.compact },
                                        { value: MODE_MATCH, label: TYPOGRAPHY_MODE_LABELS.match },
                                    ]}
                                    allowClear={false}
                                    disabled={readOnly}
                                    onChange={(v) => { if (v === MODE_COMPACT || v === MODE_MATCH) update({ mode: v }); }}
                                    data-testid="band-style-mode"
                                />
                                {current.mode === MODE_MATCH ? (
                                    <p style={{ margin: 0, fontSize: 13, color: tokens.textSecondary, lineHeight: 1.45 }} data-testid="band-style-follows">
                                        Usa la tipografía de la primera página ({current.firstSize} pt) y cambia con ella.
                                    </p>
                                ) : (
                                    <div className="band-style-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
                                        {BAND_STYLE_PROPERTIES.map((prop) => (
                                            <FloatingCaptionSelect
                                                key={prop}
                                                label={BAND_STYLE_PROPERTY_LABELS[prop]}
                                                ariaLabel={`${BAND_STYLE_PROPERTY_LABELS[prop]} de ${fieldLabel} en páginas siguientes`}
                                                value={String(current.own[prop])}
                                                options={prop === "size_pt" ? sizeOptions(BAND_STYLE_DEFAULTS.size_pt) : emphasisOptions(prop)}
                                                allowClear={false}
                                                disabled={readOnly}
                                                onChange={(v) => setOwn(prop, v)}
                                                data-testid={`band-style-${prop}`}
                                            />
                                        ))}
                                    </div>
                                )}
                                <PaperSample
                                    testId="band-style-preview"
                                    caption="Vista previa (página 2 y siguientes)"
                                    style={{
                                        fontSize: `${bandStyle.size_pt}pt`,
                                        fontWeight: bandStyle.bold ? "bold" : undefined,
                                        fontStyle: bandStyle.italic ? "italic" : undefined,
                                        textDecoration: bandStyle.underline ? "underline" : undefined,
                                        borderBottom: "0.5px solid #9ca3af",
                                    }}
                                    label={fieldLabel}
                                    value={sample}
                                />
                            </div>
                        )}
                    </section>
                </Panel>
            </div>
        </CelumaModal>
    );
}

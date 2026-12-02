/**
 * Céluma 1.5 (#97): formatting of one repeated field in the continuation band (pages 2+), shared by
 * the template editor (defaults for new reports) and the report editor (overrides of this report).
 *
 * Every property has an explicit "inherit" choice that names the value and where it comes from
 * ("Heredado: 9 pt (plantilla)"), distinct from choosing the same value explicitly, so resetting a
 * property is never confused with setting it. Size applies to the label/value pair; *Negrita* makes
 * the value bold as well (the label is always bold); italic and underline apply to the pair.
 */
import { useEffect, useMemo, useRef, useState } from "react";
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
    resolveBandStyle,
    type BandStyle,
    type BandStyleProperty,
    type BandStyleSource,
} from "./report_layout";

const INHERIT = "inherit";

const SOURCE_NAMES: Record<BandStyleSource, string> = {
    report: "reporte",
    template: "plantilla",
    default: "predeterminado",
};

export interface BandStyleDialogProps {
    open: boolean;
    /** The field's label, e.g. "Paciente". */
    fieldLabel: string;
    /** A value to show in the preview (synthetic placeholder when the field has none yet). */
    sampleValue?: string;
    /** Where this dialog writes: the template's defaults or this report's overrides. */
    level: "template" | "report";
    /** The explicit values stored at this level. */
    value: BandStyle;
    /** The level below (the captured template default when `level` is "report"; nothing for a template). */
    inheritedFrom?: BandStyle;
    readOnly?: boolean;
    onCancel: () => void;
    onApply: (next: BandStyle) => void;
}

export default function BandStyleDialog({
    open,
    fieldLabel,
    sampleValue,
    level,
    value,
    inheritedFrom,
    readOnly = false,
    onCancel,
    onApply,
}: BandStyleDialogProps) {
    const [draft, setDraft] = useState<BandStyle>(value);
    // Start from the stored values each time the dialog opens (callers pass a fresh object per render).
    const wasOpen = useRef(false);
    useEffect(() => {
        if (open && !wasOpen.current) setDraft(value);
        wasOpen.current = open;
    }, [open, value]);

    // What each property would be if this level set nothing.
    const inherited = useMemo(() => resolveBandStyle(undefined, inheritedFrom), [inheritedFrom]);
    const effective = useMemo(() => resolveBandStyle(draft, inheritedFrom), [draft, inheritedFrom]);

    const optionsFor = (prop: BandStyleProperty) => {
        const inheritLabel = `Heredado: ${describeBandStyleValue(prop, inherited.style[prop])} (${SOURCE_NAMES[inherited.source[prop]]})`;
        const explicit = prop === "size_pt"
            ? BAND_STYLE_SIZES_PT.map((pt) => ({ value: String(pt), label: `${pt} pt` }))
            : [{ value: "true", label: "Sí" }, { value: "false", label: "No" }];
        return [{ value: INHERIT, label: inheritLabel }, ...explicit];
    };

    const setProp = (prop: BandStyleProperty, raw: string | undefined) => {
        setDraft((prev) => {
            const next: BandStyle = { ...prev };
            if (!raw || raw === INHERIT) delete next[prop];
            else if (prop === "size_pt") next.size_pt = Number(raw);
            else next[prop] = raw === "true";
            return next;
        });
    };

    const s = effective.style;
    const title = `Formato en páginas siguientes — ${fieldLabel}`;
    const levelNote = level === "template"
        ? "Valores predeterminados para los reportes nuevos de esta plantilla. Los reportes ya creados conservan los valores que tenían al crearse."
        : "Solo para este reporte. Lo que dejes en «Heredado» sigue los valores de la plantilla con la que se creó el reporte.";

    return (
        <CelumaModal
            title={title}
            open={open}
            onCancel={onCancel}
            width={680}
            destroyOnClose
            footer={[
                <CelumaButton
                    key="reset"
                    size="small"
                    disabled={readOnly || isEmptyBandStyle(draft)}
                    onClick={() => setDraft({})}
                    data-testid="band-style-reset"
                >
                    {level === "template" ? "Restablecer predeterminados" : "Restablecer a la plantilla"}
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
                <p style={{ margin: 0, fontSize: 13, color: tokens.textSecondary, lineHeight: 1.45 }}>
                    {levelNote} La primera página no cambia: el campo se imprime ahí con su formato habitual.
                </p>
                <div className="band-style-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
                    {BAND_STYLE_PROPERTIES.map((prop) => {
                        const stored = draft[prop];
                        return (
                            <FloatingCaptionSelect
                                key={prop}
                                label={BAND_STYLE_PROPERTY_LABELS[prop]}
                                ariaLabel={`${BAND_STYLE_PROPERTY_LABELS[prop]} de ${fieldLabel} en páginas siguientes`}
                                value={stored === undefined ? INHERIT : String(stored)}
                                options={optionsFor(prop)}
                                disabled={readOnly}
                                onChange={(v) => setProp(prop, v)}
                                data-testid={`band-style-${prop}`}
                            />
                        );
                    })}
                </div>
                <Panel style={{ padding: 12 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: tokens.textSecondary, marginBottom: 6 }}>
                        Vista previa (página 2 y siguientes)
                    </div>
                    <div
                        data-testid="band-style-preview"
                        style={{
                            fontFamily: "Arial, sans-serif",
                            color: "#000",
                            background: "#fff",
                            padding: "6px 8px",
                            borderRadius: 6,
                            borderBottom: "0.5px solid #9ca3af",
                            fontSize: `${s.size_pt}pt`,
                            lineHeight: 1.25,
                            fontWeight: s.bold ? "bold" : undefined,
                            fontStyle: s.italic ? "italic" : undefined,
                            textDecoration: s.underline ? "underline" : undefined,
                            overflowWrap: "anywhere",
                        }}
                    >
                        <b>{fieldLabel}:</b> {sampleValue?.trim() || "Valor de ejemplo"}
                    </div>
                </Panel>
            </div>
        </CelumaModal>
    );
}

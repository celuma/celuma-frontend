/**
 * Céluma 1.5 (#97): the report editor's "Estructura del reporte" panel.
 *
 * Everything here belongs to THIS report (its body's order arrays and `report_layout` block): the
 * template and other reports never change. Rows reuse the template editor's sortable list (drag
 * handle plus "Subir"/"Bajar" buttons that keep keyboard focus on the moved row). Only items the
 * report added can be removed; template items can be reordered, every field can have its page-1
 * size set, and eligible predefined fields can have their repetition and continuation-band
 * formatting set or reset (one "Formato" dialog, page by page).
 *
 * Row controls share one 30 px family (repetition `PillSelect`, the `ActionButtonPanel` with
 * "Formato"/"Quitar", and the list's "Subir"/"Bajar" pill) and wrap together as one cluster.
 */
import { useState } from "react";
import { DeleteOutlined, DownOutlined, FontSizeOutlined, PlusOutlined, RightOutlined } from "@ant-design/icons";
import type { ActionButtonItem } from "../ui/action_button_panel";
import CelumaSortableList from "../ui/celuma_sortable_list";
import ActionButtonPanel from "../ui/action_button_panel";
import CelumaButton from "../ui/button";
import CelumaModal from "../ui/celuma_modal";
import FloatingCaptionInput from "../ui/floating_caption_input";
import FloatingCaptionSelect from "../ui/floating_caption_select";
import PillSelect from "../ui/pill_select";
import SectionTitle from "../ui/section_title";
import { tokens } from "../design/tokens";
import {
    ADDED_SECTION_TYPES,
    MAX_ADDED_LABEL_LENGTH,
    isEmptyBandStyle,
    isEmptyFirstPageStyle,
    summarizeFieldFormat,
    type AddedBaseFieldType,
    type AddedSectionType,
    BAND_LAYOUT_LABELS,
    type BandLayout,
    type BandStyle,
    type FirstPageStyle,
} from "./report_layout";

export interface StructureBaseRow {
    key: string;
    label: string;
    kind: "predefined" | "custom";
    /** "report" = added by this report (removable). */
    origin: "template" | "report";
    /** A visible predefined field: may repeat on pages 2+. */
    repeatEligible: boolean;
    /** The captured template's choice. */
    templateRepeats: boolean;
    /** This report's explicit choice; undefined = follow the template. */
    repeatOverride?: boolean;
    bandStyle: BandStyle;
    /** This report's page-1 size override (any visible field). */
    firstPageStyle: FirstPageStyle;
}

export interface StructureSectionRow {
    key: string;
    label: string;
    type: string;
    origin: "template" | "report";
}

const SECTION_TYPE_LABELS: Record<string, string> = {
    text: "Texto",
    numeric: "Numérico",
    richtext: "Texto enriquecido",
    table: "Tabla",
    images: "Imágenes",
};

const ORIGIN_CHIP: React.CSSProperties = {
    background: tokens.secondaryTint,
    color: "#b4473f",
    fontSize: 11,
    fontWeight: 600,
    padding: "3px 10px",
    borderRadius: 999,
    lineHeight: 1.4,
    whiteSpace: "nowrap",
};
const TYPE_CHIP: React.CSSProperties = {
    background: `${tokens.primary}14`,
    color: "#1f7a75",
    fontSize: 11,
    fontWeight: 600,
    padding: "3px 10px",
    borderRadius: 999,
    lineHeight: 1.4,
    whiteSpace: "nowrap",
};

const ROW_LABEL: React.CSSProperties = {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    flex: "1 1 160px",
    minWidth: 0,
};
/** The row's choices and actions: one right-aligned cluster that moves below the label as a unit. */
const ROW_CONTROLS: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    flexWrap: "wrap",
    rowGap: 6,
    marginLeft: "auto",
};

type RepeatChoice = "inherit" | "on" | "off";

export interface ReportStructurePanelProps {
    readOnly: boolean;
    /** How many choices this report makes on top of its template (order, additions, repetition, format). */
    customizationCount: number;
    baseRows: StructureBaseRow[];
    sectionRows: StructureSectionRow[];
    addablePredefined: { key: string; label: string }[];
    canAddBase: boolean;
    canAddSection: boolean;
    onReorderBase: (keys: string[]) => void;
    onReorderSections: (keys: string[]) => void;
    onSetRepeat: (key: string, choice: boolean | undefined) => void;
    /** Opens the field's "Formato" dialog (page 1 + pages 2+). */
    onEditFormat: (key: string) => void;
    /** The frozen template's band layout (resolved: its value or "continuous"). */
    templateBandLayout: BandLayout;
    /** This report's band layout; undefined = the template's. */
    bandLayoutOverride?: BandLayout;
    onSetBandLayout: (layout: BandLayout | undefined) => void;
    onAddPredefined: (key: string) => void;
    onAddCustomBase: (label: string, type: AddedBaseFieldType) => void;
    onAddSection: (label: string, type: AddedSectionType) => void;
    onRemoveBase: (key: string) => void;
    onRemoveSection: (key: string) => void;
}

const CUSTOM_OPTION = "__custom__";

export default function ReportStructurePanel(props: ReportStructurePanelProps) {
    const {
        readOnly, customizationCount, baseRows, sectionRows, addablePredefined, canAddBase, canAddSection,
        onReorderBase, onReorderSections, onSetRepeat, onEditFormat,
        templateBandLayout, bandLayoutOverride, onSetBandLayout,
        onAddPredefined, onAddCustomBase, onAddSection, onRemoveBase, onRemoveSection,
    } = props;

    // Collapsed by default: the panel repeats every field label, and most reports keep the template's
    // structure. The summary line says whether this report customizes anything.
    const [expanded, setExpanded] = useState(false);
    const [fieldModal, setFieldModal] = useState(false);
    const [fieldChoice, setFieldChoice] = useState<string>(CUSTOM_OPTION);
    const [fieldLabel, setFieldLabel] = useState("");
    const [fieldType, setFieldType] = useState<AddedBaseFieldType>("text");
    const [sectionModal, setSectionModal] = useState(false);
    const [sectionLabel, setSectionLabel] = useState("");
    const [sectionType, setSectionType] = useState<AddedSectionType>("richtext");
    const [labelError, setLabelError] = useState<string | undefined>(undefined);

    const openFieldModal = () => {
        setFieldChoice(addablePredefined[0]?.key ?? CUSTOM_OPTION);
        setFieldLabel("");
        setFieldType("text");
        setLabelError(undefined);
        setFieldModal(true);
    };
    const openSectionModal = () => {
        setSectionLabel("");
        setSectionType("richtext");
        setLabelError(undefined);
        setSectionModal(true);
    };
    const validLabel = (raw: string): string | null => {
        const trimmed = raw.trim();
        if (!trimmed) { setLabelError("Escribe un nombre."); return null; }
        if (trimmed.length > MAX_ADDED_LABEL_LENGTH) { setLabelError(`Usa como máximo ${MAX_ADDED_LABEL_LENGTH} caracteres.`); return null; }
        return trimmed;
    };

    const repeatValue = (row: StructureBaseRow): RepeatChoice =>
        row.repeatOverride === undefined ? "inherit" : row.repeatOverride ? "on" : "off";

    return (
        <section aria-labelledby="report-structure-title" data-testid="report-structure-panel">
            <SectionTitle
                style={{ marginBottom: 4 }}
                extra={(
                    <CelumaButton
                        size="xsmall"
                        icon={expanded ? <DownOutlined /> : <RightOutlined />}
                        aria-expanded={expanded}
                        aria-controls="report-structure-body"
                        data-testid="report-structure-toggle"
                        onClick={() => setExpanded((v) => !v)}
                    >
                        {expanded ? "Ocultar" : readOnly ? "Ver estructura" : "Personalizar estructura"}
                    </CelumaButton>
                )}
            >
                <span id="report-structure-title">Estructura del reporte</span>
            </SectionTitle>
            <p style={{ margin: "0 0 12px", fontSize: 13, color: tokens.textSecondary, lineHeight: 1.45 }} data-testid="report-structure-summary">
                {customizationCount === 0
                    ? "Este reporte sigue el orden, los campos y el formato de su plantilla."
                    : `Este reporte tiene ${customizationCount === 1 ? "1 ajuste propio" : `${customizationCount} ajustes propios`} sobre su plantilla.`}
                {" "}Los cambios aplican solo a este reporte; la plantilla y los demás reportes no cambian.
            </p>
            {expanded && (
            <div id="report-structure-body">

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, margin: "4px 0 8px" }}>
                <h4 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: tokens.textPrimary }}>Datos generales</h4>
                {!readOnly && (
                    <CelumaButton size="xsmall" icon={<PlusOutlined />} disabled={!canAddBase} onClick={openFieldModal}>
                        Agregar campo
                    </CelumaButton>
                )}
            </div>
            <CelumaSortableList
                items={baseRows}
                disabled={readOnly}
                gap={6}
                moveLabel={(row) => `el campo ${row.label}`}
                onReorder={(rows) => onReorderBase(rows.map((r) => r.key))}
                renderItem={(row) => {
                    const summary = summarizeFieldFormat(row.firstPageStyle, row.bandStyle);
                    const customized = !isEmptyFirstPageStyle(row.firstPageStyle) || !isEmptyBandStyle(row.bandStyle);
                    const actions: ActionButtonItem[] = [{
                        icon: <FontSizeOutlined />,
                        label: "Formato",
                        tooltip: summary
                            ? `Formato propio de este reporte: ${summary}`
                            : "Tamaño en la primera página y formato en páginas siguientes",
                        ariaLabel: `Formato de ${row.label}${summary ? `: ${summary}` : ""}`,
                        active: customized,
                        onClick: () => onEditFormat(row.key),
                    }];
                    if (!readOnly && row.origin === "report") {
                        actions.push({
                            icon: <DeleteOutlined />,
                            tooltip: "Quitar de este reporte",
                            ariaLabel: `Quitar el campo ${row.label} de este reporte`,
                            danger: true,
                            onClick: () => onRemoveBase(row.key),
                        });
                    }
                    return (
                        <div data-testid={`structure-base-${row.key}`} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                            <span style={ROW_LABEL}>
                                <span style={{ fontWeight: 600, color: tokens.textPrimary, wordBreak: "break-word" }}>{row.label}</span>
                                {row.kind === "custom" && <span style={TYPE_CHIP}>Personalizado</span>}
                                {row.origin === "report" && <span style={ORIGIN_CHIP}>Agregado en este reporte</span>}
                            </span>
                            {/* Choices and actions wrap together, so a narrow row never strands one
                                of them on its own line. */}
                            <span style={ROW_CONTROLS}>
                                {row.repeatEligible && (
                                    <PillSelect<RepeatChoice>
                                        value={repeatValue(row)}
                                        disabled={readOnly}
                                        minWidth={150}
                                        ariaLabel={`Repetición de ${row.label}`}
                                        data-testid={`structure-repeat-${row.key}`}
                                        onChange={(v) => onSetRepeat(row.key, v === "inherit" ? undefined : v === "on")}
                                        options={[
                                            {
                                                value: "inherit",
                                                label: `Según plantilla: ${row.templateRepeats ? "página 1 y siguientes" : "solo página 1"}`,
                                                selectedLabel: `Plantilla: ${row.templateRepeats ? "pág. 1 y siguientes" : "solo pág. 1"}`,
                                            },
                                            { value: "on", label: "Página 1 y siguientes" },
                                            { value: "off", label: "Solo página 1" },
                                        ]}
                                    />
                                )}
                                <ActionButtonPanel size="xsmall" actions={actions} />
                            </span>
                        </div>
                    );
                }}
            />

            {/* One layout for the whole continuation band of this report (#97). */}
            <div
                data-testid="structure-band-layout-row"
                style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, margin: "10px 0 0", padding: "10px 14px", border: "2px solid #e5e7eb", borderRadius: tokens.radius, background: "#fafbfc" }}
            >
                <span style={{ minWidth: 0, flex: "1 1 200px" }}>
                    <span style={{ display: "block", fontWeight: 600, color: tokens.textPrimary }}>Banda de páginas siguientes</span>
                    <span style={{ display: "block", fontSize: 12, color: tokens.textSecondary, lineHeight: 1.4 }}>
                        Campos repetidos seguidos (Continuo) o uno por línea (Por líneas).
                    </span>
                </span>
                <PillSelect<"inherit" | BandLayout>
                    value={bandLayoutOverride ?? "inherit"}
                    disabled={readOnly}
                    minWidth={150}
                    ariaLabel="Disposición de la banda de páginas siguientes"
                    data-testid="structure-band-layout"
                    onChange={(v) => onSetBandLayout(v === "inherit" ? undefined : v)}
                    options={[
                        {
                            value: "inherit",
                            label: `Según plantilla: ${BAND_LAYOUT_LABELS[templateBandLayout]}`,
                            selectedLabel: `Plantilla: ${BAND_LAYOUT_LABELS[templateBandLayout]}`,
                        },
                        { value: "continuous", label: BAND_LAYOUT_LABELS.continuous },
                        { value: "lines", label: BAND_LAYOUT_LABELS.lines },
                    ]}
                />
            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, margin: "16px 0 8px" }}>
                <h4 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: tokens.textPrimary }}>Secciones</h4>
                {!readOnly && (
                    <CelumaButton size="xsmall" icon={<PlusOutlined />} disabled={!canAddSection} onClick={openSectionModal}>
                        Agregar sección
                    </CelumaButton>
                )}
            </div>
            <CelumaSortableList
                items={sectionRows}
                disabled={readOnly}
                gap={6}
                moveLabel={(row) => `la sección ${row.label}`}
                onReorder={(rows) => onReorderSections(rows.map((r) => r.key))}
                renderItem={(row) => (
                    <div data-testid={`structure-section-${row.key}`} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                        <span style={ROW_LABEL}>
                            <span style={{ fontWeight: 600, color: tokens.textPrimary, wordBreak: "break-word" }}>{row.label}</span>
                            <span style={TYPE_CHIP}>{SECTION_TYPE_LABELS[row.type] ?? row.type}</span>
                            {row.origin === "report" && <span style={ORIGIN_CHIP}>Agregada en este reporte</span>}
                        </span>
                        {!readOnly && row.origin === "report" && (
                            <ActionButtonPanel
                                size="xsmall"
                                actions={[{
                                    icon: <DeleteOutlined />,
                                    tooltip: "Quitar de este reporte",
                                    ariaLabel: `Quitar la sección ${row.label} de este reporte`,
                                    danger: true,
                                    onClick: () => onRemoveSection(row.key),
                                }]}
                            />
                        )}
                    </div>
                )}
            />
            </div>
            )}

            <CelumaModal
                title="Agregar campo a este reporte"
                open={fieldModal}
                onCancel={() => setFieldModal(false)}
                width={520}
                destroyOnClose
                footer={[
                    <CelumaButton key="cancel" size="small" danger onClick={() => setFieldModal(false)}>Cancelar</CelumaButton>,
                    <CelumaButton
                        key="add"
                        size="small"
                        type="primary"
                        data-testid="structure-add-field-confirm"
                        onClick={() => {
                            if (fieldChoice !== CUSTOM_OPTION) {
                                onAddPredefined(fieldChoice);
                                setFieldModal(false);
                                return;
                            }
                            const label = validLabel(fieldLabel);
                            if (!label) return;
                            onAddCustomBase(label, fieldType);
                            setFieldModal(false);
                        }}
                    >
                        Agregar
                    </CelumaButton>,
                ]}
            >
                <div style={{ display: "grid", gap: 14 }}>
                    <FloatingCaptionSelect
                        label="Campo"
                        value={fieldChoice}
                        onChange={(v) => setFieldChoice(v ?? CUSTOM_OPTION)}
                        data-testid="structure-add-field-choice"
                        options={[
                            ...addablePredefined.map((f) => ({ value: f.key, label: `${f.label} (del sistema)` })),
                            { value: CUSTOM_OPTION, label: "Campo personalizado" },
                        ]}
                    />
                    {fieldChoice === CUSTOM_OPTION ? (
                        <>
                            <FloatingCaptionInput
                                label="Nombre del campo"
                                requiredMark
                                value={fieldLabel}
                                maxLength={MAX_ADDED_LABEL_LENGTH}
                                error={labelError}
                                onChange={(e) => { setFieldLabel(e.target.value); setLabelError(undefined); }}
                                data-testid="structure-add-field-label"
                            />
                            <FloatingCaptionSelect
                                label="Tipo"
                                value={fieldType}
                                onChange={(v) => setFieldType((v as AddedBaseFieldType) ?? "text")}
                                options={[{ value: "text", label: "Texto" }, { value: "numeric", label: "Numérico" }]}
                            />
                        </>
                    ) : (
                        <p style={{ margin: 0, fontSize: 13, color: tokens.textSecondary }}>
                            Su valor lo llena Céluma con los datos de la orden; no se escribe a mano.
                        </p>
                    )}
                </div>
            </CelumaModal>

            <CelumaModal
                title="Agregar sección a este reporte"
                open={sectionModal}
                onCancel={() => setSectionModal(false)}
                width={520}
                destroyOnClose
                footer={[
                    <CelumaButton key="cancel" size="small" danger onClick={() => setSectionModal(false)}>Cancelar</CelumaButton>,
                    <CelumaButton
                        key="add"
                        size="small"
                        type="primary"
                        data-testid="structure-add-section-confirm"
                        onClick={() => {
                            const label = validLabel(sectionLabel);
                            if (!label) return;
                            onAddSection(label, sectionType);
                            setSectionModal(false);
                        }}
                    >
                        Agregar
                    </CelumaButton>,
                ]}
            >
                <div style={{ display: "grid", gap: 14 }}>
                    <FloatingCaptionInput
                        label="Nombre de la sección"
                        requiredMark
                        value={sectionLabel}
                        maxLength={MAX_ADDED_LABEL_LENGTH}
                        error={labelError}
                        onChange={(e) => { setSectionLabel(e.target.value); setLabelError(undefined); }}
                        data-testid="structure-add-section-label"
                    />
                    <FloatingCaptionSelect
                        label="Tipo"
                        value={sectionType}
                        onChange={(v) => setSectionType((v as AddedSectionType) ?? "richtext")}
                        options={ADDED_SECTION_TYPES.map((t) => ({ value: t, label: SECTION_TYPE_LABELS[t] }))}
                    />
                </div>
            </CelumaModal>
        </section>
    );
}

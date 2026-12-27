/* eslint-disable react-refresh/only-export-components */
import React from "react";
import { Avatar } from "antd";
import { 
    ExperimentOutlined,
    MedicineBoxOutlined,
    SkinOutlined,
    HeartOutlined,
    EyeOutlined,
    InboxOutlined,
    FileTextOutlined,
} from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import { UNTYPED_LABEL, type SampleTypeRef } from "../../models/sample_type";
import { ORDER_STATUS_CONFIG, SAMPLE_STATE_CONFIG, REPORT_STATUS_CONFIG, INVOICE_STATUS_CONFIG, LABEL_COLORS, NEXT_STEP_CONFIG } from "./status_configs";

// Re-export utility functions from comment_utils for consistency
export { getInitials, getAvatarColor } from "../comments/comment_utils";

// Sample type configuration with icons and colors
export const SAMPLE_TYPE_CONFIG: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
    "BIOPSIA": { icon: <SkinOutlined />, color: "#8b5cf6", label: "Biopsia" },
    "CITOLOGIA": { icon: <EyeOutlined />, color: "#ec4899", label: "Citología" },
    "TEJIDO": { icon: <HeartOutlined />, color: "#ef4444", label: "Tejido" },
    "SANGRE": { icon: <MedicineBoxOutlined />, color: "#dc2626", label: "Sangre" },
    "LIQUIDO": { icon: <ExperimentOutlined />, color: "#3b82f6", label: "Líquido" },
    "ORINA": { icon: <ExperimentOutlined />, color: "#f59e0b", label: "Orina" },
    "DEFAULT": { icon: <ExperimentOutlined />, color: "#49b6ad", label: "Muestra" },
};

/**
 * Icon/colour for a sample type, chosen by keyword from the catalog entry's
 * NAME (the catalog is tenant-defined, so any name may appear; unknown names
 * get the default look). The visible text is `sampleTypeLabel`, never this
 * config's `label`.
 */
export const getSampleTypeConfig = (type: string) => {
    // Accent-insensitive: catalog names are free text ("Citología").
    const upperType = (type ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
    for (const [key, config] of Object.entries(SAMPLE_TYPE_CONFIG)) {
        if (key !== "DEFAULT" && upperType.includes(key)) {
            return config;
        }
    }
    return SAMPLE_TYPE_CONFIG.DEFAULT;
};

/**
 * Text for a sample's type: the catalog name, "Sin tipo" for a legacy sample
 * without one (Céluma 1.4, #17), with "(inactivo)" for a deactivated type that
 * the sample still references and "(eliminado)" for one removed from the
 * catalog (Céluma 1.5, #94).
 */
export const sampleTypeLabel = (sampleType: SampleTypeRef | null | undefined): string => {
    if (!sampleType) return UNTYPED_LABEL;
    if (sampleType.is_removed) return `${sampleType.name} (eliminado)`;
    return sampleType.is_active ? sampleType.name : `${sampleType.name} (inactivo)`;
};

/**
 * Component for rendering sample type badge with icon and label
 */
export const SampleTypeBadge: React.FC<{ sampleType: SampleTypeRef | null | undefined }> = ({ sampleType }) => {
    const config = getSampleTypeConfig(sampleType?.name ?? "");
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Avatar
                size={24}
                icon={config.icon}
                style={{ 
                    backgroundColor: config.color, 
                    fontSize: 12,
                    flexShrink: 0
                }}
            />
            <span style={{ fontWeight: 500, color: sampleType ? undefined : "#9ca3af" }}>{sampleTypeLabel(sampleType)}</span>
        </div>
    );
};

// Item type configuration for worklist items
export const ITEM_TYPE_CONFIG: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
    "lab_order": { icon: <InboxOutlined />, color: "#49b6ad", label: "Orden" },
    "sample": { icon: <ExperimentOutlined />, color: "#3b82f6", label: "Muestra" },
    "report": { icon: <FileTextOutlined />, color: "#8b5cf6", label: "Reporte" },
    "DEFAULT": { icon: <FileTextOutlined />, color: "#6b7280", label: "Elemento" },
};

/**
 * Gets the item type configuration based on the type string
 */
export const getItemTypeConfig = (type: string) => {
    const lowerType = type?.toLowerCase() || "";
    return ITEM_TYPE_CONFIG[lowerType] || ITEM_TYPE_CONFIG.DEFAULT;
};

/**
 * Component for rendering item type badge with icon and label (for worklist)
 */
export const ItemTypeBadge: React.FC<{ type: string }> = ({ type }) => {
    const config = getItemTypeConfig(type);
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Avatar
                size={24}
                icon={config.icon}
                style={{ 
                    backgroundColor: config.color, 
                    fontSize: 12,
                    flexShrink: 0
                }}
            />
            <span style={{ fontWeight: 500 }}>{config.label}</span>
        </div>
    );
};

/**
 * Formats a date string to display only date (without time)
 * @param dateString ISO date string or null
 * @returns Formatted date (DD/MM/YYYY) or "—" if null
 */
export const formatDateOnly = (dateString: string | null | undefined): string => {
    if (!dateString) return "—";
    try {
        const date = new Date(dateString);
        const day = String(date.getDate()).padStart(2, '0');
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const year = date.getFullYear();
        return `${day}/${month}/${year}`;
    } catch {
        return "—";
    }
};

/**
 * Renders a date cell with only date (no time)
 */
export const renderDateCell = (dateString: string | null | undefined) => {
    return formatDateOnly(dateString);
};

/**
 * Renders a code with optional subtext (e.g., "Sample Code" with "Order: XXX" below)
 */
export const renderCodeWithSubtext = (
    code: string,
    subtext?: string,
    subtextLink?: string,
    onSubtextClick?: () => void
) => {
    return (
        <div>
            <div style={{ fontWeight: 600 }}>{code}</div>
            {subtext && (
                <div 
                    style={{ 
                        fontSize: 11, 
                        color: "#888",
                        cursor: subtextLink || onSubtextClick ? "pointer" : "default",
                    }}
                    onClick={(e) => {
                        if (onSubtextClick) {
                            e.stopPropagation();
                            onSubtextClick();
                        }
                    }}
                >
                    {subtext}
                </div>
            )}
        </div>
    );
};

/**
 * Shared Active/Inactive chip — the Céluma "soft tint + ink" pattern (green =
 * active, red = inactive). Replaces the inline `<div>`/antd `<Tag>` variants
 * that used to be duplicated across the configuration lists.
 */
export const renderActiveChip = (isActive: boolean) => {
    const cfg = isActive
        ? { bg: "#ecfdf5", ink: "#10b981", label: "Activo" }
        : { bg: "#fef2f2", ink: "#ef4444", label: "Inactivo" };
    return (
        <span
            style={{
                backgroundColor: cfg.bg,
                color: cfg.ink,
                borderRadius: 12,
                fontSize: 11,
                fontWeight: 500,
                padding: "4px 10px",
                display: "inline-block",
            }}
        >
            {cfg.label}
        </span>
    );
};

/** Standard antd column `filters`/`onFilter` pair for an Activo/Inactivo boolean field. */
/**
 * State of a catalog type (Céluma 1.5, #94): "Eliminado" (removed from the catalog, shown only when the
 * administration view asks for removed types) is a state of its own, never shown as just "Inactivo".
 */
export const renderCatalogStateChip = (record: { is_active: boolean; is_removed?: boolean }) => {
    if (!record.is_removed) return renderActiveChip(record.is_active);
    return (
        <span
            data-testid="catalog-state-removed"
            style={{
                backgroundColor: "#f3f4f6",
                color: "#4b5563",
                border: "1px dashed #9ca3af",
                borderRadius: 12,
                fontSize: 11,
                fontWeight: 500,
                padding: "3px 10px",
                display: "inline-block",
            }}
        >
            Eliminado
        </span>
    );
};

/** Estado column filter for catalog types, including "Eliminado" (#94). */
export const catalogStateFilter = <T extends { is_active: boolean; is_removed?: boolean }>() => ({
    filters: [
        { text: "Activo", value: "active" },
        { text: "Inactivo", value: "inactive" },
        { text: "Eliminado", value: "removed" },
    ],
    onFilter: (value: boolean | React.Key, record: T) =>
        value === "removed" ? !!record.is_removed : !record.is_removed && record.is_active === (value === "active"),
});

export const activeFilter = <T extends { is_active: boolean } = { is_active: boolean }>() => ({
    filters: [
        { text: "Activo", value: true },
        { text: "Inactivo", value: false },
    ],
    onFilter: (value: boolean | React.Key, record: T) => record.is_active === value,
});

/**
 * Component for rendering a patient cell with avatar and name, clickeable to patient detail
 */
export const PatientCell: React.FC<{
    patientId: string;
    patientName: string;
    patientCode?: string;
}> = ({ patientId, patientName, patientCode }) => {
    const navigate = useNavigate();
    
    // Import getInitials and getAvatarColor from comment_utils
    const getInitials = (fullName?: string): string => {
        if (!fullName) return "P";
        const parts = fullName.trim().split(/\s+/);
        const first = parts[0]?.[0]?.toUpperCase() || "";
        const last = parts.length > 1 ? parts[parts.length - 1]?.[0]?.toUpperCase() : "";
        return first + last || "P";
    };

    const getAvatarColor = (name: string): string => {
        const colors = [
            "#49b6ad", "#3b82f6", "#8b5cf6", "#ec4899", 
            "#f59e0b", "#10b981", "#ef4444", "#6366f1"
        ];
        let hash = 0;
        for (let i = 0; i < name.length; i++) {
            hash = name.charCodeAt(i) + ((hash << 5) - hash);
        }
        return colors[Math.abs(hash) % colors.length];
    };

    const initials = getInitials(patientName);
    const color = getAvatarColor(patientName);

    // The cell itself is NOT a link: clicking the code/whitespace falls through to the row
    // click (e.g. open the order). Both the monogram and the name navigate to the patient.
    const goToPatient = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        navigate(`/patients/${patientId}`);
    };

    return (
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <a
                href={`/patients/${patientId}`}
                onClick={goToPatient}
                aria-label={patientName}
                style={{ display: "inline-flex", flexShrink: 0, cursor: "pointer", borderRadius: "50%" }}
                onMouseEnter={(e) => { e.currentTarget.style.opacity = "0.7"; }}
                onMouseLeave={(e) => { e.currentTarget.style.opacity = "1"; }}
            >
                <Avatar
                    size={32}
                    style={{ backgroundColor: color, fontSize: 13, fontWeight: 600, flexShrink: 0 }}
                >
                    {initials}
                </Avatar>
            </a>
            <div style={{ minWidth: 0 }}>
                <a
                    href={`/patients/${patientId}`}
                    onClick={goToPatient}
                    style={{
                        fontWeight: 600,
                        color: "#49b6ad",
                        borderBottom: "1px dashed #49b6ad",
                        display: "inline-block",
                        textDecoration: "none",
                        cursor: "pointer",
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.opacity = "0.7"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.opacity = "1"; }}
                >
                    {patientName}
                </a>
                {patientCode && (
                    <div style={{ fontSize: 11, color: "#888" }}>{patientCode}</div>
                )}
            </div>
        </div>
    );
};

/**
 * Renders a status chip with consistent styling
 */
export const renderStatusChip = (
    status: string,
    configType: "order" | "sample" | "report" = "order"
) => {
    let config;
    switch (configType) {
        case "order":
            config = ORDER_STATUS_CONFIG[status] || { color: "#6b7280", bg: "#f3f4f6", label: status };
            break;
        case "sample":
            config = SAMPLE_STATE_CONFIG[status] || { color: "#6b7280", bg: "#f3f4f6", label: status };
            break;
        case "report":
            config = REPORT_STATUS_CONFIG[status] || { color: "#6b7280", bg: "#f3f4f6", label: status };
            break;
        default:
            config = { color: "#6b7280", bg: "#f3f4f6", label: status };
    }

    return (
        <div style={{
            backgroundColor: config.bg,
            color: config.color,
            borderRadius: 12,
            fontSize: 11,
            fontWeight: 500,
            padding: "4px 10px",
            display: "inline-block",
        }}>
            {config.label}
        </div>
    );
};

/**
 * Céluma 1.5 (#85): the worklist's "Siguiente paso" chip — icon + text (never color alone),
 * 12 px, ink/background from `NEXT_STEP_CONFIG`.
 */
export const renderNextStepChip = (key: string) => {
    const config = NEXT_STEP_CONFIG[key] ?? NEXT_STEP_CONFIG.none;
    return (
        <span
            data-next-step={key}
            style={{
                backgroundColor: config.bg,
                color: config.color,
                borderRadius: 12,
                fontSize: 12,
                fontWeight: 600,
                lineHeight: 1.35,
                padding: "4px 10px",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                maxWidth: "100%",
            }}
        >
            <span aria-hidden="true" style={{ display: "inline-flex" }}>{config.icon}</span>
            {config.label}
        </span>
    );
};

/**
 * Renders an invoice status chip with consistent styling
 */
export const renderInvoiceStatusChip = (status: string) => {
    const config = INVOICE_STATUS_CONFIG[status] || { color: "#6b7280", bg: "#f3f4f6", label: status };
    
    return (
        <div style={{
            backgroundColor: config.bg,
            color: config.color,
            borderRadius: 12,
            fontSize: 11,
            fontWeight: 500,
            padding: "4px 10px",
            display: "inline-block",
        }}>
            {config.label}
        </div>
    );
};

/**
 * Céluma 1.5 (#80): the codes of an order's samples, one compact chip per code,
 * wrapping onto as many lines as needed so every code stays visible (a search
 * may have matched any of them). An order without samples shows "Sin muestras".
 */
export const renderSampleCodes = (codes: readonly string[] | null | undefined) => {
    if (!codes || codes.length === 0) {
        return <span style={{ color: "#888", fontSize: 12 }}>Sin muestras</span>;
    }
    return (
        <ul
            aria-label="Códigos de muestra"
            style={{ display: "flex", flexWrap: "wrap", gap: 4, listStyle: "none", margin: 0, padding: 0 }}
        >
            {codes.map((code, index) => (
                <li
                    // A corrected capture may repeat a code: the index keeps keys unique.
                    key={`${code}-${index}`}
                    style={{
                        padding: "1px 6px",
                        borderRadius: 4,
                        background: "#f1f5f9",
                        color: "#0d1b2a",
                        fontSize: 12,
                        fontVariantNumeric: "tabular-nums",
                        whiteSpace: "nowrap",
                    }}
                >
                    {code}
                </li>
            ))}
        </ul>
    );
};

/**
 * Renders labels as chips (only own labels, not inherited)
 */
export const renderLabels = (
    labels: Array<{ id: string; name: string; color: string; inherited?: boolean }>
) => {
    // Filter to show only non-inherited labels
    const ownLabels = labels.filter(label => !label.inherited);
    
    if (ownLabels.length === 0) {
        return <span style={{ color: "#888", fontSize: 12 }}>—</span>;
    }

    return (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {ownLabels.map(label => {
                const colorConfig = LABEL_COLORS.find(c => c.color === label.color) || { color: label.color, bg: label.color + "20" };
                return (
                    <div
                        key={label.id}
                        style={{ 
                            padding: "2px 8px",
                            borderRadius: 4,
                            background: colorConfig.bg,
                            color: colorConfig.color,
                            fontWeight: 600,
                            fontSize: 11,
                            display: "inline-flex",
                            alignItems: "center",
                        }}
                    >
                        {label.name}
                    </div>
                );
            })}
        </div>
    );
};

/**
 * Helper to create a sorter function for dates
 */
export const dateSorter = (field: string) => {
    return (a: Record<string, unknown>, b: Record<string, unknown>) => {
        const dateA = a[field] ? new Date(String(a[field])).getTime() : 0;
        const dateB = b[field] ? new Date(String(b[field])).getTime() : 0;
        return dateA - dateB;
    };
};

/**
 * Helper to create a sorter function for strings
 */
export const stringSorter = (field: string) => {
    return (a: Record<string, unknown>, b: Record<string, unknown>) => {
        const valA = String(a[field] || "");
        const valB = String(b[field] || "");
        return valA.localeCompare(valB);
    };
};

/**
 * Helper to get nested field value for sorting
 */
export const getNestedValue = (obj: Record<string, unknown>, path: string): unknown => {
    return path.split('.').reduce((acc, part) => {
        if (acc && typeof acc === 'object' && part in acc) {
            return (acc as Record<string, unknown>)[part];
        }
        return undefined;
    }, obj as unknown);
};

/**
 * Helper to create a sorter function for nested fields
 */
export const nestedStringSorter = (path: string) => {
    return (a: Record<string, unknown>, b: Record<string, unknown>) => {
        const valA = getNestedValue(a, path) || "";
        const valB = getNestedValue(b, path) || "";
        return String(valA).localeCompare(String(valB));
    };
};

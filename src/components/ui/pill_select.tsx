import { useId } from "react";
import { Select as AntSelect } from "antd";
import { tokens } from "../design/tokens";
import { popupClassNames } from "./floating_caption_field";
import "./floating_caption_select.css";

/**
 * A compact, pill-shaped antd Select re-skinned to the Céluma language for inline use inside a list
 * row (teal ring on hover/focus, tinted at rest). Extracted from the template editor's type picker
 * (Céluma 1.5, #97) so the report editor's structure rows use the same control.
 */
export default function PillSelect<V extends string>({
    value,
    onChange,
    options,
    ariaLabel,
    disabled = false,
    minWidth = 118,
    "data-testid": testId,
}: {
    value: V;
    onChange: (v: V) => void;
    options: { value: V; label: string }[];
    /** Accessible name of the control (rows have no visible caption). */
    ariaLabel?: string;
    disabled?: boolean;
    minWidth?: number;
    "data-testid"?: string;
}) {
    const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
    return (
        <>
            <style>{`
                .tps-${uid} .ant-select-selector {
                    background: #f8fafc !important;
                    border: 1.5px solid #e5e7eb !important;
                    border-radius: 999px !important;
                    height: 26px !important;
                    padding: 0 10px !important;
                    display: flex !important;
                    align-items: center !important;
                }
                .tps-${uid}:hover .ant-select-selector,
                .tps-${uid}.ant-select-focused .ant-select-selector {
                    border-color: ${tokens.primary} !important;
                }
                .tps-${uid}.ant-select-focused .ant-select-selector {
                    box-shadow: 0 0 0 3px rgba(73,182,173,.20) !important;
                }
                .tps-${uid} .ant-select-selection-item {
                    font-size: 11px !important;
                    font-weight: 600;
                    line-height: 22px !important;
                    color: ${tokens.textPrimary};
                }
                .tps-${uid}.ant-select-disabled .ant-select-selection-item { color: #9ca3af; }
                .tps-${uid} .ant-select-arrow { color: ${tokens.primary}; font-size: 9px; }
            `}</style>
            <AntSelect
                className={`tps-${uid}`}
                size="small"
                value={value}
                disabled={disabled}
                aria-label={ariaLabel}
                data-testid={testId}
                style={{ minWidth }}
                onChange={(v) => onChange(v as V)}
                options={options}
                popupMatchSelectWidth={false}
                classNames={popupClassNames(undefined)}
            />
        </>
    );
}

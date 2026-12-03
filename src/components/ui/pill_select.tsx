import { useId } from "react";
import { Select as AntSelect } from "antd";
import { tokens } from "../design/tokens";
import { popupClassNames } from "./floating_caption_field";
import "./floating_caption_select.css";

/**
 * A compact antd Select re-skinned to the Céluma language for inline use inside a list row (teal
 * ring on hover/focus, tinted at rest). Extracted from the template editor's type picker (Céluma
 * 1.5, #97) so the report editor's structure rows use the same control.
 *
 * Row-control family (#97 refinement): it has the exact outer box of an `xsmall`
 * `ActionButtonPanel` and of the sortable list's "Subir"/"Bajar" pill — 30 px high, 2 px
 * `#e5e7eb` border, radius 10, `#fafbfc` fill, 12 px/600 text — so a row's choices and actions line
 * up and wrap as one set. Keyboard focus darkens the border to `#1f7a75` like the dropdown fields.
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
    /** `selectedLabel` (optional) is the shorter text shown in the closed control; the list shows `label`. */
    options: { value: V; label: string; selectedLabel?: string }[];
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
                    background: #fafbfc !important;
                    border: 2px solid #e5e7eb !important;
                    border-radius: 10px !important;
                    height: 30px !important;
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
                .tps-${uid}.ant-select-focused:has(:focus-visible) .ant-select-selector {
                    border-color: #1f7a75 !important;
                }
                .tps-${uid} .ant-select-selection-item {
                    font-size: 12px !important;
                    font-weight: 600;
                    line-height: 26px !important;
                    color: ${tokens.textPrimary};
                }
                .tps-${uid}.ant-select-disabled .ant-select-selection-item { color: #9ca3af; }
                .tps-${uid} .ant-select-arrow { color: ${tokens.primary}; font-size: 10px; }
            `}</style>
            <AntSelect
                className={`tps-${uid}`}
                size="small"
                value={value}
                disabled={disabled}
                aria-label={ariaLabel}
                data-testid={testId}
                style={{ minWidth, height: 30 }}
                onChange={(v) => onChange(v as V)}
                options={options.map((o) => ({ value: o.value, label: o.label, display: o.selectedLabel ?? o.label }))}
                optionLabelProp="display"
                popupMatchSelectWidth={false}
                classNames={popupClassNames(undefined)}
            />
        </>
    );
}

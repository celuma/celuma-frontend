/**
 * Céluma 1.5 (#92): the field-level cue "Coincide con la plantilla".
 *
 * A soft chip (pastel background + ink, never colour alone) shown in the
 * report editor next to an editable field whose value still equals the
 * default frozen in the report's template snapshot. Advisory only: it does
 * not block saving or submission and is never part of the rendered report
 * (preview, print, PDF), which the editor's form does not feed.
 */
import { InfoCircleOutlined } from "@ant-design/icons";
import Tooltip from "../ui/tooltip";
import { TEMPLATE_DEFAULT_CUE, TEMPLATE_DEFAULT_CUE_HELP, templateDefaultCueId } from "./template_defaults";

interface Props {
    fieldId: string;
}

export default function TemplateDefaultCue({ fieldId }: Props) {
    return (
        <Tooltip title={TEMPLATE_DEFAULT_CUE_HELP}>
            <span
                id={templateDefaultCueId(fieldId)}
                data-testid={`template-default-cue-${fieldId}`}
                style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    padding: "2px 8px",
                    borderRadius: 999,
                    background: "#fffbeb",
                    border: "1px solid #fde68a",
                    color: "#92400e",
                    fontSize: 12,
                    fontWeight: 600,
                    lineHeight: "18px",
                    whiteSpace: "nowrap",
                }}
            >
                <InfoCircleOutlined aria-hidden="true" style={{ color: "#b45309", fontSize: 12 }} />
                {TEMPLATE_DEFAULT_CUE}
                <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>
                    {`. ${TEMPLATE_DEFAULT_CUE_HELP}`}
                </span>
            </span>
        </Tooltip>
    );
}

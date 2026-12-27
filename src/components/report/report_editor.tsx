import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { App,
    Typography, Card, Image, Modal, Avatar, Divider, Form,
} from "antd";
import { useNotice } from "../../hooks/use_notice";
import {
    UserOutlined, FileTextOutlined,
    DeleteOutlined, ArrowUpOutlined, ArrowDownOutlined, FilePdfOutlined, SaveOutlined, EditOutlined, SafetyCertificateOutlined,
    ExclamationCircleOutlined, CalendarOutlined, ContainerOutlined,
    AuditOutlined, CheckCircleOutlined, SendOutlined, PrinterOutlined, UndoOutlined,
} from "@ant-design/icons";
import { useParams, useNavigate, useLocation } from "react-router-dom";

import {
    getReportFull, getStudyType, getReportTemplateById,
    saveReport, saveReportVersion, StaleReportTemplateError,
    submitReport, withdrawReportFromReview, ReviewWithdrawalError, approveReport, requestChanges, signAndPublishReport,
    reopenReport, isPasswordConfirmationError,
    openReportAmendment, cancelReportAmendment,
    updateReportPresentation,
    getOfficialPdfDownloadUrl,
    OfficialPdfDownloadError,
    triggerBrowserDownload,
    officialPdfFilename,
    getOrderReportDefaults,
    ReportConfigRequestError,
    ReportSubmitError,
} from "../../services/report_service";
import {
    listReportLetterheads,
    listReportLetterheadVersions,
    getReportLetterheadVersion,
} from "../../services/report_letterhead_service";
import type { ReportPresentationSnapshotV2 } from "./versioned/versioned_report_types";
import type {
    LetterheadResolutionSource,
    LetterheadResolvedResources,
    V2BlockedReason,
} from "../../models/report_letterhead";
import {
    getSignature,
    NO_SIGNATURE_TITLE,
    NO_SIGNATURE_DESCRIPTION,
    isSignatureMissingError,
} from "../../services/signature_service";
import { showCelumaWarning, showCelumaApiError } from "../../lib/celuma_feedback";
import { buildReportPdfFilename } from "../../lib/report_filename";
import {
    FIGURE_CAPTION_MAX_LENGTH, figureRefs, moveFigure, normalizeCaption, removeFigure, setFigureCaption,
    type FigureRef,
} from "./report_figures";
import SampleImagesPicker from "./sample_images_picker";
import ReportPreviewPagesRenderer, { type ReportRendererRef as ReportPreviewPagesRef } from "./report_renderer_resolver";
import { previewDelays, useSettledValue } from "./use_settled_value";
import { usePreviewScrollAnchor } from "./use_preview_scroll_anchor";
import { useLocalPrint, localPrintMarkForStatus } from "../../hooks/use_local_print";
import type {
    ReportEnvelope, ReportFullResponse, ReportStatus,
    ReportTemplateJSON, ReportSectionText,
    ReportBaseFieldConfig, ReportBaseFieldCustom, ReportSectionTextCustom, TemplateImageItem,
    TemplateOrderInput, AmendmentCategory,
} from "../../models/report";
import {
    AMENDMENT_CATEGORY_LABELS,
    DEFAULT_BASE_FIELDS,
    resolveBaseFieldLabel,
    buildEmptyReportContent,
    isSectionIncludedInReport,
    DESCRIPTION_SECTION_KEYS,
    normalizeReportTemplateJSON,
    mergePersistedContentIntoTemplateSnapshot,
    resolveBaseOrder,
    resolveSectionOrder,
    resolveDisplayOrder,
    resolveSignatureMetadata,
    SYSTEM_METADATA_BASE_FIELDS,
} from "../../models/report";
import { formatSampleCodes } from "../../lib/sample_codes";
import FloatingCaptionInput from "../ui/floating_caption_input";
import FloatingCaptionSelect from "../ui/floating_caption_select";
import RecordCard, { codeChipStyle, statusChipStyle, MetaItem } from "../ui/record_card";
import CelumaTabs from "../ui/celuma_tabs";
import CelumaButton from "../ui/button";
import ActionButtonPanel from "../ui/action_button_panel";
import CelumaSteps, { type CelumaStep } from "../ui/celuma_steps";
import CelumaModal from "../ui/celuma_modal";
import PasswordConfirmationDialog from "./password_confirmation_dialog";
import ReportAmendmentPanel from "./report_amendment_panel";
import Panel from "../ui/panel";
import EmptyState from "../ui/empty_state";
import CelumaTextArea from "../ui/textarea_field";
import CelumaRichText from "../ui/celuma_rich_text";
import ReportReturnLink from "./report_return_link";
import { ReportSaveStatusIndicator, UnsavedChangesGuard } from "./report_save_status";
import { deriveReportSaveStatus, isNetworkFailure, type ReportSaveFailure } from "./report_save_state";
import CelumaSwitch from "../ui/celuma_switch";
import SectionTitle from "../ui/section_title";
import { TableEditor } from "./table_editor";
import SpellingProvider from "../spelling/spelling_provider";
import { SpellingStatusNotice } from "../spelling/spelling_summary";
import {
    TABLE_CARD_PREVIEW_COLUMNS,
    TABLE_CARD_PREVIEW_ROWS,
    markdownTableToHtml,
    previewMarkdownTable,
} from "./table_utils";
import { tokens } from "../design/tokens";
import { renderStatusChip, getSampleTypeConfig, sampleTypeLabel } from "../ui/table_helpers";
import { getInitials, getAvatarColor } from "../comments/comment_utils";
import CommentInput from "../comments/comment_input";
import { useUserProfile } from "../../hooks/use_user_profile";
import { PERMS } from "../../lib/rbac";
import { getErrorMessage, formatHttpError, sanitizeErrorMessage, spanishOr } from "../../lib/api_error";
import { reviewSubmissionPrecheck, type ReviewBlocker } from "../../lib/review_submission";
import ReviewSubmissionBlockers from "./review_submission_blockers";
import {
    buildTemplateDefaultBaseline,
    fieldsMatchingTemplateDefaults,
    frozenTemplateOfReport,
    templateDefaultCueId,
    templateDefaultFieldId,
    templateDefaultsAdvisory,
    type TemplateDefaultScope,
} from "./template_defaults";
import TemplateDefaultCue from "./template_default_cue";
import ReportStructurePanel, { type StructureBaseRow, type StructureSectionRow } from "./report_structure_panel";
import BandStyleDialog, { type FieldFormatValue } from "./band_style_dialog";
import {
    MAX_ADDED_BASE_FIELDS,
    MAX_ADDED_SECTIONS,
    addablePredefinedBaseKeys,
    emptyReportLayout,
    isPredefinedBaseKey,
    newAddedKey,
    parseReportLayout,
    isEmptyBandStyle,
    isEmptyFirstPageStyle,
    serializeReportLayout,
    templateBandStyle,
    templateFirstPageStyle,
    sameStoredStyle,
    templateBandLayout,
    resolveBandLayout,
    type AddedBaseFieldType,
    type AddedSectionType,
    type ReportLayout,
} from "./report_layout";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const NOTE_MAX_LENGTH = FIGURE_CAPTION_MAX_LENGTH;

function getApiBase(): string {
    return import.meta.env.DEV ? "/api" : (import.meta.env.VITE_API_BASE_URL || "/api");
}

function getSessionContext() {
    const token = localStorage.getItem("auth_token") || sessionStorage.getItem("auth_token");
    const tenantId = localStorage.getItem("tenant_id") || sessionStorage.getItem("tenant_id") || "";
    const branchId = localStorage.getItem("branch_id") || sessionStorage.getItem("branch_id") || "";
    const userId = localStorage.getItem("user_id") || sessionStorage.getItem("user_id") || "";
    return { token, tenantId, branchId, userId };
}

async function getJSON<TRes>(path: string): Promise<TRes> {
    const token = localStorage.getItem("auth_token") || sessionStorage.getItem("auth_token");
    const headers: Record<string, string> = { accept: "application/json" };
    if (token) headers["Authorization"] = token;
    const res = await fetch(`${getApiBase()}${path}`, { method: "GET", headers, credentials: "include" });
    const text = await res.text();
    let parsed: unknown;
    try { parsed = text ? JSON.parse(text) : undefined; } catch { /* ignore */ }
    if (!res.ok) {
        const msg = formatHttpError(res.status, JSON.stringify(parsed ?? ""));
        throw new Error(msg);
    }
    return parsed as TRes;
}

function isCustomField(f: ReportBaseFieldConfig): f is ReportBaseFieldCustom {
    return (f as ReportBaseFieldCustom).is_custom === true;
}

/**
 * The base-field keys whose values the SERVER owns end to end (Céluma 1.3.1
 * Block D, CEL-131-04) and which the editor therefore cannot compute.
 *
 * `requesting_physician` is deliberately NOT here even though the backend
 * also owns it: the editor has always computed it from the live order and
 * that behaviour is unchanged by this remediation. These two have no
 * client-side source at all, so without carrying the persisted value forward
 * the preview can only show them blank — which is the R3 defect.
 */
const SERVER_OWNED_PREVIEW_KEYS = SYSTEM_METADATA_BASE_FIELDS.filter(
    (k) => k !== "requesting_physician"
);

const EMPTY_TEMPLATE_JSON: ReportTemplateJSON = normalizeReportTemplateJSON({ base: {}, sections: {} });

/** What the author types. The live preview follows it after a short pause (see `previewEnvelope`). */
interface AuthoredContent {
    baseValues: Record<string, string>;
    sectionContent: Record<string, string | TemplateImageItem[]>;
    /** Céluma 1.5 (#90): table sections the author left out of the rendered report. */
    excludedTables: Record<string, true>;
    reportTitle: string;
}

// Memoized so an editor render that changes nothing the preview shows (typing, spelling marks) does
// not even re-enter the renderer.
const ReportPreviewPages = memo(ReportPreviewPagesRenderer);

/** H-0c. The editor distinguishes MORE states than the backend reports:
 *  `V2BlockedReason` covers genuine CONFIGURATION gaps, and these two extra
 *  reasons cover a configuration request that never produced an answer.
 *  Conflating them is what made a pathologist's 403 read as "the laboratory
 *  has no letterhead" — a false statement about the tenant's data that sent
 *  administrators to a Membretes page which was already correct. */
type V2BlockedState = V2BlockedReason | "CONFIG_UNAUTHORIZED" | "CONFIG_UNAVAILABLE";

/** Third post-Phase 2 remediation: blocked-state messages, one per reason
 *  returned by `report-defaults`, plus the two H-0c request-failure states.
 *  Each states what is missing and where to fix it—Legacy is never rendered
 *  as a substitute (see deterministic-letterhead-resolution-contract.md,
 *  "Never Legacy"). */
const V2_BLOCKED_COPY: Record<V2BlockedState, { title: string; admin: string; user: string }> = {
    // Céluma 1.4.1: the template is the ORDER's (explicit choice > sample type > study type), so the
    // remedy is choosing one on the order or linking one in the catalog, not only on the study type.
    NO_TEMPLATE: {
        title: "Esta orden no tiene plantilla de reporte",
        admin: "Elige una plantilla en Editar orden, o asígnala al tipo de muestra (o al tipo de estudio) en Configuración.",
        user: "Elige una plantilla en Editar orden, o pide a un administrador que la asigne al tipo de muestra.",
    },
    TEMPLATE_AMBIGUOUS: {
        title: "Las muestras de esta orden sugieren plantillas distintas",
        admin: "Elige en Editar orden cuál plantilla usará el reporte; no se toma ninguna por el orden de las muestras.",
        user: "Elige en Editar orden cuál plantilla usará el reporte; no se toma ninguna por el orden de las muestras.",
    },
    TEMPLATE_INACTIVE: {
        title: "La plantilla elegida para esta orden está desactivada",
        admin: "Elige otra en Editar orden o restablece la predeterminada; también puedes reactivarla en Plantillas de Reporte.",
        user: "Elige otra en Editar orden o restablece la predeterminada.",
    },
    NO_LETTERHEAD: {
        title: "Falta el membrete predeterminado del laboratorio",
        admin: "Ve a Configuración → Membretes, guarda el diseño de un membrete y márcalo como predeterminado.",
        user: "Contacta a un administrador para configurar el membrete del laboratorio.",
    },
    LETTERHEAD_MISCONFIGURED: {
        title: "La configuración de membretes es inconsistente",
        admin: "Revisa Configuración → Membretes: hay que dejar exactamente un predeterminado con una configuración activa.",
        user: "Contacta a un administrador para revisar la configuración de membretes.",
    },
    // H-0c. 401/403: says nothing about whether a letterhead exists.
    CONFIG_UNAUTHORIZED: {
        title: "No tienes acceso a la configuración de reportes",
        admin: "Tu sesión pudo haber expirado. Vuelve a iniciar sesión; si el problema persiste, revisa los permisos de tu usuario.",
        user: "Tu sesión pudo haber expirado. Vuelve a iniciar sesión; si el problema persiste, contacta a un administrador.",
    },
    // H-0c. 5xx or no response at all: also says nothing about the tenant.
    CONFIG_UNAVAILABLE: {
        title: "No se pudo consultar la configuración de reportes",
        admin: "No fue posible contactar al servicio de configuración. Revisa tu conexión e inténtalo de nuevo.",
        user: "No fue posible contactar al servicio de configuración. Revisa tu conexión e inténtalo de nuevo.",
    },
};

/** H-0c. Maps a failed configuration READ to the state it actually proves.
 *  A request that failed proves nothing about the tenant's letterhead, so it
 *  must never land on NO_LETTERHEAD. */
function classifyConfigFailure(err: unknown): V2BlockedState {
    const status = err instanceof ReportConfigRequestError ? err.status : undefined;
    if (status === 401 || status === 403) return "CONFIG_UNAUTHORIZED";
    // Includes `status === null` (the request never reached the server) and
    // any 5xx. A 404 on this endpoint means the study type is not visible to
    // this tenant, which is likewise not a letterhead statement.
    return "CONFIG_UNAVAILABLE";
}

/** Post-Phase-2 remediation: one selectable "Membrete" option — the ACTIVE
 * version of a shared, tenant-owned letterhead. `letterheadId` is carried
 * alongside `value` (the version id) because fetching a version's full
 * configuration requires both (GET .../report-letterheads/{letterheadId}/versions/{versionId}). */
interface LetterheadVersionOption {
    value: string;
    label: string;
    letterheadId: string;
}

// Report lifecycle for the CelumaSteps bar (colors mirror REPORT_STATUS_CONFIG chips).
const REPORT_STEPS: CelumaStep[] = [
    { key: "DRAFT", title: "Borrador", icon: <EditOutlined />, color: "#f59e0b", bg: "#fffbeb" },
    { key: "IN_REVIEW", title: "En Revisión", icon: <AuditOutlined />, color: "#3b82f6", bg: "#eff6ff" },
    { key: "APPROVED", title: "Aprobado", icon: <CheckCircleOutlined />, color: "#10b981", bg: "#ecfdf5" },
    { key: "PUBLISHED", title: "Publicado", icon: <SendOutlined />, color: "#22c55e", bg: "#f0fdf4" },
];

function getReportStep(status?: string): number {
    const i = REPORT_STEPS.findIndex((s) => s.key === status);
    return i >= 0 ? i : 0;
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const letterStyles = `
.report-page {
  width: 8.5in; min-height: 11in; margin: 16px auto;
  background: #ffffff; color: #000; position: relative;
  --header-top: 24pt; --header-bottom-space: 86pt;
  --footer-height: 72pt; --footer-side-pad: 24pt;
  padding-top: calc(var(--header-top) + var(--header-bottom-space));
  padding-bottom: calc(var(--footer-height) + 12pt);
  padding-left: 48pt; padding-right: 48pt;
  box-sizing: border-box; font-family: "Arial", sans-serif;
}
.report-header {
  position: absolute; top: var(--header-top); left: 24pt; right: 48pt;
  font-size: 8pt; font-weight: 700; color: #002060;
}
.report-footer {
  position: absolute; left: var(--footer-side-pad); right: var(--footer-side-pad);
  bottom: 0; height: var(--footer-height);
  display: flex; justify-content: space-between; align-items: center;
  font-size: 7pt; font-weight: 700; color: #002060;
}
.report-footer__logo { height: calc(var(--footer-height) - 8pt); max-width: 40%; object-fit: contain; }
.report-footer__subtitle { font-size: 7.5pt; line-height: 1.2; max-width: 55%; }
`;

const cardStyle: CSSProperties = {
    background: tokens.cardBg,
    borderRadius: tokens.radius,
    boxShadow: tokens.shadow,
    padding: 0,
};

const cardTitleStyle: CSSProperties = {
    marginTop: 0, marginBottom: 8,
    fontFamily: tokens.titleFont, fontSize: 20, fontWeight: 800, color: "#0d1b2a",
};

// Caption above a content field (section label), Céluma form language.
const fieldCaptionStyle: CSSProperties = {
    fontSize: 13, fontWeight: 600, color: tokens.textPrimary, marginBottom: 8,
};
// Céluma 1.5 (#92): the same caption with room for the "Coincide con la plantilla" cue.
const fieldCaptionRowStyle: CSSProperties = {
    ...fieldCaptionStyle, display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8,
};

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

const ReportEditor: React.FC = () => {
    const message = useNotice();
    const { modal } = App.useApp();
    const { reportId } = useParams<{ reportId: string }>();
    const location = useLocation();
    const { search } = location;
    const prefilledOrderId = useMemo(() => new URLSearchParams(search).get("orderId") ?? "", [search]);
    const navigate = useNavigate();
    const session = useMemo(() => getSessionContext(), []);

    // Full API response
    const [fullData, setFullData] = useState<ReportFullResponse | null>(null);
    const [isWithdrawingReview, setIsWithdrawingReview] = useState(false);
    const [loadingData, setLoadingData] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    // Template (snapshot at creation time or fetched from study type)
    const [template, setTemplate] = useState<ReportTemplateJSON | null>(null);

    // Report title (editable field)
    const [reportTitle, setReportTitle] = useState("");
    const [titleWasManuallySet, setTitleWasManuallySet] = useState(false);

    // Content state: mirrors template_json but with filled values
    // base values for custom fields
    const [baseValues, setBaseValues] = useState<Record<string, string>>({});
    // section content: key → string for text/richtext/table/numeric, or TemplateImageItem[] for images
    const [sectionContent, setSectionContent] = useState<Record<string, string | TemplateImageItem[]>>({});
    // Céluma 1.5 (#90): table sections excluded from the rendered report (absent = included).
    const [excludedTables, setExcludedTables] = useState<Record<string, true>>({});
    // Céluma 1.5 (#92): the clinical template whose defaults this report started from — the
    // report's own frozen `rendering_snapshot.template`, or, before the first save, the template
    // the bootstrap read (the backend freezes exactly that one or refuses with 409). Set only by
    // the loader; never the live template of an existing report. Null = no reliable baseline.
    const [templateDefaultsSource, setTemplateDefaultsSource] = useState<Record<string, unknown> | null>(null);

    // Céluma 1.5 (#97): this report's own structure/formatting overrides (`report_layout`), on top
    // of its frozen template. Order lives in `template.base_order`/`section_order` (the body's order).
    const [reportLayout, setReportLayout] = useState<ReportLayout>(emptyReportLayout);
    const [bandStyleModalKey, setBandStyleModalKey] = useState<string | null>(null);

    // Which figure control must hold focus after a reorder (see moveImage).
    const pendingFigureFocus = useRef<{ key: string; direction: "up" | "down" } | null>(null);

    // Existing envelope (for editing)
    const [envelope, setEnvelope] = useState<ReportEnvelope | null>(null);

    // User permissions (RBAC)
    const {
        hasPermission: userHasPermission,
        canActAsReviewer: userCanActAsReviewer,
        canReopenApprovedReport: userCanReopenApprovedReport,
    } = useUserProfile();

    // Study type name (for display)
    const [studyTypeName, setStudyTypeName] = useState<string>("");

    // Céluma 1.3 Phase 2, Block D, Story D10 / post-Phase 2 remediation:
    // the resolved (never editor-selected) clinical template, for new V2 reports
    // only. Only ever populated when creating a new report (prefilledOrderId
    // branch) — never touched when editing an existing report, whose
    // template_version_id (if any) is frozen on `envelope`. Céluma 1.4.1: it is
    // the ORDER's effective template (the choice persisted on the order, else
    // the sample type's, else the study type's), resolved by
    // GET /laboratory/orders/{id}/report-defaults. It is chosen on the order
    // forms; there is still no control to change it here.
    const [resolvedTemplateId, setResolvedTemplateId] = useState<string | null>(null);
    // Céluma 1.3.1 Block C (CEL-131-05): replaces `resolvedTemplateVersionId`.
    //
    // That state held the template's single ACTIVE `ReportTemplateVersion` and
    // was both the "this is a V2 report" flag and the id sent on create — so a
    // laboratory with no ACTIVE version could not author a V2 report at all,
    // even with a perfectly configured template and letterhead. This holds the
    // clinical TEMPLATE id instead, set only once the V2 bootstrap has fully
    // succeeded (template resolved AND letterhead presentation resolved). The
    // backend freezes that template's `template_json` into the new report's own
    // `rendering_snapshot`, which is what every later read and render uses.
    const [v2CreationTemplateId, setV2CreationTemplateId] = useState<string | null>(null);
    // Céluma 1.3.1 Block C (C-8): the opaque token that came back WITH the
    // `template_json` above. Set in the same place and from the same response,
    // so the pair can never drift; echoed back on create so the backend can
    // refuse (409) if an administrator changed the template while this editor
    // was open. Never computed here — see `ReportTemplateDetail.template_hash`.
    const [v2CreationTemplateHash, setV2CreationTemplateHash] = useState<string | null>(null);
    // Post-Phase-2 remediation: the "Membrete" selector — this is the only
    // thing the user may change before first save. Switching it never
    // touches `template`/`baseValues`/`sectionContent` (see
    // handleChangeLetterheadVersion below).
    const [selectedLetterheadVersionId, setSelectedLetterheadVersionId] = useState<string | null>(null);
    const [selectedLetterheadPresentation, setSelectedLetterheadPresentation] =
        useState<ReportPresentationSnapshotV2 | null>(null);
    const [availableLetterheadVersions, setAvailableLetterheadVersions] = useState<LetterheadVersionOption[]>([]);
    // True when the study type has no template or the letterhead
    // configuration is unusable — creation must block rather than silently
    // falling back to Legacy (Céluma 1.4, #22: there is no Legacy path).
    const [v2ConfigBlocked, setV2ConfigBlocked] = useState(false);
    // Third post-Phase 2 remediation: the EXACT blocking reason as returned
    // by `report-defaults`, so the UI can say what is missing and where to
    // fix it instead of showing a generic message.
    const [v2BlockedReason, setV2BlockedReason] = useState<V2BlockedState | null>(null);
    const [v2BlockedDetail, setV2BlockedDetail] = useState<string | null>(null);
    // Where the resolved letterhead originated—shown in administrative mode
    // (§6.3 of the brief), translated and without technical IDs.
    const [selectedLetterheadName, setSelectedLetterheadName] = useState<string | null>(null);
    const [letterheadResolutionSource, setLetterheadResolutionSource] =
        useState<LetterheadResolutionSource | null>(null);
    // Ephemeral URLs for resolved letterhead logos. A NEW report has no
    // `envelope` to inherit them from, so without this the preview lacked
    // `resolved_resources` and the renderer fell back to Céluma's neutral
    // logo even when the letterhead configured logos—found during this
    // remediation's manual browser verification, not in tests.
    const [selectedLetterheadResources, setSelectedLetterheadResources] =
        useState<LetterheadResolvedResources | null>(null);
    // Fifth post-Phase 2 remediation (Observation A): true as soon as the
    // user chooses a letterhead DIFFERENT from the one saved on the report.
    // It simultaneously makes the preview use the new presentation, marks
    // the form modified (§4.4), and warns before leaving with unsaved changes.
    // It is cleared on save.
    const [letterheadDirty, setLetterheadDirty] = useState(false);
    const [letterheadChanging, setLetterheadChanging] = useState(false);

    // Modals
    const [isApproveModalVisible, setIsApproveModalVisible] = useState(false);
    const [approveComment, setApproveComment] = useState("");
    const [isChangesModalVisible, setIsChangesModalVisible] = useState(false);
    const [changesComment, setChangesComment] = useState("");
    // Céluma 1.3.1 Block B: reopening reverses an approval, so it is confirmed
    // before it runs. Céluma 1.4 (#13): the confirmation is the user's own
    // current password (verified by the backend), so it uses the password
    // dialog; a refused password is shown inline and is never a success.
    const [isReopenConfirmVisible, setIsReopenConfirmVisible] = useState(false);
    const [isReopening, setIsReopening] = useState(false);
    const [reopenConfirmError, setReopenConfirmError] = useState<string | null>(null);
    // Céluma 1.4 (#13): signing is password-confirmed too.
    const [isSignConfirmVisible, setIsSignConfirmVisible] = useState(false);
    const [signConfirmError, setSignConfirmError] = useState<string | null>(null);
    // Céluma 1.4 (#13): amendments. Opening and cancelling one change which
    // version is current, so the editor reloads (reloadToken) afterwards.
    const [reloadToken, setReloadToken] = useState(0);
    const [amendmentNote, setAmendmentNote] = useState("");
    // Céluma 1.5 (#65): the server's refusal of the last submission. It stays listed until the next
    // attempt or a successful save (most refusals are fixed by saving; the server re-checks on the next submit).
    const [submitRejection, setSubmitRejection] = useState<ReviewBlocker | null>(null);
    const submissionBlockersRef = useRef<HTMLDivElement>(null);
    const [isAmendDialogVisible, setIsAmendDialogVisible] = useState(false);
    const [amendError, setAmendError] = useState<string | null>(null);
    const [isAmending, setIsAmending] = useState(false);
    const [isCancelAmendVisible, setIsCancelAmendVisible] = useState(false);
    const [cancelAmendError, setCancelAmendError] = useState<string | null>(null);
    const [isCancellingAmend, setIsCancellingAmend] = useState(false);
    // Manual-validation remediation (R7): the single in-flight flag both
    // "Guardar" buttons read. The editor previously had no save loading state
    // at all, so a second click simply fired a second request.
    const [isSaving, setIsSaving] = useState(false);
    // Céluma 1.5 (#68): save state. `editRevision` counts authored edits and
    // is incremented ONLY by user actions (`markEdited`), never by loading or
    // initialization, so opening a saved draft is not dirty. A save records the
    // revision it sent; the draft stays dirty if the author kept editing while
    // it was in flight. The refs mirror the state for the navigation guard,
    // which must read the current value at navigation time.
    const [editRevision, setEditRevision] = useState(0);
    const [savedRevision, setSavedRevision] = useState(0);
    const editRevisionRef = useRef(0);
    const savedRevisionRef = useRef(0);
    const [saveFailure, setSaveFailure] = useState<ReportSaveFailure | null>(null);
    const [savedOnce, setSavedOnce] = useState<boolean>(
        () => (location.state as { reportSaved?: boolean } | null)?.reportSaved === true,
    );
    const markEdited = useCallback(() => {
        editRevisionRef.current += 1;
        setEditRevision(editRevisionRef.current);
    }, []);
    const markSaved = useCallback((revision: number) => {
        savedRevisionRef.current = revision;
        setSavedRevision(revision);
    }, []);
    const hasUnsavedEdits = useCallback(
        () => editRevisionRef.current !== savedRevisionRef.current, [],
    );

    // Modal for table section editing
    const [tableModal, setTableModal] = useState<{ key: string; label: string } | null>(null);
    const [tableDraft, setTableDraft] = useState("");

    // Signature metadata flags (T7) — persisted at the document root in the JSON body.
    const [showSignatureSection, setShowSignatureSection] = useState(false);
    const [requireDigitalSignature, setRequireDigitalSignature] = useState(false);

    // Preview ref
    const previewPagesRef = useRef<ReportPreviewPagesRef>(null);
    const previewPagesContainerRef = useRef<HTMLDivElement>(null);
    const leftColumnRef = useRef<HTMLDivElement>(null);
    const previewColumnRef = useRef<HTMLDivElement>(null);

    // Second post-Phase 2 remediation (UX): "Sign and publish" is the only
    // APPROVED-state action—it orchestrates generation, signing, and
    // publication in one call (POST .../sign-and-publish), replacing the
    // former separate hooks/buttons (usePdfGeneration + handleSign).
    const [isSigningAndPublishing, setIsSigningAndPublishing] = useState(false);
    // Fifth post-Phase 2 remediation (§9.1): official PDF version number as
    // returned by `sign-and-publish`. Avoids making the UI derive it from a
    // refreshed `/full`, as it did previously, which risked requesting the
    // wrong version.
    const [officialPdfVersionNo, setOfficialPdfVersionNo] = useState<number | null>(null);
    const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

    // Fourth post-Phase 2 remediation (Observation 1): local printing returns
    // as a SECONDARY action explicitly distinct from the official PDF. It
    // reuses the renderer mounted in the preview (`previewPagesRef.getPages()`);
    // there is no second renderer and no official-PDF endpoint is touched. See
    // local-print-contract.md.
    const { printLocalCopy } = useLocalPrint();

    // Céluma 1.4 (#22): an unsigned report that was created in the retired
    // legacy format (no V2 `schema_version`) can still be read, but not edited,
    // submitted or signed. The backend refuses those actions with 409
    // `legacy_report_authoring_retired`; this only stops the editor offering them.
    const legacyAuthoringBlocked = useMemo(
        () =>
            Boolean(
                reportId &&
                envelope &&
                envelope.schema_version !== 2 &&
                (envelope.status === "DRAFT" ||
                    envelope.status === "IN_REVIEW" ||
                    envelope.status === "APPROVED")
            ),
        [reportId, envelope]
    );

    // Read-only when not DRAFT (or when the legacy format blocks authoring)
    const isReadOnly = useMemo(
        () => Boolean(envelope?.status && envelope.status !== "DRAFT") || legacyAuthoringBlocked,
        [envelope?.status, legacyAuthoringBlocked]
    );

    // ── Céluma 1.3.1 Block A — reviewer-only controls ────────────────────
    //
    // Every flag below is the reviewer CONTRACT (role + capability +
    // assignment), never a role-name comparison and never a permission on its
    // own. Before 1.3.1 these controls were gated on a bare permission, which
    // showed "Aprobar" to every pathologist (the CEL-131-01 defect as seen
    // from the UI) and "Firmar y publicar" to superuser, whose broad
    // permissions the backend correctly refuses.
    //
    // The backend is authoritative; this is the UX half, and it exists so the
    // editor stops offering actions that are guaranteed to 403.
    const orderReviewers = fullData?.order.reviewers;

    const canApprove = useMemo(
        () =>
            envelope?.status === "IN_REVIEW" &&
            userCanActAsReviewer(PERMS.REPORTS_APPROVE, orderReviewers),
        [envelope?.status, userCanActAsReviewer, orderReviewers]
    );

    const canSign = useMemo(
        () =>
            envelope?.status === "APPROVED" &&
            !legacyAuthoringBlocked &&
            userCanActAsReviewer(PERMS.REPORTS_SIGN, orderReviewers),
        [envelope?.status, legacyAuthoringBlocked, userCanActAsReviewer, orderReviewers]
    );

    // Céluma 1.4: say WHY the review actions are absent. A review row is an assignment, not
    // availability — an assignee who lost the reviewer role (or is inactive) cannot act, and an
    // administrator is not a reviewer. This only explains and routes; authorization is the
    // backend's (role + capability + assignment + tenant + state).
    const reviewAvailabilityNote = useMemo(() => {
        const status = envelope?.status;
        if (status !== "IN_REVIEW" && status !== "APPROVED") return null;
        if (status === "IN_REVIEW" ? canApprove : canSign) return null;
        const assigned = orderReviewers ?? [];
        const eligible = assigned.filter((r) => r.eligible !== false);
        if (eligible.length === 0) {
            return {
                kind: "none" as const,
                text: "Este reporte está en revisión, pero ningún revisor asignado puede revisarlo " +
                    "(perdió el rol de revisor o está inactivo). Un administrador no puede aprobar ni firmar. " +
                    "Quien administra las asignaciones debe asignar un revisor activo desde la orden.",
            };
        }
        const names = eligible.map((r) => r.name).join(", ");
        return {
            kind: "route" as const,
            text: status === "IN_REVIEW"
                ? `Solo los revisores asignados pueden aprobar o solicitar cambios: ${names}.`
                : `Solo los revisores asignados pueden firmar y publicar: ${names}.`,
        };
    }, [envelope?.status, canApprove, canSign, orderReviewers]);

    // Céluma 1.3.1 Block B (CEL-131-03) — "Reabrir reporte".
    //
    // APPROVED + UNSIGNED only. A signed report is PUBLISHED, so the status
    // test already excludes it; the backend additionally refuses on the
    // signature itself, which is the authoritative guard.
    //
    // NOT `canActAsReviewer`: administrators and superusers may reopen (the
    // administrative `reports:manage_templates` half of the contract) while
    // remaining excluded from approving, signing and presentation settings.
    // Widening `canActAsReviewer` to admit them would hand them all three.
    const canReopen = useMemo(
        () =>
            envelope?.status === "APPROVED" &&
            userCanReopenApprovedReport(orderReviewers),
        [envelope?.status, userCanReopenApprovedReport, orderReviewers]
    );

    // Céluma 1.4 (#13): the same reopening actors may amend a published V2
    // report ("reopening after signature") and cancel an open amendment. It
    // grants nothing else; the backend re-checks everything.
    const openAmendment = envelope?.open_amendment ?? null;
    const canAmend = useMemo(
        () =>
            envelope?.status === "PUBLISHED" &&
            !openAmendment &&
            Boolean(envelope?.delivered_emission) &&
            envelope?.report?.schema_version === 2 &&
            userCanReopenApprovedReport(orderReviewers),
        [envelope?.status, envelope?.delivered_emission, envelope?.report?.schema_version,
            openAmendment, userCanReopenApprovedReport, orderReviewers]
    );
    const canCancelAmendment = useMemo(
        () => Boolean(openAmendment) && userCanReopenApprovedReport(orderReviewers),
        [openAmendment, userCanReopenApprovedReport, orderReviewers]
    );

    // A4/A5: the signature toggles and the letterhead selector are
    // presentation settings — they decide what the final clinical document
    // asserts about who signed it and under whose letterhead, so they belong
    // to the assigned reviewer in EVERY state.
    //
    // DRAFT is explicitly NOT an author window for these. The author owns
    // clinical CONTENT in DRAFT and nothing else; a new report's signature
    // settings come from the template's defaults, resolved server-side. The
    // backend enforces the same boundary — a content save carries the
    // persisted presentation forward regardless of the request body, and a
    // letterhead change through the content path is refused outright — so
    // hiding the control here is the UX half, not the security half.
    /**
     * The reviewer CONTRACT for presentation, with no lifecycle state in it:
     * reviewer role + `reports:approve` + assigned to THIS order + same
     * tenant. Mirrors `_require_reviewer_contract` in
     * `report_authorization.py`.
     *
     * Céluma 1.3.1 manual-validation remediation (R5, CEL-131-08): separating
     * this from the window below is what lets the editor tell the two reasons
     * a control is unusable apart. Lacking AUTHORITY is permanent for this
     * user on this report, so the control is not rendered; being outside the
     * lifecycle WINDOW is a property of the report, so an authorized reviewer
     * still sees the control and sees why it is inert.
     */
    const hasReviewerPresentationAuthority = useMemo(
        () => userCanActAsReviewer(PERMS.REPORTS_APPROVE, orderReviewers),
        [userCanActAsReviewer, orderReviewers]
    );

    /**
     * The lifecycle window in which that authority can actually be exercised.
     *
     * Céluma 1.3.1 manual-validation remediation (R1, CEL-131-02): DRAFT was
     * added. Mirrors `PRESENTATION_EDITABLE_STATUSES` in
     * `report_authorization.py`, which is authoritative — this is the UX half.
     * APPROVED/PUBLISHED/RETRACTED stay frozen; the route back is Block B's
     * reopen.
     */
    const isReviewerPresentationWindow = useMemo(
        () =>
            (envelope?.status === "DRAFT" || envelope?.status === "IN_REVIEW") &&
            !legacyAuthoringBlocked &&
            hasReviewerPresentationAuthority,
        [envelope?.status, legacyAuthoringBlocked, hasReviewerPresentationAuthority]
    );

    /** Whether the presentation controls render as editable at all. */
    const canEditPresentation = isReviewerPresentationWindow;

    /**
     * Whether THIS user's save should also write clinical content.
     *
     * Céluma 1.3.1 manual-validation remediation (R1, CEL-131-02). Before R1
     * the two audiences could never overlap: presentation was IN_REVIEW-only
     * and the editor treats every non-DRAFT report as read-only, so a save in
     * DRAFT was always the author's and a save in IN_REVIEW was always the
     * reviewer's. Opening DRAFT to the reviewer removes that coincidence — a
     * user holding BOTH `pathologist` and `reviewer` (a real configuration in
     * a small laboratory, and the one `test_h0c_author_reviewer_bootstrap`
     * exists for) is now inside the reviewer's presentation window while
     * still being the author of a DRAFT.
     *
     * So the save path is chosen by CAPABILITY, not by the window: the
     * content route needs `reports:edit`, which the `reviewer` role
     * deliberately does not hold and must never be given (Block A §7). A user
     * who has it saves content; a user who does not has their presentation
     * changes written through the narrow reviewer route; a user who is both
     * gets both, in that order — see `runSave`.
     */
    const canSaveContent = useMemo(
        () => !isReadOnly && userHasPermission(PERMS.REPORTS_EDIT),
        [isReadOnly, userHasPermission]
    );

    // Céluma 1.4 (#12): a sample code can be corrected from the order page while this report is
    // open. When the author comes back to the tab, re-read ONLY the order's samples: the live
    // `sample_codes` preview follows the correction while everything the author typed (field values,
    // sections, figures, unsaved edits) stays untouched. The server resolves the real value on the
    // next save regardless of what this client holds.
    useEffect(() => {
        if (!canSaveContent || !reportId) return;
        let cancelled = false;
        const refreshSamples = async () => {
            if (document.visibilityState === "hidden") return;
            try {
                const fresh = await getReportFull(reportId);
                if (cancelled) return;
                setFullData((prev) => {
                    if (!prev || formatSampleCodes(prev.samples) === formatSampleCodes(fresh.samples)) return prev;
                    return { ...prev, samples: fresh.samples };
                });
            } catch { /* keep what is shown; the next save still stores the server's value */ }
        };
        window.addEventListener("focus", refreshSamples);
        document.addEventListener("visibilitychange", refreshSamples);
        return () => {
            cancelled = true;
            window.removeEventListener("focus", refreshSamples);
            document.removeEventListener("visibilitychange", refreshSamples);
        };
    }, [canSaveContent, reportId]);

    // Custom base fields (from template), ordered by template.base_order
    const customBaseFields = useMemo(() => {
        if (!template) return [];
        return resolveBaseOrder(template)
            .map((k) => {
                const v = template.base[k];
                return v && isCustomField(v) ? { key: k, field: v as ReportBaseFieldCustom } : null;
            })
            .filter((x): x is { key: string; field: ReportBaseFieldCustom } => x !== null);
    }, [template]);

    const hasCustomFields = customBaseFields.length > 0;

    // Sections from template, ordered by template.section_order
    const templateSections = useMemo(() => {
        if (!template) return [];
        return resolveSectionOrder(template)
            .map((k) => [k, template.sections[k]] as const)
            .filter(([, v]) => v?.is_visible);
    }, [template]);

    // ---------------------------------------------------------------------------
    // Céluma 1.5 (#97): report-level structure (order, additions, repetition, band formatting)
    // ---------------------------------------------------------------------------

    // The frozen (or, before the first save, to-be-frozen) template decides what can be added and
    // what is inherited. Without one (not V2, unreadable snapshot) the panel is not offered.
    const frozenBase = useMemo(
        () => ((templateDefaultsSource as { base?: Record<string, ReportBaseFieldConfig> } | null)?.base ?? null),
        [templateDefaultsSource],
    );
    const structureAvailable = Boolean(template && frozenBase && !legacyAuthoringBlocked);

    const structureBaseRows = useMemo<StructureBaseRow[]>(() => {
        if (!template || !frozenBase) return [];
        return resolveBaseOrder(template).flatMap((key): StructureBaseRow[] => {
            const field = template.base[key];
            if (!field?.is_visible) return [];
            const custom = isCustomField(field);
            if (!custom && !isPredefinedBaseKey(key, field)) return [];
            return [{
                key,
                label: resolveBaseFieldLabel(key, field),
                kind: custom ? "custom" : "predefined",
                origin: reportLayout.added_base.includes(key) ? "report" : "template",
                repeatEligible: !custom,
                templateRepeats: (frozenBase[key] as { repeat_on_every_page?: boolean } | undefined)?.repeat_on_every_page === true,
                repeatOverride: reportLayout.repeat[key],
                bandStyle: reportLayout.band_style[key] ?? {},
                firstPageStyle: reportLayout.first_page_style[key] ?? {},
            }];
        });
    }, [template, frozenBase, reportLayout]);

    const structureSectionRows = useMemo<StructureSectionRow[]>(
        () => templateSections.map(([key, section]) => ({
            key,
            label: section.label,
            type: section.type,
            origin: reportLayout.added_sections.includes(key) ? "report" : "template",
        })),
        [templateSections, reportLayout],
    );

    // Order changes count once per list; additions, repetition choices and formatted fields each count.
    const structureCustomizationCount = useMemo(() => {
        if (!template || !frozenBase) return 0;
        const frozen = templateDefaultsSource as { base_order?: string[]; section_order?: string[]; sections?: Record<string, unknown> } | null;
        const frozenBaseOrder = resolveBaseOrder({ base: frozenBase, base_order: frozen?.base_order });
        const frozenSectionOrder = resolveSectionOrder({ sections: (frozen?.sections ?? {}) as ReportTemplateJSON["sections"], section_order: frozen?.section_order });
        const relative = (order: string[], keep: Set<string>) => order.filter((k) => keep.has(k)).join("|");
        const sharedBase = new Set(frozenBaseOrder.filter((k) => template.base[k] !== undefined));
        const sharedSections = new Set(frozenSectionOrder.filter((k) => template.sections[k] !== undefined));
        const baseMoved = relative(resolveBaseOrder(template), sharedBase) !== relative(frozenBaseOrder, sharedBase);
        const sectionsMoved = relative(resolveSectionOrder(template), sharedSections) !== relative(frozenSectionOrder, sharedSections);
        return (baseMoved ? 1 : 0) + (sectionsMoved ? 1 : 0)
            + reportLayout.added_base.length + reportLayout.added_sections.length
            + Object.keys(reportLayout.repeat).length + Object.keys(reportLayout.band_style).length
            + Object.keys(reportLayout.first_page_style).length
            + (reportLayout.band_layout ? 1 : 0);
    }, [template, frozenBase, templateDefaultsSource, reportLayout]);

    const addablePredefined = useMemo(
        () => addablePredefinedBaseKeys(frozenBase ? { base: frozenBase, sections: {} } : null, reportLayout)
            .map((key) => ({ key, label: resolveBaseFieldLabel(key, frozenBase?.[key]) })),
        [frozenBase, reportLayout],
    );

    /** Puts the visible keys in their new order and leaves every hidden key where it was. */
    const reorderVisible = (fullOrder: string[], visibleInNewOrder: string[]): string[] => {
        const visible = new Set(visibleInNewOrder);
        const queue = [...visibleInNewOrder];
        return fullOrder.map((k) => (visible.has(k) ? queue.shift() ?? k : k));
    };

    const updateLayout = (fn: (prev: ReportLayout) => ReportLayout) => {
        setReportLayout(fn);
        markEdited();
    };

    const withoutKey = <V,>(map: Record<string, V>, key: string): Record<string, V> => {
        const { [key]: _removed, ...rest } = map;
        void _removed;
        return rest;
    };

    const handleReorderBase = (keys: string[]) => {
        setTemplate((t) => (t ? { ...t, base_order: reorderVisible(resolveBaseOrder(t), keys) } : t));
        markEdited();
    };
    const handleReorderSections = (keys: string[]) => {
        setTemplate((t) => (t ? { ...t, section_order: reorderVisible(resolveSectionOrder(t), keys) } : t));
        markEdited();
    };
    const handleAddPredefined = (key: string) => {
        setTemplate((t) => {
            if (!t) return t;
            const source = t.base[key] ?? frozenBase?.[key] ?? DEFAULT_BASE_FIELDS[key];
            const order = resolveBaseOrder(t);
            return {
                ...t,
                base: { ...t.base, [key]: { ...source, is_visible: true } },
                base_order: order.includes(key) ? order : [...order, key],
            };
        });
        updateLayout((prev) => ({ ...prev, added_base: [...prev.added_base, key] }));
    };
    const handleAddCustomBase = (label: string, type: AddedBaseFieldType) => {
        const key = newAddedKey("base", Object.keys(template?.base ?? {}));
        const field: ReportBaseFieldCustom = { is_visible: true, label, value: "", type, is_custom: true };
        setTemplate((t) => (t ? { ...t, base: { ...t.base, [key]: field }, base_order: [...resolveBaseOrder(t), key] } : t));
        setBaseValues((prev) => ({ ...prev, [key]: "" }));
        updateLayout((prev) => ({ ...prev, added_base: [...prev.added_base, key] }));
    };
    const handleRemoveBase = (key: string) => {
        setTemplate((t) => {
            if (!t) return t;
            const frozen = frozenBase?.[key];
            if (frozen && !isCustomField(t.base[key])) {
                // A predefined field the template hides: back to the template's own definition.
                return { ...t, base: { ...t.base, [key]: { ...frozen } } };
            }
            return { ...t, base: withoutKey(t.base, key), base_order: resolveBaseOrder(t).filter((k) => k !== key) };
        });
        setBaseValues((prev) => withoutKey(prev, key));
        updateLayout((prev) => ({
            ...prev,
            added_base: prev.added_base.filter((k) => k !== key),
            repeat: withoutKey(prev.repeat, key),
            band_style: withoutKey(prev.band_style, key),
            first_page_style: withoutKey(prev.first_page_style, key),
        }));
    };
    const handleAddSection = (label: string, type: AddedSectionType) => {
        const key = newAddedKey("section", Object.keys(template?.sections ?? {}));
        const section: ReportSectionTextCustom = { is_visible: true, label, type, content: "", is_custom: true };
        setTemplate((t) => (t ? { ...t, sections: { ...t.sections, [key]: section }, section_order: [...resolveSectionOrder(t), key] } : t));
        setSectionContent((prev) => ({ ...prev, [key]: "" }));
        updateLayout((prev) => ({ ...prev, added_sections: [...prev.added_sections, key] }));
    };
    const handleRemoveSection = (key: string) => {
        setTemplate((t) => (t ? {
            ...t,
            sections: withoutKey(t.sections, key),
            section_order: resolveSectionOrder(t).filter((k) => k !== key),
        } : t));
        setSectionContent((prev) => withoutKey(prev, key));
        setExcludedTables((prev) => withoutKey(prev, key));
        updateLayout((prev) => ({ ...prev, added_sections: prev.added_sections.filter((k) => k !== key) }));
    };
    const handleSetRepeat = (key: string, choice: boolean | undefined) => {
        updateLayout((prev) => ({
            ...prev,
            repeat: choice === undefined ? withoutKey(prev.repeat, key) : { ...prev.repeat, [key]: choice },
        }));
    };
    const handleApplyFormat = (key: string, next: FieldFormatValue) => {
        // #111: applying the dialog without changes keeps the report untouched (and not "edited").
        if (
            sameStoredStyle(next.band, reportLayout.band_style[key] ?? {})
            && sameStoredStyle(next.firstPage, reportLayout.first_page_style[key] ?? {})
        ) return;
        updateLayout((prev) => ({
            ...prev,
            band_style: isEmptyBandStyle(next.band) ? withoutKey(prev.band_style, key) : { ...prev.band_style, [key]: next.band },
            first_page_style: isEmptyFirstPageStyle(next.firstPage)
                ? withoutKey(prev.first_page_style, key)
                : { ...prev.first_page_style, [key]: next.firstPage },
        }));
    };

    // Images section key
    const imagesSectionKey = useMemo(
        () => templateSections.find(([, v]) => v.type === "images")?.[0] ?? null,
        [templateSections]
    );

    // ---------------------------------------------------------------------------
    // Load data
    // ---------------------------------------------------------------------------

    useEffect(() => {
        (async () => {
            setLoadingData(true);
            setLoadError(null);
            setTemplateDefaultsSource(null);
            setReportLayout(emptyReportLayout());
            // #68: whatever is loaded now is the saved baseline.
            markSaved(editRevisionRef.current);
            setSaveFailure(null);
            try {
                if (reportId) {
                    // ---- Edit existing report ----
                    let full: ReportFullResponse;
                    try {
                        full = await getReportFull(reportId);
                    } catch {
                        // Fallback: the /full endpoint may not exist yet; build from simple get + order
                        const simpleReport = await getJSON<ReportEnvelope>(`/v1/reports/${reportId}`);
                        let orderData: ReportFullResponse["order"] | null = null;
                        let patientData: ReportFullResponse["patient"] | null = null;
                        let samplesData: ReportFullResponse["samples"] = [];
                        if (simpleReport.order_id) {
                            try {
                                const oFull = await getJSON<{
                                    order: ReportFullResponse["order"];
                                    patient: ReportFullResponse["patient"];
                                    samples: ReportFullResponse["samples"];
                                }>(`/v1/laboratory/orders/${simpleReport.order_id}/full`);
                                orderData = oFull.order;
                                patientData = oFull.patient;
                                samplesData = oFull.samples;
                            } catch { /* ignore */ }
                        }
                        full = {
                            order: orderData ?? {
                                id: simpleReport.order_id, order_code: "", status: "",
                                patient_id: "", tenant_id: simpleReport.tenant_id, branch_id: simpleReport.branch_id,
                            },
                            patient: patientData ?? {
                                id: "", tenant_id: "", branch_id: "", patient_code: "",
                            },
                            samples: samplesData,
                            report: simpleReport,
                            template: (simpleReport as unknown as Record<string, unknown>).template as ReportTemplateJSON ?? null,
                        };
                    }

                    setFullData(full);
                    setEnvelope(full.report);
                    // #92: the defaults baseline is the version's own frozen snapshot only.
                    setTemplateDefaultsSource(frozenTemplateOfReport(full.report?.report));
                    if (full.report?.title) {
                        setReportTitle(full.report.title);
                        setTitleWasManuallySet(true);
                    }

                    // Determine the template: from report snapshot, from response, or fetch from study type
                    let tmpl: ReportTemplateJSON | null =
                        full.report?.template ?? full.template ?? null;

                    // If no template in the report, try fetching from the order's study type
                    if (!tmpl || (!tmpl.base && !tmpl.sections) || (Object.keys(tmpl.base ?? {}).length === 0 && Object.keys(tmpl.sections ?? {}).length === 0)) {
                        if (full.order?.study_type_id) {
                            try {
                                const st = await getStudyType(full.order.study_type_id);
                                setStudyTypeName(st.name);
                                if (st.default_report_template_id) {
                                    const tpl = await getReportTemplateById(st.default_report_template_id);
                                    tmpl = tpl.template_json;
                                }
                            } catch { /* ignore */ }
                        }
                    } else {
                        // Template exists, still try to get study type name
                        if (full.order?.study_type_id) {
                            try {
                                const st = await getStudyType(full.order.study_type_id);
                                setStudyTypeName(st.name);
                            } catch { /* ignore */ }
                        }
                    }

                    const normalized =
                        !tmpl || !tmpl.base || !tmpl.sections
                            ? EMPTY_TEMPLATE_JSON
                            : normalizeReportTemplateJSON(tmpl);

                    const savedReport = full.report?.report;
                    const baseTmpl = mergePersistedContentIntoTemplateSnapshot(
                        normalized,
                        savedReport ?? undefined,
                    );
                    // An amendment has its own labels and shares Report.template
                    // with the delivered original. Only use the persisted V2 labels here.
                    const snapshot = savedReport?.rendering_snapshot as {
                        template?: Pick<ReportTemplateJSON, "sections">;
                    } | undefined;
                    const sections = { ...baseTmpl.sections };
                    if (full.report?.schema_version === 2) {
                        for (const key of DESCRIPTION_SECTION_KEYS) {
                            const label = snapshot?.template?.sections?.[key]?.label;
                            if (sections[key] && typeof label === "string") {
                                sections[key] = { ...sections[key], label };
                            }
                        }
                    }

                    // Fuse the saved report's order arrays into the template state so the
                    // editor panel and buildEnvelope both use the same effective order.
                    const { baseOrder: savedBO, sectionOrder: savedSO } = resolveDisplayOrder(baseTmpl, savedReport);
                    // Céluma 1.5 (#97): a predefined field this report added is shown although the
                    // template copy hides it (report-only custom items already arrive through the
                    // merge above, from the body's own definitions).
                    const savedLayout = full.report?.schema_version === 2 ? parseReportLayout(savedReport) : emptyReportLayout();
                    const layoutBase = { ...baseTmpl.base };
                    for (const key of savedLayout.added_base) {
                        if (isPredefinedBaseKey(key, layoutBase[key])) {
                            layoutBase[key] = { ...(layoutBase[key] ?? DEFAULT_BASE_FIELDS[key]), is_visible: true };
                        }
                    }
                    setReportLayout(savedLayout);
                    const effectiveTmpl: ReportTemplateJSON = {
                        ...baseTmpl,
                        base: layoutBase,
                        sections,
                        base_order: savedBO,
                        section_order: savedSO,
                    };
                    setTemplate(effectiveTmpl);

                    // Populate base custom values (saved value → template default → "")
                    const savedBase = full.report?.report?.base ?? {};
                    const bv: Record<string, string> = {};
                    Object.entries(effectiveTmpl.base).forEach(([k, v]) => {
                        if (isCustomField(v)) {
                            bv[k] = (savedBase[k]?.value as string) || (v as ReportBaseFieldCustom).value || "";
                        }
                    });
                    setBaseValues(bv);

                    // Populate section content from saved report or template defaults
                    const savedSections = full.report?.report?.sections ?? {};
                    const sc: Record<string, string | TemplateImageItem[]> = {};
                    Object.entries(effectiveTmpl.sections).forEach(([k, v]) => {
                        if (v.type === "images") {
                            const saved = savedSections[k];
                            sc[k] = (saved && Array.isArray(saved.content) ? saved.content : []) as TemplateImageItem[];
                        } else {
                            const saved = savedSections[k];
                            sc[k] = (saved?.content as string) || (v as ReportSectionText).content || "";
                        }
                    });
                    setSectionContent(sc);
                    const excluded: Record<string, true> = {};
                    Object.entries(effectiveTmpl.sections).forEach(([k, v]) => {
                        if (!isSectionIncludedInReport(v, savedSections[k])) excluded[k] = true;
                    });
                    setExcludedTables(excluded);

                    // Initialize signature toggles: prefer saved content, fall back to template defaults.
                    const savedSig = resolveSignatureMetadata(full.report?.report ?? null);
                    const tmplSig = resolveSignatureMetadata(effectiveTmpl);
                    const showInit = full.report?.report?.signatureMetadata !== undefined
                        ? savedSig.show_signature_section
                        : tmplSig.show_signature_section;
                    const requireInit = full.report?.report?.signatureMetadata !== undefined
                        ? savedSig.require_digital_signature
                        : tmplSig.require_digital_signature;
                    setShowSignatureSection(showInit);
                    setRequireDigitalSignature(showInit && requireInit);
                    // Céluma 1.4 (#13): the author's change note of an amendment draft.
                    setAmendmentNote(full.report?.report?.amendment?.change_note ?? "");

                } else if (prefilledOrderId) {
                    // ---- Create new report from order ----
                    const orderFull = await getJSON<{
                        order: ReportFullResponse["order"];
                        patient: ReportFullResponse["patient"];
                        samples: ReportFullResponse["samples"];
                    }>(`/v1/laboratory/orders/${prefilledOrderId}/full`);

                    const pseudoFull: ReportFullResponse = {
                        order: orderFull.order,
                        patient: orderFull.patient,
                        samples: orderFull.samples,
                        report: null as unknown as ReportEnvelope,
                        template: null,
                    };
                    setFullData(pseudoFull);

                    // The study type is no longer the template's source (1.4.1), but its name still fills the
                    // title and the `study_type` field, so an unreadable study type is a blocked state rather
                    // than a report saved with an empty field.
                    let tmplRaw: TemplateOrderInput | null = null;
                    let studyTypeReadable = true;
                    if (orderFull.order.study_type_id) {
                        try {
                            const st = await getStudyType(orderFull.order.study_type_id);
                            setStudyTypeName(st.name);
                        } catch (stErr) {
                            studyTypeReadable = false;
                            setV2BlockedReason(classifyConfigFailure(stErr));
                            setV2BlockedDetail(getErrorMessage(stErr, "") || null);
                            setV2ConfigBlocked(true);
                        }
                    }
                    // Céluma 1.4.1: the clinical template is the ORDER's effective one — the choice
                    // persisted on the order, else the sample type's default when the samples agree,
                    // else the study type's — and the letterhead is resolved for it, in one read.
                    // Before 1.4.1 this read the study type's template, so a template chosen at
                    // registration never reached the report.
                    //
                    // Third post-Phase 2 remediation—issue F still holds: every failure is an explicit
                    // BLOCKED state, and Legacy is never rendered (#22). H-0c still holds: a failed READ
                    // is classified by HTTP status, never reported as a missing letterhead.
                    if (studyTypeReadable) {
                        try {
                            const defaults = await getOrderReportDefaults(prefilledOrderId);
                            if (defaults.template_id) setResolvedTemplateId(defaults.template_id);
                            // Block C: `active_template_version_id` is deliberately NOT part of this
                            // condition. A V2 report needs a clinical template and a resolved letterhead
                            // presentation; an administrative version row is not one of them.
                            if (
                                defaults.v2_blocked_reason ||
                                !defaults.template_id ||
                                !defaults.letterhead_presentation
                            ) {
                                const reason = defaults.v2_blocked_reason
                                    ?? (defaults.template_id ? "NO_LETTERHEAD" : "NO_TEMPLATE");
                                setV2BlockedReason(reason);
                                const candidates = (defaults.template_candidates ?? []).map((c) => c.name);
                                setV2BlockedDetail(
                                    defaults.v2_blocked_detail
                                    ?? (reason === "TEMPLATE_AMBIGUOUS" && candidates.length
                                        ? `Plantillas sugeridas: ${candidates.join(", ")}.`
                                        : reason === "TEMPLATE_INACTIVE" && defaults.template_name
                                            ? `Plantilla elegida: ${defaults.template_name}.`
                                            : null),
                                );
                                setV2ConfigBlocked(true);
                            } else {
                                const templateId = defaults.template_id;
                                const tpl = await getReportTemplateById(templateId);
                                tmplRaw = tpl.template_json;
                                // Céluma 1.3.1 Block C (CEL-131-05): `tmplRaw` is the LIVE
                                // `ReportTemplate.template_json` — what the backend freezes into the
                                // new report at creation — never an ACTIVE version's frozen copy.
                                // C-8: the token comes from the SAME response as the structure it
                                // describes, and is echoed with `template_id` on create; the backend
                                // also refuses (409) if the order's template changed meanwhile.
                                setV2CreationTemplateId(templateId);
                                setV2CreationTemplateHash(tpl.template_hash);
                                // #92: the snapshot-to-be (same response as the hash echoed on create).
                                setTemplateDefaultsSource(
                                    tmplRaw && typeof tmplRaw === "object"
                                        ? (tmplRaw as unknown as Record<string, unknown>)
                                        : null,
                                );

                                // The resolved presentation arrives in the same response—without
                                // chaining calls that can partially fail.
                                setSelectedLetterheadVersionId(defaults.letterhead_version_id);
                                setSelectedLetterheadPresentation(defaults.letterhead_presentation);
                                setSelectedLetterheadName(defaults.letterhead_name ?? null);
                                setLetterheadResolutionSource(defaults.letterhead_resolution_source ?? null);
                                setSelectedLetterheadResources(defaults.letterhead_resolved_resources ?? null);

                                // The letterhead selector is secondary: if it fails to load, the user
                                // simply cannot change letterheads—V2 creation with the resolved one
                                // still works.
                                try {
                                    const { letterheads } = await listReportLetterheads();
                                    const options: LetterheadVersionOption[] = [];
                                    for (const lh of letterheads) {
                                        const { versions: lhVersions } = await listReportLetterheadVersions(lh.id);
                                        const activeLh = lhVersions.find((v) => v.status === "ACTIVE");
                                        if (activeLh) {
                                            options.push({ value: activeLh.id, label: lh.name, letterheadId: lh.id });
                                        }
                                    }
                                    setAvailableLetterheadVersions(options);
                                } catch { /* selector opcional */ }
                            }
                        } catch (cfgErr) {
                            setV2BlockedReason(classifyConfigFailure(cfgErr));
                            setV2BlockedDetail(getErrorMessage(cfgErr, "") || null);
                            setV2ConfigBlocked(true);
                        }
                    }
                    const tmplNew = tmplRaw ? normalizeReportTemplateJSON(tmplRaw) : EMPTY_TEMPLATE_JSON;
                    setTemplate(tmplNew);

                    // Initialize base custom values with template defaults
                    const bv: Record<string, string> = {};
                    Object.entries(tmplNew.base).forEach(([k, v]) => {
                        if (isCustomField(v)) bv[k] = (v as ReportBaseFieldCustom).value || "";
                    });
                    setBaseValues(bv);

                    // Initialize section content with template defaults
                    const sc: Record<string, string | TemplateImageItem[]> = {};
                    Object.entries(tmplNew.sections).forEach(([k, v]) => {
                        if (v.type === "images") {
                            sc[k] = [];
                        } else {
                            sc[k] = (v as ReportSectionText).content || "";
                        }
                    });
                    setSectionContent(sc);
                    setExcludedTables({});

                    // Inherit signature toggles from the template defaults for new reports.
                    const tmplSig = resolveSignatureMetadata(tmplNew);
                    setShowSignatureSection(tmplSig.show_signature_section);
                    setRequireDigitalSignature(tmplSig.require_digital_signature);
                }
            } catch (err) {
                setLoadError(getErrorMessage(err, "No se pudo cargar el reporte"));
            } finally {
                setLoadingData(false);
            }
        })();
    }, [reportId, prefilledOrderId, session.tenantId, reloadToken, markSaved]);

    // Fifth post-Phase 2 remediation (Observation A). The bootstrap above
    // loads letterheads only in the NEW-report (`prefilledOrderId`) branch.
    // A reopened saved report never loaded them, so even if the selector
    // appeared it had nothing to offer or show as the current letterhead name.
    // This effect covers that branch.
    //
    // It also runs in non-editable statuses: §4.5 requires displaying the
    // fixed letterhead as a read-only value, which requires its logical name
    // (never its version number, §4.3).
    useEffect(() => {
        if (!reportId || loadingData) return;
        if (envelope?.schema_version !== 2) return;  // Legacy has no letterhead.
        let cancelled = false;
        (async () => {
            try {
                const { letterheads } = await listReportLetterheads();
                const options: LetterheadVersionOption[] = [];
                for (const lh of letterheads) {
                    const { versions: lhVersions } = await listReportLetterheadVersions(lh.id);
                    const activeLh = lhVersions.find((v) => v.status === "ACTIVE");
                    if (activeLh) {
                        options.push({ value: activeLh.id, label: lh.name, letterheadId: lh.id });
                    }
                }
                if (cancelled) return;
                setAvailableLetterheadVersions(options);
                const currentId = envelope?.letterhead_version_id ?? null;
                if (currentId) {
                    setSelectedLetterheadVersionId(currentId);
                    const current = options.find((o) => o.value === currentId);
                    // If the current letterhead is no longer active (it was
                    // deactivated or its version was archived), preserve the
                    // report unchanged and merely lose its display name:
                    // historical snapshots are never rewritten.
                    if (current) setSelectedLetterheadName(current.label);
                }
            } catch {
                // The selector is secondary: if it fails to load, the report
                // remains fully editable with its current letterhead.
            }
        })();
        return () => { cancelled = true; };
    }, [reportId, loadingData, envelope?.schema_version, envelope?.letterhead_version_id]);

    // Fifth remediation (§4.4) warned before leaving with an unsaved letterhead
    // change only. Céluma 1.5 (#68): `UnsavedChangesGuard` now covers every
    // authored edit, the letterhead included (`handleChangeLetterheadVersion`
    // marks the draft edited).

    // User role fetched via useUserProfile hook above (no separate effect needed)

    // Figures of the report, derived synchronously from the section content.
    // (#20) This used to be a copy kept in sync by an effect, so every keystroke
    // rendered the caption textarea once with the previous value — React reset the
    // DOM value and the follow-up render wrote the new one, which moves the caret
    // to the end. The textarea must read the state that the keystroke just set.
    const reportImages = useMemo(
        () => (imagesSectionKey ? ((sectionContent[imagesSectionKey] ?? []) as TemplateImageItem[]) : []),
        [imagesSectionKey, sectionContent]
    );
    const reportImageRefs = useMemo(() => figureRefs(reportImages), [reportImages]);

    // (#18) Keep keyboard focus on the moved figure's control once it re-renders.
    // If the figure reached the first/last position its button is now disabled,
    // so focus falls to the opposite control instead of being lost.
    useLayoutEffect(() => {
        const pending = pendingFigureFocus.current;
        if (!pending) return;
        pendingFigureFocus.current = null;
        const card = document.querySelector<HTMLElement>(`[data-testid="report-figure-${CSS.escape(pending.key)}"]`);
        if (!card) return;
        const wanted = card.querySelector<HTMLButtonElement>(`button[aria-label^="${pending.direction === "up" ? "Subir" : "Bajar"} "]`);
        const other = card.querySelector<HTMLButtonElement>(`button[aria-label^="${pending.direction === "up" ? "Bajar" : "Subir"} "]`);
        (wanted && !wanted.disabled ? wanted : other)?.focus();
    }, [sectionContent]);

    // ---------------------------------------------------------------------------
    // Build envelope for save/preview
    // ---------------------------------------------------------------------------

    // Everything the author types. The preview is composed from a SETTLED copy of this (see
    // `previewEnvelope`); save, submit and local print always read the live values.
    const composeEnvelope = useCallback((content: AuthoredContent): ReportEnvelope => {
        const tmpl = template ?? EMPTY_TEMPLATE_JSON;
        // The editor's template already carries this report's order: the stored one when the report
        // was loaded (see the loader), changed only by the structure panel (#97).
        const tmplWithSavedOrder = { ...tmpl, base_order: resolveBaseOrder(tmpl), section_order: resolveSectionOrder(tmpl) };
        const report = buildEmptyReportContent(tmplWithSavedOrder);

        // Fill predefined base values from full data
        if (fullData) {
            const patient = fullData.patient;
            const order = fullData.order;
            if (patient && report.base["patient"]) report.base["patient"].value =
                `${patient.first_name ?? ""} ${patient.last_name ?? ""}`.trim() || patient.patient_code;
            if (report.base["order_code"]) report.base["order_code"].value = order.order_code || "";
            if (report.base["study_type"]) report.base["study_type"].value = studyTypeName || "";
            if (patient && report.base["patient_age"]) {
                let age: number | null = null;
                if (patient.dob) {
                    const birth = new Date(patient.dob);
                    const today = new Date();
                    age = today.getFullYear() - birth.getFullYear();
                    const m = today.getMonth() - birth.getMonth();
                    if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
                }
                report.base["patient_age"].value = age !== null ? `${age} años` : "";
            }
            if (report.base["requesting_physician"]) {
                // Céluma 1.4 (#16): all external requesting physicians (no primary), joined as the server does.
                const names = (order.requesting_physicians ?? []).map((p) => p.full_name).filter(Boolean);
                report.base["requesting_physician"].value =
                    names.length > 0 ? names.join("; ") : (order.requesting_physician?.full_name || order.requested_by || "");
            }
            if (report.base["expediente"]) {
                report.base["expediente"].value = order.expediente ?? "";
            }
            // Céluma 1.4 (#12): the order's actual sample codes, never typed by the author. While the
            // content is editable the preview follows the live samples (so a code corrected elsewhere
            // shows up without touching the author's edits); once it is not, the stored value stands,
            // exactly like `reception_date` (the server stops refreshing it with authoring).
            if (report.base["sample_codes"]) {
                const persistedCodes = envelope?.report?.base?.["sample_codes"]?.value;
                report.base["sample_codes"].value = isReadOnly && typeof persistedCodes === "string"
                    ? persistedCodes
                    : formatSampleCodes(fullData.samples);
            }
        }

        // Céluma 1.3.1 manual-validation remediation (R3, CEL-131-04).
        //
        // `reception_date` and `delivery_date` are SERVER-owned: the backend
        // resolves them (`report_metadata.py`) and overwrites whatever the
        // client sends, so there is deliberately no client-side computation
        // for them here — unlike the five fields above. But
        // `buildEmptyReportContent` rebuilds every base field with `value:
        // ""`, so the preview showed both of them permanently blank ("Sin
        // especificar") even when the stored document had a real reception
        // date and, after signing, a real delivery date. The editor was
        // showing the author a document that did not match the one the PDF
        // renders from the same body.
        //
        // Carrying the PERSISTED value forward fixes the display without
        // inventing a second source of truth: the value shown is the one the
        // server wrote, and the server discards this field on every authoring
        // save regardless (`apply_authoritative_report_metadata`), so nothing
        // here can forge or preserve a value the backend would not accept.
        // `delivery_date` is the reason this matters after publication too —
        // it is written once, at signing, and the editor is the only place a
        // signed report is read back before the PDF.
        const persistedBase = envelope?.report?.base;
        if (persistedBase) {
            for (const key of SERVER_OWNED_PREVIEW_KEYS) {
                const persisted = persistedBase[key]?.value;
                if (report.base[key] && typeof persisted === "string") {
                    report.base[key].value = persisted;
                }
            }
        }

        // Fill custom base values
        customBaseFields.forEach(({ key }) => {
            if (report.base[key]) report.base[key].value = content.baseValues[key] || "";
        });

        // Fill sections
        Object.entries(content.sectionContent).forEach(([k, v]) => {
            if (!report.sections[k]) return;
            if (Array.isArray(v)) {
                (report.sections[k] as { content: TemplateImageItem[] }).content = v;
            } else {
                (report.sections[k] as { content: string }).content = v;
            }
        });
        // Céluma 1.5 (#90): only an explicit exclusion is written; an included table carries no flag.
        Object.entries(report.sections).forEach(([k, section]) => {
            if (section.type !== "table") return;
            const text = section as ReportSectionText;
            if (content.excludedTables[k]) text.include_in_report = false;
            else delete text.include_in_report;
        });

        // Preserve any signature_url the backend embedded at sign-time so saving
        // a draft after signing does not strip it from the JSON body.
        const preservedSignatureUrl = envelope?.report?.signatureMetadata?.signature_url ?? null;
        report.signatureMetadata = {
            show_signature_section: showSignatureSection,
            require_digital_signature: showSignatureSection && requireDigitalSignature,
            ...(preservedSignatureUrl ? { signature_url: preservedSignatureUrl } : {}),
        };

        // Céluma 1.5 (#97): this report's own structure/formatting overrides. Nothing is written when
        // nothing is customized, so such a body is saved exactly as before.
        // Read live (not through the settled preview copy): a structural choice shows at once.
        const layoutBlock = serializeReportLayout(reportLayout);
        if (layoutBlock) (report as unknown as Record<string, unknown>).report_layout = layoutBlock;

        // Céluma 1.4 (#13): an amendment draft keeps its identification; only
        // the change note is the author's (the backend ignores the rest).
        const persistedAmendment = envelope?.report?.amendment;
        if (persistedAmendment) {
            report.amendment = { ...persistedAmendment, change_note: amendmentNote };
        }

        // Céluma 1.3 Phase 2, Block C, Story C9: this function rebuilds
        // `report` from scratch from the template definition, which has no
        // notion of `schema_version`/`rendering_snapshot` — those live only
        // on the previously loaded V2 envelope. Without this, saving edited
        // clinical content on a V2 report would submit a body missing both
        // keys. The backend (create_report_new_version) now independently
        // re-attaches the frozen snapshot regardless of what is sent here —
        // see versioned-renderer-v2-contract.md — but preserving it here too
        // keeps the live preview correct while editing, before any save
        // round-trip, and keeps this payload honest about what the report
        // actually is.
        //
        // Post-Phase-2 remediation, bug 2 fix: for a brand-new report,
        // `envelope` is null, so the block above never had anything to
        // copy — schema_version/rendering_snapshot stayed undefined and
        // the preview always resolved to Legacy, even after a V2 template
        // + letterhead had already been resolved by the bootstrap effect.
        // This is the missing fallback: seed both directly from the
        // resolved/selected bootstrap state whenever there is no envelope
        // yet to inherit from.
        const existingSchemaVersion = envelope?.report?.schema_version;
        const existingRenderingSnapshot = envelope?.report?.rendering_snapshot;
        if (existingSchemaVersion !== undefined) {
            report.schema_version = existingSchemaVersion;
        } else if (v2CreationTemplateId && selectedLetterheadPresentation) {
            report.schema_version = 2;
        }
        if (existingRenderingSnapshot !== undefined) {
            // Fifth post-Phase 2 remediation: if the user just changed the
            // letterhead of an already saved DRAFT, the preview must reflect
            // it NOW, without waiting for saving. Replace only `presentation`
            // on the frozen snapshot—`template` and clinical content remain
            // byte-for-byte unchanged, precisely the §3.3 invariant. This is
            // preview-only: the backend authoritatively resolves presentation
            // from `letterhead_version_id` and never trusts the client snapshot.
            report.rendering_snapshot =
                letterheadDirty && selectedLetterheadPresentation
                    ? {
                        ...(existingRenderingSnapshot as Record<string, unknown>),
                        presentation: selectedLetterheadPresentation,
                    }
                    : existingRenderingSnapshot;
        } else if (v2CreationTemplateId && selectedLetterheadPresentation) {
            report.rendering_snapshot = {
                schema_version: 2,
                // The snapshot-to-be is the bootstrapped template (#92), never the editor's copy with
                // this report's own additions (#97), which travel in `report_layout` instead.
                template: (templateDefaultsSource ?? tmplWithSavedOrder) as unknown as Record<string, unknown>,
                presentation: selectedLetterheadPresentation,
            };
        }

        return {
            id: envelope?.id ?? "",
            version_no: envelope?.version_no ?? 1,
            status: envelope?.status ?? "DRAFT",
            order_id: fullData?.order.id ?? envelope?.order_id ?? "",
            tenant_id: fullData?.order.tenant_id ?? session.tenantId,
            branch_id: fullData?.order.branch_id ?? session.branchId,
            title: content.reportTitle || "Reporte sin título",
            published_at: envelope?.published_at ?? null,
            created_by: session.userId || envelope?.created_by || "",
            signed_by: envelope?.signed_by ?? null,
            signed_at: envelope?.signed_at ?? null,
            template: tmpl,
            report,
            // V2 metadata is server-authoritative (see B6/C9) — carried
            // through only for the live preview's benefit, never trusted by
            // the backend as an instruction to change these. For a brand-new
            // report, `envelope` is still null, so `v2CreationTemplateId`/
            // `selectedLetterheadVersionId` (Céluma 1.3.1 Block C /
            // post-Phase-2 remediation) are what actually reach the backend;
            // once a report exists, its own template_version_id /
            // letterhead_version_id always win and are never reconsidered
            // (D10: "do not re-query the active version").
            schema_version: envelope?.schema_version ?? (v2CreationTemplateId ? 2 : undefined),
            // Céluma 1.3.1 Block C (CEL-131-05): the V2 selector on create.
            // Only ever sent for a report that does not exist yet — an
            // existing report is identified by its own frozen snapshot, and
            // `create_report` is the only route that reads this.
            template_id: envelope ? undefined : (v2CreationTemplateId ?? undefined),
            // C-8: travels with `template_id` and only with it. The backend
            // requires it for that selector and compares it against the
            // template as it stands at save time.
            template_hash: envelope ? undefined : (v2CreationTemplateHash ?? undefined),
            // Provenance only, and only ever the report's own. The editor
            // never proposes one: a report created through `template_id`
            // honestly has none.
            template_version_id: envelope?.template_version_id ?? undefined,
            // Fifth post-Phase 2 remediation (Observation A): the user's
            // selection wins over the saved value. The order was reversed, so
            // a persisted report's envelope always reinstated its own
            // letterhead and the backend never saw the new choice. For a
            // non-DRAFT report, selectedLetterheadVersionId is initialized
            // from the envelope and the selector is disabled, so this cannot
            // bypass the freeze—the backend also rejects it with 409.
            letterhead_version_id: selectedLetterheadVersionId ?? envelope?.letterhead_version_id ?? undefined,
            generated_by_renderer_version: envelope?.generated_by_renderer_version,
            // A saved report has its own backend-resolved URLs. A new report
            // does not yet exist, so use those of the resolved/selected
            // letterhead—otherwise the preview renders the neutral logo even
            // when the letterhead configures logos.
            //
            // Fifth remediation: after an unsaved letterhead change, envelope
            // URLs belong to the PREVIOUS letterhead; the preview must use the
            // new ones (including no-logo cases, which is why `letterheadDirty`
            // decides instead of a chained `??`).
            resolved_resources: letterheadDirty
                ? (selectedLetterheadResources ?? undefined)
                : (envelope?.resolved_resources ?? selectedLetterheadResources ?? undefined),
        };
    }, [
        template, fullData, customBaseFields, envelope, session, isReadOnly,
        studyTypeName, showSignatureSection, requireDigitalSignature,
        v2CreationTemplateId, v2CreationTemplateHash, selectedLetterheadVersionId,
        selectedLetterheadPresentation,
        selectedLetterheadResources, letterheadDirty, amendmentNote, templateDefaultsSource, reportLayout,
    ]);

    const buildEnvelope = useCallback(
        (): ReportEnvelope => composeEnvelope({ baseValues, sectionContent, excludedTables, reportTitle }),
        [composeEnvelope, baseValues, sectionContent, excludedTables, reportTitle],
    );

    // Live preview envelope.
    //
    // Céluma 1.4 (#29 follow-up): the preview paginates the whole document and measures layout for
    // every block, which is far too heavy to repeat on each keystroke. What the author types is
    // therefore previewed after a short pause (`PREVIEW_IDLE_MS`, at most `PREVIEW_MAX_WAIT_MS` into
    // a long burst of typing); every other input of the preview (letterhead, template, status,
    // order data…) still applies at once, because `composeEnvelope` depends on them directly. The
    // inputs, save, submit and local print never read this settled copy.
    const liveContent = useMemo<AuthoredContent>(
        () => ({ baseValues, sectionContent, excludedTables, reportTitle }),
        [baseValues, sectionContent, excludedTables, reportTitle],
    );
    const previewTiming = useMemo(() => {
        let chars = reportTitle.length;
        for (const v of Object.values(sectionContent)) if (typeof v === "string") chars += v.length;
        return previewDelays(chars);
    }, [sectionContent, reportTitle]);
    const { settled: settledContent, stale: previewStale, flush: flushPreviewContent } = useSettledValue(
        liveContent,
        previewTiming.idleMs,
        previewTiming.maxWaitMs,
        template, // another report/version was loaded: show it at once
    );
    // Without the memo above, a lookup rebuilt on every render would repaginate the preview each time.
    const signerLookup = useMemo(
        () => (fullData?.order.reviewers ?? []).map((r) => ({ id: r.id, name: r.name })),
        [fullData?.order.reviewers],
    );
    const previewEnvelope = useMemo(() => {
        if (!template) return null;
        try { return composeEnvelope(settledContent); } catch { return null; }
    // Post-Phase-2 remediation: `composeEnvelope` carries the letterhead selection (a change of the
    // "Membrete" selector once left the preview showing the old branding), so it must stay a dependency.
    }, [template, composeEnvelope, settledContent]);
    // Céluma 1.4 (#47): every refresh repaginates the preview; keep the reader on the same figure/page.
    usePreviewScrollAnchor(previewPagesContainerRef, previewPagesRef, previewEnvelope, signerLookup, reportId);

    // Post-Phase 2 remediation (bug 3 fix): the "Letterhead" selector. Unlike
    // the old "Template version" selector it replaces, this NEVER touches
    // `template`/`baseValues`/`sectionContent`: a letterhead change is a pure
    // presentation swap. Only `selectedLetterheadPresentation` changes,
    // which flows into `buildEnvelope()`'s `rendering_snapshot.presentation`
    // and re-renders the preview immediately — clinical content already
    // typed by the user is never rebuilt or reset.
    //
    // Fifth post-Phase 2 remediation: this is no longer limited to a new
    // report. It still saves nothing on its own (§4.4: "do not save
    // automatically"): it marks the form modified and the change is sent with
    // visible content on the next "Save".
    const handleChangeLetterheadVersion = async (option: LetterheadVersionOption) => {
        setLetterheadChanging(true);
        try {
            const versionDetail = await getReportLetterheadVersion(option.letterheadId, option.value);
            setSelectedLetterheadVersionId(option.value);
            setSelectedLetterheadPresentation(versionDetail.configuration);
            setSelectedLetterheadName(option.label);
            setLetterheadResolutionSource("EXPLICIT");
            setSelectedLetterheadResources(versionDetail.resolved_resources ?? null);
            setLetterheadDirty(option.value !== (envelope?.letterhead_version_id ?? null));
            if (option.value !== selectedLetterheadVersionId) markEdited();
        } catch {
            message.error("Error al cargar el membrete seleccionado");
        } finally {
            setLetterheadChanging(false);
        }
    };

    // ---------------------------------------------------------------------------
    // Handlers
    // ---------------------------------------------------------------------------

    /**
     * Céluma 1.3.1 Block A (A4): the reviewer's save.
     *
     * A reviewer has no `reports:edit`, so `saveReportVersion` (which posts a
     * whole new version) would 403 for them. While the report is IN_REVIEW
     * their edits are limited to the three presentation settings, which the
     * narrow PATCH route accepts and nothing else does.
     */
    const handleSavePresentation = async ({ silent = false } = {}) => {
        if (!envelope?.id) return;
        try {
            await updateReportPresentation(envelope.id, {
                show_signature_section: showSignatureSection,
                require_digital_signature:
                    showSignatureSection && requireDigitalSignature,
                ...(letterheadDirty && selectedLetterheadVersionId
                    ? { letterhead_version_id: selectedLetterheadVersionId }
                    : {}),
            });
            setLetterheadDirty(false);
            // Suppressed when a content save follows in the same click: one
            // user action deserves one confirmation, and the content save's
            // own toast is the one that reports the whole outcome.
            if (!silent) message.success("Configuración del reporte guardada");
        } catch (err) {
            showCelumaApiError(err, "No se pudo guardar la configuración del reporte.");
            throw err;
        }
    };

    /**
     * THE save. Both "Guardar" affordances call exactly this — the top one in
     * the workflow header and the bottom one at the end of the editable
     * content (manual-validation remediation, R7). There is one save
     * operation and two ways to invoke it; nothing about the request, the
     * validation, the authorization, the error handling or the success
     * handling is duplicated per button.
     *
     * `isSaving` is what makes the two buttons agree and what makes a
     * double-submit impossible: it disables BOTH (they read the same state)
     * and the guard below drops a second call that arrives anyway — a
     * double-click, or one click on each button in quick succession.
     */
    const handleSave = async () => {
        if (isSaving) return;
        setIsSaving(true);
        // #68: the revision this save carries. Edits made while it is in
        // flight increment `editRevisionRef` and remain unsaved afterwards.
        const sentRevision = editRevisionRef.current;
        try {
            const outcome = await runSave();
            if (outcome.ok) {
                markSaved(sentRevision);
                setSaveFailure(null);
                setSavedOnce(true);
                // A new report gets its own editor URL, so the next save adds a
                // version instead of creating another report. The guard reads
                // the refs, so this redirect is not blocked.
                if (outcome.createdId) {
                    navigate(`/reports/${outcome.createdId}`, {
                        replace: true,
                        state: { ...(location.state as object | null), reportSaved: true },
                    });
                }
            }
        } catch (err) {
            // A rejected presentation save has already reported itself
            // (`showCelumaApiError`); it only needs the persistent state.
            setSaveFailure(toSaveFailure(err));
        } finally {
            setIsSaving(false);
        }
    };

    const toSaveFailure = (err: unknown): ReportSaveFailure =>
        isNetworkFailure(err)
            ? { kind: "network", message: "", retryable: true }
            : { kind: "server", message: getErrorMessage(err, ""), retryable: true };

    const runSave = async (): Promise<{ ok: boolean; createdId?: string }> => {
        // R1: a user may now be inside the reviewer's presentation window AND
        // be the author of the DRAFT. Both halves are saved, presentation
        // FIRST — the content route carries the PERSISTED presentation
        // forward (`enforce_author_presentation_boundary`), so writing
        // presentation after content would be immediately overwritten, while
        // writing it before means the content save carries the new values.
        if (isReviewerPresentationWindow) {
            await handleSavePresentation({ silent: canSaveContent });
            if (!canSaveContent) return { ok: true };
        }
        try {
            const env = buildEnvelope();
            let createdId: string | undefined;
            if (!env.id) {
                const saved = await saveReport(env);
                setEnvelope(saved);
                createdId = saved.id;
            } else {
                await saveReportVersion(env);
                setEnvelope({ ...env, status: "DRAFT" as ReportStatus });
            }
            // Fifth remediation: the letterhead change is persisted, so it is
            // no longer pending.
            setLetterheadDirty(false);
            setSubmitRejection(null);
            message.success("Reporte guardado");
            // Céluma 1.5 (#68): the author stays in the editor after saving
            // (it used to redirect to the order) and sees "Guardado".
            return { ok: true, createdId };
        } catch (err) {
            // Céluma 1.3.1 Block C (C-8): the stale-template conflict gets its
            // own message, because the generic one ("no se pudo guardar") would
            // leave the author with no idea why, or that reloading fixes it.
            //
            // Deliberately NOT done here: retrying against the new template
            // (that is the silent substitution this guard exists to prevent),
            // merging the two structures, or clearing the editor. The author's
            // content stays exactly where it is, so an author who hits this
            // can copy their work out before reloading. Retrying the same
            // request cannot succeed, so no retry is offered.
            if (err instanceof StaleReportTemplateError) {
                showCelumaApiError(
                    err,
                    "La plantilla de este reporte cambió mientras lo editabas. " +
                        "Vuelve a cargar el reporte para continuar con la plantilla actualizada.",
                );
                setSaveFailure({
                    kind: "server",
                    message: "la plantilla cambió; vuelve a cargar el reporte",
                    retryable: false,
                });
                return { ok: false };
            }
            const failure = toSaveFailure(err);
            message.error(
                failure.kind === "network"
                    ? "No se pudo guardar el reporte: sin conexión con el servidor."
                    : getErrorMessage(err, "No se pudo guardar el reporte"),
            );
            setSaveFailure(failure);
            return { ok: false };
        }
    };

    /**
     * Submit for review — DRAFT -> IN_REVIEW.
     *
     * Céluma 1.3.1 manual-validation remediation (R4, CEL-131-06): the `/full`
     * refresh. Submission is the moment the tenant's DEFAULT REVIEWER is
     * materialized into a real `ReportReview` row, server-side, when and only
     * when the order had no reviewer at all (see
     * `report_default_reviewer.py` and block-d/default-reviewer-contract.md).
     * That row is exactly what `fullData.order.reviewers` carries and what
     * every reviewer-contract flag in this editor is derived from — so before
     * this refresh, the submitter's own session still believed the order had
     * no reviewer, and the configured default looked as if it had never been
     * applied until the page was reloaded by hand. The backend was right the
     * whole time; the editor was reading a snapshot taken before the row
     * existed.
     *
     * Same ordering rule as `handleReopen` and the publication flow: the
     * status from the transition's own response is applied FIRST, and the
     * refresh may only enrich what the transition already confirmed. A
     * refresh failure therefore leaves a correctly IN_REVIEW report with a
     * stale reviewer list, never a report that looks unsubmitted.
     */
    // Céluma 1.5 (#65): what stands between this draft and review, from the rules the backend applies on
    // submission that the editor can already evaluate. Explanatory only — the server re-checks everything.
    const submitPrecheck = useMemo<ReviewBlocker[]>(() => {
        if (envelope?.status !== "DRAFT" || legacyAuthoringBlocked) return [];
        return reviewSubmissionPrecheck({
            saved: Boolean(envelope?.id),
            amendmentOpen: Boolean(envelope?.open_amendment),
            storedChangeNote: envelope?.report?.amendment?.change_note,
            editorChangeNote: amendmentNote,
            letterheadUnsaved: letterheadDirty,
            reviewers: orderReviewers,
        });
    }, [envelope?.status, envelope?.id, envelope?.open_amendment, envelope?.report?.amendment?.change_note,
        legacyAuthoringBlocked, amendmentNote, letterheadDirty, orderReviewers]);

    // Céluma 1.5 (#92): editable fields whose value still equals the default frozen in this report's
    // template snapshot. Advisory only — never part of `submitPrecheck`, so it cannot stop a submission.
    const templateDefaultBaseline = useMemo(
        () => buildTemplateDefaultBaseline(templateDefaultsSource),
        [templateDefaultsSource],
    );
    const templateDefaultMatches = useMemo(
        () => (loadingData || isReadOnly
            ? []
            : fieldsMatchingTemplateDefaults(templateDefaultBaseline, { template, baseValues, sectionContent })),
        [loadingData, isReadOnly, templateDefaultBaseline, template, baseValues, sectionContent],
    );
    const templateDefaultMatchIds = useMemo(
        () => new Set(templateDefaultMatches.map((m) => m.id)),
        [templateDefaultMatches],
    );
    /** Props of an eligible field's wrapper: a findable target, and a described group while it matches. */
    const templateFieldProps = (scope: TemplateDefaultScope, key: string, label: string) => {
        const id = templateDefaultFieldId(scope, key);
        const matched = templateDefaultMatchIds.has(id);
        return {
            "data-template-field": id,
            ...(matched
                ? { role: "group", "aria-label": label, "aria-describedby": templateDefaultCueId(id) }
                : {}),
        };
    };
    const templateCue = (scope: TemplateDefaultScope, key: string) => {
        const id = templateDefaultFieldId(scope, key);
        return templateDefaultMatchIds.has(id) ? <TemplateDefaultCue fieldId={id} /> : null;
    };

    const submissionBlockers = useMemo<ReviewBlocker[]>(() => {
        if (envelope?.status !== "DRAFT") return [];
        const advisory = templateDefaultsAdvisory(templateDefaultMatches);
        const listed = submitRejection
            ? [submitRejection, ...submitPrecheck.filter((b) => b.id !== submitRejection.id)]
            : submitPrecheck;
        return advisory ? [...listed, advisory] : listed;
    }, [envelope?.status, submitRejection, submitPrecheck, templateDefaultMatches]);

    /** Takes the user to the section a blocker belongs to. */
    const goToBlocker = useCallback((blocker: ReviewBlocker) => {
        const focusIn = (el: HTMLElement | null) => {
            if (!el) return false;
            el.scrollIntoView?.({ behavior: "smooth", block: "center" });
            const target = el.matches("input, textarea, button, [tabindex]")
                ? el
                : el.querySelector<HTMLElement>("input:not([disabled]), textarea:not([disabled]), button:not([disabled])");
            (target ?? el).focus?.({ preventScroll: true });
            return true;
        };
        switch (blocker.section) {
            case "amendment":
                if (focusIn(document.getElementById("amendment-change-note"))) return;
                break;
            case "letterhead":
                if (focusIn(document.querySelector<HTMLElement>('[data-testid="letterhead-panel"]'))) return;
                break;
            case "save":
            case "samples":
            case "images":
                if (focusIn(document.querySelector<HTMLElement>('[data-testid="report-save-top"]'))) return;
                break;
            case "reviewers":
                if (fullData?.order?.id) { navigate(`/orders/${fullData.order.id}`); return; }
                break;
            case "status":
                window.location.reload();
                return;
            case "template_defaults": {
                // #92: the first field that still matches its default (the editor's own control).
                const first = templateDefaultMatches[0];
                const field = first
                    ? document.querySelector<HTMLElement>(`[data-template-field="${CSS.escape(first.id)}"]`)
                    : null;
                if (field) {
                    field.scrollIntoView?.({ behavior: "smooth", block: "center" });
                    const control = field.querySelector<HTMLElement>(".ql-editor, textarea:not([disabled]), input:not([disabled])");
                    (control ?? field).focus?.({ preventScroll: true });
                    return;
                }
                break;
            }
            default:
                break;
        }
        focusIn(submissionBlockersRef.current);
    }, [fullData?.order?.id, navigate, templateDefaultMatches]);

    /** After a blocked submission: focus the section when it is on this page, else the list itself. */
    const focusFirstSection = useCallback((blocker: ReviewBlocker) => {
        const inPage = blocker.section === "amendment" || blocker.section === "letterhead"
            || blocker.section === "save" || blocker.section === "samples" || blocker.section === "images";
        // Wait a frame so a just-rendered list is in the DOM.
        requestAnimationFrame(() => {
            if (inPage) goToBlocker(blocker);
            else submissionBlockersRef.current?.focus?.();
        });
    }, [goToBlocker]);

    const handleSubmit = async () => {
        if (!envelope?.id) { message.warning("Guarda el reporte primero"); return; }
        // Céluma 1.5 (#65): requirements the editor can already see stop the submission here and take the
        // user to the first affected section (the amendment note of #13 is one of them).
        const pending = submitPrecheck.filter((b) => b.severity === "blocker");
        if (pending.length > 0) {
            showCelumaWarning(pending[0].title, pending[0].detail);
            focusFirstSection(pending[0]);
            return;
        }
        try {
            const result = await submitReport(envelope.id);
            setSubmitRejection(null);
            const newStatus = (result.status as ReportStatus) ?? "IN_REVIEW";
            setEnvelope((e) => e ? { ...e, status: newStatus } : e);
            message.success(spanishOr(result.message, "Reporte enviado a revisión."));
            try {
                const full = await getReportFull(envelope.id);
                setFullData(full);
                setEnvelope({ ...full.report, status: newStatus });
            } catch {
                // The report IS submitted. A refresh failure must not look
                // like a failed submission.
            }
        } catch (err) {
            // Céluma 1.5 (#65): the server's refusal names the affected section (sample codes of #12, retired
            // images, letterhead, reviewers, amendment note…) and stays listed until it is fixed.
            if (err instanceof ReportSubmitError) {
                setSubmitRejection(err.blocker);
                showCelumaWarning(err.blocker.title, err.blocker.detail);
                focusFirstSection(err.blocker);
                return;
            }
            showCelumaApiError(err, "No se pudo enviar el reporte a revisión.");
        }
    };

    /**
     * Céluma 1.4.4 — "Retirar de revisión". The author of the current, still undecided submission returns the report
     * to DRAFT to correct and resubmit it. Availability comes from the server (`review_withdrawal`), never from
     * the role or from this component's own guess. On any refusal (a decision won the race, a newer submission,
     * someone else's request) the editor re-reads the report so the stale action disappears.
     */
    const handleWithdrawReview = async () => {
        const submissionId = fullData?.review_withdrawal?.submission_id;
        if (!envelope?.id || !submissionId || isWithdrawingReview) return;
        setIsWithdrawingReview(true);
        try {
            const result = await withdrawReportFromReview(envelope.id, submissionId);
            const newStatus = (result.status as ReportStatus) ?? "DRAFT";
            setEnvelope((e) => e ? { ...e, status: newStatus } : e);
            message.success("Reporte retirado de revisión. Ya puedes corregirlo y volver a enviarlo.");
            try {
                const full = await getReportFull(envelope.id);
                setFullData(full);
                setEnvelope({ ...full.report, status: newStatus });
            } catch {
                // The report IS back in draft; a refresh failure must not look like a failed withdrawal.
            }
        } catch (err) {
            showCelumaWarning(
                "No se pudo retirar de revisión",
                err instanceof ReviewWithdrawalError ? err.message : "Ocurrió un error inesperado.",
            );
            if (err instanceof ReviewWithdrawalError) {
                try {
                    const full = await getReportFull(envelope.id);
                    setFullData(full);
                    setEnvelope(full.report);
                } catch {
                    // keep what is on screen; the next load shows the server's truth
                }
            }
        } finally {
            setIsWithdrawingReview(false);
        }
    };

    const handleApprove = async () => {
        if (!envelope?.id) return;
        try {
            const result = await approveReport(envelope.id, approveComment || undefined);
            setEnvelope((e) => e ? { ...e, status: result.status as ReportStatus } : e);
            setIsApproveModalVisible(false);
            setApproveComment("");
            message.success(spanishOr(result.message, "Reporte aprobado."));
        } catch (err) { message.error(getErrorMessage(err, "Error al aprobar")); }
    };

    const handleRequestChanges = async () => {
        if (!envelope?.id || !changesComment.trim()) { message.warning("Ingresa un comentario"); return; }
        try {
            const result = await requestChanges(envelope.id, changesComment);
            setEnvelope((e) => e ? { ...e, status: result.status as ReportStatus } : e);
            setIsChangesModalVisible(false);
            setChangesComment("");
            message.success(spanishOr(result.message, "Se solicitaron cambios; el reporte volvió a borrador."));
        } catch (err) { message.error(getErrorMessage(err, "Error al solicitar cambios")); }
    };

    /**
     * Céluma 1.3.1 Block B (CEL-131-03) — reopen an approved, unsigned report.
     *
     * The report returns to DRAFT and must travel submit -> IN_REVIEW ->
     * approve again before it can be signed, so the editor's APPROVED actions
     * ("Firmar y publicar", and this button itself) have to disappear the
     * moment the call succeeds. Both follow from the status in the response,
     * which is applied before the `/full` refresh — the same rule the
     * publication flow uses: the refresh may enrich what the transition
     * confirmed, never contradict it.
     */
    const handleReopen = async (password: string, reason?: string) => {
        if (!envelope?.id || isReopening) return;
        setIsReopening(true);
        setReopenConfirmError(null);
        try {
            const result = await reopenReport(envelope.id, { password, changelog: reason });
            const newStatus = (result.status as ReportStatus) ?? "DRAFT";
            setEnvelope((e) => (e ? { ...e, status: newStatus } : e));
            setIsReopenConfirmVisible(false);
            message.success(spanishOr(result.message, "Reporte reabierto."));
            try {
                const full = await getReportFull(envelope.id);
                setFullData(full);
                setEnvelope({ ...full.report, status: newStatus });
            } catch {
                // The report is ALREADY back to DRAFT. A refresh failure must
                // not look like a failed reopen, and must not restore the
                // APPROVED actions.
            }
        } catch (err) {
            if (isPasswordConfirmationError(err)) {
                // Nothing changed on the server: stay in the dialog.
                setReopenConfirmError(getErrorMessage(err, "No se pudo reabrir el reporte."));
                return;
            }
            showCelumaApiError(err, "No se pudo reabrir el reporte.");
        } finally {
            setIsReopening(false);
        }
    };

    /** Céluma 1.4 (#13): open an amendment of the published report. */
    const handleOpenAmendment = async (password: string, reason?: string, category?: string) => {
        if (!envelope?.id || isAmending || !reason || !category) return;
        setIsAmending(true);
        setAmendError(null);
        try {
            const result = await openReportAmendment(envelope.id, {
                password, reason, category: category as AmendmentCategory,
            });
            setIsAmendDialogVisible(false);
            message.success(spanishOr(result.message, "Enmienda abierta."));
            setReloadToken((n) => n + 1);
        } catch (err) {
            if (isPasswordConfirmationError(err)) {
                setAmendError(getErrorMessage(err, "No se pudo abrir la enmienda."));
                return;
            }
            showCelumaApiError(err, "No se pudo abrir la enmienda.");
        } finally {
            setIsAmending(false);
        }
    };

    /** Céluma 1.4 (#13): cancel the open amendment; the signed emission stays current. */
    const handleCancelAmendment = async (password: string, reason?: string) => {
        if (!envelope?.id || !openAmendment || isCancellingAmend || !reason) return;
        setIsCancellingAmend(true);
        setCancelAmendError(null);
        try {
            const result = await cancelReportAmendment(envelope.id, openAmendment.id, { password, reason });
            setIsCancelAmendVisible(false);
            message.success(spanishOr(result.message, "Enmienda cancelada."));
            setReloadToken((n) => n + 1);
        } catch (err) {
            if (isPasswordConfirmationError(err)) {
                setCancelAmendError(getErrorMessage(err, "No se pudo cancelar la enmienda."));
                return;
            }
            showCelumaApiError(err, "No se pudo cancelar la enmienda.");
        } finally {
            setIsCancellingAmend(false);
        }
    };

    /**
     * Manual-validation remediation (R7): the one "Guardar" control, rendered
     * twice.
     *
     * A long report made the header's Save button a scroll away, so a second
     * one now sits at the end of the editable content. It is deliberately NOT
     * a second implementation: this function is the only place the button
     * exists, so the two affordances share their visibility condition, their
     * label, their handler, their loading state and their disabled state by
     * construction rather than by two places being kept in agreement.
     *
     * Visibility is the authorization/lifecycle condition the top button
     * already used: an author may save while the report is editable, and an
     * assigned reviewer may save presentation inside their window. Someone
     * with neither gets no Save at all — at the top or the bottom.
     */
    const renderSaveButton = (testId: string) =>
        (!isReadOnly || isReviewerPresentationWindow) ? (
            <CelumaButton
                type="primary"
                size="small"
                icon={<SaveOutlined />}
                loading={isSaving}
                disabled={isSaving}
                onClick={handleSave}
                data-testid={testId}
            >
                {isReviewerPresentationWindow && !canSaveContent
                    ? "Guardar configuración"
                    : "Guardar reporte"}
            </CelumaButton>
        ) : null;

    /** Built once so the surrounding divider is rendered only when the button
     *  itself is — and so the element is not constructed twice per render. */
    const bottomSaveButton = renderSaveButton("report-save-bottom");

    // Céluma 1.5 (#68): visible save state, only where saving is possible —
    // read-only, signed and published reports show no indicator and no guard.
    const canSaveAnything = !isReadOnly || isReviewerPresentationWindow;
    const saveStatus = deriveReportSaveStatus({
        saving: isSaving,
        dirty: editRevision !== savedRevision,
        failure: saveFailure,
        savedOnce,
    });
    const saveStatusIndicator = canSaveAnything ? (
        <ReportSaveStatusIndicator status={saveStatus} failure={saveFailure} onRetry={handleSave} />
    ) : null;

    const promptUploadSignature = () => {
        showCelumaWarning(NO_SIGNATURE_TITLE, NO_SIGNATURE_DESCRIPTION);
        // The static Modal.warning renders nothing with React 19; use the <App> context one.
        (modal?.warning ?? Modal.warning)({
            title: "Firma digital requerida",
            content:
                "Este informe se va a firmar con firma digital, pero aún no tienes una imagen PNG cargada. Súbela en tu perfil para continuar.",
            okText: "Ir al perfil",
            okCancel: true,
            cancelText: "Más tarde",
            onOk: () => navigate("/profile"),
        });
    };

    /**
     * Fifth post-Phase 2 remediation (Observation B, §9.2/§9.3).
     *
     * Two changes from the previous version:
     *
     *  1. The requested version is the one announced by `sign-and-publish`
     *     (`officialPdfVersionNo`), not `envelope.version_no` derived from a
     *     refreshed `/full`. See sign-and-publish-response-contract.md.
     *
     *  2. Download uses a synthetic `<a download>` instead of
     *     `window.open(url, "_blank")`. `window.open` ran AFTER awaiting the
     *     presigned URL promise, so Safari no longer associated it with the
     *     user gesture and treated it as a popup: empty tab or silent block.
     *     See safari-pdf-download-contract.md.
     *
     * Errors are distinguished instead of displayed raw: this remediation's
     * actual failure was a 403 that the UI presented using the backend's
     * `detail` without identifying the problem type.
     */
    const handleDownloadOfficialPdf = async () => {
        const versionNo = officialPdfVersionNo ?? envelope?.version_no ?? null;
        if (!envelope?.id || versionNo == null) return;
        setIsDownloadingPdf(true);
        try {
            const { pdf_url } = await getOfficialPdfDownloadUrl(envelope.id, versionNo);
            // H-0c: canonical name, shared with the local copy. No version and
            // no patient identity — see lib/report_filename.ts.
            triggerBrowserDownload(
                pdf_url,
                officialPdfFilename(fullData?.order?.order_code, studyTypeName)
            );
        } catch (err) {
            if (err instanceof OfficialPdfDownloadError) {
                if (err.status === 403) {
                    message.error("No tienes permiso para descargar este reporte.");
                } else if (err.status === 404) {
                    message.error("El reporte o su PDF oficial no está disponible.");
                } else if (err.status === 409) {
                    message.error("El PDF oficial aún no está listo. Inténtalo de nuevo en unos segundos.");
                } else {
                    message.error(getErrorMessage(err, "No se pudo obtener el enlace de descarga del PDF oficial."));
                }
                return;
            }
            message.error(
                getErrorMessage(err, "Error al descargar el PDF oficial")
            );
        } finally {
            setIsDownloadingPdf(false);
        }
    };

    /**
     * Fourth remediation (Observation 1)—LOCAL printing. It never touches the
     * official PDF: does not call `getOfficialPdfDownloadUrl`, invoke
     * `sign-and-publish`, persist anything, or alter report status. The
     * visible mark (DRAFT / RETRACTED) ALWAYS derives from the envelope's real
     * status—this screen cannot print an unpublished report without a mark.
     */
    const handlePrintLocalCopy = async () => {
        // The preview may still be catching up with the last keystrokes: print what is written now.
        flushPreviewContent();
        await printLocalCopy(previewPagesRef, {
            // H-0c: the SAME canonical base as the official PDF, plus the
            // version and the LOCAL marker. Never the report's display title:
            // that carries the patient's name into the filename.
            filename: buildReportPdfFilename(
                fullData?.order?.order_code,
                studyTypeName,
                { version: envelope?.version_no, localCopy: true },
            ),
            mark: localPrintMarkForStatus(envelope?.status),
        });
    };

    /**
     * Céluma 1.4 (#13): "Firmar y publicar" first runs the local prerequisite
     * (a stored signature image when the report requires one), so the user is
     * not asked for a password only to be told to upload a signature, and
     * then opens the password confirmation. Nothing is sent before that.
     */
    const handleSignAndPublish = async () => {
        if (!envelope?.id || isSigningAndPublishing) return;
        // Use the live toggle state so an unsaved "Firma digital" change is honoured.
        // resolveSignatureMetadata mirrors the same precedence applied in buildEnvelope.
        const needsDigitalSignature = resolveSignatureMetadata({
            signatureMetadata: {
                show_signature_section: showSignatureSection,
                require_digital_signature: requireDigitalSignature,
            },
        }).require_digital_signature;

        if (needsDigitalSignature) {
            try {
                const sig = await getSignature();
                if (!sig?.has_signature) {
                    promptUploadSignature();
                    return;
                }
            } catch (err) {
                if (isSignatureMissingError(err)) {
                    promptUploadSignature();
                    return;
                }
                showCelumaApiError(err, "No pudimos verificar tu firma guardada. Inténtalo de nuevo.");
                return;
            }
        }
        setSignConfirmError(null);
        setIsSignConfirmVisible(true);
    };

    const handleConfirmSignAndPublish = async (password: string) => {
        if (!envelope?.id || isSigningAndPublishing) return;
        setIsSigningAndPublishing(true);
        setSignConfirmError(null);
        try {
            const result = await signAndPublishReport(envelope.id, { password });
            setIsSignConfirmVisible(false);
            // Fifth remediation (§9.1): status and official version come from
            // the publication response ITSELF, so "Download official PDF"
            // appears immediately and targets the correct version without
            // depending on the refresh below or a manual reload.
            if (result.version_no != null) setOfficialPdfVersionNo(result.version_no);
            setEnvelope((e) =>
                e
                    ? {
                        ...e,
                        status: (result.status as ReportStatus) ?? e.status,
                        version_no: result.version_no ?? e.version_no,
                    }
                    : e
            );
            message.success(spanishOr(result.message, "Reporte firmado y publicado. PDF oficial disponible."));
            try {
                const full = await getReportFull(envelope.id);
                // §8: the refresh enriches (signature, resolved resources,
                // PDF metadata) but NEVER degrades what publication itself
                // just confirmed. A lagging read replica still returning
                // APPROVED would otherwise hide the download button for an
                // already published report.
                setEnvelope({
                    ...full.report,
                    status: (result.status as ReportStatus) ?? full.report?.status,
                    version_no: result.version_no ?? full.report?.version_no,
                });
                if (result.version_no == null && full.report?.version_no != null) {
                    setOfficialPdfVersionNo(full.report.version_no);
                }
            } catch {
                // The report is ALREADY signed and published: a refresh failure
                // must not appear as a publication failure or hide the download.
            }
        } catch (err) {
            if (isPasswordConfirmationError(err)) {
                // Nothing was signed: stay in the dialog and say why.
                setSignConfirmError(getErrorMessage(err, "No se pudo firmar y publicar el reporte."));
                return;
            }
            setIsSignConfirmVisible(false);
            if (isSignatureMissingError(err)) {
                promptUploadSignature();
                return;
            }
            showCelumaApiError(err, "Error al firmar y publicar el reporte.");
        } finally {
            setIsSigningAndPublishing(false);
        }
    };

    // Figure mutations resolve the figure by identity (image id + occurrence)
    // against the latest array, never by the on-screen index.
    const updateImageCaption = (sectionKey: string, ref: FigureRef, caption: string) => {
        markEdited();
        setSectionContent((prev) => ({
            ...prev,
            [sectionKey]: setFigureCaption((prev[sectionKey] ?? []) as TemplateImageItem[], ref, caption),
        }));
    };

    const removeImage = (sectionKey: string, ref: FigureRef) => {
        markEdited();
        setSectionContent((prev) => ({
            ...prev,
            [sectionKey]: removeFigure((prev[sectionKey] ?? []) as TemplateImageItem[], ref),
        }));
    };

    const moveImage = (sectionKey: string, ref: FigureRef, delta: -1 | 1) => {
        markEdited();
        pendingFigureFocus.current = { key: ref, direction: delta < 0 ? "up" : "down" };
        setSectionContent((prev) => ({
            ...prev,
            [sectionKey]: moveFigure((prev[sectionKey] ?? []) as TemplateImageItem[], ref, delta),
        }));
    };

    // ---------------------------------------------------------------------------
    // Derived values (must be before any early return to respect hooks order)
    // ---------------------------------------------------------------------------

    const order = fullData?.order;
    const patient = fullData?.patient;
    const samples = fullData?.samples ?? [];
    const patientName = patient
        ? `${patient.first_name ?? ""} ${patient.last_name ?? ""}`.trim() || patient.patient_code
        : "";

    const patientAge = useMemo(() => {
        if (!patient?.dob) return null;
        const birth = new Date(patient.dob);
        const today = new Date();
        let y = today.getFullYear() - birth.getFullYear();
        const m = today.getMonth() - birth.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) y--;
        return y;
    }, [patient?.dob]);

    const columnGapValue = typeof tokens.gap === "number" ? `${tokens.gap}px` : tokens.gap || "16px";

    // Set default report title once data is loaded (only if the user hasn't set one manually)
    useEffect(() => {
        if (!fullData) return;
        if (titleWasManuallySet) return;
        if (!studyTypeName && !patientName) return;
        const defaultTitle = studyTypeName && patientName
            ? `Reporte ${studyTypeName} - ${patientName}`
            : studyTypeName
                ? `Reporte ${studyTypeName}`
                : `Reporte ${patientName}`;
        setReportTitle(defaultTitle);
    }, [fullData, studyTypeName, patientName, titleWasManuallySet]);

    // ---------------------------------------------------------------------------
    // Loading / error / empty states
    // ---------------------------------------------------------------------------

    if (loadingData) {
        return (
            <div style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: 400 }}>
                <Typography.Text type="secondary">Cargando reporte...</Typography.Text>
            </div>
        );
    }

    if (loadError) {
        return (
            <EmptyState
                icon={<ExclamationCircleOutlined />}
                color="#e5484d"
                title="No se pudo cargar el reporte"
                description={loadError}
                action={<CelumaButton onClick={() => navigate("/reports")}>Ver reportes</CelumaButton>}
            />
        );
    }

    if (v2ConfigBlocked) {
        // Third post-Phase 2 remediation—issue F: explicit, actionable
        // BLOCKED status. Never render Legacy as a substitute: a report with
        // the wrong letterhead is worse than one that cannot yet be created.
        const canManageTemplates = userHasPermission(PERMS.MANAGE_TEMPLATES);
        // H-0c: the fallback is the state that claims the LEAST. An unknown
        // blocked state must not assert that the letterhead is missing.
        //
        // Céluma 1.3.1 Block C: the lookup is now guarded. Block C removed
        // `NO_ACTIVE_TEMPLATE_VERSION`, and a reason string with no copy entry
        // — a stale backend mid-rolling-deploy, or a reason added server-side
        // before the client knows it — used to read `undefined.title` and blank
        // the page. Degrading to CONFIG_UNAVAILABLE keeps the rule above: it
        // claims the least, and says nothing false about the tenant's data.
        const copy =
            V2_BLOCKED_COPY[v2BlockedReason ?? "CONFIG_UNAVAILABLE"] ??
            V2_BLOCKED_COPY.CONFIG_UNAVAILABLE;
        const isLetterheadProblem =
            v2BlockedReason === "NO_LETTERHEAD" || v2BlockedReason === "LETTERHEAD_MISCONFIGURED";
        // Céluma 1.4.1: the remedy for a template problem is the order's own choice.
        const isOrderTemplateProblem =
            v2BlockedReason === "NO_TEMPLATE" || v2BlockedReason === "TEMPLATE_AMBIGUOUS" ||
            v2BlockedReason === "TEMPLATE_INACTIVE";
        return (
            <EmptyState
                icon={<ExclamationCircleOutlined />}
                color="#e5484d"
                title={copy.title}
                description={
                    v2BlockedDetail
                        ? `${canManageTemplates ? copy.admin : copy.user} ${v2BlockedDetail}`
                        : canManageTemplates
                            ? copy.admin
                            : copy.user
                }
                action={
                    <div style={{ display: "flex", gap: 12 }}>
                        {isOrderTemplateProblem && prefilledOrderId && userHasPermission(PERMS.UPDATE_ORDER) && (
                            <CelumaButton
                                type="primary"
                                onClick={() => navigate(`/orders/${prefilledOrderId}/edit`)}
                            >
                                Elegir plantilla en la orden
                            </CelumaButton>
                        )}
                        {canManageTemplates && isLetterheadProblem && (
                            <CelumaButton
                                type="primary"
                                onClick={() => navigate("/config/report-letterheads")}
                            >
                                Ir a Membretes
                            </CelumaButton>
                        )}
                        {canManageTemplates && !isLetterheadProblem && resolvedTemplateId && (
                            <CelumaButton
                                type="primary"
                                onClick={() => navigate(`/config/report-templates/${resolvedTemplateId}/versions`)}
                            >
                                Ir a administración de plantillas
                            </CelumaButton>
                        )}
                        <CelumaButton onClick={() => navigate(-1)}>Volver</CelumaButton>
                    </div>
                }
            />
        );
    }

    if (!fullData && !reportId && !prefilledOrderId) {
        return (
            <EmptyState
                icon={<FileTextOutlined />}
                title="No hay reporte seleccionado"
                description="Para crear un reporte, dirígete a una orden y selecciona la opción de crear reporte desde ahí. También puedes acceder a un reporte existente desde la lista de reportes."
                action={
                    <div style={{ display: "flex", gap: 12 }}>
                        <CelumaButton type="primary" onClick={() => navigate("/orders")}>Ver órdenes</CelumaButton>
                        <CelumaButton onClick={() => navigate("/reports")}>Ver reportes</CelumaButton>
                    </div>
                }
            />
        );
    }

    // ---------------------------------------------------------------------------
    // Render
    // ---------------------------------------------------------------------------

    // Céluma 1.4 (#29): local spelling assistance follows the CONTENT gate
    // (`canSaveContent`: DRAFT, not legacy-blocked, and `reports:edit`).
    // Presentation-only reviewer authority never enables it, and read-only,
    // signed or published reports start no check and load no worker. Each
    // report gets its own session: ignore decisions never carry over.
    return (
        <SpellingProvider enabled={canSaveContent} scopeKey={reportId ? `report:${reportId}` : `new:${prefilledOrderId}`}>
            <UnsavedChangesGuard when={canSaveAnything} shouldBlock={hasUnsavedEdits} />
            <style>{letterStyles}</style>
            <style>{`
              .re-two-column { display: grid; gap: ${columnGapValue}; grid-template-columns: minmax(0, 1fr); align-items: start; }
              @media (min-width: 1280px) { .re-two-column { grid-template-columns: 520px minmax(0, 1fr); } }
              .re-editor-col { min-width: 0; }
              .re-editor-col > .ant-card { display: flex; flex-direction: column; max-height: calc(11in + 90px); }
              .re-editor-col > .ant-card > .ant-card-body { flex: 1; overflow-y: auto; min-height: 0; }
              .re-preview-col { min-width: 0; }
              .re-preview-col > .ant-card { display: flex; flex-direction: column; }
              .re-preview-col > .ant-card > .ant-card-body { overflow-y: auto; max-height: calc(11in + 90px); }
              .re-grid-2 { display: grid; gap: 12px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
              @media (max-width: 768px) { .re-grid-2 { grid-template-columns: 1fr; } }
              .quill-table-editor .ql-container { min-height: 120px; }
            `}</style>

            {/* The way back: to the Reports list if opened from it, else to the order. */}
            <ReportReturnLink orderId={order?.id} />
            <div style={{ display: "grid", gap: tokens.gap }}>

                {/* ============================================================
                    CARD 1 — Reporte (Céluma ficha)
                ============================================================ */}
                <RecordCard
                    avatar={
                        <Avatar
                            size={104}
                            onClick={() => patient?.id && navigate(`/patients/${patient.id}`)}
                            style={{
                                backgroundColor: getAvatarColor(patientName || "P"),
                                fontSize: 38,
                                fontWeight: 700,
                                border: "2px solid #d1d5db",
                                flexShrink: 0,
                                cursor: patient?.id ? "pointer" : "default",
                            }}
                            icon={!patientName ? <UserOutlined /> : undefined}
                        >
                            {patientName ? getInitials(patientName) : undefined}
                        </Avatar>
                    }
                    chips={
                        <>
                            {order?.order_code && <span style={codeChipStyle}>{order.order_code}</span>}
                            {(() => {
                                const cfg = { color: "#0d9488", bg: "#f0fdfa" };
                                return renderStatusChip(envelope?.status ?? "DRAFT", "report") ?? (
                                    <span style={statusChipStyle(cfg)}>Borrador</span>
                                );
                            })()}
                        </>
                    }
                    title={
                        <h1
                            onClick={() => patient?.id && navigate(`/patients/${patient.id}`)}
                            style={{ margin: 0, fontFamily: tokens.titleFont, fontSize: 26, fontWeight: 800, color: tokens.textPrimary, lineHeight: 1.1, cursor: patient?.id ? "pointer" : "default" }}
                        >
                            {patientName || "Sin paciente"}
                        </h1>
                    }
                    subtitle={[patient?.patient_code, patientAge !== null ? `${patientAge} años` : null].filter(Boolean).join(" · ") || undefined}
                    meta={
                        <>
                            {studyTypeName && (
                                <MetaItem icon={<FileTextOutlined />}>
                                    <span style={{ marginRight: 4 }}>Estudio:</span>
                                    <span style={{ fontWeight: 600, color: tokens.textPrimary }}>{studyTypeName}</span>
                                </MetaItem>
                            )}
                            {order?.requested_by && (
                                <MetaItem icon={<UserOutlined />}>
                                    <span style={{ marginRight: 4 }}>Solicitante:</span>
                                    <span style={{ fontWeight: 600, color: tokens.textPrimary }}>{order.requested_by}</span>
                                </MetaItem>
                            )}
                            {order?.id && (
                                <MetaItem icon={<ContainerOutlined />}>
                                    <a
                                        href={`/orders/${order.id}`}
                                        onClick={(e) => { e.preventDefault(); navigate(`/orders/${order.id}`); }}
                                        style={{ fontWeight: 600, color: tokens.primary }}
                                    >
                                        Ver orden
                                    </a>
                                </MetaItem>
                            )}
                        </>
                    }
                >
                    {/* Workflow — progress steps + status actions, integrated in the header */}
                    <Divider style={{ margin: "18px 0 16px" }} />
                    <CelumaSteps steps={REPORT_STEPS} current={getReportStep(envelope?.status)} />
                    <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 16 }}>
                        {canSaveAnything && (
                            // #68: the save status sits right under its button.
                            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
                                {renderSaveButton("report-save-top")}
                                {saveStatusIndicator}
                            </div>
                        )}
                        {envelope?.status === "DRAFT" && !legacyAuthoringBlocked && (
                            <CelumaButton type="primary" size="small" icon={<SendOutlined />} onClick={handleSubmit}>
                                Enviar a Revisión
                            </CelumaButton>
                        )}
                        {envelope?.status === "IN_REVIEW" && fullData?.review_withdrawal?.allowed && (
                            <CelumaButton
                                size="small"
                                icon={<UndoOutlined />}
                                loading={isWithdrawingReview}
                                disabled={isWithdrawingReview}
                                onClick={handleWithdrawReview}
                                data-testid="report-withdraw-review"
                            >
                                Retirar de revisión
                            </CelumaButton>
                        )}
                        {canApprove && (
                            <>
                                <CelumaButton type="primary" size="small" icon={<CheckCircleOutlined />} onClick={() => setIsApproveModalVisible(true)}>
                                    Aprobar
                                </CelumaButton>
                                <CelumaButton danger size="small" icon={<EditOutlined />} onClick={() => setIsChangesModalVisible(true)}>
                                    Solicitar Cambios
                                </CelumaButton>
                            </>
                        )}
                        {/*
                          * Second post-Phase 2 remediation (UX): in APPROVED,
                          * "Sign and publish" is the ONLY action—it generates
                          * the official PDF (already reflecting the signature)
                          * and publishes in one call. "Generate PDF" is not
                          * shown separately. In PUBLISHED, download always
                          * displays with only reports:read (bug 4 from the
                          * first remediation; unchanged here—see
                          * pdf-download-authorization-contract.md).
                          */}
                        {canSign && (
                            <CelumaButton
                                type="primary"
                                size="small"
                                icon={<SafetyCertificateOutlined />}
                                loading={isSigningAndPublishing}
                                disabled={isSigningAndPublishing}
                                onClick={handleSignAndPublish}
                            >
                                {isSigningAndPublishing ? "Firmando y generando PDF oficial…" : "Firmar y publicar"}
                            </CelumaButton>
                        )}
                        {/*
                          * Céluma 1.3.1 Block B (CEL-131-03): the supported
                          * correction path for an approved report that has not
                          * been signed yet. Sits beside "Firmar y publicar"
                          * because they are the two things one can do to an
                          * approved report, and the reviewer chooses between
                          * them. Administrators see only this one.
                          */}
                        {canReopen && (
                            <CelumaButton
                                danger
                                size="small"
                                icon={<EditOutlined />}
                                loading={isReopening}
                                disabled={isReopening}
                                onClick={() => {
                                    setReopenConfirmError(null);
                                    setIsReopenConfirmVisible(true);
                                }}
                                data-testid="reopen-report"
                            >
                                Reabrir reporte
                            </CelumaButton>
                        )}
                        {/* Céluma 1.4 (#13): "reopening after signature" starts an amendment. */}
                        {canAmend && (
                            <CelumaButton
                                size="small"
                                icon={<EditOutlined />}
                                loading={isAmending}
                                disabled={isAmending}
                                onClick={() => {
                                    setAmendError(null);
                                    setIsAmendDialogVisible(true);
                                }}
                                data-testid="amend-report"
                            >
                                Enmendar reporte
                            </CelumaButton>
                        )}
                        {envelope?.status === "PUBLISHED" && userHasPermission(PERMS.REPORTS_READ) && (
                            <CelumaButton
                                type="primary"
                                size="small"
                                icon={<FilePdfOutlined />}
                                loading={isDownloadingPdf}
                                disabled={isDownloadingPdf}
                                onClick={handleDownloadOfficialPdf}
                                data-testid="download-official-pdf"
                            >
                                Descargar PDF oficial
                            </CelumaButton>
                        )}
                        {/*
                          * Fourth post-Phase 2 remediation (Observation 1)—
                          * local printing returns as a SECONDARY action with a
                          * label that can never be confused with the official
                          * document:
                          *
                          *   unpublished -> "Print draft"
                          *   PUBLISHED   -> "Print local copy" (alongside
                          *                  "Download official PDF", the
                          *                  primary action)
                          *   RETRACTED   -> "Print local copy", marked
                          *                  RETRACTED in output
                          *
                          * Permission: reports:read only. Anyone legitimately
                          * able to view the report can print their own copy;
                          * requiring reports:sign or reports:generate_pdf here
                          * would require permissions from a separate flow. See
                          * local-print-contract.md.
                          */}
                        {/*
                          * The report need not be saved: a report without an
                          * `id` already has a rendered preview, and "print a
                          * draft before publishing" includes that moment.
                          * Without `status`, `localPrintMarkForStatus`
                          * returns DRAFT, so output remains marked.
                          */}
                        {userHasPermission(PERMS.REPORTS_READ) && (
                            <CelumaButton
                                size="small"
                                icon={<PrinterOutlined />}
                                onClick={handlePrintLocalCopy}
                                data-testid="print-local-copy"
                                title={
                                    envelope?.status === "PUBLISHED"
                                        ? "Copia local impresa por el navegador — no sustituye al PDF oficial firmado"
                                        : "Copia local de trabajo — se marca como BORRADOR y no genera ningún documento oficial"
                                }
                            >
                                {envelope?.status === "PUBLISHED" || envelope?.status === "RETRACTED"
                                    ? "Imprimir copia local"
                                    : "Imprimir borrador"}
                            </CelumaButton>
                        )}
                    </div>
                    {reviewAvailabilityNote && (
                        <div
                            data-testid="review-availability-note"
                            role="note"
                            style={{
                                marginTop: 12, fontSize: 12.5, lineHeight: 1.45, borderRadius: 10, padding: "10px 12px",
                                background: reviewAvailabilityNote.kind === "none" ? "#fffbeb" : "#f8fafc",
                                border: `1px solid ${reviewAvailabilityNote.kind === "none" ? "#fde68a" : "#e5e7eb"}`,
                                color: reviewAvailabilityNote.kind === "none" ? "#b45309" : tokens.textSecondary,
                            }}
                        >
                            {reviewAvailabilityNote.text}
                            {reviewAvailabilityNote.kind === "none" && order?.id && (
                                <>
                                    {" "}
                                    <a
                                        href={`/orders/${order.id}`}
                                        onClick={(e) => { e.preventDefault(); navigate(`/orders/${order.id}`); }}
                                        style={{ fontWeight: 600, color: tokens.primary }}
                                    >
                                        Ir a la orden
                                    </a>
                                </>
                            )}
                        </div>
                    )}
                    <ReviewSubmissionBlockers
                        ref={submissionBlockersRef}
                        blockers={submissionBlockers}
                        onGo={goToBlocker}
                    />
                    {userHasPermission(PERMS.REPORTS_READ) && envelope?.status !== "PUBLISHED" && (
                        <div style={{ marginTop: 8 }}>
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {envelope?.status === "RETRACTED"
                                    ? "La copia local se imprime marcada como RETRACTADO."
                                    : "La copia local se imprime marcada como BORRADOR — DOCUMENTO NO OFICIAL y no genera ni reemplaza el PDF oficial."}
                            </Typography.Text>
                        </div>
                    )}
                    {envelope?.status === "APPROVED" && envelope?.pdf_error_message && (
                        <div style={{ marginTop: 8 }}>
                            <Typography.Text type="danger" style={{ fontSize: 12 }}>
                                No se pudo firmar y publicar: {sanitizeErrorMessage(envelope.pdf_error_message, "ocurrió un error al generar el PDF oficial. Inténtalo de nuevo.")}
                            </Typography.Text>
                        </div>
                    )}
                </RecordCard>

                {/* ============================================================
                    CARD 3 — Muestras
                ============================================================ */}
                {samples.length > 0 && (
                    <div style={cardStyle}>
                        <div style={{ padding: "16px 24px", borderBottom: "1px solid #f0f0f0" }}>
                            <h2 style={{ ...cardTitleStyle, marginBottom: 0 }}>Muestras</h2>
                        </div>
                        <div style={{ padding: "16px 24px 20px 24px" }}>
                            <CelumaTabs
                                destroyInactiveTabPane
                                items={samples.map((s, idx) => {
                                    const typeCfg = getSampleTypeConfig(s.sample_type?.name ?? "");
                                    return {
                                    key: s.id,
                                    label: (
                                        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                            <span style={{ color: typeCfg.color, display: "inline-flex" }}>{typeCfg.icon}</span>
                                            {`Muestra ${idx + 1} · ${s.sample_code}`}
                                        </span>
                                    ),
                                    children: (
                                        <div style={{ display: "grid", gap: 12 }}>
                                            <Panel style={{ display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap", fontSize: 13 }}>
                                                <MetaItem icon={typeCfg.icon}>
                                                    <span style={{ fontWeight: 600, color: tokens.textPrimary }}>{sampleTypeLabel(s.sample_type)}</span>
                                                </MetaItem>
                                                <MetaItem icon={<CalendarOutlined />}>
                                                    {s.received_at
                                                        ? new Date(s.received_at).toLocaleDateString("es-MX")
                                                        : <em style={{ color: "#9ca3af" }}>Sin fecha</em>}
                                                </MetaItem>
                                                {renderStatusChip(s.state, "sample")}
                                            </Panel>
                                            {imagesSectionKey && (
                                                <SampleImagesPicker
                                                    sampleId={s.id}
                                                    selectedIds={
                                                        ((sectionContent[imagesSectionKey] ?? []) as TemplateImageItem[])
                                                            .filter((i) => !!i.id)
                                                            .map((i) => i.id)
                                                    }
                                                    allowDelete={false}
                                                    onToggleSelect={(img, selected) => {
                                                        markEdited();
                                                        setSectionContent((prev) => {
                                                            const imgs = [...((prev[imagesSectionKey] ?? []) as TemplateImageItem[])];
                                                            const exists = imgs.some((p) => p.id === img.id);
                                                            if (selected) {
                                                                if (exists) return prev;
                                                                return { ...prev, [imagesSectionKey]: [...imgs, { id: img.id, url: img.url, caption: img.caption ?? "" }] };
                                                            }
                                                            return { ...prev, [imagesSectionKey]: imgs.filter((p) => p.id !== img.id) };
                                                        });
                                                    }}
                                                />
                                            )}
                                        </div>
                                    ),
                                    };
                                })}
                            />
                        </div>
                    </div>
                )}

                {/* ============================================================
                    CARDS 4 + 5 — Content + preview (two columns)
                ============================================================ */}
                <div className="re-two-column">
                    {/* --- Left column: Content editor --- */}
                    <div ref={leftColumnRef} className="re-editor-col">
                        <Card
                            title={<span style={cardTitleStyle}>Contenido del reporte</span>}
                            styles={{ body: { padding: "16px 24px 20px 24px", overflowY: "auto" } }}
                            style={{ borderRadius: tokens.radius, boxShadow: tokens.shadow }}
                        >
                            {legacyAuthoringBlocked && (
                                <Panel style={{
                                    marginBottom: 16,
                                    background: "#fef2f2",
                                    border: "2px solid #fecaca",
                                    display: "flex",
                                    alignItems: "flex-start",
                                    gap: 10,
                                    padding: 12,
                                }}>
                                    <ExclamationCircleOutlined style={{ color: "#dc2626", fontSize: 18, flexShrink: 0, marginTop: 2 }} />
                                    <div style={{ fontSize: 13, color: "#991b1b", lineHeight: 1.45 }}>
                                        Este reporte se creó con el <b>formato anterior</b>, que ya no admite
                                        edición, envío a revisión ni firma. Su contenido y los PDF ya emitidos se
                                        conservan y siguen disponibles para consulta. Contacta al administrador
                                        de tu laboratorio o al soporte de Céluma para resolver este borrador.
                                    </div>
                                </Panel>
                            )}
                            {isReadOnly && !legacyAuthoringBlocked && (
                                <Panel style={{
                                    marginBottom: 16,
                                    background: "#fffbeb",
                                    border: "2px solid #fde68a",
                                    display: "flex",
                                    alignItems: "flex-start",
                                    gap: 10,
                                    padding: 12,
                                }}>
                                    <ExclamationCircleOutlined style={{ color: "#d97706", fontSize: 18, flexShrink: 0, marginTop: 2 }} />
                                    <div style={{ fontSize: 13, color: "#92400e", lineHeight: 1.45 }}>
                                        Este reporte está en <b>modo solo lectura</b> porque se encuentra en revisión o ya ha sido publicado.
                                    </div>
                                </Panel>
                            )}
                            {envelope?.id && (
                                <ReportAmendmentPanel
                                    reportId={envelope.id}
                                    refreshKey={`${envelope.status}-${envelope.version_no}-${reloadToken}`}
                                    openAmendment={openAmendment}
                                    currentAmendment={envelope.report?.amendment ?? null}
                                    hasSignedEmission={Boolean(envelope.delivered_emission)}
                                    changeNote={amendmentNote}
                                    changeNoteEditable={!isReadOnly}
                                    onChangeNote={(note) => { setAmendmentNote(note); markEdited(); }}
                                    canCancelAmendment={canCancelAmendment}
                                    onCancelAmendment={() => {
                                        setCancelAmendError(null);
                                        setIsCancelAmendVisible(true);
                                    }}
                                    downloadFilename={officialPdfFilename(fullData?.order?.order_code, studyTypeName)}
                                />
                            )}

                            {/*
                              * Fifth post-Phase 2 remediation (Observation A, §4).
                              *
                              * The condition was `!reportId`, meaning "only before the
                              * first save"—the direct root cause of "I save the draft
                              * and can no longer change the letterhead". The panel now
                              * appears whenever a letterhead can be named; EDITING is
                              * what closes upon submission for review (§4.5: in IN_REVIEW
                              * and later, the fixed letterhead remains visible as a
                              * read-only value).
                              */}
                            {selectedLetterheadName && (
                                <Panel
                                    style={{ marginBottom: 16, display: "grid", gap: 8 }}
                                    data-testid="letterhead-panel"
                                >
                                    {/* §4.2: even if only one letterhead exists, display
                                        the field (disabled); never hide it. §4.3: list
                                        logical names; the version number does not appear
                                        in the normal flow. */}
                                    {/* R5 (CEL-131-08): the SELECTOR is a reviewer
                                        control, so a user without reviewer authority on
                                        this report no longer gets it as a greyed-out
                                        dropdown — they get the read-only value below.
                                        An AUTHORIZED reviewer keeps the selector in every
                                        state, disabled when the lifecycle (or a single
                                        option, or a change in flight) blocks it, which is
                                        the "visible + disabled" half of the rule.
                                        Block A's A6 is preserved either way: the
                                        letterhead's name and its provenance note stay
                                        readable for everyone. */}
                                    {hasReviewerPresentationAuthority ? (
                                    <FloatingCaptionSelect
                                        label="Membrete"
                                        value={selectedLetterheadVersionId ?? undefined}
                                        disabled={
                                            !canEditPresentation ||
                                            letterheadChanging ||
                                            availableLetterheadVersions.length <= 1
                                        }
                                        loading={letterheadChanging}
                                        onChange={(v) => {
                                            const option = availableLetterheadVersions.find((o) => o.value === v);
                                            if (option) handleChangeLetterheadVersion(option);
                                        }}
                                        options={
                                            availableLetterheadVersions.length > 0
                                                ? availableLetterheadVersions
                                                : [{
                                                    value: selectedLetterheadVersionId ?? "current",
                                                    label: selectedLetterheadName,
                                                }]
                                        }
                                        allowClear={false}
                                        data-testid="letterhead-select"
                                    />
                                    ) : (
                                        <div data-testid="letterhead-readonly">
                                            <div style={{ fontSize: 12, color: tokens.textSecondary }}>
                                                Membrete
                                            </div>
                                            <div style={{ fontWeight: 600, color: tokens.textPrimary }}>
                                                {selectedLetterheadName}
                                            </div>
                                        </div>
                                    )}
                                    {/* Céluma 1.3.1 Block A: the note explains WHY the
                                        selector is read-only, and that now depends on who
                                        is looking as much as on the report's state — the
                                        letterhead is the assigned reviewer's decision, made
                                        during review and frozen at approval. */}
                                    {!canEditPresentation && (
                                        <div
                                            style={{ fontSize: 12, color: "#6b7280" }}
                                            data-testid="letterhead-frozen-note"
                                        >
                                            {envelope?.status === "APPROVED" ||
                                            envelope?.status === "PUBLISHED" ||
                                            envelope?.status === "RETRACTED"
                                                ? "El membrete quedó fijado al aprobar el reporte."
                                                // R1 (CEL-131-02): the reviewer's window
                                                // is no longer "durante la revisión" only —
                                                // it is DRAFT and IN_REVIEW alike — so the
                                                // note names WHO decides, not WHEN.
                                                : "El membrete lo selecciona el revisor asignado."}
                                        </div>
                                    )}
                                    {canEditPresentation && letterheadDirty && (
                                        <div
                                            style={{ fontSize: 12, color: "#b45309" }}
                                            data-testid="letterhead-dirty-note"
                                        >
                                            Membrete cambiado — guarda la configuración para aplicarlo.
                                        </div>
                                    )}
                                    {/* Third remediation (§6.3 of the brief): why THIS
                                        letterhead was selected, in business language—
                                        never IDs or version numbers. */}
                                    {/* Read-only provenance, shown to everyone who can
                                        open the report: A6 asks that non-reviewers keep the
                                        existing read-only rendering and lose only the
                                        EDITABLE control. Hiding "why this letterhead" would
                                        cost the author information for no security gain. */}
                                    {letterheadResolutionSource && (
                                        <div style={{ fontSize: 12, color: "#6b7280" }} data-testid="letterhead-resolution-source">
                                            {letterheadResolutionSource === "TENANT_DEFAULT" &&
                                                "Predeterminado del laboratorio"}
                                            {letterheadResolutionSource === "TEMPLATE_PREFERRED" &&
                                                "Configurado en esta plantilla"}
                                            {letterheadResolutionSource === "EXPLICIT" &&
                                                "Seleccionado para este reporte"}
                                        </div>
                                    )}
                                </Panel>
                            )}

                            <Form layout="vertical" style={{ display: "grid", gap: 20 }}>
                                {/* Report details — report name + custom base fields, grouped */}
                                <div>
                                    <SectionTitle style={{ marginBottom: 12 }}>Detalles del reporte</SectionTitle>
                                    <div style={{ display: "grid", gap: 16 }}>
                                        <SpellingStatusNotice />
                                        <FloatingCaptionInput
                                            label="Nombre del reporte"
                                            value={reportTitle}
                                            disabled={isReadOnly}
                                            onChange={(e) => { setReportTitle(e.target.value); setTitleWasManuallySet(true); markEdited(); }}
                                            spelling={{ fieldId: "title", label: "Nombre del reporte" }}
                                        />
                                        {/* #29: custom base fields get no spelling assistance — the template
                                            `text` type does not tell prose from names, identifiers or codes. */}
                                        {hasCustomFields && (
                                            <div className="re-grid-2">
                                                {customBaseFields.map(({ key, field }) => {
                                                    const cue = templateCue("base", key);
                                                    return (
                                                        <div key={key} data-template-field={templateDefaultFieldId("base", key)}>
                                                            <FloatingCaptionInput
                                                                label={field.label}
                                                                value={baseValues[key] ?? ""}
                                                                disabled={isReadOnly}
                                                                type={field.type === "numeric" ? "number" : "text"}
                                                                aria-describedby={cue ? templateDefaultCueId(templateDefaultFieldId("base", key)) : undefined}
                                                                onChange={(e) => {
                                                                    setBaseValues((prev) => ({ ...prev, [key]: e.target.value }));
                                                                    markEdited();
                                                                }}
                                                            />
                                                            {cue && <div style={{ marginTop: 6 }}>{cue}</div>}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Dynamic sections */}
                                {templateSections.map(([key, section]) => {
                                    if (section.type === "images") return null; // images handled in Card 3
                                    const val = (sectionContent[key] ?? "") as string;

                                    if (section.type === "richtext") {
                                        return (
                                            <div key={key} {...templateFieldProps("section", key, section.label)}>
                                                <div style={fieldCaptionRowStyle}>
                                                    <span>{section.label}</span>
                                                    {templateCue("section", key)}
                                                </div>
                                                <CelumaRichText
                                                    value={val}
                                                    onChange={(html, source) => {
                                                        setSectionContent((prev) => ({ ...prev, [key]: html }));
                                                        // Quill also reports its own normalization of a
                                                        // loaded value ("api"); only user edits count.
                                                        if (source === "user") markEdited();
                                                    }}
                                                    readOnly={isReadOnly}
                                                    placeholder={`Escribe ${section.label.toLowerCase()}…`}
                                                    spelling={{ fieldId: `section:${key}`, label: `Sección: ${section.label}` }}
                                                />
                                            </div>
                                        );
                                    }

                                    if (section.type === "table") {
                                        // Céluma 1.5 (#90): the author chooses per report whether the
                                        // table is printed; the content stays editable either way.
                                        const included = !excludedTables[key];
                                        const switchId = `include-table-${key}`;
                                        return (
                                            <div key={key}>
                                                <div style={fieldCaptionStyle}>{section.label}</div>
                                                <Panel>
                                                    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 10 }}>
                                                        <div style={{ minWidth: 0 }}>
                                                            <label htmlFor={switchId} style={{ fontWeight: 600, color: tokens.textPrimary, fontSize: 13 }}>
                                                                Incluir en el reporte
                                                            </label>
                                                            {!included && (
                                                                <div style={{ fontSize: 12.5, color: tokens.textSecondary, marginTop: 2 }}>
                                                                    Esta tabla no aparecerá en la vista previa, la impresión ni el PDF. Su contenido se conserva.
                                                                </div>
                                                            )}
                                                        </div>
                                                        <CelumaSwitch
                                                            id={switchId}
                                                            checked={included}
                                                            disabled={isReadOnly}
                                                            onChange={(checked) => {
                                                                setExcludedTables((prev) => {
                                                                    const next = { ...prev };
                                                                    if (checked) delete next[key];
                                                                    else next[key] = true;
                                                                    return next;
                                                                });
                                                                markEdited();
                                                            }}
                                                        />
                                                    </div>
                                                    {val ? (() => {
                                                        // Céluma 1.5 (#91): the card shows only the first columns and rows;
                                                        // the modal and the report preview show the whole table.
                                                        const preview = previewMarkdownTable(val);
                                                        return (
                                                            <div style={{ marginBottom: 10 }} data-testid={`table-card-preview-${key}`}>
                                                                <div
                                                                    style={{ fontSize: 13, overflowX: "auto" }}
                                                                    dangerouslySetInnerHTML={{ __html: markdownTableToHtml(preview.md) }}
                                                                />
                                                                {preview.truncated && (
                                                                    <div style={{ fontSize: 12.5, color: tokens.textSecondary }}>
                                                                        {`Se muestran ${Math.min(preview.totalCols, TABLE_CARD_PREVIEW_COLUMNS)} de ${preview.totalCols} columnas y ${Math.min(preview.totalRows, TABLE_CARD_PREVIEW_ROWS)} de ${preview.totalRows} filas. `}
                                                                        {isReadOnly
                                                                            ? "La tabla completa aparece en la vista previa del reporte."
                                                                            : "Abre «Editar tabla» para ver la tabla completa."}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    })() : (
                                                        <div style={{ marginBottom: 10, fontSize: 13, color: tokens.textSecondary }}>
                                                            Sin datos. Abre el editor para añadir contenido.
                                                        </div>
                                                    )}
                                                    {!isReadOnly && (
                                                        <CelumaButton
                                                            size="xsmall"
                                                            icon={<EditOutlined />}
                                                            onClick={() => {
                                                                setTableDraft(val);
                                                                setTableModal({ key, label: section.label });
                                                            }}
                                                        >
                                                            {val ? "Editar tabla" : "Crear tabla"}
                                                        </CelumaButton>
                                                    )}
                                                </Panel>
                                            </div>
                                        );
                                    }

                                    if (section.type === "text") {
                                        return (
                                            <div key={key} {...templateFieldProps("section", key, section.label)}>
                                                <div style={fieldCaptionRowStyle}>
                                                    <span>{section.label}</span>
                                                    {templateCue("section", key)}
                                                </div>
                                                <CelumaTextArea
                                                    value={val}
                                                    disabled={isReadOnly}
                                                    rows={3}
                                                    onChange={(v) => {
                                                        setSectionContent((prev) => ({ ...prev, [key]: v }));
                                                        markEdited();
                                                    }}
                                                    placeholder={`Escribe ${section.label.toLowerCase()}…`}
                                                    spelling={{ fieldId: `section:${key}`, label: `Sección: ${section.label}` }}
                                                />
                                            </div>
                                        );
                                    }

                                    if (section.type === "numeric") {
                                        const cue = templateCue("section", key);
                                        return (
                                            <div key={key} data-template-field={templateDefaultFieldId("section", key)}>
                                                <FloatingCaptionInput
                                                    label={section.label}
                                                    type="number"
                                                    value={val}
                                                    disabled={isReadOnly}
                                                    aria-describedby={cue ? templateDefaultCueId(templateDefaultFieldId("section", key)) : undefined}
                                                    onChange={(e) => {
                                                        setSectionContent((prev) => ({ ...prev, [key]: e.target.value }));
                                                        markEdited();
                                                    }}
                                                />
                                                {cue && <div style={{ marginTop: 6 }}>{cue}</div>}
                                            </div>
                                        );
                                    }

                                    return null;
                                })}

                                {/* Image gallery for the images section — Céluma figure cards */}
                                {imagesSectionKey && (
                                    <div>
                                        <SectionTitle style={{ marginBottom: 4 }}>
                                            {template?.sections[imagesSectionKey]?.label ?? "Imágenes"}
                                        </SectionTitle>
                                        <div style={{ fontSize: 12.5, color: tokens.textSecondary, marginBottom: 12 }}>
                                            Selecciona imágenes desde las muestras. Usa «Quitar» en cada figura para retirarla del reporte.
                                        </div>

                                        {reportImages.length > 0 ? (
                                            <Image.PreviewGroup>
                                                <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))" }}>
                                                    {reportImages.map((img, idx) => {
                                                        const note = img.caption ?? "";
                                                        const ref = reportImageRefs[idx];
                                                        const cardKey = ref;
                                                        const figureLabel = `Figura ${idx + 1}`;
                                                        return (
                                                            <Panel key={cardKey} data-testid={`report-figure-${cardKey}`} style={{ display: "flex", gap: 12, padding: 12, alignItems: "stretch" }}>
                                                                <div style={{ flex: "0 0 30%", aspectRatio: "1/1", borderRadius: 10, overflow: "hidden", background: "#f1f5f9", flexShrink: 0 }}>
                                                                    <Image
                                                                        src={img.url}
                                                                        alt={img.caption || `Figura ${idx + 1}`}
                                                                        wrapperStyle={{ width: "100%", height: "100%", display: "block" }}
                                                                        style={{ width: "100%", height: "100%", objectFit: "cover", cursor: "pointer", display: "block" }}
                                                                        fallback={img.url}
                                                                        preview={{ src: img.url }}
                                                                    />
                                                                </div>
                                                                <div style={{ flex: "1 1 0", minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
                                                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                                                                        <span style={{ fontWeight: 700, color: tokens.textPrimary, fontFamily: tokens.titleFont }}>{`Figura ${idx + 1}`}</span>
                                                                        {!isReadOnly && (
                                                                            <ActionButtonPanel
                                                                                size="xsmall"
                                                                                actions={[
                                                                                    {
                                                                                        icon: <ArrowUpOutlined />,
                                                                                        tooltip: "Subir figura",
                                                                                        ariaLabel: `Subir ${figureLabel}`,
                                                                                        disabled: idx === 0,
                                                                                        onClick: () => imagesSectionKey && moveImage(imagesSectionKey, ref, -1),
                                                                                    },
                                                                                    {
                                                                                        icon: <ArrowDownOutlined />,
                                                                                        tooltip: "Bajar figura",
                                                                                        ariaLabel: `Bajar ${figureLabel}`,
                                                                                        disabled: idx === reportImages.length - 1,
                                                                                        onClick: () => imagesSectionKey && moveImage(imagesSectionKey, ref, 1),
                                                                                    },
                                                                                    {
                                                                                        icon: <DeleteOutlined />,
                                                                                        label: "Quitar",
                                                                                        tooltip: "Quitar del reporte",
                                                                                        ariaLabel: `Quitar ${figureLabel}`,
                                                                                        danger: true,
                                                                                        onClick: () => imagesSectionKey && removeImage(imagesSectionKey, ref),
                                                                                    },
                                                                                ]}
                                                                            />
                                                                        )}
                                                                    </div>
                                                                    <CelumaTextArea
                                                                        value={note}
                                                                        disabled={isReadOnly}
                                                                        rows={2}
                                                                        maxLength={NOTE_MAX_LENGTH}
                                                                        placeholder="Nota para esta imagen"
                                                                        ariaLabel={`Nota de ${figureLabel}`}
                                                                        onKeyDown={(e) => {
                                                                            // Captions are single-line: Enter must not insert a break.
                                                                            if (e.key === "Enter") e.preventDefault();
                                                                        }}
                                                                        normalize={normalizeCaption}
                                                                        onChange={(v) => {
                                                                            if (imagesSectionKey) updateImageCaption(imagesSectionKey, ref, v);
                                                                        }}
                                                                        spelling={{ fieldId: `caption:${ref}`, label: `Nota de ${figureLabel}` }}
                                                                    />
                                                                </div>
                                                            </Panel>
                                                        );
                                                    })}
                                                </div>
                                            </Image.PreviewGroup>
                                        ) : (
                                            <div style={{ fontSize: 13, color: tokens.textSecondary }}>No hay imágenes seleccionadas.</div>
                                        )}
                                    </div>
                                )}

                                {structureAvailable && (
                                    <>
                                        <Divider />
                                        <ReportStructurePanel
                                            readOnly={!canSaveContent}
                                            customizationCount={structureCustomizationCount}
                                            baseRows={structureBaseRows}
                                            sectionRows={structureSectionRows}
                                            addablePredefined={addablePredefined}
                                            canAddBase={reportLayout.added_base.length < MAX_ADDED_BASE_FIELDS}
                                            canAddSection={reportLayout.added_sections.length < MAX_ADDED_SECTIONS}
                                            onReorderBase={handleReorderBase}
                                            onReorderSections={handleReorderSections}
                                            onSetRepeat={handleSetRepeat}
                                            onEditFormat={setBandStyleModalKey}
                                            templateBandLayout={resolveBandLayout(undefined, templateBandLayout(templateDefaultsSource)).layout}
                                            bandLayoutOverride={reportLayout.band_layout}
                                            onSetBandLayout={(choice) => updateLayout((prev) => {
                                                const { band_layout: _prev, ...rest } = prev;
                                                void _prev;
                                                return choice ? { ...rest, band_layout: choice } : rest;
                                            })}
                                            onAddPredefined={handleAddPredefined}
                                            onAddCustomBase={handleAddCustomBase}
                                            onAddSection={handleAddSection}
                                            onRemoveBase={handleRemoveBase}
                                            onRemoveSection={handleRemoveSection}
                                        />
                                    </>
                                )}

                                <Divider />

                                {/* Signature configuration (T7).
                                    R5 (CEL-131-08): the two switches are reviewer-owned
                                    presentation settings with no read value an author
                                    needs — unlike the letterhead, whose name is part of
                                    reading the report — so the whole card is absent for a
                                    user without reviewer authority on this report,
                                    instead of appearing permanently greyed out. An
                                    authorized reviewer keeps it in every state, disabled
                                    when the lifecycle blocks it. */}
                                {hasReviewerPresentationAuthority && (
                                <div style={{ marginBottom: 16 }}>
                                    <SectionTitle icon={<SafetyCertificateOutlined />}>Firma</SectionTitle>
                                    <Panel style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                                        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
                                            <div style={{ minWidth: 0 }}>
                                                <div style={{ fontWeight: 600, color: tokens.textPrimary }}>
                                                    Incluir sección de firma en el reporte
                                                </div>
                                                <div style={{ fontSize: 12.5, color: tokens.textSecondary, marginTop: 2 }}>
                                                    Agrega un bloque al final del informe con espacio para la firma del revisor.
                                                </div>
                                            </div>
                                            <CelumaSwitch
                                                checked={showSignatureSection}
                                                disabled={!canEditPresentation}
                                                onChange={(checked) => {
                                                    markEdited();
                                                    setShowSignatureSection(checked);
                                                    if (!checked) setRequireDigitalSignature(false);
                                                }}
                                            />
                                        </div>
                                        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, opacity: showSignatureSection ? 1 : 0.5 }}>
                                            <div style={{ minWidth: 0 }}>
                                                <div style={{ fontWeight: 600, color: tokens.textPrimary }}>
                                                    Firma digital (imagen PNG)
                                                </div>
                                                <div style={{ fontSize: 12.5, color: tokens.textSecondary, marginTop: 2 }}>
                                                    Inserta la firma digital del revisor al firmar el reporte.
                                                </div>
                                            </div>
                                            <CelumaSwitch
                                                checked={requireDigitalSignature}
                                                disabled={!canEditPresentation || !showSignatureSection}
                                                onChange={(checked) => { setRequireDigitalSignature(checked); markEdited(); }}
                                            />
                                        </div>
                                    </Panel>
                                </div>
                                )}

                                {/* Manual-validation remediation (R7): the second
                                    "Guardar" affordance.
                                    Long reports made the header's Save a full scroll
                                    away. This is the SAME control — `renderSaveButton`
                                    is the only definition — so its visibility, label,
                                    handler, loading and disabled state cannot diverge
                                    from the top one, and `handleSave`'s single-flight
                                    guard means clicking both produces one request.
                                    Renders nothing when the top one renders nothing. */}
                                {bottomSaveButton && (
                                    <>
                                        <Divider />
                                        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                                            {bottomSaveButton}
                                            {saveStatusIndicator}
                                        </div>
                                    </>
                                )}
                            </Form>
                        </Card>
                    </div>

                    {/* --- Right column: Preview --- */}
                    <div ref={previewColumnRef} className="re-preview-col" data-preview-stale={previewStale ? "true" : undefined}>
                        <Card
                            title={<span style={cardTitleStyle}>Vista previa</span>}
                            styles={{ body: { padding: 16 } }}
                            style={{ borderRadius: tokens.radius, boxShadow: tokens.shadow }}
                        >
                            <div ref={previewPagesContainerRef}>
                                {previewEnvelope ? (
                                    <ReportPreviewPages
                                        ref={previewPagesRef}
                                        report={previewEnvelope}
                                        signerLookup={signerLookup}
                                    />
                                ) : (
                                    <Typography.Text type="secondary">Cargando vista previa...</Typography.Text>
                                )}
                            </div>
                        </Card>
                    </div>
                </div>
            </div>

            {/* Céluma 1.5 (#97): this report's formatting of a field, page 1 and pages 2+ */}
            <BandStyleDialog
                open={bandStyleModalKey !== null}
                fieldLabel={bandStyleModalKey ? resolveBaseFieldLabel(bandStyleModalKey, template?.base[bandStyleModalKey]) : ""}
                sampleValue={bandStyleModalKey ? String(previewEnvelope?.report?.base?.[bandStyleModalKey]?.value ?? "") : undefined}
                level="report"
                value={{
                    firstPage: bandStyleModalKey ? reportLayout.first_page_style[bandStyleModalKey] ?? {} : {},
                    band: bandStyleModalKey ? reportLayout.band_style[bandStyleModalKey] ?? {} : {},
                }}
                inheritedFrom={{
                    firstPage: bandStyleModalKey ? templateFirstPageStyle(frozenBase?.[bandStyleModalKey]) : {},
                    band: bandStyleModalKey ? templateBandStyle(frozenBase?.[bandStyleModalKey]) : {},
                }}
                continuation={(() => {
                    const row = structureBaseRows.find((r) => r.key === bandStyleModalKey);
                    if (!row?.repeatEligible) return "not_eligible";
                    return (row.repeatOverride ?? row.templateRepeats) ? "repeats" : "not_repeated";
                })()}
                readOnly={!canSaveContent}
                onCancel={() => setBandStyleModalKey(null)}
                onApply={(next) => {
                    if (bandStyleModalKey) handleApplyFormat(bandStyleModalKey, next);
                    setBandStyleModalKey(null);
                }}
            />

            {/* Table section edit modal */}
            <CelumaModal
                title={`Editar tabla — ${tableModal?.label ?? ""}`}
                open={tableModal !== null}
                onCancel={() => setTableModal(null)}
                width={720}
                destroyOnClose
                footer={[
                    <CelumaButton key="cancel" size="small" danger onClick={() => setTableModal(null)}>Cancelar</CelumaButton>,
                    <CelumaButton key="save" size="small" type="primary" onClick={() => {
                        if (tableModal) {
                            setSectionContent((prev) => ({ ...prev, [tableModal.key]: tableDraft }));
                            markEdited();
                        }
                        setTableModal(null);
                    }}>Guardar</CelumaButton>,
                ]}
            >
                <TableEditor
                    value={tableDraft}
                    onChange={setTableDraft}
                    spelling={tableModal ? { groupId: `table:${tableModal.key}`, label: tableModal.label } : undefined}
                />
            </CelumaModal>

            {/* Approve modal */}
            <CelumaModal
                title="Aprobar Reporte"
                open={isApproveModalVisible}
                onCancel={() => { setIsApproveModalVisible(false); setApproveComment(""); }}
                width={600}
                footer={[
                    <CelumaButton key="cancel" size="small" danger onClick={() => { setIsApproveModalVisible(false); setApproveComment(""); }}>Cancelar</CelumaButton>,
                    <CelumaButton key="approve" size="small" type="primary" icon={<CheckCircleOutlined />} onClick={handleApprove}>Aprobar</CelumaButton>,
                ]}
            >
                <div style={{ color: tokens.textSecondary, marginBottom: 16 }}>
                    Puedes agregar un comentario opcional al aprobar el reporte:
                </div>
                <CommentInput value={approveComment} onChange={setApproveComment}
                    onSubmit={async (text) => setApproveComment(text)}
                    placeholder="Comentario opcional..." rows={4} hideSubmitButton />
            </CelumaModal>

            {/* Request changes modal */}
            <CelumaModal
                title="Solicitar Cambios"
                open={isChangesModalVisible}
                onCancel={() => { setIsChangesModalVisible(false); setChangesComment(""); }}
                width={600}
                footer={[
                    <CelumaButton key="cancel" size="small" danger onClick={() => { setIsChangesModalVisible(false); setChangesComment(""); }}>Cancelar</CelumaButton>,
                    <CelumaButton key="send" size="small" type="primary" disabled={!changesComment.trim()} onClick={handleRequestChanges}>Solicitar Cambios</CelumaButton>,
                ]}
            >
                <div style={{ color: tokens.textSecondary, marginBottom: 16 }}>
                    Describe los cambios necesarios para que el autor pueda ajustar el reporte:
                </div>
                <CommentInput value={changesComment} onChange={setChangesComment}
                    onSubmit={async (text) => setChangesComment(text)}
                    placeholder="Describe los cambios necesarios..." rows={4} hideSubmitButton />
            </CelumaModal>

            {/* Reopen confirmation (Block B; password since 1.4 #13) */}
            <PasswordConfirmationDialog
                open={isReopenConfirmVisible}
                title="¿Reabrir este reporte?"
                description={
                    "El reporte volverá a borrador y perderá su aprobación. "
                    + "Para firmarlo tendrá que enviarse a revisión y aprobarse de nuevo. "
                    + "Esta acción queda registrada en la auditoría."
                }
                reasonLabel="Motivo (opcional)"
                confirmText="Reabrir reporte"
                danger
                loading={isReopening}
                error={reopenConfirmError}
                onConfirm={(password, reason) => { void handleReopen(password, reason); }}
                onCancel={() => {
                    setIsReopenConfirmVisible(false);
                    setReopenConfirmError(null);
                }}
            />

            {/* Amendment opening (1.4 #13) */}
            <PasswordConfirmationDialog
                open={isAmendDialogVisible}
                title="¿Enmendar este reporte?"
                description={
                    "Se abrirá una enmienda: una nueva emisión completa que parte de la firmada. "
                    + "La emisión firmada no se modifica y sigue siendo la entregada hasta que la "
                    + "enmienda se revise, apruebe y firme. Queda registrado en la auditoría y la historia."
                }
                choice={{
                    label: "Tipo de enmienda",
                    options: (Object.keys(AMENDMENT_CATEGORY_LABELS) as AmendmentCategory[]).map((value) => ({
                        value, label: AMENDMENT_CATEGORY_LABELS[value],
                    })),
                }}
                reasonLabel="Motivo (obligatorio)"
                reasonRequired
                confirmText="Abrir enmienda"
                loading={isAmending}
                error={amendError}
                onConfirm={(password, reason, category) => { void handleOpenAmendment(password, reason, category); }}
                onCancel={() => {
                    setIsAmendDialogVisible(false);
                    setAmendError(null);
                }}
            />

            {/* Amendment cancellation (1.4 #13) */}
            <PasswordConfirmationDialog
                open={isCancelAmendVisible}
                title="¿Cancelar la enmienda?"
                description={
                    "La enmienda se cerrará sin firmarse y el reporte volverá a la emisión firmada vigente. "
                    + "Los borradores de la enmienda se conservan en el historial."
                }
                reasonLabel="Motivo (obligatorio)"
                reasonRequired
                confirmText="Cancelar enmienda"
                danger
                loading={isCancellingAmend}
                error={cancelAmendError}
                onConfirm={(password, reason) => { void handleCancelAmendment(password, reason); }}
                onCancel={() => {
                    setIsCancelAmendVisible(false);
                    setCancelAmendError(null);
                }}
            />

            {/* Sign-and-publish confirmation (1.4 #13) */}
            <PasswordConfirmationDialog
                open={isSignConfirmVisible}
                title="Firmar y publicar"
                description={
                    "Se generará el PDF oficial con tu firma y el reporte quedará publicado. "
                    + "Un reporte firmado no puede editarse."
                }
                confirmText="Firmar y publicar"
                loading={isSigningAndPublishing}
                error={signConfirmError}
                onConfirm={(password) => { void handleConfirmSignAndPublish(password); }}
                onCancel={() => {
                    setIsSignConfirmVisible(false);
                    setSignConfirmError(null);
                }}
            />
        </SpellingProvider>
    );
};

export default ReportEditor;

/**
 * RBAC helpers — client-side equivalents of the backend permission system.
 * Permission codes must stay in sync with the seed data in
 * celuma-backend/alembic/versions/e7f8a9b0c1d2_fase1_rbac_schema.py
 */

// ── Permission codes ──────────────────────────────────────────────────────────
export const PERMS = {
    // admin domain
    MANAGE_USERS: "admin:manage_users",
    MANAGE_BRANCHES: "admin:manage_branches",
    MANAGE_CATALOG: "admin:manage_catalog",
    MANAGE_TENANT: "admin:manage_tenant",
    MANAGE_INVITATIONS: "admin:manage_invitations",

    // lab domain
    LAB_READ: "lab:read",
    CREATE_ORDER: "lab:create_order",
    CREATE_PATIENT: "lab:create_patient",
    CREATE_SAMPLE: "lab:create_sample",
    UPDATE_ORDER: "lab:update_order",
    UPDATE_SAMPLE: "lab:update_sample",
    // Céluma 1.4 (#10/#11): identifier correction and erroneous-capture removal.
    ENTER_MANUAL_CODE: "lab:enter_manual_code",
    REMOVE_CAPTURE: "lab:remove_capture",
    UPLOAD_IMAGES: "lab:upload_images",
    DELETE_IMAGES: "lab:delete_images",
    MANAGE_ASSIGNEES: "lab:manage_assignees",
    MANAGE_REVIEWERS: "lab:manage_reviewers",
    MANAGE_COMMENTS: "lab:manage_comments",
    MANAGE_LABELS: "lab:manage_labels",

    // billing domain
    BILLING_READ: "billing:read",
    CREATE_INVOICE: "billing:create_invoice",
    REGISTER_PAYMENT: "billing:register_payment",
    EDIT_ITEMS: "billing:edit_items",

    // reports domain
    REPORTS_READ: "reports:read",
    REPORTS_CREATE: "reports:create",
    REPORTS_EDIT: "reports:edit",
    REPORTS_SUBMIT: "reports:submit",
    REPORTS_APPROVE: "reports:approve",
    REPORTS_SIGN: "reports:sign",
    REPORTS_RETRACT: "reports:retract",
    MANAGE_TEMPLATES: "reports:manage_templates",

    // audit domain
    READ_AUDITLOG: "audit:read_auditlog",
    READ_EVENTS: "audit:read_events",

    // portal domain
    PHYSICIAN_ACCESS: "portal:physician_access",
    PATIENT_ACCESS: "portal:patient_access",
} as const;

// Role codes (mirrors backend app/core/rbac.py).
export const ROLES = {
    SUPERUSER: "superuser",
    ADMIN: "admin",
    PATHOLOGIST: "pathologist",
    REVIEWER: "reviewer",
    LAB_TECH: "lab_tech",
    ASSISTANT: "assistant",
    BILLING: "billing",
    VIEWER: "viewer",
    PHYSICIAN: "physician",
} as const;

// Roles that have implicit access to all tenant branches (mirrors backend FULL_BRANCH_ACCESS_ROLES).
const FULL_BRANCH_ACCESS_ROLES = new Set([ROLES.ADMIN, ROLES.SUPERUSER]);

// ── Pure helpers ─────────────────────────────────────────────────────────────

export function hasPermission(permissions: string[], code: string): boolean {
    return permissions.includes(code);
}

export function hasAnyPermission(permissions: string[], codes: string[]): boolean {
    return codes.some((c) => permissions.includes(c));
}

export function hasRole(roles: string[], code: string): boolean {
    return roles.includes(code);
}

/** Whether the user's roles give them implicit access to every branch (admin / superuser). */
export function hasFullBranchAccess(roles: string[]): boolean {
    return roles.some((r) => FULL_BRANCH_ACCESS_ROLES.has(r as typeof ROLES.ADMIN));
}

/**
 * Céluma 1.3.1 Block A — the clinical reviewer contract, mirrored from
 * `app/services/report_authorization.py`.
 *
 * A user may perform a reviewer action only when ALL of these hold:
 *
 *   1. they hold the `reviewer` role;
 *   2. they hold the capability the action requires;
 *   3. they are an assigned reviewer on this report's order.
 *
 * Being a pathologist, an administrator or a superuser is never sufficient —
 * superuser in particular holds every permission, so a permission-only check
 * (which is what the editor did before 1.3.1) shows it reviewer controls it
 * cannot actually use.
 *
 * This is a UX boundary, not a security boundary: the backend enforces the
 * same contract and is authoritative. The point of mirroring it is to avoid
 * rendering actions that are guaranteed to 403.
 */
export function isAssignedReviewer(
    userId: string | undefined,
    reviewers: { id: string }[] | undefined,
): boolean {
    if (!userId || !reviewers) return false;
    return reviewers.some((r) => r.id === userId);
}

export function canActAsReviewer(
    roles: string[],
    permissions: string[],
    capability: string,
    userId: string | undefined,
    reviewers: { id: string }[] | undefined,
): boolean {
    return (
        hasRole(roles, ROLES.REVIEWER) &&
        hasPermission(permissions, capability) &&
        isAssignedReviewer(userId, reviewers)
    );
}

/**
 * Céluma 1.3.1 Block B (CEL-131-03) — who may reopen an APPROVED report that
 * has not been signed, mirroring
 * `app/services/report_authorization.py::can_reopen_approved_report`.
 *
 * Deliberately NOT `canActAsReviewer`. Reopening is the one report action an
 * administrator legitimately performs, through `reports:manage_templates`
 * (held in the seed by exactly `admin` and `superuser`, and by no clinical
 * role). Widening `canActAsReviewer` to admit them would hand them approval,
 * signing and the presentation settings as well — the bypass CEL-131-01
 * exists to remove — so the two predicates stay separate.
 *
 * The administrative half grants reopening and nothing else. A caller who is
 * true here is not thereby allowed to approve or sign; those flags are built
 * from `canActAsReviewer` and must stay that way.
 */
export function canReopenApprovedReport(
    roles: string[],
    permissions: string[],
    userId: string | undefined,
    reviewers: { id: string }[] | undefined,
): boolean {
    return (
        canActAsReviewer(roles, permissions, PERMS.REPORTS_APPROVE, userId, reviewers) ||
        hasPermission(permissions, PERMS.MANAGE_TEMPLATES)
    );
}

/** Display label for a role code. */
export function roleDisplayName(code: string): string {
    const names: Record<string, string> = {
        superuser: "Superadministrador",
        admin: "Administrador",
        pathologist: "Patólogo",
        reviewer: "Revisor",
        lab_tech: "Técnico de Laboratorio",
        billing: "Facturación",
        assistant: "Asistente",
        viewer: "Solo Lectura",
        physician: "Médico Solicitante",
        auditor: "Auditor",
    };
    return names[code] ?? code;
}

/**
 * Returns the most appropriate landing route for a set of permissions.
 * Used by RequirePermission when a logged-in user lacks access to the
 * requested route, to avoid redirecting to a route they also can't access.
 */
export function defaultRouteForPermissions(permissions: string[]): string {
    if (permissions.includes(PERMS.LAB_READ)) return "/home";
    if (permissions.includes(PERMS.PHYSICIAN_ACCESS)) return "/physician-portal";
    if (permissions.includes(PERMS.BILLING_READ)) return "/billing";
    if (permissions.includes(PERMS.REPORTS_READ)) return "/reports";
    return "/access-denied";
}

/** Human-readable label for a permission code (used in access-denied messages). */
export function permissionLabel(code: string): string {
    const labels: Record<string, string> = {
        "lab:read": "Laboratorio",
        "lab:create_order": "Crear Órdenes",
        "lab:create_patient": "Registrar Pacientes",
        "lab:create_sample": "Registrar Muestras",
        "lab:update_order": "Actualizar Órdenes",
        "lab:update_sample": "Actualizar Muestras",
        "billing:read": "Facturación",
        "billing:create_invoice": "Crear Facturas",
        "billing:register_payment": "Registrar Pagos",
        "billing:edit_items": "Editar Ítems de Factura",
        "reports:read": "Reportes",
        "reports:create": "Crear Reportes",
        "reports:edit": "Editar Reportes",
        "reports:submit": "Enviar Reportes",
        "reports:approve": "Aprobar Reportes",
        "reports:sign": "Firmar Reportes",
        "reports:retract": "Retractar Reportes",
        "reports:manage_templates": "Plantillas de Reportes",
        "admin:manage_users": "Gestión de Usuarios",
        "admin:manage_branches": "Gestión de Sucursales",
        "admin:manage_catalog": "Catálogo",
        "admin:manage_tenant": "Configuración del laboratorio",
        "portal:physician_access": "Portal Médico",
        "portal:patient_access": "Portal de Pacientes",
        "audit:read_auditlog": "Auditoría",
    };
    return labels[code] ?? code;
}

/** Accent colour for a role badge. */
export function roleColor(code: string): { color: string; bg: string } {
    const palette: Record<string, { color: string; bg: string }> = {
        superuser: { color: "#7c3aed", bg: "#f5f3ff" },
        admin:     { color: "#7c3aed", bg: "#f5f3ff" },
        pathologist: { color: "#3b82f6", bg: "#eff6ff" },
        reviewer:  { color: "#0f8b8d", bg: "#f0fdfa" },
        lab_tech:  { color: "#10b981", bg: "#ecfdf5" },
        billing:   { color: "#f59e0b", bg: "#fffbeb" },
        assistant: { color: "#06b6d4", bg: "#ecfeff" },
        viewer:    { color: "#6b7280", bg: "#f3f4f6" },
        physician: { color: "#0ea5e9", bg: "#f0f9ff" },
        auditor:   { color: "#64748b", bg: "#f8fafc" },
    };
    return palette[code] ?? { color: "#6b7280", bg: "#f3f4f6" };
}

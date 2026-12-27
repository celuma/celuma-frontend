import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReviewersManagement from "../../pages/reviewers_management";

vi.mock("../../hooks/use_user_profile", () => ({
    useUserProfile: () => ({ profile: { id: "me" }, loading: false, canManageUsers: true }),
}));

const user = (id: string, full_name: string) => ({
    id, full_name, email: `${id}@example.test`, roles: ["admin"], is_active: true, branch_ids: [],
});

describe("Revisores: self-assignment (#100)", () => {
    beforeEach(() => {
        const storage = { getItem: () => null };
        vi.stubGlobal("localStorage", storage);
        vi.stubGlobal("sessionStorage", storage);
        vi.stubGlobal("fetch", vi.fn(async (url: string) => {
            const body = url.endsWith("/v1/users/reviewers")
                ? { reviewers: [] }
                : { users: [user("me", "Admin Propio"), user("other", "Admin Ajeno")] };
            return new Response(JSON.stringify(body), { status: 200 });
        }));
    });
    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it("does not offer the current user in the Agregar Revisor selector", async () => {
        render(<MemoryRouter><ReviewersManagement embedded /></MemoryRouter>);
        const open = screen.getByRole("button", { name: /Agregar Revisor/ }) as HTMLButtonElement;
        await waitFor(() => expect(open.disabled).toBe(false));
        fireEvent.click(open);
        fireEvent.mouseDown(screen.getByRole("combobox"));
        expect((await screen.findAllByText(/Admin Ajeno/)).length).toBeGreaterThan(0);
        expect(screen.queryByText(/Admin Propio/)).toBeNull();
    });
});

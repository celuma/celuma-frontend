import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { USERNAME_SPACES_MESSAGE, usernameSchema } from "../../lib/username";
import AcceptInvitation from "../../pages/accept_invitation";

describe("username rule (#77)", () => {
    it.each(["", "ana", "ana_perez"])("accepts %j", (value) => {
        expect(usernameSchema.safeParse(value).success).toBe(true);
    });

    it.each(["ana perez", " ana", "ana ", " ", "ana\tperez"])("rejects %j", (value) => {
        const result = usernameSchema.safeParse(value);
        expect(result.success).toBe(false);
        expect(result.error?.issues[0].message).toBe(USERNAME_SPACES_MESSAGE);
    });
});

describe("invitation form username (#77)", () => {
    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it("shows the message and does not send the request", async () => {
        const fetchMock = vi.fn(async () => new Response(JSON.stringify({
            full_name: "Ana Ejemplo", email: "ana@example.test", role: "admin", tenant_name: "Lab",
        }), { status: 200 }));
        vi.stubGlobal("fetch", fetchMock);
        render(<MemoryRouter initialEntries={["/accept?token=t"]}><AcceptInvitation /></MemoryRouter>);

        fireEvent.change(await screen.findByPlaceholderText("nombre_usuario"), { target: { value: "ana perez" } });
        fireEvent.submit(screen.getByPlaceholderText("nombre_usuario").closest("form")!);

        expect(await screen.findByText(USERNAME_SPACES_MESSAGE)).toBeTruthy();
        expect(fetchMock).toHaveBeenCalledTimes(1); // only the invitation lookup
    });
});

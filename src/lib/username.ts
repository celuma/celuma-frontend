import { z } from "zod";

/** Shared username rule (#77): optional, may be empty, never contains whitespace. */
export const USERNAME_SPACES_MESSAGE = "El nombre de usuario no puede contener espacios.";
export const USERNAME_NO_SPACES = /^\S*$/;

export const usernameSchema = z.string().regex(USERNAME_NO_SPACES, USERNAME_SPACES_MESSAGE);

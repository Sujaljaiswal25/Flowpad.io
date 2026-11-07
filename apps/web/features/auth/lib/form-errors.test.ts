import { AUTH_MESSAGES, signupBodySchema } from "@repo/common";
import { describe, expect, it } from "vitest";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/shared/api/api";
import { errorsFromApiError, firstInvalidField, validateForm } from "./form-errors";

const FIELDS = ["name", "email", "password"] as const;

describe("validateForm", () => {
  it("returns the parsed data on success", () => {
    const result = validateForm(
      signupBodySchema,
      { name: " Ada ", email: " A@B.co ", password: "12345678" },
      FIELDS,
    );
    expect(result).toEqual({
      ok: true,
      data: { name: "Ada", email: "a@b.co", password: "12345678" },
    });
  });

  it("maps issues to the first message per field", () => {
    const result = validateForm(signupBodySchema, { name: "", email: "x", password: "1" }, FIELDS);
    expect(result).toEqual({
      ok: false,
      errors: {
        fieldErrors: {
          name: AUTH_MESSAGES.nameRequired,
          email: AUTH_MESSAGES.emailInvalid,
          password: AUTH_MESSAGES.passwordTooShort,
        },
        formError: null,
      },
    });
  });
});

describe("errorsFromApiError", () => {
  it("maps server VALIDATION_ERROR details to fields", () => {
    const error = new ApiError("VALIDATION_ERROR", 400, "Invalid request body.", {
      issues: [
        { path: "email", message: "Enter a valid email address." },
        { path: "", message: "Something about the whole body." },
      ],
    });
    expect(errorsFromApiError(error, FIELDS)).toEqual({
      fieldErrors: { email: "Enter a valid email address." },
      formError: "Something about the whole body.",
    });
  });

  it("uses the server message for other errors", () => {
    const taken = new ApiError("EMAIL_TAKEN", 409, "An account with this email already exists.");
    expect(errorsFromApiError(taken, FIELDS)).toEqual({
      fieldErrors: {},
      formError: "An account with this email already exists.",
    });
    const offline = new ApiError("NETWORK_ERROR", 0, NETWORK_ERROR_MESSAGE);
    expect(errorsFromApiError(offline, FIELDS).formError).toBe(NETWORK_ERROR_MESSAGE);
  });

  it("falls back to the message when details are malformed", () => {
    const error = new ApiError("VALIDATION_ERROR", 400, "Invalid request body.", { nope: 1 });
    expect(errorsFromApiError(error, FIELDS)).toEqual({
      fieldErrors: {},
      formError: "Invalid request body.",
    });
  });
});

describe("firstInvalidField", () => {
  it("follows the form order", () => {
    expect(firstInvalidField(FIELDS, { password: "x", email: "y" })).toBe("email");
    expect(firstInvalidField(FIELDS, {})).toBeNull();
  });
});

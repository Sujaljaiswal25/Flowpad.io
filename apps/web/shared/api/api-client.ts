import { createApi } from "./api";
import { config } from "../config";

/** The app's API client. Never stores the session: it lives in the httpOnly cookie. */
export const api = createApi(config.apiUrl);

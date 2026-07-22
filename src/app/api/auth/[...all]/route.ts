import { auth } from "@/server/auth";
import { toNextJsHandler } from "better-auth/next-js";

/** BetterAuth mounts its whole surface (sign-in/up, OAuth, org, session) here. */
export const { GET, POST } = toNextJsHandler(auth.handler);

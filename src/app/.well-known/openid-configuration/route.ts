import { authorizationServer, preflight } from "@/server/assistant/metadata";

export const dynamic = "force-dynamic";

export const GET = () => authorizationServer();
export const OPTIONS = preflight;

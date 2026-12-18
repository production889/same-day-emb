import { preflight, protectedResource } from "@/server/assistant/metadata";

export const dynamic = "force-dynamic";

export const GET = () => protectedResource("/api/v1");
export const OPTIONS = preflight;

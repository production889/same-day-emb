import { preflight, protectedResource } from "@/server/assistant/metadata";

export const dynamic = "force-dynamic";

export const GET = () => protectedResource("/api/mcp");
export const OPTIONS = preflight;

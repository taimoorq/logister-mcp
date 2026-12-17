// A server with stand-in tools, used to test the protocol layer and tool
// selection without a Logister instance.
import * as z from "zod/v4";
import { serve } from "../../src/server.js";
import { selectTools } from "../../src/tools/select.js";

const features = JSON.parse(process.env.FIXTURE_FEATURES || "{}");
const scopes = JSON.parse(process.env.FIXTURE_SCOPES || "[]");

const READ_ONLY = Object.freeze({ readOnlyHint: true, openWorldHint: false });

const DEFINITIONS = [
  {
    name: "whoami",
    feature: null,
    scopes: [],
    config: {
      title: "Who am I",
      description: "Report the scopes this session was started with.",
      inputSchema: z.object({}),
      outputSchema: z.object({ scopes: z.array(z.string()), project_count: z.number() }),
      annotations: READ_ONLY
    },
    handler: async () => ({ structuredContent: { scopes, project_count: 2 } })
  },
  {
    name: "search_traces",
    feature: "traces",
    scopes: ["traces:read"],
    config: {
      description: "Stand-in for a tool behind a server feature flag.",
      inputSchema: z.object({ project: z.string() }),
      annotations: READ_ONLY
    },
    handler: async ({ project }) => ({ content: [{ type: "text", text: JSON.stringify({ project, items: [] }) }] })
  },
  {
    name: "always_fails",
    feature: null,
    scopes: [],
    config: {
      description: "Always reports a tool error.",
      inputSchema: z.object({ reason: z.string() }),
      annotations: READ_ONLY
    },
    handler: async ({ reason }) => ({ content: [{ type: "text", text: `failed: ${reason}` }], isError: true })
  },
  {
    name: "noisy",
    feature: null,
    scopes: [],
    config: {
      description: "Writes a diagnostic while handling a call.",
      inputSchema: z.object({}),
      annotations: READ_ONLY
    },
    handler: async () => {
      process.stderr.write("fixture diagnostic\n");
      return { content: [{ type: "text", text: "ok" }] };
    }
  },
  {
    name: "update_issue_status",
    feature: "error_group_mutations",
    scopes: ["errors:write"],
    config: {
      description: "Stand-in for a state-changing tool.",
      inputSchema: z.object({ status: z.enum(["resolved", "ignored", "unresolved"]) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    handler: async ({ status }) => ({ content: [{ type: "text", text: JSON.stringify({ status }) }] })
  }
];

serve({ tools: selectTools(DEFINITIONS, { features, scopes }) });

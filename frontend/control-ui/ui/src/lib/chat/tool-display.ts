import { normalizeLowercaseStringOrEmpty } from "@mirally/normalization-core/string-coerce";
import { t } from "../../i18n/index.ts";
// Control UI module implements tool display behavior.
import SHARED_TOOL_DISPLAY_JSON from "./tool-display.json" with { type: "json" };
import {
  defaultTitle,
  normalizeToolDisplayName,
  resolveToolVerbAndDetailForArgs,
  type ToolDisplaySpec as ToolDisplaySpecBase,
} from "../../../../src/agents/tool-display-common.js";
import type { ToolDetailMode } from "../../../../src/agents/tool-display-exec.js";
import type { ControlUiEmbedSandboxMode } from "../../../../src/gateway/control-ui-bootstrap-contract.js";

const A2UI_PATH = "/__mirally__/a2ui";
const CANVAS_HOST_PATH = "/__mirally__/canvas";
const CANVAS_CAPABILITY_PATH_PREFIX = "/__mirally__/cap";

type ToolDisplaySpec = ToolDisplaySpecBase & {
  icon?: string;
};

type SharedToolDisplaySpec = ToolDisplaySpecBase & {
  emoji?: string;
};

type SharedToolDisplayConfig = {
  version?: number;
  fallback?: SharedToolDisplaySpec;
  tools?: Record<string, SharedToolDisplaySpec>;
};

type ToolDisplay = {
  name: string;
  icon: ChatToolIconName;
  title: string;
  label: string;
  verb?: string;
  detail?: string;
};

export type EmbedSandboxMode = ControlUiEmbedSandboxMode;
type ChatToolIconName = string;

const EMOJI_ICON_MAP: Record<string, ChatToolIconName> = {
  "🧩": "puzzle",
  "🛠️": "wrench",
  "🧰": "wrench",
  "📖": "fileText",
  "✍️": "edit",
  "📝": "penLine",
  "📎": "paperclip",
  "🌐": "globe",
  "📺": "monitor",
  "🧾": "fileText",
  "🔐": "settings",
  "💻": "monitor",
  "🔌": "plug",
  "💬": "messageSquare",
};

function iconForEmoji(emoji?: string): ChatToolIconName {
  if (!emoji) {
    return "puzzle";
  }
  return EMOJI_ICON_MAP[emoji] ?? "puzzle";
}

function convertSpec(spec?: SharedToolDisplaySpec): ToolDisplaySpec {
  return {
    icon: iconForEmoji(spec?.emoji),
    title: spec?.title,
    label: spec?.label,
    detailKeys: spec?.detailKeys,
    actions: spec?.actions,
  };
}

const SHARED_TOOL_DISPLAY_CONFIG = SHARED_TOOL_DISPLAY_JSON as SharedToolDisplayConfig;
const FALLBACK = convertSpec(SHARED_TOOL_DISPLAY_CONFIG.fallback ?? { emoji: "🧩" });
const TOOL_MAP: Record<string, ToolDisplaySpec> = Object.fromEntries(
  Object.entries(SHARED_TOOL_DISPLAY_CONFIG.tools ?? {}).map(([key, spec]) => [
    key,
    convertSpec(spec),
  ]),
);

// Mirally's work projections are product actions, not upstream tool names.
Object.assign(TOOL_MAP, {
  mirally_search_material: { icon: "search", detailKeys: ["query"] },
  mirally_article_digest: { icon: "search", detailKeys: ["topic"] },
  mirally_create_work: { icon: "listChecks", title: "整理工作", label: "整理工作" },
  mirally_update_work: { icon: "listChecks", title: "更新工作", label: "更新工作" },
  mirally_current_work: { icon: "listChecks", title: "查看当前工作", label: "查看当前工作" },
  mirally_calendar_time: { icon: "clock", title: "查看日期与时间", label: "查看日期与时间" },
  mirally_calendar_events: { icon: "clock", title: "查看日程", label: "查看日程" },
  mirally_create_event: { icon: "clock", title: "安排日程", label: "安排日程" },
  mirally_update_event: { icon: "clock", title: "更新日程", label: "更新日程" },
  mirally_cancel_event: { icon: "clock", title: "取消日程", label: "取消日程" },
  mirally_remind_at: { icon: "clock", title: "设置提醒", label: "设置提醒" },
  mirally_cancel_reminder: { icon: "clock", title: "取消提醒", label: "取消提醒" },
  mirally_schedule_action: { icon: "clock", title: "安排定时任务", label: "安排定时任务" },
  mirally_scheduled_actions: { icon: "clock", title: "查看定时任务", label: "查看定时任务" },
  mirally_manage_scheduled_action: { icon: "clock", title: "管理定时任务", label: "管理定时任务" },
  mirally_find_conversations: { icon: "messageSquare", title: "查找会话", label: "查找会话" },
  mirally_conversation_status: { icon: "messageSquare", title: "查看会话状态", label: "查看会话状态" },
  mirally_conversation_history: { icon: "messageSquare", title: "查看会话记录", label: "查看会话记录" },
  mirally_delegate_conversation: { icon: "messageSquare", title: "继续其他会话", label: "继续其他会话" },
  mirally_list_artifacts: { icon: "fileText", title: "查看成果", label: "查看成果" },
  mirally_send_weixin_artifact: { icon: "paperclip", title: "发送成果到微信", label: "发送成果到微信" },
});

function shortenHomeInString(input: string): string {
  if (!input) {
    return input;
  }

  // Browser-safe home shortening: avoid importing Node-only helpers (keeps Vite builds working in Docker/CI).
  const patterns = [
    { re: /^\/Users\/[^/]+(\/|$)/, replacement: "~$1" }, // macOS
    { re: /^\/home\/[^/]+(\/|$)/, replacement: "~$1" }, // Linux
    { re: /^C:\\Users\\[^\\]+(\\|$)/i, replacement: "~$1" }, // Windows
  ] as const;

  for (const pattern of patterns) {
    if (pattern.re.test(input)) {
      return input.replace(pattern.re, pattern.replacement);
    }
  }

  return input;
}

export function resolveToolDisplay(params: {
  name?: string;
  args?: unknown;
  meta?: string;
  detailMode?: ToolDetailMode;
}): ToolDisplay {
  const name = normalizeToolDisplayName(params.name);
  const key = normalizeLowercaseStringOrEmpty(name);
  const spec = TOOL_MAP[key];
  const icon = spec?.icon ?? FALLBACK.icon ?? "puzzle";
  const title = key === "mirally_search_material" ? t("chat.toolCards.searchMaterial")
    : key === "mirally_article_digest" ? t("chat.toolCards.articleDigest")
    : spec?.title ?? defaultTitle(name);
  const label = spec?.label ?? title;
  const toolDisplayParts = resolveToolVerbAndDetailForArgs({
    toolKey: key,
    args: params.args,
    meta: params.meta,
    spec,
    fallbackDetailKeys: FALLBACK.detailKeys,
    detailMode: "first",
    toolDetailMode: params.detailMode,
    detailCoerce: { includeFalsy: true },
  });
  const { verb } = toolDisplayParts;
  let { detail } = toolDisplayParts;

  if (detail) {
    detail = shortenHomeInString(detail);
  }

  return {
    name,
    icon,
    title,
    label,
    verb,
    detail,
  };
}

export function formatToolDetail(display: ToolDisplay): string | undefined {
  return display.detail ? `with ${display.detail}` : undefined;
}

function isCanvasHttpPath(pathname: string): boolean {
  return (
    pathname === CANVAS_HOST_PATH ||
    pathname.startsWith(`${CANVAS_HOST_PATH}/`) ||
    pathname === A2UI_PATH ||
    pathname.startsWith(`${A2UI_PATH}/`)
  );
}

function isExternalHttpUrl(entry: URL): boolean {
  return entry.protocol === "http:" || entry.protocol === "https:";
}

function sanitizeCanvasEntryUrl(
  rawEntryUrl: string,
  allowExternalEmbedUrls = false,
): string | undefined {
  try {
    const entry = new URL(rawEntryUrl, "http://localhost");
    if (entry.origin !== "http://localhost") {
      if (!allowExternalEmbedUrls || !isExternalHttpUrl(entry)) {
        return undefined;
      }
      return entry.toString();
    }
    if (!isCanvasHttpPath(entry.pathname)) {
      return undefined;
    }
    return `${entry.pathname}${entry.search}${entry.hash}`;
  } catch {
    return undefined;
  }
}

/**
 * True when the preview entry URL points at a hosted Canvas document rather
 * than an externally allowed embed URL. Prompt authority (widget sendPrompt)
 * is granted only to internal Canvas documents.
 */
export function isInternalCanvasEntryUrl(entryUrl: string | undefined): boolean {
  const rawEntryUrl = entryUrl?.trim();
  return Boolean(rawEntryUrl && sanitizeCanvasEntryUrl(rawEntryUrl, false));
}

export function resolveCanvasIframeUrl(
  entryUrl: string | undefined,
  canvasPluginSurfaceUrl?: string | null,
  allowExternalEmbedUrls = false,
): string | undefined {
  const rawEntryUrl = entryUrl?.trim();
  if (!rawEntryUrl) {
    return undefined;
  }
  const safeEntryUrl = sanitizeCanvasEntryUrl(rawEntryUrl, allowExternalEmbedUrls);
  if (!safeEntryUrl) {
    return undefined;
  }
  if (!canvasPluginSurfaceUrl?.trim()) {
    return safeEntryUrl;
  }
  try {
    const scopedHostUrl = new URL(canvasPluginSurfaceUrl);
    const scopedPrefix = scopedHostUrl.pathname.replace(/\/+$/, "");
    if (!scopedPrefix.startsWith(CANVAS_CAPABILITY_PATH_PREFIX)) {
      return safeEntryUrl;
    }
    const entry = new URL(safeEntryUrl, scopedHostUrl.origin);
    if (!isCanvasHttpPath(entry.pathname)) {
      return safeEntryUrl;
    }
    entry.protocol = scopedHostUrl.protocol;
    entry.username = scopedHostUrl.username;
    entry.password = scopedHostUrl.password;
    entry.host = scopedHostUrl.host;
    entry.pathname = `${scopedPrefix}${entry.pathname}`;
    return entry.toString();
  } catch {
    return safeEntryUrl;
  }
}

export function resolveEmbedSandbox(
  mode: EmbedSandboxMode | null | undefined,
  ceiling?: "strict" | "scripts",
): string {
  if (ceiling === "strict" || (ceiling === "scripts" && mode === "strict")) {
    return "";
  }
  if (ceiling === "scripts") {
    return "allow-scripts";
  }
  switch (mode) {
    case "strict":
      return "";
    case "trusted":
      return "allow-scripts allow-same-origin";
    default:
      return "allow-scripts";
  }
}

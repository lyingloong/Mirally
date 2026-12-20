// Product-owned copy layered over the retained component catalog. Keys and saved
// locale preferences stay compatible; translated UI never inherits host branding.
const EN: Record<string, string> = {
  "chat.toolCards.searchMaterial": "Search materials",
  "chat.toolCards.articleDigest": "Find recent articles",
  "chat.toolCards.materialPage": "Page {page}",
  "modelSetup.required.title": "Connect a model to Mirally",
  "modelSetup.required.body": "Connect an AI provider to start chatting.",
  "modelSetup.required.action": "Connect a model",
  "chat.welcome.suggestions.whatCanYouDo": "What can we work on together?",
  "chat.welcome.suggestions.summarizeRecentSessions": "Help me organize my recent conversations",
  "chat.welcome.suggestions.configureChannel": "Help me plan my day",
  "chat.welcome.suggestions.checkSystemHealth": "What would you like to know about me?",
  "configView.themes.claw.label": "Mirally",
  "configView.themes.claw.description": "Neutral surfaces with Mirally blue accents.",
  "configView.appearance.accents.claw": "Coral red",
  "nav.askMirally": "Ask Mirally",
  "chat.catalog.openInMirally": "Open in Mirally",
  "chat.progressLabels.thinking": "Thinking",
  "chat.progressLabels.considering": "Considering",
  "chat.progressLabels.working": "Working",
  "chat.progressLabels.processing": "Processing",
  "chat.progressLabels.reflecting": "Reflecting",
};
const ZH: Record<string, string> = {
  "chat.toolCards.searchMaterial": "检索材料原文",
  "chat.toolCards.articleDigest": "查找近期文章",
  "chat.toolCards.materialPage": "第 {page} 页",
  "chat.modelControls.mirallySessionModelUnavailable": "暂不支持单独为此会话切换模型。可在「设置 → 模型连接」管理对话模型。",
  "modelSetup.required.title": "为 Mirally 连接模型",
  "modelSetup.required.body": "连接 AI 服务后开始对话。",
  "modelSetup.required.action": "连接模型",
  "chat.welcome.suggestions.whatCanYouDo": "我们可以一起做些什么？",
  "chat.welcome.suggestions.summarizeRecentSessions": "帮我整理最近的对话",
  "chat.welcome.suggestions.configureChannel": "帮我安排今天的事情",
  "chat.welcome.suggestions.checkSystemHealth": "你想了解我的哪些偏好？",
  "configView.themes.claw.label": "晴空蓝",
  "configView.themes.claw.description": "中性底色，蓝色点缀。",
  "configView.appearance.accents.claw": "珊瑚红",
  "nav.askMirally": "询问 Mirally",
  "chat.catalog.openInMirally": "在 Mirally 中打开",
  "chat.progressLabels.thinking": "思考中",
  "chat.progressLabels.considering": "斟酌中",
  "chat.progressLabels.working": "处理中",
  "chat.progressLabels.processing": "整理中",
  "chat.progressLabels.reflecting": "推敲中",
};

export function mirallyProductTranslation(key: string, locale: string, value: unknown): string | undefined {
  const override = (locale.startsWith("zh") ? ZH : EN)[key];
  if (override !== undefined) return override;
  return typeof value === "string" ? value : undefined;
}

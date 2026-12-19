import type { LocalizedText } from '../../types/skill';

/**
 * Localized display names for the skills bundled with the app
 * (the ones listed in SKILLs/skills.config.json).
 *
 * Bundled names take precedence over marketplace metadata.
 *
 * When adding a bundled skill, add its display name here too; a missing entry
 * only means the prettified English name is shown.
 */
export const BUNDLED_SKILL_DISPLAY_NAMES: Record<string, LocalizedText> = {
  'baidu-drive': { zh: '百度网盘', en: 'Baidu Netdisk' },
  'connector-dingtalk': { zh: '钉钉', en: 'DingTalk' },
  'connector-feishu': { zh: '飞书', en: 'Feishu' },
  'connector-github': { zh: 'GitHub', en: 'GitHub' },
  'connector-wecom': { zh: '企业微信', en: 'WeCom' },
  'docx': { zh: 'Word 文档处理', en: 'Word Documents' },
  'frontend-design': { zh: '前端页面设计', en: 'Frontend Design' },
  'imap-smtp-email': { zh: '邮件收发', en: 'Email (IMAP/SMTP)' },
  'lobsterai-image-processing': { zh: '图片处理', en: 'Image Processing' },
  'pdf': { zh: 'PDF 处理', en: 'PDF Toolkit' },
  'pkulaw': { zh: '北大法宝', en: 'PKULaw' },
  'pptx': { zh: 'PPT 制作', en: 'PowerPoint Slides' },
  'semantic': { zh: '语义查询', en: 'Semantic Query' },
  'skill-creator': { zh: '技能创建', en: 'Skill Creator' },
  'web-search': { zh: '联网搜索', en: 'Web Search' },
  'xlsx': { zh: '表格处理', en: 'Excel Spreadsheets' },
};

/** Local metadata keeps the picker independent of the marketplace. */
export const BUNDLED_SKILL_DESCRIPTIONS: Record<string, LocalizedText> = {
  'baidu-drive': { zh: '查找、管理和传输百度网盘文件。', en: 'Find, manage and transfer files in Baidu Netdisk.' },
  'connector-dingtalk': { zh: '通过已授权的钉钉连接器处理协作任务。', en: 'Work with your connected DingTalk account.' },
  'connector-feishu': { zh: '通过已授权的飞书连接器处理协作任务。', en: 'Work with your connected Feishu account.' },
  'connector-github': { zh: '查询 GitHub 仓库、议题、拉取请求和工作流。', en: 'Explore GitHub repositories, issues, pull requests and workflows.' },
  'connector-wecom': { zh: '通过已授权的企业微信连接器处理协作任务。', en: 'Work with your connected WeCom account.' },
  'docx': { zh: '创建、编辑和分析 Word 文档，调整排版、修订和批注。', en: 'Create, edit and analyze Word documents, formatting, revisions and comments.' },
  'frontend-design': { zh: '设计并实现网页、交互界面和前端组件。', en: 'Design and build web pages, interfaces and components.' },
  'imap-smtp-email': { zh: '通过已配置的 IMAP 和 SMTP 服务器收发、搜索和整理邮件。', en: 'Read, search, organize and send mail using your IMAP and SMTP servers.' },
  'lobsterai-image-processing': { zh: '处理已有图片，支持画质增强、老照片修复和抠图。', en: 'Enhance images, restore old photos and remove backgrounds.' },
  'pdf': { zh: '提取 PDF 文本和表格，创建、合并、拆分文档并填写表单。', en: 'Extract PDF text and tables, create, merge or split files and fill forms.' },
  'pkulaw': { zh: '通过北大法宝检索法律法规和案例。', en: 'Search laws, regulations and cases with PKULaw.' },
  'pptx': { zh: '创建、编辑和分析演示文稿，调整幻灯片内容与布局。', en: 'Create and edit presentations, review slides and adjust layouts.' },
  'semantic': { zh: '按已绑定的 DataSemantic 语义模型查询业务数据、指标口径和统计结果。', en: 'Query business data, metric definitions and statistics through the bound DataSemantic model.' },
  'skill-creator': { zh: '创建、改进和测试技能，评估技能效果。', en: 'Create, refine, test and evaluate skills.' },
  'web-search': { zh: '搜索实时网页、最新资讯和技术文档。', en: 'Search the web for current information, news and documentation.' },
  'xlsx': { zh: '创建和编辑电子表格，处理公式、数据和图表。', en: 'Create and edit spreadsheets, formulas, data and charts.' },
};

/**
 * Offline names for formerly bundled skills retained in user data after upgrades
 * or managed by optional Kits. This compatibility map does not determine which
 * skills are currently built in.
 */
export const LEGACY_BUNDLED_SKILL_DISPLAY_NAMES: Record<string, LocalizedText> = {
  'article-writer': { zh: '长文写作', en: 'Article Writer' },
  'canvas-design': { zh: '画布设计', en: 'Canvas Design' },
  'content-planner': { zh: '内容规划', en: 'Content Planner' },
  'create-plan': { zh: '计划生成', en: 'Create Plan' },
  'daily-trending': { zh: '每日热点', en: 'Daily Trending' },
  'develop-web-game': { zh: '网页游戏开发', en: 'Web Game Development' },
  'local-tools': { zh: '本地工具', en: 'Local Tools' },
  'playwright': { zh: 'Playwright 自动化', en: 'Playwright' },
  'remotion': { zh: '程序化视频', en: 'Programmatic Video' },
  'seedance': { zh: 'Seedance 视频生成', en: 'Seedance' },
  'seedream': { zh: 'Seedream 图像生成', en: 'Seedream' },
  'skill-vetter': { zh: '技能安全审查', en: 'Skill Vetter' },
  'skin-creator': { zh: '皮肤创建', en: 'Skin Creator' },
  'stock-analyzer': { zh: '股票分析', en: 'Stock Analyzer' },
  'stock-announcements': { zh: '上市公司公告', en: 'Stock Announcements' },
  'stock-explorer': { zh: '行情浏览', en: 'Stock Explorer' },
  'technology-news-search': { zh: '科技新闻检索', en: 'Tech News Search' },
  'weather': { zh: '天气查询', en: 'Weather' },
  'youdaonote': { zh: '有道云笔记', en: 'Youdao Note' },
};

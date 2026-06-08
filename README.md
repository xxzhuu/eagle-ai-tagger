# 🤖 Eagle AI 智能标注插件

Eagle 图片管理软件的 AI 自动标注插件，使用 **MiniMax M3** 多模态模型自动为图片添加标签和标注。

## ✨ 功能

- 🧠 **AI 分析** — MiniMax M3 多模态模型深度理解图片内容、色彩、风格
- 🏷️ **自动标签** — 提取中英文关键词（主体/场景/色彩/风格/氛围）
- 📝 **自动标注** — 生成一句精炼的中文图片描述
- 🚀 **自动应用** — 分析完即刻写回 Eagle，无需手动操作
- 📸 **逐张处理** — 分析一张、应用一张，中断不丢进度
- 🔄 **灵活合并** — 可合并到已有标签 or 完全替换
- ⏭️ **智能跳过** — 可选跳过已有标签的图片

## 📦 安装

1. 下载本仓库到 Eagle 插件目录：
   ```bash
   git clone https://github.com/xxzhuu/eagle-ai-tagger.git \
     ~/Library/Application\ Support/Eagle/Plugins/eagle-ai-tagger
   ```
2. 重启 Eagle（或 菜单 → 插件 → 开发者 → 重新加载插件）
3. 打开插件面板 → 🤖 AI 智能标注
4. 填入 **MiniMax API Key** → 保存配置
5. 在 Eagle 选中图片 → 获取 → AI 分析 → 完成！

## ⚙️ 配置

| 选项 | 说明 |
|------|------|
| MiniMax API Key | MiniMax M3 模型的 API 密钥 |
| 自定义提示词 | 自定义 AI 分析 prompt（留空用默认） |
| 🚀 自动应用 | 分析完立刻写入 Eagle（默认开启） |
| 跳过已有标签 | 跳过已有 tags+annotation 的图片 |
| 合并标签 | 新标签追加到现有标签（关闭则替换） |

## 🛠️ 技术栈

- **运行时**：Eagle Plugin API (Node.js)
- **AI 模型**：[MiniMax M3](https://platform.minimaxi.com) 多模态（Anthropic Messages API）
- **调用方式**：base64 图片 + JSON structured output

## 📄 文件结构

```
eagle-ai-tagger/
├── manifest.json   # 插件配置
├── index.html      # UI 界面
├── main.js         # 核心逻辑
├── style.css       # 样式
└── logo.png        # 图标
```

## 📝 License

MIT

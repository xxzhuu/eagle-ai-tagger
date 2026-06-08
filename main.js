/* ============================================================
   Eagle AI Tagger — main.js (v1.1)
   使用 MiniMax M3 多模态模型自动为 Eagle 图片添加标签和标注
   支持：自动应用 + 逐张分析即写回
   ============================================================ */

const MINIMAX_API = "https://api.minimaxi.com/anthropic/v1/messages";

const DEFAULT_PROMPT = `分析这张图片，用 JSON 格式返回（只返回 JSON，不要其他文字）：
{
  "tags_cn": ["标签1", "标签2", ...],
  "tags_en": ["tag1", "tag2", ...],
  "annotation": "一句中文描述，包含主体、场景、氛围"
}

标签应覆盖：主体/物体、场景/环境、色彩风格、艺术风格、氛围感受。中英文标签各 3-8 个。`;

/* ---- State ---- */
let selectedItems = [];
// { itemId: { tags, annotation, status: "pending"|"applied"|"error"|"skipped", error?: string } }
let analysisResults = {};
let isProcessing = false;
let abortController = null;

/* ---- DOM refs ---- */
const $ = (sel) => document.querySelector(sel);

/* ---- Persistence ---- */
function loadSettings() {
  return {
    apiKey: localStorage.getItem("eagle_ai_key") || "",
    prompt: localStorage.getItem("eagle_ai_prompt") || "",
    autoApply: localStorage.getItem("eagle_ai_autoApply") !== "false",
    skipTagged: localStorage.getItem("eagle_ai_skipTagged") === "true",
    mergeTags: localStorage.getItem("eagle_ai_mergeTags") !== "false",
  };
}

function saveSettings(settings) {
  localStorage.setItem("eagle_ai_key", settings.apiKey);
  localStorage.setItem("eagle_ai_prompt", settings.prompt);
  localStorage.setItem("eagle_ai_autoApply", settings.autoApply);
  localStorage.setItem("eagle_ai_skipTagged", settings.skipTagged);
  localStorage.setItem("eagle_ai_mergeTags", settings.mergeTags);
}

function applySettingsToUI(s) {
  $("#apiKey").value = s.apiKey;
  $("#customPrompt").value = s.prompt;
  $("#autoApply").checked = s.autoApply;
  $("#skipTagged").checked = s.skipTagged;
  $("#mergeTags").checked = s.mergeTags;
  updateApplyFooter(s.autoApply);
}

function readSettingsFromUI() {
  return {
    apiKey: $("#apiKey").value.trim(),
    prompt: $("#customPrompt").value.trim(),
    autoApply: $("#autoApply").checked,
    skipTagged: $("#skipTagged").checked,
    mergeTags: $("#mergeTags").checked,
  };
}

/* ---- Footer visibility ---- */
function updateApplyFooter(autoApply) {
  $("#applyFooter").style.display = autoApply ? "none" : "block";
}

/* ---- UI helpers ---- */
function showProgress(current, total) {
  const card = $("#progressCard");
  card.style.display = "block";
  const pct = total > 0 ? Math.round((current / total) * 100) : 0;
  $("#progressFill").style.width = pct + "%";
  $("#progressText").textContent = `${current} / ${total}`;
}

function hideProgress() {
  $("#progressCard").style.display = "none";
  $("#progressFill").style.width = "0%";
  $("#progressText").textContent = "";
}

function updateStatus(text) {
  $("#selectedCount").textContent = text;
}

function renderResults() {
  const list = $("#resultList");
  const count = Object.keys(analysisResults).length;
  $("#resultCount").textContent = count;

  const settings = readSettingsFromUI();
  const unappliedCount = Object.values(analysisResults).filter(
    (r) => r.status === "pending"
  ).length;
  $("#btnApply").disabled = unappliedCount === 0;

  if (count === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon">🖼️</span>
        <p>在 Eagle 中选中图片后<br>点击「获取选中图片」开始</p>
      </div>`;
    return;
  }

  list.innerHTML = selectedItems
    .map((item) => {
      const result = analysisResults[item.id];
      if (!result) return "";
      const newTags = (result.tags || [])
        .map((t) => `<span class="tag">${escHtml(t)}</span>`)
        .join("");
      const oldTags = (item.tags || [])
        .map((t) => `<span class="tag old">${escHtml(t)}</span>`)
        .join("");

      // Status badge
      let statusHtml = "";
      if (result.status === "applied") {
        statusHtml = '<span class="result-status">✅</span>';
      } else if (result.status === "error") {
        statusHtml = `<span class="result-status" title="${escHtml(result.error || "")}">❌</span>`;
      } else if (result.status === "skipped") {
        statusHtml = '<span class="result-status">⏭️</span>';
      } else {
        statusHtml = '<span class="result-status" style="opacity:0.4">⏳</span>';
      }

      return `
        <div class="result-item">
          <img class="result-thumb" src="${item.thumbnailURL || item.fileURL || ""}"
               onerror="this.style.display='none'" alt="">
          <div class="result-info">
            <div class="result-name" title="${escHtml(item.name)}">${escHtml(item.name)}</div>
            <div class="result-tags">
              ${newTags}
              ${oldTags ? '<span style="font-size:10px;color:#bbb;margin:0 2px;">| 已有:</span>' + oldTags : ""}
            </div>
            ${result.annotation ? `<div class="result-annotation">${escHtml(result.annotation)}</div>` : ""}
          </div>
          ${statusHtml}
        </div>`;
    })
    .filter(Boolean)
    .join("");
}

function escHtml(s) {
  const d = document.createElement("div");
  d.textContent = s;
  return d.innerHTML;
}

/* ---- Core: call MiniMax ---- */
async function analyzeImage(item, apiKey, prompt) {
  const fs = require("fs");

  // Read image file as base64
  const ext = (item.ext || "jpg").toLowerCase();
  const mimeMap = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
    gif: "image/gif", webp: "image/webp", bmp: "image/bmp",
    svg: "image/svg+xml",
  };
  const mimeType = mimeMap[ext] || "image/jpeg";

  const imgBuffer = fs.readFileSync(item.filePath);
  const imgBase64 = imgBuffer.toString("base64");

  const body = JSON.stringify({
    model: "MiniMax-M3",
    max_tokens: 500,
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: mimeType, data: imgBase64 } },
        { type: "text", text: prompt || DEFAULT_PROMPT },
      ],
    }],
  });

  const resp = await fetch(MINIMAX_API, {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body,
    signal: abortController ? abortController.signal : undefined,
  });

  const data = await resp.json();

  if (data.error) {
    throw new Error(
      `API 错误: ${data.error.message || data.error.type || JSON.stringify(data.error)}`
    );
  }

  let text = "";
  if (data.content) {
    for (const block of data.content) {
      if (block.type === "text") text += block.text;
    }
  }

  return parseAIResponse(text);
}

function parseAIResponse(text) {
  try {
    const json = JSON.parse(text);
    return normalizeResult(json);
  } catch (_) { /* fall through */ }

  const match = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (match) {
    try { return normalizeResult(JSON.parse(match[1].trim())); } catch (_) {}
  }

  const objMatch = text.match(/\{[\s\S]*\}/);
  if (objMatch) {
    try { return normalizeResult(JSON.parse(objMatch[0])); } catch (_) {}
  }

  return { tags: [], annotation: text.trim().substring(0, 500) };
}

function normalizeResult(json) {
  let tags = [];
  if (Array.isArray(json.tags_cn)) tags.push(...json.tags_cn);
  if (Array.isArray(json.tags_en)) tags.push(...json.tags_en);
  if (Array.isArray(json.tags)) tags.push(...json.tags);
  tags = [...new Set(tags.map((t) => String(t).trim()).filter(Boolean))];
  const annotation = String(json.annotation || json.description || "").trim();
  return { tags, annotation };
}

/* ---- Apply single item to Eagle ---- */
async function applyOneItem(item, result, settings, itemIndex, total) {
  try {
    if (result.tags.length > 0) {
      if (settings.mergeTags) {
        const existing = item.tags || [];
        item.tags = [...new Set([...existing, ...result.tags])];
      } else {
        item.tags = result.tags;
      }
    }
    if (result.annotation) {
      item.annotation = result.annotation;
    }
    await item.save();
    result.status = "applied";
    delete result.error;
    return true;
  } catch (err) {
    result.status = "error";
    result.error = err.message;
    console.error(`Apply failed ${item.name}:`, err);
    return false;
  }
}

/* ---- Actions ---- */
async function refreshSelection() {
  try {
    const items = await eagle.item.getSelected();
    selectedItems = items || [];
    updateStatus(`已选中 ${selectedItems.length} 张图片`);
    $("#btnAnalyze").disabled = selectedItems.length === 0;
    analysisResults = {};
    renderResults();
  } catch (err) {
    updateStatus("获取失败: " + err.message);
  }
}

async function runAnalysis() {
  const settings = readSettingsFromUI();
  if (!settings.apiKey) {
    // eslint-disable-next-line no-alert
    alert("请先在「API 配置」中填入 MiniMax API Key");
    return;
  }
  if (selectedItems.length === 0) {
    // eslint-disable-next-line no-alert
    alert("请先在 Eagle 中选中图片，然后点击「获取选中图片」");
    return;
  }

  isProcessing = true;
  abortController = new AbortController();
  $("#btnAnalyze").textContent = "⏹ 停止";
  $("#btnAnalyze").classList.add("btn-danger");
  $("#btnRefresh").disabled = true;
  showProgress(0, selectedItems.length);
  analysisResults = {};
  renderResults();

  let processed = 0;
  let applied = 0;
  let errors = 0;

  for (let i = 0; i < selectedItems.length; i++) {
    if (!isProcessing) break;

    const item = selectedItems[i];
    const itemLabel = item.name || item.id;

    // Skip already tagged
    if (settings.skipTagged && item.tags && item.tags.length > 0 && item.annotation) {
      analysisResults[item.id] = { tags: [], annotation: "", status: "skipped" };
      processed++;
      showProgress(processed, selectedItems.length);
      $("#progressText").textContent = `跳过: ${itemLabel} (${processed}/${selectedItems.length})`;
      renderResults();
      continue;
    }

    showProgress(processed, selectedItems.length);
    $("#progressText").textContent =
      `正在分析: ${itemLabel} (${processed + 1}/${selectedItems.length})`;

    // 1. Analyze
    let result;
    try {
      result = await analyzeImage(item, settings.apiKey, settings.prompt);
      result.status = "pending";
    } catch (err) {
      console.error(`Analysis failed for ${item.name}:`, err);
      result = {
        tags: [],
        annotation: `[分析失败] ${err.message}`,
        status: "error",
        error: err.message,
      };
    }
    analysisResults[item.id] = result;

    // 2. Auto-apply immediately if enabled
    if (settings.autoApply && result.status !== "error") {
      const ok = await applyOneItem(
        item, result, settings,
        i, selectedItems.length
      );
      if (ok) applied++;
      else errors++;
    }

    processed++;
    showProgress(processed, selectedItems.length);
    renderResults();

    // Small delay between items
    if (i < selectedItems.length - 1 && isProcessing) {
      await sleep(500);
    }
  }

  // Done
  isProcessing = false;
  $("#btnAnalyze").textContent = "🧠 AI 分析";
  $("#btnAnalyze").classList.remove("btn-danger");
  $("#btnRefresh").disabled = false;
  hideProgress();

  // Summary
  const total = Object.keys(analysisResults).length;
  if (settings.autoApply) {
    const skipped = Object.values(analysisResults).filter((r) => r.status === "skipped").length;
    updateStatus(
      `完成: ${total} 张 | ✅ 已应用 ${applied} | ❌ 失败 ${errors}` +
        (skipped ? ` | ⏭️ 跳过 ${skipped}` : "")
    );
  } else {
    const pending = Object.values(analysisResults).filter((r) => r.status === "pending").length;
    updateStatus(`分析完成: ${total} 张 | ⏳ 待应用 ${pending} | ❌ 失败 ${errors}`);
  }
}

function stopAnalysis() {
  isProcessing = false;
  if (abortController) abortController.abort();
  $("#btnAnalyze").textContent = "🧠 AI 分析";
  $("#btnAnalyze").classList.remove("btn-danger");
  $("#btnRefresh").disabled = false;
  hideProgress();
}

/* ---- Manual apply (非自动模式) ---- */
async function applyToEagle() {
  const settings = readSettingsFromUI();
  let applied = 0;
  let errors = 0;

  for (const item of selectedItems) {
    const result = analysisResults[item.id];
    if (!result || result.status === "applied") continue;
    if (result.status === "error" || (!result.tags.length && !result.annotation)) {
      continue;
    }

    const ok = await applyOneItem(item, result, settings, 0, selectedItems.length);
    if (ok) applied++;
    else errors++;
  }

  renderResults();
  if (errors > 0) {
    // eslint-disable-next-line no-alert
    alert(`已应用 ${applied} 张，${errors} 张失败`);
  } else {
    // eslint-disable-next-line no-alert
    alert(`✅ 成功应用到 ${applied} 张图片！`);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ---- Init ---- */
function init() {
  const settings = loadSettings();
  applySettingsToUI(settings);

  // Settings save
  $("#saveSettings").addEventListener("click", () => {
    const s = readSettingsFromUI();
    saveSettings(s);
    updateApplyFooter(s.autoApply);
    // eslint-disable-next-line no-alert
    alert("配置已保存 ✅");
  });

  // Toggle settings
  $("#toggleSettings").addEventListener("click", () => {
    const card = $("#settings-card");
    card.classList.toggle("collapsed");
    $("#toggleSettings").textContent = card.classList.contains("collapsed") ? "▶" : "▼";
  });

  // Auto-apply toggle → update footer
  $("#autoApply").addEventListener("change", () => {
    updateApplyFooter($("#autoApply").checked);
  });

  // Refresh
  $("#btnRefresh").addEventListener("click", refreshSelection);

  // Analyze / Stop
  $("#btnAnalyze").addEventListener("click", () => {
    if (isProcessing) {
      stopAnalysis();
    } else {
      runAnalysis();
    }
  });

  // Manual apply
  $("#btnApply").addEventListener("click", applyToEagle);

  // Bootstrap
  if (typeof eagle !== "undefined") {
    refreshSelection();
    eagle.onPluginShow(() => {
      refreshSelection();
    });
  }
}

if (typeof eagle !== "undefined") {
  eagle.onPluginCreate((plugin) => {
    console.log(`[AI Tagger] v${plugin.manifest.version} loaded`);
    init();
  });
} else {
  document.addEventListener("DOMContentLoaded", init);
}

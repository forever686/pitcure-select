const PROMPT_PRESETS = {
  amazon_default: 'You classify Amazon product images into structured ecommerce image categories. Return concise JSON only.',
  strict_white_bg: 'You are reviewing Amazon listing images. Prefer classifying true white-background hero shots as main-image. Be conservative and explain when an image should go to review instead of forcing a category. Return concise JSON only.',
  feature_heavy: 'You classify Amazon listing images with emphasis on feature graphics, infographics, dimensions, packaging, and comparison layouts. Return concise JSON only.'
};

const state = {
  config: null,
  rules: [],
  pendingFiles: [],
  currentJob: null,
  logs: [],
  selectedItemIds: new Set(),
  lastDropAt: 0
};

const elements = {
  heroStatus: document.getElementById('hero-status'),
  fileInput: document.getElementById('file-input'),
  dropZone: document.getElementById('drop-zone'),
  uploadSummary: document.getElementById('upload-summary'),
  uploadList: document.getElementById('upload-list'),
  clearUploadButton: document.getElementById('clear-upload-button'),
  analyzeButton: document.getElementById('analyze-button'),
  configForm: document.getElementById('config-form'),
  saveConfigButton: document.getElementById('save-config-button'),
  testConfigButton: document.getElementById('test-config-button'),
  configTestStatus: document.getElementById('config-test-status'),
  promptPresetSelect: document.getElementById('prompt-preset-select'),
  applyPresetButton: document.getElementById('apply-preset-button'),
  rulesList: document.getElementById('rules-list'),
  addRuleButton: document.getElementById('add-rule-button'),
  expandRulesButton: document.getElementById('expand-rules-button'),
  collapseRulesButton: document.getElementById('collapse-rules-button'),
  saveRulesButton: document.getElementById('save-rules-button'),
  jobSummary: document.getElementById('job-summary'),
  jobStats: document.getElementById('job-stats'),
  resultsList: document.getElementById('results-list'),
  selectReadyButton: document.getElementById('select-ready-button'),
  clearSelectionButton: document.getElementById('clear-selection-button'),
  archiveSelectedButton: document.getElementById('archive-selected-button'),
  archiveButton: document.getElementById('archive-button'),
  logsList: document.getElementById('logs-list'),
  refreshLogsButton: document.getElementById('refresh-logs-button'),
  ruleTemplate: document.getElementById('rule-template')
};

init().catch((error) => setHeroStatus(`初始化失败：${error.message}`));

async function init() {
  bindEvents();
  await Promise.all([loadConfig(), loadRules(), loadLogs()]);
  updateHeroState();
  renderPendingFiles();
  renderJob();
}

function bindEvents() {
  elements.fileInput.addEventListener('change', async (event) => {
    await addFiles(event.target.files);
    event.target.value = '';
  });
  elements.dropZone.addEventListener('click', () => {
    if (Date.now() - state.lastDropAt < 300) {
      return;
    }
    elements.fileInput.click();
  });
  elements.dropZone.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }
    event.preventDefault();
    elements.fileInput.click();
  });
  elements.dropZone.addEventListener('dragover', (event) => {
    event.preventDefault();
    elements.dropZone.classList.add('dragover');
  });
  elements.dropZone.addEventListener('dragleave', () => elements.dropZone.classList.remove('dragover'));
  elements.dropZone.addEventListener('drop', async (event) => {
    event.preventDefault();
    state.lastDropAt = Date.now();
    elements.dropZone.classList.remove('dragover');
    await addFiles(event.dataTransfer.files);
  });
  elements.clearUploadButton.addEventListener('click', clearPendingFiles);
  elements.analyzeButton.addEventListener('click', analyzePendingFiles);
  elements.saveConfigButton.addEventListener('click', saveConfig);
  elements.testConfigButton.addEventListener('click', testConfigConnection);
  elements.applyPresetButton.addEventListener('click', applyPromptPreset);
  elements.addRuleButton.addEventListener('click', addRule);
  elements.expandRulesButton.addEventListener('click', () => setAllRuleCardsOpen(true));
  elements.collapseRulesButton.addEventListener('click', () => setAllRuleCardsOpen(false));
  elements.saveRulesButton.addEventListener('click', saveRules);
  elements.selectReadyButton.addEventListener('click', selectReadyItems);
  elements.clearSelectionButton.addEventListener('click', clearSelectedItems);
  elements.archiveSelectedButton.addEventListener('click', () => archiveCurrentJob(true));
  elements.archiveButton.addEventListener('click', () => archiveCurrentJob(false));
  elements.refreshLogsButton.addEventListener('click', loadLogs);
}

function buildConfigFromForm() {
  return {
    ...state.config,
    archiveDir: elements.configForm.archiveDir.value,
    minConfidence: Number(elements.configForm.minConfidence.value),
    copyMode: elements.configForm.copyMode.value,
    ai: {
      ...state.config.ai,
      baseUrl: elements.configForm.baseUrl.value,
      apiKey: elements.configForm.apiKey.value,
      model: elements.configForm.model.value,
      systemPrompt: elements.configForm.systemPrompt.value
    }
  };
}

function updateHeroState() {
  if (!state.config) {
    setHeroStatus('正在加载配置...');
    return;
  }
  if (!state.config.ai.apiKey) {
    setHeroStatus('未配置 API Key，分析将进入人工确认。');
    return;
  }
  setHeroStatus(`AI 已配置，当前模型：${state.config.ai.model}`);
}

async function addFiles(fileList) {
  const files = Array.from(fileList || []).filter((file) => file.type.startsWith('image/'));
  const loaded = await Promise.all(files.map(readFileAsDataUrl));
  state.pendingFiles.push(...loaded);
  renderPendingFiles();
}

function clearPendingFiles() {
  state.pendingFiles = [];
  renderPendingFiles();
  setHeroStatus('已清空待分析队列。');
}

function removePendingFile(fileId) {
  const nextFiles = state.pendingFiles.filter((file) => file.id !== fileId);
  if (nextFiles.length === state.pendingFiles.length) {
    return;
  }
  state.pendingFiles = nextFiles;
  renderPendingFiles();
  setHeroStatus('已移除待分析图片。');
}

function removeJobItem(itemId) {
  if (!state.currentJob) {
    return;
  }
  const nextItems = state.currentJob.items.filter((item) => item.id !== itemId);
  if (nextItems.length === state.currentJob.items.length) {
    return;
  }
  state.selectedItemIds.delete(itemId);
  if (nextItems.length === 0) {
    state.currentJob = null;
    renderJob();
    setHeroStatus('已移除分析结果，当前没有可处理图片。');
    return;
  }
  state.currentJob = {
    ...state.currentJob,
    items: nextItems
  };
  renderJob();
  setHeroStatus('已移除分析结果图片。');
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (file.type.startsWith('image/')) {
      const img = new Image();
      const reader = new FileReader();

      reader.onload = () => {
        const originalDataUrl = reader.result;
        img.onload = () => {
          const maxSize = 512;
          let width = img.width;
          let height = img.height;

          if (width > height && width > maxSize) {
            height = (height * maxSize) / width;
            width = maxSize;
          } else if (height > maxSize) {
            width = (width * maxSize) / height;
            height = maxSize;
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.8);
          resolve({
            id: crypto.randomUUID(),
            name: file.name,
            type: file.type,
            size: file.size,
            dataUrl: originalDataUrl,
            analysisDataUrl: compressedDataUrl,
            previewDataUrl: compressedDataUrl,
            width: Math.round(width),
            height: Math.round(height)
          });
        };
        img.onerror = () => reject(new Error(`无法读取图片：${file.name}`));
        img.src = originalDataUrl;
      };
      reader.onerror = () => reject(new Error(`无法读取文件：${file.name}`));
      reader.readAsDataURL(file);
    } else {
      const reader = new FileReader();
      reader.onload = () => resolve({ id: crypto.randomUUID(), name: file.name, type: file.type, size: file.size, dataUrl: reader.result });
      reader.onerror = () => reject(new Error(`无法读取文件：${file.name}`));
      reader.readAsDataURL(file);
    }
  });
}

async function loadConfig() {
  const data = await api('/api/config');
  state.config = data.config;
  elements.configForm.baseUrl.value = state.config.ai.baseUrl;
  elements.configForm.apiKey.value = state.config.ai.apiKey;
  elements.configForm.model.value = state.config.ai.model;
  elements.configForm.archiveDir.value = state.config.archiveDir;
  elements.configForm.minConfidence.value = state.config.minConfidence;
  elements.configForm.copyMode.value = state.config.copyMode;
  elements.configForm.systemPrompt.value = state.config.ai.systemPrompt;
}

async function saveConfig() {
  const nextConfig = buildConfigFromForm();
  const data = await api('/api/config', { method: 'PUT', body: JSON.stringify({ config: nextConfig }) });
  state.config = data.config;
  updateHeroState();
  setHeroStatus('配置已保存。');
}

async function testConfigConnection() {
  const candidateConfig = buildConfigFromForm();
  elements.configTestStatus.classList.remove('empty');
  elements.configTestStatus.textContent = '正在测试 AI 连接...';

  try {
    const result = await api('/api/config/test', {
      method: 'POST',
      body: JSON.stringify({ config: candidateConfig })
    });
    elements.configTestStatus.textContent = result.message;
    setHeroStatus(result.message);
  } catch (error) {
    elements.configTestStatus.textContent = `连接失败：${error.message}`;
    setHeroStatus(`连接失败：${error.message}`);
  }
}

function applyPromptPreset() {
  const presetKey = elements.promptPresetSelect.value;
  elements.configForm.systemPrompt.value = PROMPT_PRESETS[presetKey] || PROMPT_PRESETS.amazon_default;
  setHeroStatus('已应用提示词模板，记得保存设置。');
}

async function loadRules() {
  const data = await api('/api/rules');
  state.rules = data.rules;
  renderRules();
}

function splitCsv(value) {
  return String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
}

async function saveRules() {
  const rules = Array.from(elements.rulesList.querySelectorAll('.rule-card')).map((card) => ({
    id: card.querySelector('[data-field="id"]').value,
    name: card.querySelector('[data-field="name"]').value,
    enabled: card.querySelector('[data-field="enabled"]').checked,
    priority: Number(card.querySelector('[data-field="priority"]').value),
    targetFolder: card.querySelector('[data-field="targetFolder"]').value,
    minConfidence: Number(card.querySelector('[data-field="minConfidence"]').value),
    keywords: splitCsv(card.querySelector('[data-field="keywords"]').value),
    promptHints: splitCsv(card.querySelector('[data-field="promptHints"]').value),
    allowedExtensions: splitCsv(card.querySelector('[data-field="allowedExtensions"]').value)
  }));
  const data = await api('/api/rules', { method: 'PUT', body: JSON.stringify({ rules }) });
  state.rules = data.rules;
  renderRules();
  setHeroStatus('规则已保存。');
}

function addRule() {
  state.rules.unshift({ id: `custom-${Date.now()}`, name: '新规则', enabled: true, priority: 50, targetFolder: 'new-folder', keywords: [], promptHints: [], allowedExtensions: ['.jpg', '.jpeg', '.png', '.webp'], minConfidence: 0.7, isNew: true });
  renderRules();
}

function setAllRuleCardsOpen(open) {
  elements.rulesList.querySelectorAll('.rule-card').forEach((card) => {
    card.open = open;
    syncRuleSummaryToggle(card);
  });
}

async function analyzePendingFiles() {
  if (state.pendingFiles.length === 0) {
    setHeroStatus('请先拖入或选择图片。');
    return;
  }
  setHeroStatus(`正在分析 ${state.pendingFiles.length} 张图片...`);
  const requestFiles = state.pendingFiles.map((file) => ({
    id: file.id,
    name: file.name,
    type: file.type,
    size: file.size,
    dataUrl: file.dataUrl,
    analysisDataUrl: file.analysisDataUrl,
    width: file.width,
    height: file.height
  }));
  const data = await api('/api/images/analyze', {
    method: 'POST',
    body: JSON.stringify({ files: requestFiles })
  });

  state.currentJob = data.job;
  state.pendingFiles = [];
  renderPendingFiles();
  state.selectedItemIds = new Set(
    state.currentJob.items.filter((item) => item.status === 'ready_to_archive').map((item) => item.id)
  );
  renderJob();
  await loadLogs();
  setHeroStatus(`分析完成，任务 ${state.currentJob.id.slice(0, 8)} 已生成，待分析队列已清空。`);
}

function selectReadyItems() {
  if (!state.currentJob) {
    return;
  }
  state.selectedItemIds = new Set(state.currentJob.items.filter((item) => item.status === 'ready_to_archive').map((item) => item.id));
  renderJob();
}

function clearSelectedItems() {
  state.selectedItemIds = new Set();
  renderJob();
}

async function archiveCurrentJob(selectedOnly) {
  if (!state.currentJob) {
    setHeroStatus('还没有可归档的分析结果。');
    return;
  }
  const targetItems = state.currentJob.items.filter((item) => !selectedOnly || state.selectedItemIds.has(item.id));
  if (targetItems.length === 0) {
    setHeroStatus('当前没有可执行的归档项。');
    return;
  }
  setHeroStatus(selectedOnly ? `正在归档选中的 ${targetItems.length} 项...` : '正在归档全部可执行项...');
  const data = await api('/api/images/archive', {
    method: 'POST',
    body: JSON.stringify({
      jobId: state.currentJob.id,
      items: targetItems.map((item) => ({
        id: item.id,
        selectedRuleId: item.selectedRuleId,
        selectedTargetFolder: item.selectedTargetFolder
      }))
    })
  });

  const archivedJob = data.job;
  const archivedCount = archivedJob.items.filter((item) => item.status === 'archived').length;
  const failedItems = archivedJob.items.filter((item) => item.status === 'failed' || item.status === 'review_required');
  state.selectedItemIds = new Set();

  if (failedItems.length === 0) {
    state.currentJob = null;
    elements.resultsList.innerHTML = '';
    elements.jobStats.innerHTML = '';
    elements.jobSummary.textContent = '本次归档已完成，分类预览已清空。';
    elements.jobSummary.classList.remove('empty');
    setHeroStatus(`归档完成，共成功 ${archivedCount} 项。`);
  } else {
    state.currentJob = { ...archivedJob, items: failedItems };
    renderJob();
    const failedMessages = failedItems
      .map((item) => `${item.originalName}: ${item.archiveReason || item.matchReason || '处理失败'}`)
      .join(' | ');
    setHeroStatus(`部分归档失败，请处理：${failedMessages}`);
  }

  await loadLogs();
}

async function loadLogs() {
  const data = await api('/api/logs');
  state.logs = (data.logs || []).slice(0, 5);
  renderLogs();
}

function renderPendingFiles() {
  elements.uploadList.innerHTML = '';
  if (state.pendingFiles.length === 0) {
    elements.uploadSummary.textContent = '当前还没有待分析图片。';
    elements.uploadSummary.classList.add('empty');
    return;
  }
  elements.uploadSummary.classList.remove('empty');
  const totalBytes = state.pendingFiles.reduce((sum, file) => sum + file.size, 0);
  elements.uploadSummary.textContent = `待分析 ${state.pendingFiles.length} 张图，共 ${formatBytes(totalBytes)}。`;
  for (const file of state.pendingFiles) {
    const card = document.createElement('article');
    card.className = 'upload-card';
    card.innerHTML = `<button class="card-delete-button" type="button" aria-label="删除 ${escapeHtmlAttribute(file.name)}">×</button><img src="${file.previewDataUrl || file.dataUrl}" alt="${escapeHtml(file.name)}" /><div class="upload-meta"><strong>${escapeHtml(file.name)}</strong><div class="muted">${formatBytes(file.size)}</div></div>`;
    card.querySelector('.card-delete-button').addEventListener('click', (event) => {
      event.stopPropagation();
      removePendingFile(file.id);
    });
    elements.uploadList.appendChild(card);
  }
}

function renderRules() {
  elements.rulesList.innerHTML = '';
  state.rules.forEach((rule, index) => {
    const fragment = elements.ruleTemplate.content.cloneNode(true);
    const card = fragment.querySelector('.rule-card');
    card.open = Boolean(rule.isNew) || index === 0;
    const summaryName = fragment.querySelector('[data-role="rule-summary-name"]');
    const summaryMeta = fragment.querySelector('[data-role="rule-summary-meta"]');
    const titleInput = fragment.querySelector('[data-field="name"]');
    const enabledInput = fragment.querySelector('[data-field="enabled"]');
    const priorityInput = fragment.querySelector('[data-field="priority"]');
    const folderInput = fragment.querySelector('[data-field="targetFolder"]');
    fragment.querySelector('[data-field="id"]').value = rule.id;
    titleInput.value = rule.name;
    enabledInput.checked = rule.enabled;
    priorityInput.value = rule.priority;
    folderInput.value = rule.targetFolder;
    fragment.querySelector('[data-field="minConfidence"]').value = rule.minConfidence;
    fragment.querySelector('[data-field="keywords"]').value = rule.keywords.join(', ');
    fragment.querySelector('[data-field="promptHints"]').value = rule.promptHints.join(', ');
    fragment.querySelector('[data-field="allowedExtensions"]').value = rule.allowedExtensions.join(', ');
    summaryName.textContent = rule.name;
    summaryMeta.textContent = `${rule.targetFolder} · 优先级 ${rule.priority} · ${rule.enabled ? '启用' : '停用'}`;
    syncRuleSummaryToggle(card);
    card.addEventListener('toggle', () => syncRuleSummaryToggle(card));
    titleInput.addEventListener('input', () => { summaryName.textContent = titleInput.value.trim() || '未命名规则'; });
    enabledInput.addEventListener('change', () => { summaryMeta.textContent = `${folderInput.value.trim() || '未设置目录'} · 优先级 ${priorityInput.value || 0} · ${enabledInput.checked ? '启用' : '停用'}`; });
    priorityInput.addEventListener('input', () => { summaryMeta.textContent = `${folderInput.value.trim() || '未设置目录'} · 优先级 ${priorityInput.value || 0} · ${enabledInput.checked ? '启用' : '停用'}`; });
    folderInput.addEventListener('input', () => { summaryMeta.textContent = `${folderInput.value.trim() || '未设置目录'} · 优先级 ${priorityInput.value || 0} · ${enabledInput.checked ? '启用' : '停用'}`; });
    elements.rulesList.appendChild(fragment);
  });
}

function syncRuleSummaryToggle(card) {
  const toggle = card.querySelector('.rule-summary-toggle');
  if (toggle) {
    toggle.textContent = card.open ? '收起' : '展开';
  }
}

function renderJob() {
  const job = state.currentJob;
  elements.resultsList.innerHTML = '';
  elements.jobStats.innerHTML = '';
  if (!job) {
    elements.jobSummary.textContent = '还没有分析结果。';
    elements.jobSummary.classList.add('empty');
    return;
  }
  elements.jobSummary.classList.remove('empty');
  const counts = job.items.reduce((summary, item) => { summary[item.status] = (summary[item.status] || 0) + 1; return summary; }, {});
  elements.jobSummary.textContent = `任务 ${job.id.slice(0, 8)} | 共 ${job.items.length} 张 | 已勾选 ${state.selectedItemIds.size} 项`;
  [['可归档', counts.ready_to_archive || 0], ['待确认', counts.review_required || 0], ['已归档', counts.archived || 0], ['失败', counts.failed || 0]].forEach(([label, value]) => {
    const card = document.createElement('article');
    card.className = 'stat-card';
    card.innerHTML = `<span class="muted">${label}</span><strong>${value}</strong>`;
    elements.jobStats.appendChild(card);
  });
  for (const item of job.items) {
    const card = document.createElement('article');
    card.className = 'result-card';
    const isSelected = state.selectedItemIds.has(item.id);
    const ruleOptions = [`<option value="">待人工处理</option>`].concat(state.rules.map((rule) => `<option value="${rule.id}" ${rule.id === item.selectedRuleId ? 'selected' : ''}>${escapeHtml(rule.name)} / ${escapeHtml(rule.targetFolder)}</option>`)).join('');
    card.innerHTML = `<button class="card-delete-button" type="button" aria-label="删除 ${escapeHtmlAttribute(item.originalName)}">×</button><div class="result-preview"><img src="${item.previewDataUrl}" alt="${escapeHtml(item.originalName)}" /></div><div class="result-body"><div class="result-head"><div class="result-head-main"><input class="result-checkbox" type="checkbox" ${isSelected ? 'checked' : ''} data-item-id="${item.id}" data-kind="select-item" /><div><strong>${escapeHtml(item.originalName)}</strong><div class="muted">AI: ${escapeHtml(item.ai.predictedType || '未命名类别')} · 置信度 ${Math.round((item.ai.confidence || 0) * 100)}%</div></div></div><span class="status-badge status-${item.status}">${item.status}</span></div><div class="result-grid"><label><span>命中规则</span><select data-item-id="${item.id}" data-kind="rule-select">${ruleOptions}</select></label><label><span>目标目录</span><input data-item-id="${item.id}" data-kind="folder-input" value="${escapeHtmlAttribute(item.selectedTargetFolder || '')}" /></label><label class="span-2"><span>AI 原因</span><textarea rows="3" readonly>${escapeHtml(item.ai.reason || '')}</textarea></label><label class="span-2"><span>匹配说明</span><textarea rows="2" readonly>${escapeHtml(item.matchReason || item.archiveReason || '')}</textarea></label></div></div>`;
    const checkbox = card.querySelector('[data-kind="select-item"]');
    const select = card.querySelector('[data-kind="rule-select"]');
    const folderInput = card.querySelector('[data-kind="folder-input"]');
    const deleteButton = card.querySelector('.card-delete-button');
    deleteButton.addEventListener('click', (event) => {
      event.stopPropagation();
      removeJobItem(item.id);
    });
    checkbox.addEventListener('change', () => { if (checkbox.checked) { state.selectedItemIds.add(item.id); } else { state.selectedItemIds.delete(item.id); } renderJob(); });
    select.addEventListener('change', () => {
      const selectedRule = state.rules.find((rule) => rule.id === select.value) || null;
      item.selectedRuleId = selectedRule ? selectedRule.id : '';
      item.selectedTargetFolder = selectedRule ? selectedRule.targetFolder : folderInput.value;
      item.status = item.selectedTargetFolder ? 'ready_to_archive' : 'review_required';
      if (item.status === 'ready_to_archive') {
        state.selectedItemIds.add(item.id);
      }
      renderJob();
    });
    folderInput.addEventListener('input', () => { item.selectedTargetFolder = folderInput.value.trim(); item.status = item.selectedTargetFolder ? 'ready_to_archive' : 'review_required'; });
    elements.resultsList.appendChild(card);
  }
}

function renderLogs() {
  elements.logsList.innerHTML = '';
  const recentLogs = state.logs.slice(0, 5);
  if (recentLogs.length === 0) {
    elements.logsList.innerHTML = '<div class="job-summary empty">还没有日志。</div>';
    return;
  }
  for (const entry of recentLogs) {
    const card = document.createElement('article');
    card.className = 'log-card';
    card.innerHTML = `<strong>${escapeHtml(entry.type || 'event')}</strong><div class="muted">${escapeHtml(entry.at || '')}</div><code>${escapeHtml(JSON.stringify(entry.counts || entry))}</code>`;
    elements.logsList.appendChild(card);
  }
}

async function api(url, options = {}) {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || '请求失败');
  }
  return data;
}

function setHeroStatus(text) { elements.heroStatus.textContent = text; }
function formatBytes(size) { if (size < 1024) return `${size} B`; if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`; return `${(size / 1024 / 1024).toFixed(1)} MB`; }
function escapeHtml(value) { return String(value || '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character])); }
function escapeHtmlAttribute(value) { return escapeHtml(value).replace(/"/g, '&quot;'); }

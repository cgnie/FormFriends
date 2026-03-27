/**
 * Popup界面控制器
 * 管理插件弹窗的所有交互逻辑
 */

// 用于存储当前数据
let currentData = null;

// DOM元素引用
const elements = {};

/**
 * 初始化
 */
function init() {
  initElements();
  bindEvents();
  loadData();
}

/**
 * 初始化DOM元素引用
 */
function initElements() {
  elements.uploadArea = document.getElementById('uploadArea');
  elements.fileInput = document.getElementById('fileInput');
  elements.parseResult = document.getElementById('parseResult');
  elements.resultContent = document.getElementById('resultContent');
  elements.clearResultBtn = document.getElementById('clearResultBtn');
  elements.clipboardInput = document.getElementById('clipboardInput');
  elements.fillBtn = document.getElementById('fillBtn');
  elements.settingsBtn = document.getElementById('settingsBtn');
  elements.historyList = document.getElementById('historyList');
  elements.templateList = document.getElementById('templateList');
  elements.statusText = document.getElementById('statusText');
  elements.statusIcon = document.getElementById('statusIcon');
  elements.statusBar = document.getElementById('statusBar');
}

/**
 * 绑定事件监听器
 */
function bindEvents() {
  // 文件上传
  elements.uploadArea.addEventListener('click', () => elements.fileInput.click());
  elements.fileInput.addEventListener('change', handleFileSelect);

  // 拖拽上传
  elements.uploadArea.addEventListener('dragover', (e) => {
    e.preventDefault();
    elements.uploadArea.classList.add('drag-over');
  });

  elements.uploadArea.addEventListener('dragleave', () => {
    elements.uploadArea.classList.remove('drag-over');
  });

  elements.uploadArea.addEventListener('drop', handleFileDrop);

  // 剪贴板输入
  elements.clipboardInput.addEventListener('input', () => {
    currentData = elements.clipboardInput.value.trim();
    updateFillButton();
  });

  // 清除结果
  elements.clearResultBtn.addEventListener('click', clearParseResult);

  // 填写按钮
  elements.fillBtn.addEventListener('click', handleFill);

  // 设置按钮
  elements.settingsBtn.addEventListener('click', openSettings);

  // Tab切换
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });

  // 清空历史
  document.getElementById('clearHistoryBtn').addEventListener('click', clearHistory);

  // 保存模板
  document.getElementById('saveTemplateBtn').addEventListener('click', saveAsTemplate);
}

/**
 * 加载数据
 */
async function loadData() {
  await loadHistory();
  await loadTemplates();
  await checkCurrentPage();
}

/**
 * 检查当前页面是否有表单
 */
async function checkCurrentPage() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    const response = await chrome.tabs.sendMessage(tab.id, {
      action: 'scanForm'
    });

    if (response && response.fieldCount > 0) {
      setStatus(`发现${response.fieldCount}个表单字段`, 'info');
    } else {
      setStatus('当前页面未发现表单字段', 'warning');
    }
  } catch (error) {
    setStatus('无法访问当前页面', 'error');
  }
}

/**
 * 处理文件选择
 */
async function handleFileSelect(event) {
  const file = event.target.files[0];
  if (file) {
    await handleFile(file);
  }
  // 重置input，允许选择相同文件
  event.target.value = '';
}

/**
 * 处理文件拖放
 */
async function handleFileDrop(event) {
  event.preventDefault();
  elements.uploadArea.classList.remove('drag-over');

  const file = event.dataTransfer.files[0];
  if (file) {
    await handleFile(file);
  }
}

/**
 * 处理文件
 */
async function handleFile(file) {
  setStatus('正在解析文件...', 'loading');
  setFillButtonLoading(true);

  try {
    // 这里需要动态导入fileParser模块
    // 由于webpack的限制，我们使用chrome.runtime.sendMessage
    const response = await chrome.runtime.sendMessage({
      action: 'parseFile',
      data: { file: await fileToArrayBuffer(file), name: file.name, type: file.type }
    });

    if (response.success) {
      currentData = response;
      displayParseResult(response);
      setStatus('文件解析成功', 'success');
    } else {
      setStatus(response.error || '文件解析失败', 'error');
    }
  } catch (error) {
    setStatus(`解析失败: ${error.message}`, 'error');
  } finally {
    setFillButtonLoading(false);
    updateFillButton();
  }
}

/**
 * File转ArrayBuffer
 */
function fileToArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

/**
 * 显示解析结果
 */
function displayParseResult(result) {
  elements.parseResult.style.display = 'flex';

  let content = '';
  if (result.text) {
    content = result.text;
  } else if (result.sheets && result.sheets.length > 0) {
    content = result.sheets.map(sheet => {
      return `工作表: ${sheet.name}\n表头: ${sheet.headers.join(', ')}\n数据行数: ${sheet.rowCount}`;
    }).join('\n\n');
  } else {
    content = JSON.stringify(result, null, 2);
  }

  elements.resultContent.textContent = content.substring(0, 1000);
  if (content.length > 1000) {
    elements.resultContent.textContent += '\n...(内容已截断)';
  }
}

/**
 * 清除解析结果
 */
function clearParseResult() {
  elements.parseResult.style.display = 'none';
  elements.resultContent.textContent = '';
  currentData = null;
  updateFillButton();
  setStatus('结果已清除', 'info');
}

/**
 * 处理自动填写
 */
async function handleFill() {
  if (!currentData) {
    setStatus('请先提供数据', 'error');
    return;
  }

  setStatus('正在填写表单...', 'loading');
  setFillButtonLoading(true);

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    const response = await chrome.tabs.sendMessage(tab.id, {
      action: 'autoFill',
      data: currentData
    });

    if (response && response.success) {
      const filled = response.summary.filled || 0;
      const total = response.summary.total || 0;

      setStatus(`填写完成: ${filled}/${total}个字段`, 'success');

      // 保存到历史记录
      await saveToHistory(response);
    } else {
      setStatus(response?.error || '填写失败', 'error');
    }
  } catch (error) {
    setStatus(`填写失败: ${error.message}`, 'error');
  } finally {
    setFillButtonLoading(false);
  }
}

/**
 * 保存到历史记录
 */
async function saveToHistory(response) {
  try {
    const entry = {
      id: `hist_${Date.now()}`,
      timestamp: new Date().toISOString(),
      url: response.url,
      pageTitle: response.pageTitle,
      data: currentData,
      fieldsCount: response.summary.total,
      matchedCount: response.summary.filled
    };

    const result = await chrome.storage.local.get('history');
    const history = result.history || [];

    history.unshift(entry);

    // 最多保留30条
    if (history.length > 30) {
      history.splice(30);
    }

    await chrome.storage.local.set({ history });
    await loadHistory();
  } catch (error) {
    console.error('保存历史记录失败:', error);
  }
}

/**
 * 更新填写按钮状态
 */
function updateFillButton() {
  elements.fillBtn.disabled = !currentData;
}

/**
 * 设置填写按钮加载状态
 */
function setFillButtonLoading(loading) {
  const spinner = elements.fillBtn.querySelector('.btn-spinner');
  const text = elements.fillBtn.querySelector('.btn-text');

  if (loading) {
    if (spinner) spinner.style.display = 'inline-block';
    if (text) text.style.display = 'none';
    elements.fillBtn.disabled = true;
  } else {
    if (spinner) spinner.style.display = 'none';
    if (text) text.style.display = 'inline';
    updateFillButton();
  }
}

/**
 * 切换Tab
 */
function switchTab(tabName) {
  document.querySelectorAll('.tab').forEach(tab => {
    tab.classList.toggle('active', tab.dataset.tab === tabName);
  });
  document.querySelectorAll('.panel').forEach(panel => {
    panel.classList.remove('active');
  });
  document.getElementById(`${tabName}Panel`).classList.add('active');
}

/**
 * 加载历史记录
 */
async function loadHistory() {
  try {
    const result = await chrome.storage.local.get('history');
    const history = result.history || [];

    if (history.length === 0) {
      elements.historyList.innerHTML = '<p class="empty-text">暂无历史记录</p>';
      return;
    }

    elements.historyList.innerHTML = history.map(item => `
      <div class="list-item" data-id="${item.id}">
        <div class="item-title">${escapeHtml(item.pageTitle || item.url)}</div>
        <div class="item-meta">
          📄 ${item.fieldsCount}字段 | ${formatDate(item.timestamp)}
        </div>
      </div>
    `).join('');

    // 绑定点击事件
    elements.historyList.querySelectorAll('.list-item').forEach(item => {
      item.addEventListener('click', () => loadHistoryItem(item.dataset.id));
    });
  } catch (error) {
    console.error('加载历史记录失败:', error);
  }
}

/**
 * 加载历史记录项
 */
async function loadHistoryItem(entryId) {
  try {
    const result = await chrome.storage.local.get('history');
    const history = result.history || [];
    const item = history.find(h => h.id === entryId);

    if (item && item.data) {
      currentData = item.data;
      switchTab('upload');

      // 显示数据
      let content = '';
      if (item.data.text) {
        content = item.data.text;
      } else if (item.data.sheets) {
        content = JSON.stringify(item.data, null, 2);
      } else {
        content = JSON.stringify(item.data, null, 2);
      }

      elements.clipboardInput.value = content.substring(0, 500);
      displayParseResult(item.data);
      updateFillButton();
      setStatus('已加载历史记录', 'info');
    }
  } catch (error) {
    setStatus('加载失败', 'error');
  }
}

/**
 * 清空历史记录
 */
async function clearHistory() {
  if (confirm('确定要清空所有历史记录吗？')) {
    await chrome.storage.local.set({ history: [] });
    await loadHistory();
    setStatus('历史记录已清空', 'success');
  }
}

/**
 * 加载模板
 */
async function loadTemplates() {
  try {
    const result = await chrome.storage.local.get('templates');
    const templates = result.templates || [];

    if (templates.length === 0) {
      elements.templateList.innerHTML = '<p class="empty-text">暂无模板<br><small>填写表单后可保存为模板</small></p>';
      return;
    }

    elements.templateList.innerHTML = templates.map(tpl => `
      <div class="list-item" data-id="${tpl.id}">
        <div class="item-title">${escapeHtml(tpl.name)}</div>
        <div class="item-meta">${formatDate(tpl.createdAt)}</div>
      </div>
    `).join('');

    elements.templateList.querySelectorAll('.list-item').forEach(item => {
      item.addEventListener('click', () => loadTemplate(item.dataset.id));
    });
  } catch (error) {
    console.error('加载模板失败:', error);
  }
}

/**
 * 加载模板
 */
async function loadTemplate(templateId) {
  try {
    const result = await chrome.storage.local.get('templates');
    const templates = result.templates || [];
    const template = templates.find(t => t.id === templateId);

    if (template && template.data) {
      currentData = template.data;
      switchTab('upload');

      let content = '';
      if (template.data.text) {
        content = template.data.text;
      } else if (template.data.sheets) {
        content = JSON.stringify(template.data, null, 2);
      } else {
        content = JSON.stringify(template.data, null, 2);
      }

      elements.clipboardInput.value = content.substring(0, 500);
      displayParseResult(template.data);
      updateFillButton();
      setStatus('已加载模板', 'info');
    }
  } catch (error) {
    setStatus('加载失败', 'error');
  }
}

/**
 * 保存为模板
 */
async function saveAsTemplate() {
  if (!currentData) {
    setStatus('没有可保存的数据', 'error');
    return;
  }

  const name = prompt('请输入模板名称:');
  if (!name) return;

  try {
    const result = await chrome.storage.local.get('templates');
    const templates = result.templates || [];

    const template = {
      id: `tpl_${Date.now()}`,
      name: name,
      data: currentData,
      createdAt: new Date().toISOString()
    };

    templates.push(template);
    await chrome.storage.local.set({ templates });

    await loadTemplates();
    setStatus('模板保存成功', 'success');
  } catch (error) {
    setStatus('保存失败', 'error');
  }
}

/**
 * 打开设置页面
 */
function openSettings() {
  chrome.runtime.openOptionsPage();
}

/**
 * 设置状态
 */
function setStatus(text, type = 'info') {
  elements.statusText.textContent = text;

  elements.statusBar.className = 'status-bar';
  if (type === 'success') {
    elements.statusBar.classList.add('success');
    elements.statusIcon.textContent = '✅';
  } else if (type === 'error') {
    elements.statusBar.classList.add('error');
    elements.statusIcon.textContent = '❌';
  } else if (type === 'loading') {
    elements.statusBar.classList.add('loading');
    elements.statusIcon.textContent = '⏳';
  } else if (type === 'warning') {
    elements.statusBar.classList.add('warning');
    elements.statusIcon.textContent = '⚠️';
  } else {
    elements.statusIcon.textContent = 'ℹ️';
  }
}

/**
 * 格式化日期
 */
function formatDate(timestamp) {
  const date = new Date(timestamp);
  const now = new Date();
  const diff = now - date;

  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}分钟前`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}小时前`;
  if (diff < 604800000) return `${Math.floor(diff / 86400000)}天前`;

  return date.toLocaleDateString('zh-CN');
}

/**
 * HTML转义
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// 初始化应用
document.addEventListener('DOMContentLoaded', init);

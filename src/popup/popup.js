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

  // 导出报告（临时调试功能）
  document.getElementById('exportReportBtn').addEventListener('click', exportReport);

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
      // 保存详细的匹配信息
      scanDetails: response.scanDetails,
      inputData: response.inputData,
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

    elements.historyList.innerHTML = history.map(item => {
      const matchedCount = item.matchedCount || 0;
      const totalCount = item.fieldsCount || 0;
      const successRate = totalCount > 0 ? Math.round((matchedCount / totalCount) * 100) : 0;

      return `
      <div class="list-item" data-id="${item.id}">
        <div class="item-header">
          <div class="item-title">${escapeHtml(item.pageTitle || item.url)}</div>
          <button class="item-expand-btn" data-id="${item.id}" title="查看详情">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
              <path d="M3 6l5 5 5-5z"/>
            </svg>
          </button>
        </div>
        <div class="item-meta">
          <span class="match-badge ${successRate >= 80 ? 'success' : successRate >= 50 ? 'warning' : 'error'}">
            ✅ ${matchedCount}/${totalCount}字段 (${successRate}%)
          </span>
          <span>📅 ${formatDate(item.timestamp)}</span>
        </div>
        <div class="item-details" id="details-${item.id}" style="display: none;">
          ${renderHistoryDetails(item)}
        </div>
      </div>
    `;
    }).join('');

    // 绑定展开按钮事件
    elements.historyList.querySelectorAll('.item-expand-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const details = document.getElementById(`details-${btn.dataset.id}`);
        const isExpanded = details.style.display !== 'none';

        // 切换显示状态
        details.style.display = isExpanded ? 'none' : 'block';
        btn.classList.toggle('expanded', !isExpanded);
      });
    });

    // 绑定点击事件（加载到输入框）
    elements.historyList.querySelectorAll('.list-item').forEach(item => {
      item.addEventListener('click', (e) => {
        // 如果点击的是展开按钮，不加载
        if (e.target.closest('.item-expand-btn')) return;
        loadHistoryItem(item.dataset.id);
      });
    });
  } catch (error) {
    console.error('加载历史记录失败:', error);
  }
}

/**
 * 渲染历史记录详情
 */
function renderHistoryDetails(item) {
  let html = '<div class="history-details">';

  // 1. 用户输入数据
  html += '<div class="detail-section">';
  html += '<h4 class="detail-title">📝 用户输入</h4>';
  if (item.data) {
    if (item.data.text) {
      html += `<div class="detail-content"><pre>${escapeHtml(item.data.text.substring(0, 500))}${item.data.text.length > 500 ? '...' : ''}</pre></div>`;
    } else if (typeof item.data === 'object') {
      html += `<div class="detail-content"><pre>${escapeHtml(JSON.stringify(item.data, null, 2).substring(0, 500))}</pre></div>`;
    } else {
      html += `<div class="detail-content"><pre>${escapeHtml(String(item.data).substring(0, 500))}</pre></div>`;
    }
  }
  html += '</div>';

  // 2. 表单字段列表
  if (item.scanDetails && item.scanDetails.fields) {
    html += '<div class="detail-section">';
    html += '<h4 class="detail-title">🔍 扫描到的表单字段 (' + item.scanDetails.fields.length + '个)</h4>';
    html += '<div class="fields-grid">';
    item.scanDetails.fields.forEach((field, idx) => {
      const label = field.label || field.placeholder || field.name || field.id || `字段${idx + 1}`;
      const type = field.inputType || field.type || 'text';
      html += `
        <div class="field-card">
          <div class="field-label">${escapeHtml(label)}</div>
          <div class="field-type">类型: ${type}</div>
        </div>
      `;
    });
    html += '</div></div>';
  }

  // 3. 匹配结果
  if (item.scanDetails) {
    html += '<div class="detail-section">';
    html += '<h4 class="detail-title">🎯 匹配结果</h4>';

    // 匹配成功的字段
    if (item.scanDetails.matchedFields && item.scanDetails.matchedFields.length > 0) {
      html += '<h5 class="detail-subtitle">✅ 已匹配 (' + item.scanDetails.matchedFields.length + ')</h5>';
      html += '<div class="match-list">';
      item.scanDetails.matchedFields.forEach(match => {
        const confidence = Math.round((match.confidence || 0) * 100);
        html += `
          <div class="match-item success">
            <div class="match-field">${escapeHtml(match.fieldLabel)}</div>
            <div class="match-arrow">→</div>
            <div class="match-data">
              <span class="data-key">${escapeHtml(match.dataPath)}</span>
              <span class="data-value">${escapeHtml(String(match.value).substring(0, 50))}</span>
            </div>
            <div class="match-confidence">
              <span class="confidence-badge ${confidence >= 80 ? 'high' : confidence >= 50 ? 'medium' : 'low'}">${confidence}%</span>
              <span class="match-reason">${escapeHtml(match.reason || '')}</span>
            </div>
          </div>
        `;
      });
      html += '</div>';
    }

    // 未匹配的字段
    if (item.scanDetails.unmatchedFields && item.scanDetails.unmatchedFields.length > 0) {
      html += '<h5 class="detail-subtitle">❌ 未匹配 (' + item.scanDetails.unmatchedFields.length + ')</h5>';
      html += '<div class="match-list">';
      item.scanDetails.unmatchedFields.forEach(unmatch => {
        html += `
          <div class="match-item error">
            <div class="match-field">${escapeHtml(unmatch.fieldLabel)}</div>
            <div class="match-reason">${escapeHtml(unmatch.reason || '未知原因')}</div>
          </div>
        `;
      });
      html += '</div>';
    }

    html += '</div>';
  }

  html += '</div>'; // 关闭 history-details
  return html;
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
 * 导出匹配报告（临时调试功能）
 */
async function exportReport() {
  try {
    const result = await chrome.storage.local.get('history');
    const history = result.history || [];

    if (history.length === 0) {
      setStatus('没有历史记录可导出', 'warning');
      return;
    }

    // 生成详细的报告
    const report = generateMatchingReport(history);

    // 创建并下载文件
    const blob = new Blob([report], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);

    // 下载文件
    await chrome.downloads.download({
      url: url,
      filename: `FormFriends-Matching-Report-${timestamp}.txt`,
      saveAs: true
    });

    setStatus('报告已导出', 'success');
  } catch (error) {
    console.error('导出报告失败:', error);
    setStatus('导出失败: ' + error.message, 'error');
  }
}

/**
 * 生成详细的匹配报告
 */
function generateMatchingReport(history) {
  let report = '='.repeat(80) + '\n';
  report += 'FormFriends 匹配报告\n';
  report += `生成时间: ${new Date().toLocaleString('zh-CN')}\n`;
  report += `记录数量: ${history.length}\n`;
  report += '='.repeat(80) + '\n\n';

  history.forEach((entry, index) => {
    report += '\n' + '-'.repeat(80) + '\n';
    report += `记录 #${index + 1}\n`;
    report += '-'.repeat(80) + '\n';

    // 基本信息
    report += `\n【基本信息】\n`;
    report += `页面标题: ${entry.pageTitle || '未知'}\n`;
    report += `页面URL: ${entry.url || '未知'}\n`;
    report += `时间: ${formatDate(entry.timestamp)}\n`;
    report += `匹配结果: ${entry.matchedCount || 0}/${entry.fieldsCount || 0} 字段\n`;

    // 用户输入
    report += `\n【用户输入】\n`;
    if (entry.data) {
      if (entry.data.text) {
        report += `类型: 文本\n`;
        report += `内容: ${entry.data.text.substring(0, 500)}${entry.data.text.length > 500 ? '...(已截断)' : ''}\n`;
      } else if (typeof entry.data === 'object') {
        report += `类型: 对象\n`;
        report += `内容:\n${JSON.stringify(entry.data, null, 2).substring(0, 1000)}\n`;
      } else {
        report += `类型: 其他\n`;
        report += `内容: ${String(entry.data).substring(0, 500)}\n`;
      }
    } else {
      report += `无数据\n`;
    }

    // 扫描到的字段
    if (entry.scanDetails && entry.scanDetails.fields) {
      report += `\n【扫描到的字段】(共${entry.scanDetails.fields.length}个)\n`;
      entry.scanDetails.fields.forEach((field, idx) => {
        report += `  ${idx + 1}. "${field.label || field.placeholder || field.name || field.id}"`;
        report += ` [${field.type || 'unknown'}]`;
        if (field.required) report += ' [必填]';
        if (field.type === 'select' && field.options) {
          report += `\n     选项: ${field.options.map(o => `"${o.text}"`).join(', ')}`;
        }
        report += '\n';
      });
    }

    // 匹配结果
    if (entry.scanDetails) {
      report += `\n【匹配结果】\n`;

      // 匹配成功的字段
      if (entry.scanDetails.matchedFields && entry.scanDetails.matchedFields.length > 0) {
        report += `\n✅ 成功匹配 (${entry.scanDetails.matchedFields.length}个):\n`;
        entry.scanDetails.matchedFields.forEach((match, idx) => {
          const confidence = Math.round((match.confidence || 0) * 100);
          report += `  ${idx + 1}. ${match.fieldLabel}\n`;
          report += `     → 数据路径: ${match.dataPath}\n`;
          report += `     → 填充值: ${String(match.value).substring(0, 100)}\n`;
          report += `     → 置信度: ${confidence}%\n`;
          report += `     → 原因: ${match.reason || '无'}\n`;
        });
      }

      // 未匹配的字段
      if (entry.scanDetails.unmatchedFields && entry.scanDetails.unmatchedFields.length > 0) {
        report += `\n❌ 未匹配 (${entry.scanDetails.unmatchedFields.length}个):\n`;
        entry.scanDetails.unmatchedFields.forEach((unmatch, idx) => {
          report += `  ${idx + 1}. ${unmatch.fieldLabel}\n`;
          report += `     → 原因: ${unmatch.reason || '未知'}\n`;
        });
      }
    }

    report += '\n';
  });

  // 统计摘要
  report += '\n' + '='.repeat(80) + '\n';
  report += '【统计摘要】\n';
  report += '='.repeat(80) + '\n';

  const totalFields = history.reduce((sum, e) => sum + (e.fieldsCount || 0), 0);
  const totalMatched = history.reduce((sum, e) => sum + (e.matchedCount || 0), 0);
  const avgMatchRate = totalFields > 0 ? Math.round((totalMatched / totalFields) * 100) : 0;

  report += `总记录数: ${history.length}\n`;
  report += `总字段数: ${totalFields}\n`;
  report += `总匹配数: ${totalMatched}\n`;
  report += `平均匹配率: ${avgMatchRate}%\n`;

  // 问题分析
  report += `\n【可能的问题】\n`;
  let issueCount = 0;

  history.forEach((entry, idx) => {
    const matchRate = entry.fieldsCount > 0 ? (entry.matchedCount / entry.fieldsCount) : 0;

    if (matchRate < 0.5) {
      report += `⚠️  记录 #${idx + 1} (${entry.pageTitle}): 匹配率低于50%\n`;
      issueCount++;
    }

    if (entry.scanDetails && entry.scanDetails.unmatchedFields) {
      const requiredUnmatched = entry.scanDetails.unmatchedFields.filter(f => {
        const field = entry.scanDetails.fields?.find(sf => sf.selector === f.fieldSelector);
        return field && field.required;
      });

      if (requiredUnmatched.length > 0) {
        report += `⚠️  记录 #${idx + 1}: 有${requiredUnmatched.length}个必填字段未匹配\n`;
        issueCount++;
      }
    }
  });

  if (issueCount === 0) {
    report += `✓ 未发现明显问题\n`;
  }

  report += '\n' + '='.repeat(80) + '\n';
  report += '报告结束\n';
  report += '='.repeat(80) + '\n';

  return report;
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

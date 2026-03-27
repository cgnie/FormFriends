/**
 * Options页面控制器
 * 管理所有设置相关的交互
 */

let currentModels = [];
let editingModelId = null;

/**
 * 初始化
 */
function init() {
  bindEvents();
  loadModels();
  loadAccessControl();
  loadDataStats();
}

/**
 * 绑定事件
 */
function bindEvents() {
  // Tab切换
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });

  // AI模型操作
  document.getElementById('addModelBtn').addEventListener('click', showModelForm);
  document.getElementById('cancelModelBtn').addEventListener('click', hideModelForm);
  document.getElementById('testModelBtn').addEventListener('click', testModelConnection);
  document.getElementById('modelConfigForm').addEventListener('submit', handleModelSubmit);

  // 访问控制操作
  document.getElementById('accessMode').addEventListener('change', saveAccessControl);
  document.getElementById('addDomainBtn').addEventListener('click', addDomain);

  // 数据管理操作
  document.getElementById('clearHistoryBtn').addEventListener('click', clearHistory);
  document.getElementById('clearTemplatesBtn').addEventListener('click', clearTemplates);
  document.getElementById('clearAllBtn').addEventListener('click', clearAll);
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
 * 加载AI模型列表
 */
async function loadModels() {
  try {
    const result = await chrome.storage.local.get('models');
    currentModels = result.models || [];
    renderModelsList();
  } catch (error) {
    console.error('加载模型失败:', error);
    showToast('加载模型失败', 'error');
  }
}

/**
 * 渲染模型列表
 */
function renderModelsList() {
  const container = document.getElementById('modelsList');

  if (currentModels.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <p>暂无AI模型配置</p>
        <p class="empty-hint">点击上方"添加模型"按钮开始配置</p>
      </div>
    `;
    return;
  }

  container.innerHTML = currentModels.map(model => {
    // 使用data属性存储ID，避免onclick中的引号问题
    return `
    <div class="model-item ${model.isDefault ? 'default' : ''}" data-model-id="${escapeHtml(model.id)}">
      <div class="model-info">
        <div class="model-name">
          ${escapeHtml(model.name)}
          ${model.isDefault ? '<span class="badge">默认</span>' : ''}
        </div>
        <div class="model-details">
          ${escapeHtml(model.provider || 'Custom')} | ${escapeHtml(model.modelName)}
        </div>
      </div>
      <div class="model-actions">
        ${!model.isDefault ? `<button class="btn btn-secondary" data-action="setDefault" data-id="${escapeHtml(model.id)}">设为默认</button>` : ''}
        <button class="btn btn-secondary" data-action="edit" data-id="${escapeHtml(model.id)}">编辑</button>
        <button class="btn btn-danger" data-action="delete" data-id="${escapeHtml(model.id)}">删除</button>
      </div>
    </div>
  `}).join('');

  // 添加事件监听器到所有按钮
  container.querySelectorAll('[data-action]').forEach(button => {
    button.addEventListener('click', (e) => {
      e.preventDefault();
      const action = e.target.dataset.action;
      const id = e.target.dataset.id;

      console.log('按钮点击:', action, id); // 调试日志

      switch (action) {
        case 'setDefault':
          setDefaultModel(id);
          break;
        case 'edit':
          window.editModel(id);
          break;
        case 'delete':
          window.deleteModel(id);
          break;
      }
    });
  });
}

/**
 * 显示模型表单
 */
function showModelForm(model = null) {
  const form = document.getElementById('modelForm');
  const title = document.getElementById('formTitle');

  if (model) {
    title.textContent = '编辑AI模型';
    editingModelId = model.id;
    document.getElementById('modelName').value = model.name;
    document.getElementById('apiUrl').value = model.apiUrl;
    document.getElementById('apiKey').value = model.apiKey;
    document.getElementById('modelVersion').value = model.modelName;
  } else {
    title.textContent = '添加AI模型';
    editingModelId = null;
    document.getElementById('modelConfigForm').reset();
  }

  form.style.display = 'block';
}

/**
 * 隐藏模型表单
 */
function hideModelForm() {
  document.getElementById('modelForm').style.display = 'none';
  document.getElementById('modelConfigForm').reset();
  editingModelId = null;
}

/**
 * 处理模型表单提交
 */
async function handleModelSubmit(event) {
  event.preventDefault();

  const modelData = {
    name: document.getElementById('modelName').value,
    apiUrl: document.getElementById('apiUrl').value,
    apiKey: document.getElementById('apiKey').value,
    modelName: document.getElementById('modelVersion').value
  };

  try {
    if (editingModelId) {
      await updateModel(editingModelId, modelData);
    } else {
      await addModel(modelData);
    }

    hideModelForm();
    await loadModels();
    showToast(editingModelId ? '模型已更新' : '模型已添加', 'success');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

/**
 * 添加模型
 */
async function addModel(modelData) {
  const models = await chrome.storage.local.get('models').then(r => r.models || []);

  const newModel = {
    id: `model_${Date.now()}`,
    ...modelData,
    isDefault: models.length === 0,
    createdAt: new Date().toISOString()
  };

  models.push(newModel);
  await chrome.storage.local.set({ models });
}

/**
 * 更新模型
 */
async function updateModel(modelId, updates) {
  const result = await chrome.storage.local.get('models');
  const models = result.models || [];
  const index = models.findIndex(m => m.id === modelId);

  if (index === -1) {
    throw new Error('模型不存在');
  }

  models[index] = {
    ...models[index],
    ...updates,
    updatedAt: new Date().toISOString()
  };

  await chrome.storage.local.set({ models });
}

/**
 * 删除模型
 */
async function deleteModel(modelId) {
  if (!confirm('确定要删除这个模型吗?')) {
    return;
  }

  try {
    const result = await chrome.storage.local.get('models');
    let models = result.models || [];

    // 检查是否是唯一模型
    if (models.length === 1) {
      throw new Error('不能删除唯一的模型');
    }

    const wasDefault = models.find(m => m.id === modelId)?.isDefault;
    models = models.filter(m => m.id !== modelId);

    // 如果删除的是默认模型,设置第一个为默认
    if (wasDefault && models.length > 0) {
      models[0].isDefault = true;
    }

    await chrome.storage.local.set({ models });
    await loadModels();
    showToast('模型已删除', 'success');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

/**
 * 设置默认模型
 */
async function setDefaultModel(modelId) {
  try {
    const result = await chrome.storage.local.get('models');
    const models = result.models || [];

    models.forEach(m => {
      m.isDefault = m.id === modelId;
    });

    await chrome.storage.local.set({ models });
    await loadModels();
    showToast('默认模型已设置', 'success');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

/**
 * 测试模型连接
 */
async function testModelConnection() {
  const modelName = document.getElementById('modelName').value;
  const apiUrl = document.getElementById('apiUrl').value;
  const apiKey = document.getElementById('apiKey').value;
  const modelVersion = document.getElementById('modelVersion').value;

  if (!apiUrl || !apiKey || !modelVersion) {
    showToast('请先填写完整的配置信息', 'error');
    return;
  }

  const btn = document.getElementById('testModelBtn');
  const originalText = btn.textContent;
  btn.textContent = '测试中...';
  btn.disabled = true;

  try {
    // 发送一个简单的测试请求到实际的chat endpoint
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: modelVersion,
        messages: [
          {
            role: 'user',
            content: 'Hi'
          }
        ],
        max_tokens: 10
      })
    });

    if (response.ok) {
      const data = await response.json();
      if (data.choices && data.choices.length > 0) {
        showToast(`✅ 连接成功! 模型 "${modelName}" 配置正确`, 'success');
      } else {
        showToast('⚠️ API响应异常，请检查配置', 'error');
      }
    } else {
      const errorData = await response.json().catch(() => ({ error: { message: response.statusText } }));
      const errorMsg = errorData.error?.message || response.statusText;
      showToast(`❌ 连接失败 (${response.status}): ${errorMsg}`, 'error');
    }
  } catch (error) {
    showToast(`❌ 连接失败: ${error.message}`, 'error');
  } finally {
    btn.textContent = originalText;
    btn.disabled = false;
  }
}

/**
 * 加载访问控制配置
 */
async function loadAccessControl() {
  try {
    const result = await chrome.storage.local.get('accessControl');
    const config = result.accessControl || { mode: 'all', domains: [] };

    document.getElementById('accessMode').value = config.mode;
    renderDomainsList(config.domains);
  } catch (error) {
    console.error('加载访问控制失败:', error);
  }
}

/**
 * 渲染域名列表
 */
function renderDomainsList(domains) {
  const container = document.getElementById('domainsList');

  if (domains.length === 0) {
    container.innerHTML = '<div class="empty-state"><p>域名列表为空</p></div>';
    return;
  }

  container.innerHTML = domains.map(domain => `
    <div class="domain-item">
      <span>${escapeHtml(domain)}</span>
      <button class="btn btn-danger" onclick="removeDomain('${domain}')">删除</button>
    </div>
  `).join('');
}

/**
 * 保存访问控制
 */
async function saveAccessControl() {
  try {
    const config = {
      mode: document.getElementById('accessMode').value,
      domains: await getCurrentDomains()
    };

    await chrome.storage.local.set({ accessControl: config });
    showToast('访问控制已保存', 'success');
  } catch (error) {
    showToast('保存失败', 'error');
  }
}

/**
 * 添加域名
 */
async function addDomain() {
  const input = document.getElementById('domainInput');
  const domain = input.value.trim();

  if (!domain) {
    showToast('请输入域名', 'error');
    return;
  }

  try {
    const result = await chrome.storage.local.get('accessControl');
    const config = result.accessControl || { mode: 'all', domains: [] };

    if (config.domains.includes(domain)) {
      showToast('域名已存在', 'error');
      return;
    }

    config.domains.push(domain);
    await chrome.storage.local.set({ accessControl: config });

    input.value = '';
    renderDomainsList(config.domains);
    showToast('域名已添加', 'success');
  } catch (error) {
    showToast('添加失败', 'error');
  }
}

/**
 * 删除域名
 */
async function removeDomain(domain) {
  try {
    const result = await chrome.storage.local.get('accessControl');
    const config = result.accessControl || { mode: 'all', domains: [] };

    config.domains = config.domains.filter(d => d !== domain);
    await chrome.storage.local.set({ accessControl: config });

    renderDomainsList(config.domains);
    showToast('域名已删除', 'success');
  } catch (error) {
    showToast('删除失败', 'error');
  }
}

/**
 * 获取当前域名列表
 */
async function getCurrentDomains() {
  const result = await chrome.storage.local.get('accessControl');
  return (result.accessControl?.domains) || [];
}

/**
 * 加载数据统计
 */
async function loadDataStats() {
  try {
    const result = await chrome.storage.local.get(['history', 'templates']);
    const history = result.history || [];
    const templates = result.templates || [];

    document.getElementById('historyCount').textContent = history.length;
    document.getElementById('templatesCount').textContent = templates.length;
  } catch (error) {
    console.error('加载数据统计失败:', error);
  }
}

/**
 * 清空历史记录
 */
async function clearHistory() {
  if (!confirm('确定要清空所有历史记录吗？此操作无法撤销。')) {
    return;
  }

  try {
    await chrome.storage.local.set({ history: [] });
    await loadDataStats();
    showToast('历史记录已清空', 'success');
  } catch (error) {
    showToast('操作失败', 'error');
  }
}

/**
 * 清空模板
 */
async function clearTemplates() {
  if (!confirm('确定要清空所有模板吗？此操作无法撤销。')) {
    return;
  }

  try {
    await chrome.storage.local.set({ templates: [] });
    await loadDataStats();
    showToast('模板已清空', 'success');
  } catch (error) {
    showToast('操作失败', 'error');
  }
}

/**
 * 清除所有数据
 */
async function clearAll() {
  if (!confirm('警告: 这将删除所有数据,包括配置、历史记录和模板。确定继续吗？')) {
    return;
  }

  if (!confirm('再次确认: 此操作无法撤销! 确定要继续吗?')) {
    return;
  }

  try {
    await chrome.storage.local.clear();

    // 重新初始化默认配置
    await chrome.storage.local.set({
      models: [],
      accessControl: { mode: 'all', domains: [] },
      history: [],
      templates: []
    });

    await loadModels();
    await loadAccessControl();
    await loadDataStats();
    showToast('所有数据已清除', 'success');
  } catch (error) {
    showToast('操作失败', 'error');
  }
}

/**
 * 显示Toast提示
 */
function showToast(message, type = 'info') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = `toast ${type}`;
  toast.style.display = 'block';

  setTimeout(() => {
    toast.style.display = 'none';
  }, 3000);
}

/**
 * HTML转义
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// 全局函数,供HTML中的onclick调用
window.setDefaultModel = setDefaultModel;
window.editModel = function(id) {
  const model = currentModels.find(m => m.id === id);
  if (model) {
    showModelForm(model);
  } else {
    showToast('未找到该模型', 'error');
  }
};
window.deleteModel = deleteModel;
window.removeDomain = removeDomain;

// 初始化
document.addEventListener('DOMContentLoaded', init);

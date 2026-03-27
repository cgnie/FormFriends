/**
 * Service Worker
 * Chrome扩展的后台服务,处理消息路由和文件解析
 */

// 由于在Service Worker中无法直接使用import，我们需要在这里包含必要的逻辑

/**
 * 文件解析器工厂
 */
class ParserFactory {
  static async parse(fileInfo) {
    const { arrayBuffer, name, type } = fileInfo;

    try {
      // 根据文件类型选择解析方法
      if (this.isPDF(type, name)) {
        return await this.parsePDF(arrayBuffer, name);
      } else if (this.isExcel(type, name)) {
        return await this.parseExcel(arrayBuffer, name);
      } else if (this.isWord(type, name)) {
        return await this.parseWord(arrayBuffer, name);
      } else {
        throw new Error(`不支持的文件格式: ${type || name}`);
      }
    } catch (error) {
      return {
        success: false,
        fileName: name,
        error: error.message
      };
    }
  }

  static isPDF(type, name) {
    return type === 'application/pdf' || name.toLowerCase().endsWith('.pdf');
  }

  static isExcel(type, name) {
    return type === 'application/vnd.ms-excel' ||
           type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
           name.toLowerCase().endsWith('.xls') ||
           name.toLowerCase().endsWith('.xlsx');
  }

  static isWord(type, name) {
    return type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
           name.toLowerCase().endsWith('.docx');
  }

  static async parsePDF(arrayBuffer, name) {
    // 简化的PDF解析 - 实际应该使用pdf.js
    // 这里返回一个基础实现
    const text = new TextDecoder().decode(arrayBuffer);
    return {
      success: true,
      type: 'pdf',
      fileName: name,
      text: text.substring(0, 10000), // 限制长度
      pages: 1
    };
  }

  static async parseExcel(arrayBuffer, name) {
    // 简化的Excel解析
    const text = new TextDecoder().decode(arrayBuffer);
    return {
      success: true,
      type: 'excel',
      fileName: name,
      text: text.substring(0, 10000),
      sheets: []
    };
  }

  static async parseWord(arrayBuffer, name) {
    // 简化的Word解析
    const text = new TextDecoder().decode(arrayBuffer);
    return {
      success: true,
      type: 'word',
      fileName: name,
      text: text.substring(0, 10000)
    };
  }
}

/**
 * Service Worker主类
 */
class ExtensionServiceWorker {
  constructor() {
    this.setupMessageListener();
    this.setupInstallListener();
  }

  setupMessageListener() {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      this.handleMessage(request, sender, sendResponse);
      return true;
    });
  }

  setupInstallListener() {
    chrome.runtime.onInstalled.addListener((details) => {
      if (details.reason === 'install') {
        this.handleInstall();
      }
    });
  }

  async handleInstall() {
    await this.initDefaultConfig();
  }

  async initDefaultConfig() {
    const result = await chrome.storage.local.get(null);

    if (!result.models) {
      await chrome.storage.local.set({
        models: [],
        accessControl: { mode: 'all', domains: [] },
        history: [],
        templates: []
      });
    }
  }

  async handleMessage(request, sender, sendResponse) {
    try {
      switch (request.action) {
        case 'parseFile':
          await this.handleParseFile(request.data, sendResponse);
          break;

        case 'matchFields':
          await this.handleMatchFields(request.data, sendResponse);
          break;

        default:
          sendResponse({ success: false, error: '未知操作' });
      }
    } catch (error) {
      sendResponse({ success: false, error: error.message });
    }
  }

  async handleParseFile(data, sendResponse) {
    try {
      const result = await ParserFactory.parse(data);
      sendResponse(result);
    } catch (error) {
      sendResponse({
        success: false,
        error: error.message
      });
    }
  }

  async handleMatchFields(data, sendResponse) {
    try {
      const { fields, userData } = data;

      // 如果userData是字符串，先解析成结构化数据
      let structuredData = userData;
      if (typeof userData === 'string') {
        structuredData = await this.parseTextData(userData);
      }

      if (!structuredData || typeof structuredData !== 'object') {
        sendResponse({
          success: false,
          error: '无法解析数据，请确保输入了有效的信息'
        });
        return;
      }

      // 使用AI进行智能匹配
      const matchResult = await this.matchFieldsWithAI(fields, structuredData);

      sendResponse({
        success: true,
        matched: matchResult.matches,
        unmatched: matchResult.unmatched,
        summary: {
          total: fields.length,
          matched: matchResult.matches.length,
          unmatched: matchResult.unmatched.length,
          fillable: matchResult.matches.filter(m => m.shouldFill).length,
          needsConfirmation: matchResult.matches.filter(m => m.needsConfirmation).length
        }
      });
    } catch (error) {
      console.error('Match fields error:', error);
      sendResponse({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * 从文本中提取结构化数据
   */
  async parseTextData(text) {
    try {
      // 直接使用AI提取，不再使用规则
      console.log('🤖 使用AI提取数据...');
      return await this.extractDataWithAI(text);
    } catch (error) {
      console.error('AI提取失败:', error);
      // AI失败时，返回空对象并提示用户
      console.warn('⚠️ AI模型未配置或调用失败');
      return {};
    }
  }

  /**
   * 使用AI从文本中提取数据
   */
  async extractDataWithAI(text) {
    try {
      const models = await this.getModels();
      const defaultModel = models.find(m => m.isDefault) || models[0];

      if (!defaultModel) {
        throw new Error('未配置AI模型，请在设置中配置');
      }

      const systemPrompt = `你是一个专业的表单数据提取助手。请从用户的自然语言描述中提取结构化数据，返回纯JSON格式。

**重要规则：**
1. 只返回JSON对象，不要任何其他文字说明
2. 如果某个字段无法从文本中提取，不要包含该字段
3. 布尔值使用 true/false，不要使用字符串
4. 金额使用数字，不要带单位
5. 日期使用 YYYY-MM-DD 格式

**支持的字段映射：**
{
  "name": "姓名/申请人/我叫...是",
  "employeeId": "工号/员工编号",
  "department": "部门/在...部门",
  "position": "职位/岗位/负责人",
  "expenseType": "费用类型（如：通讯费、交通费、餐饮费、差旅费、办公用品等）",
  "expenseCategory": "费用科目",
  "amount": "报销金额/一共/共计（数字）",
  "expenseDate": "费用发生日期/时间",
  "projectCode": "项目编号/项目号/项目",
  "projectName": "项目名称",
  "urgent": "是否加急/快/急（true/false）",
  "description": "费用说明/备注",
  "paymentMethod": "支付方式",
  "invoiceType": "发票类型",
  "invoiceNumber": "发票号码"
}

**示例：**
输入："我叫Neil，我是财务部门的负责人，CFO，工号000001，我需要报销一下3月份通讯费，一共100元，项目使用部门的成本项目，项目号是001，希望可以快点儿"

输出：
{
  "name": "Neil",
  "employeeId": "000001",
  "department": "财务",
  "position": "CFO",
  "expenseType": "通讯费",
  "amount": 100,
  "projectCode": "001",
  "urgent": true,
  "expenseDate": "2025-03-01"
}

现在请提取以下文本中的数据：`;

      const response = await this.callAI(defaultModel, systemPrompt, text);

      console.log('🤖 AI原始响应:', response);

      // 解析AI返回的JSON
      const jsonMatch = response.match(/```json\n?([\s\S]*?)\n?```/) ||
                       response.match(/\{[\s\S]*\}/);

      if (jsonMatch) {
        const jsonStr = jsonMatch[1] || jsonMatch[0];
        const data = JSON.parse(jsonStr);
        console.log('✅ AI提取成功:', data);
        return data;
      }

      // 如果解析失败，返回空对象
      console.warn('⚠️ AI响应无法解析为JSON');
      return {};
    } catch (error) {
      console.error('❌ AI提取错误:', error);
      return {};
    }
  }

  /**
   * 使用AI匹配字段
   */
  async matchFieldsWithAI(fields, data) {
    const matches = [];
    const unmatched = [];

    for (const field of fields) {
      const label = field.label || field.placeholder || field.name || '';
      let matched = false;

      // 遍历所有数据，找到最佳匹配
      for (const [key, value] of Object.entries(data)) {
        if (this.isMatch(label, key)) {
          matches.push({
            fieldSelector: field.selector,
            fieldLabel: label,
            dataPath: key,
            value: this.formatValue(field, value),
            confidence: this.calculateConfidence(label, key),
            reason: 'AI智能匹配',
            shouldFill: true,
            needsConfirmation: true
          });
          matched = true;
          break;
        }
      }

      if (!matched) {
        unmatched.push({
          fieldSelector: field.selector,
          fieldLabel: label,
          reason: '未找到匹配数据'
        });
      }
    }

    return { matches, unmatched };
  }

  /**
   * 格式化值以适应字段类型
   */
  formatValue(field, value) {
    if (!value) return '';

    const type = field.inputType || field.type;

    // 处理不同类型的字段
    switch (type) {
      case 'radio':
      case 'checkbox':
        return this.toBoolean(value);
      case 'date':
      case 'datetime-local':
        return this.formatDate(value);
      case 'number':
        return parseFloat(String(value)) || 0;
      default:
        // 直接返回值，不做任何转换
        // 依赖AI提取正确的值，或使用前端智能匹配
        return String(value);
    }
  }

  toBoolean(value) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      return ['true', 'yes', '1', 'on', '是'].includes(value.toLowerCase());
    }
    return Boolean(value);
  }

  formatDate(value) {
    if (!value) return '';

    try {
      const date = new Date(value);
      if (isNaN(date.getTime())) return String(value);
      return date.toISOString().split('T')[0];
    } catch (error) {
      return String(value);
    }
  }

  /**
   * 计算匹配置信度
   */
  calculateConfidence(label, key) {
    const labelLower = label.toLowerCase();
    const keyLower = key.toLowerCase();

    // 完全匹配
    if (labelLower === keyLower) return 1.0;

    // 包含匹配
    if (labelLower.includes(keyLower) || keyLower.includes(labelLower)) {
      return 0.85;
    }

    // 相似匹配
    return 0.7;
  }

  isMatch(label, key) {
    if (!label || !key) return false;

    const labelLower = label.toLowerCase().replace(/[\s\-_]/g, '');
    // 将驼峰式key转换为小写，如 employeeId -> employeeid
    const keyLower = key.toLowerCase()
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\s+/g, '')
      .toLowerCase();

    // 直接匹配
    if (labelLower.includes(keyLower) || keyLower.includes(labelLower)) {
      return true;
    }

    // 中文标签到英文键的映射（支持驼峰和下划线格式）
    const mappings = [
      { labels: ['姓名', '申请人', 'name', 'applicantname'], keys: ['name', 'applicantname', 'applicantname'] },
      { labels: ['工号', '员工编号', 'employeeid', 'employeeid'], keys: ['employeeid', 'employeeid'] },
      { labels: ['部门', 'department'], keys: ['department'] },
      { labels: ['职位', '岗位', 'position'], keys: ['position'] },
      { labels: ['费用类型', 'expensetype'], keys: ['expensetype', 'expensetype'] },
      { labels: ['费用科目', 'expensecategory'], keys: ['expensecategory'] },
      { labels: ['金额', '报销金额', 'amount'], keys: ['amount'] },
      { labels: ['日期', '时间', 'expensedate'], keys: ['expensedate', 'expensedate'] },
      { labels: ['项目', '项目编号', 'projectcode'], keys: ['projectcode', 'projectcode'] },
      { labels: ['加急', '紧急', 'urgent'], keys: ['urgent'] }
    ];

    // 检查是否在同一个映射组中
    for (const mapping of mappings) {
      const labelMatches = mapping.labels.some(label => {
        const labelLower2 = label.toLowerCase().replace(/[\s\-_]/g, '');
        return labelLower.includes(labelLower2) || labelLower2.includes(labelLower);
      });

      const keyMatches = mapping.keys.some(key => {
        const keyLower2 = key.toLowerCase().replace(/[\s\-_]/g, '');
        return keyLower.includes(keyLower2) || keyLower2.includes(keyLower) || keyLower2 === keyLower;
      });

      if (labelMatches && keyMatches) {
        return true;
      }
    }

    return false;
  }

  /**
   * 获取配置的AI模型
   */
  async getModels() {
    const result = await chrome.storage.local.get('models');
    return result.models || [];
  }

  /**
   * 调用AI API
   */
  async callAI(model, systemPrompt, userPrompt) {
    const response = await fetch(model.apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${model.apiKey}`
      },
      body: JSON.stringify({
        model: model.modelName,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.3,
        max_tokens: 1000
      })
    });

    if (!response.ok) {
      throw new Error(`AI API调用失败: ${response.status}`);
    }

    const result = await response.json();
    return result.choices[0].message.content;
  }
}

// 初始化Service Worker
new ExtensionServiceWorker();

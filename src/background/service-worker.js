/**
 * Service Worker
 * Chrome扩展的后台服务,处理消息路由和文件解析
 */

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

      // 新方案：一次性AI全局匹配
      const matchResult = await this.globalMatchWithAI(fields, userData);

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
   * 全局AI匹配：一次性完成字段理解和数据匹配
   */
  async globalMatchWithAI(fields, userData) {
    try {
      const models = await this.getModels();
      const defaultModel = models.find(m => m.isDefault) || models[0];

      if (!defaultModel) {
        throw new Error('未配置AI模型，请在设置中配置');
      }

      console.log('🤖 开始全局AI匹配...');
      console.log(`   - 字段数量: ${fields.length}`);
      console.log(`   - 用户输入类型: ${typeof userData === 'string' ? '文本' : '对象'}`);

      // 构建表单字段描述（包含下拉选项）
      const fieldsDescription = this.buildFieldsDescription(fields);

      // 构建用户输入描述
      const userInputDescription = this.buildUserInputDescription(userData);

      // 使用字符串拼接构建提示词，避免模板字符串嵌套问题
      const systemPrompt = this.buildSystemPrompt();

      const userPrompt = this.buildUserPrompt(fields.length, fieldsDescription, userInputDescription);

      const response = await this.callAI(defaultModel, systemPrompt, userPrompt);
      console.log('🤖 AI匹配响应长度:', response.length);

      // 解析AI响应
      const jsonMatch = response.match(/```\w*\n?([\s\S]*?)\n?```/) ||
                       response.match(/\[[\s\S]*\]/);

      const matches = [];
      const matchedSelectors = new Set();

      if (jsonMatch) {
        const jsonStr = jsonMatch[1] || jsonMatch[0];
        const aiResults = JSON.parse(jsonStr);

        console.log(`✅ AI返回了 ${aiResults.length} 个匹配结果`);

        for (const result of aiResults) {
          const field = fields.find(f => f.selector === result.fieldSelector);
          if (field) {
            matches.push({
              fieldSelector: result.fieldSelector,
              fieldLabel: result.fieldLabel || field.label,
              dataPath: 'AI全局提取',
              value: this.formatValue(field, result.value),
              confidence: result.confidence || 0.8,
              reason: result.reason || 'AI全局匹配',
              shouldFill: true,
              needsConfirmation: (result.confidence || 0) < 0.8
            });
            matchedSelectors.add(result.fieldSelector);
          } else {
            console.warn(`⚠️ AI返回了不存在的字段选择器: ${result.fieldSelector}`);
          }
        }
      } else {
        console.warn('⚠️ AI响应格式不正确，无法解析JSON数组');
      }

      // 未匹配的字段
      const unmatched = fields
        .filter(f => !matchedSelectors.has(f.selector))
        .map(f => ({
          fieldSelector: f.selector,
          fieldLabel: f.label || f.name || f.placeholder || f.id,
          reason: 'AI未从用户输入中找到相关数据'
        }));

      console.log(`✅ 匹配完成: ${matches.length}个匹配, ${unmatched.length}个未匹配`);

      return { matches, unmatched };
    } catch (error) {
      console.error('❌ 全局AI匹配错误:', error);
      // 失败时返回所有字段为未匹配
      return {
        matches: [],
        unmatched: fields.map(f => ({
          fieldSelector: f.selector,
          fieldLabel: f.label || f.name,
          reason: `AI匹配失败: ${error.message}`
        }))
      };
    }
  }

  /**
   * 构建系统提示词
   */
  buildSystemPrompt() {
    return `你是一个智能表单填写助手。你的核心能力是深度理解语义，从用户输入中精确提取数据并匹配到表单字段。

## 核心能力

### 1. 深度语义理解
不只是关键词匹配，更要理解：
- 字段的真实含义：label "费用类型" → 理解为"支出的类别"
- 用户的意图：输入"打车去开会" → 理解为"交通费"，不是"会务费"
- 隐含的上下文关系：输入"3个人用餐" → 理解为"用餐人数"字段，不是"员工人数"

### 2. 智能数据提取
从自然语言中提取结构化数据：
- 直接提及："我叫张三" → name: "张三"
- 间接描述："需要报销打车费100块" → expenseType: "交通费", amount: 100
- 上下文推断："明天要去上海出差3天" → startDate: 明天的日期, duration: "3天"
- 数量关系："预订2间房" → roomCount: 2

### 3. 跨语言/跨表达方式匹配
理解不同的表达方式指向同一事物：
- 同义词：费用/开销/支出/金额
- 中英文：姓名/name, 部门/department
- 不同说法：手机/电话/联系方式/手机号码
- 缩写形式：HR/人力资源部, Tech/技术部

## 针对控件类型的匹配策略

### 文本输入框
匹配策略：
- 提取最直接相关的文本内容
- 保持原有的格式和风格
- 如果有多个可能的值，选择最完整/最相关的

示例：
- 字段："姓名", 输入："我是技术部的李明，工号12345" → "李明"
- 字段："项目名称", 输入："我们做的是AI智能表单项目" → "AI智能表单"
- 字段："邮箱", 输入："联系我 john@example.com" → "john@example.com"

### 下拉选择框
匹配策略（按优先级）：
1. 精确匹配：用户输入的值完全等于某个选项
2. 语义匹配：选择与用户输入语义最相近的选项
3. 包含匹配：用户输入是选项的一部分，或反之
4. 智能推断：根据上下文和领域知识推断最合适的选项

示例：
- 字段："部门", 选项：["技术部", "产品部", "销售部"]
  输入："我是做开发的" → "技术部"（根据职业推断）

- 字段："优先级", 选项：["高", "中", "低"]
  输入："这个很紧急" → "高"（理解"紧急"→"高"）

- 字段："费用类型", 选项：["差旅费", "办公费", "招待费"]
  输入："打车去见客户" → "差旅费"（理解"打车"是交通）

### 数字输入框
匹配策略：
- 从文本中提取数字
- 理解数量单位并转换
- 处理约数和范围

示例：
- 字段："人数", 输入："大概10个人左右" → 10
- 字段："金额", 输入："一共五百块" → 500
- 字段："天数", 输入："3-5天" → 4（取中位数）或 "3-5"

### 日期输入框
匹配策略：
- 识别相对日期（今天、明天、下周）
- 识别日期格式（2026-03-29、3月29号、本周五）
- 统一转换为 YYYY-MM-DD 格式

示例：
- 字段："开始日期", 输入："从明天开始" → 明天的日期
- 字段："生日", 输入："90年5月1号" → "1990-05-01"

### 复选框/单选框
匹配策略：
- 识别肯定/否定的表述
- 理解隐含的同意或拒绝
- 转换为 true/false

示例：
- 字段:"是否加急" (是/否), 输入："希望尽快处理" → true
- 字段:"同意条款" (同意/不同意), 输入："我接受" → true

### 多行文本/文本域
匹配策略：
- 提取完整的描述性内容
- 保留段落结构和格式
- 适用于说明、备注、描述等字段

## 深度理解原则

### 1. 上下文连贯性
不要孤立地理解每个词，要理解整体语境：
- "我是财务部的，要报销上个月的差旅费"
  → 财务部可能是申请部门，不是审核部门
  → "上个月"需要转换为具体日期

### 2. 优先级判断
当多个可能的匹配时，选择最相关的：
- 输入："技术部张三报销500元"
  → 如果有"部门"和"申请部门"两个字段
  → "技术部"应该匹配"部门"，"张三"匹配"姓名"

### 3. 隐含信息提取
理解用户没有明确说但隐含表达的信息：
- "项目号001的那个项目"
  → projectCode: "001", projectName: 未明确（不编造）

- "使用公司的信用卡支付"
  → paymentMethod: "公司信用卡"（如果选项中有）

### 4. 避免过度推断
不要编造用户没有提供的信息：
- 正确：输入中有就提取，没有就留空
- 错误：输入说"大概几天"，就推断为"3天"

## 返回格式要求

只返回JSON数组，不要任何其他文字：

[
  {
    "fieldSelector": "CSS选择器",
    "fieldLabel": "字段标签",
    "value": "提取或匹配的值",
    "confidence": 0.95,
    "reason": "详细的匹配原因说明"
  }
]

字段说明：
- value: 实际要填写的值，必须是字段可以直接接受的格式
  - 下拉框：必须是选项中的某个 value 值
  - 数字框：必须是数字类型
  - 日期框：必须是 YYYY-MM-DD 格式
  - 布尔框：必须是 true/false

- confidence: 0.0-1.0，表示匹配的确信程度
  - 0.9-1.0: 非常确定，直接匹配
  - 0.7-0.9: 比较确定，语义匹配
  - 0.5-0.7: 需要推断，有一定不确定性
  - <0.5: 不太确定，建议用户确认

- reason: 说明为什么这样匹配，帮助理解决策过程

## 重要原则

1. 不要返回不确定的数据：如果完全找不到匹配，就不要包含在结果中
2. 保持数据准确性：宁可少填，不要填错
3. 置信度要真实：不要盲目给高置信度
4. 针对控件类型：不同的控件类型使用不同的匹配策略
5. 深度理解优先：先理解内容，再进行匹配`;
  }

  /**
   * 构建用户提示词
   */
  buildUserPrompt(fieldCount, fieldsDescription, userInputDescription) {
    return `**表单字段信息（共${fieldCount}个）：**
${fieldsDescription}

**用户输入：**
${userInputDescription}

**任务：**
深度分析用户输入和表单字段，找到最匹配的值。特别注意：
1. 对于下拉框，从提供的选项中选择语义最相近的
2. 根据控件类型和数据类型进行匹配
3. 深刻理解内容的真实意图，不要停留在表面文字
4. 保持数据类型正确（数字、日期、布尔值等）
5. 置信度要真实反映你的确信程度

返回JSON格式的匹配结果。`;
  }

  /**
   * 构建表单字段描述（包含下拉选项）
   */
  buildFieldsDescription(fields) {
    const lines = [];

    fields.forEach((field, index) => {
      const label = field.label || field.placeholder || field.name || field.id || `字段${index + 1}`;
      const required = field.required ? ' [必填]' : '';
      const type = field.type || 'text';
      const inputType = field.inputType ? `(${field.inputType})` : '';

      let fieldDesc = `${index + 1}. 字段:"${label}" 类型:${type}${inputType}${required}`;

      // 如果是下拉框，列出所有选项
      if (type === 'select' && field.options && field.options.length > 0) {
        const options = field.options
          .filter(opt => !opt.disabled) // 过滤禁用选项
          .map(opt => `"${opt.text}"`)
          .slice(0, 20) // 限制显示数量
          .join(', ');
        fieldDesc += `\\n   可选值: ${options}${field.options.length > 20 ? '...' : ''}`;
      }

      lines.push(fieldDesc);
    });

    return lines.join('\\n');
  }

  /**
   * 构建用户输入描述
   */
  buildUserInputDescription(userData) {
    if (typeof userData === 'string') {
      return userData;
    }

    // 如果是对象（文件解析结果）
    if (typeof userData === 'object' && userData !== null) {
      if (userData.text) {
        return `文件内容:\\n${userData.text}`;
      }

      // 格式化对象
      const lines = [];
      const formatValue = (obj, prefix = '', depth = 0) => {
        if (depth > 3) return; // 限制深度

        for (const [key, value] of Object.entries(obj)) {
          const fullKey = prefix ? `${prefix}.${key}` : key;

          if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
            formatValue(value, fullKey, depth + 1);
          } else if (Array.isArray(value)) {
            lines.push(`${fullKey}: [${value.slice(0, 5).join(', ')}${value.length > 5 ? '...' : ''}]`);
          } else {
            const displayValue = String(value).substring(0, 100);
            lines.push(`${fullKey}: ${displayValue}`);
          }
        }
      };

      formatValue(userData);
      return `解析的数据:\\n${lines.join('\\n')}`;
    }

    return String(userData);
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
        max_tokens: 2000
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

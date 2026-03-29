/**
 * Content Script主入口
 * 注入到网页中,负责表单扫描和填写
 */

// 由于模块化的限制，我们需要在这里直接包含必要的类
// 在生产环境中，这些应该通过webpack打包

/**
 * 表单字段扫描器
 */
class FormScanner {
  constructor() {
    this.fields = [];
  }

  scan() {
    const selectors = [
      'input:not([readonly]):not([disabled])',
      'textarea:not([readonly]):not([disabled])',
      'select:not([disabled])'
    ];

    const elements = document.querySelectorAll(selectors.join(', '));

    this.fields = Array.from(elements)
      .filter(element => this.isVisible(element))
      .map(element => this.extractFieldInfo(element));

    return this.fields;
  }

  isVisible(element) {
    try {
      const style = window.getComputedStyle(element);
      return style.display !== 'none' &&
             style.visibility !== 'hidden' &&
             style.opacity !== '0' &&
             element.offsetWidth > 0 &&
             element.offsetHeight > 0;
    } catch (error) {
      return true;
    }
  }

  extractFieldInfo(element) {
    const field = {
      selector: this.generateSelector(element),
      type: element.tagName.toLowerCase(),
      inputType: element.type || '',
      label: this.findLabel(element),
      placeholder: element.placeholder || '',
      name: element.name || '',
      id: element.id || '',
      required: element.required || false,
      value: element.value || '',
      options: []
    };

    if (field.type === 'select') {
      field.options = this.extractOptions(element);
    }

    return field;
  }

  generateSelector(element) {
    if (element.id) {
      return `#${CSS.escape(element.id)}`;
    }
    if (element.name) {
      return `[name="${CSS.escape(element.name)}"]`;
    }
    return this.generatePathSelector(element);
  }

  generatePathSelector(element) {
    const path = [];
    let current = element;

    while (current && current !== document.body) {
      let selector = current.tagName.toLowerCase();

      if (current.id) {
        selector += `#${CSS.escape(current.id)}`;
        path.unshift(selector);
        break;
      } else {
        let nth = 1;
        let sibling = current.previousElementSibling;
        while (sibling) {
          if (sibling.tagName === current.tagName) nth++;
          sibling = sibling.previousElementSibling;
        }
        selector += `:nth-of-type(${nth})`;
      }

      path.unshift(selector);
      current = current.parentElement;

      if (path.length > 10) break;
    }

    return path.join(' > ');
  }

  findLabel(element) {
    const ariaLabel = element.getAttribute('aria-label');
    if (ariaLabel) return ariaLabel.trim();

    if (element.id) {
      const label = document.querySelector(`label[for="${CSS.escape(element.id)}"]`);
      if (label) return label.textContent.trim();
    }

    const parentLabel = element.closest('label');
    if (parentLabel) {
      return parentLabel.textContent.replace(element.value || element.textContent, '').trim();
    }

    const prevElement = element.previousElementSibling;
    if (prevElement && prevElement.tagName === 'LABEL') {
      return prevElement.textContent.trim();
    }

    const parent = element.parentElement;
    if (parent) {
      const childLabel = parent.querySelector(':scope > label');
      if (childLabel && childLabel !== element) {
        return childLabel.textContent.trim();
      }
    }

    if (element.placeholder) return element.placeholder;

    if (element.name) {
      return element.name.replace(/_/g, ' ').replace(/([A-Z])/g, ' $1').trim();
    }

    return '';
  }

  extractOptions(element) {
    if (element.tagName.toLowerCase() !== 'select') return [];

    return Array.from(element.options).map(opt => ({
      value: opt.value,
      text: opt.text.trim(),
      disabled: opt.disabled
    }));
  }
}

/**
 * 表单填写器
 */
class FormFiller {
  constructor() {
    this.highlights = [];
  }

  async fillFields(matches) {
    this.clearHighlights();
    const results = [];

    for (const match of matches) {
      const result = await this.fillField(match);
      results.push(result);
      await this.sleep(10);
    }

    return results;
  }

  async fillField(match) {
    try {
      const element = document.querySelector(match.fieldSelector);

      if (!element) {
        return { selector: match.fieldSelector, success: false, error: '字段不存在' };
      }

      if (element.readOnly || element.disabled) {
        return { selector: match.fieldSelector, success: false, error: '字段只读或禁用' };
      }

      this.setFieldValue(element, match.value);

      // 延迟触发事件，确保值先稳定
      await this.sleep(50);
      this.triggerEvents(element);

      if (match.needsConfirmation) {
        this.highlightField(element);
      }

      // 再次验证值是否保持
      const actualValue = element.value || element.checked;
      if (String(actualValue) !== String(match.value)) {
        console.warn(`⚠️ 字段值被重置: ${match.fieldSelector}`);
        console.warn(`   期望值: "${match.value}", 实际值: "${actualValue}"`);
      }

      return { selector: match.fieldSelector, success: true, value: match.value };
    } catch (error) {
      return { selector: match.fieldSelector, success: false, error: error.message };
    }
  }

  setFieldValue(element, value) {
    const type = element.tagName.toLowerCase();
    const inputType = element.type;

    switch (type) {
      case 'input':
        if (inputType === 'checkbox' || inputType === 'radio') {
          element.checked = this.toBoolean(value);
        } else if (inputType === 'file') {
          return;
        } else if (inputType === 'number') {
          element.value = value !== '' ? parseFloat(value) : '';
        } else if (inputType === 'date' || inputType === 'datetime-local') {
          element.value = this.formatDate(value, inputType);
        } else {
          element.value = String(value);
        }
        break;

      case 'textarea':
        element.value = String(value);
        break;

      case 'select':
        // 使用更可靠的方式设置select的值
        this.setSelectValue(element, value);
        break;

      default:
        element.value = String(value);
    }
  }

  setSelectValue(element, value) {
    const strValue = String(value).trim();
    console.log(`📝 [下拉框] 尝试设置值: "${strValue}"`);
    console.log('📋 [下拉框] 可用选项:', Array.from(element.options).map(opt => ({ value: opt.value, text: opt.text })));

    // 策略1：直接匹配value
    let option = Array.from(element.options).find(opt => opt.value === strValue);
    if (option) {
      console.log(`✅ [下拉框] 直接匹配value: "${strValue}"`);
    }

    // 策略2：精确匹配text（最通用）
    if (!option) {
      option = Array.from(element.options).find(opt => opt.text.trim() === strValue.trim());
      if (option) {
        console.log(`✅ [下拉框] 精确匹配text: "${strValue}"`);
      }
    }

    // 策略3：模糊匹配text（包含关系）
    if (!option) {
      option = Array.from(element.options).find(
        opt => opt.text.includes(strValue) || strValue.includes(opt.text)
      );
      if (option) {
        console.log(`✅ [下拉框] 模糊匹配text: "${strValue}"`);
      }
    }

    // 策略4：忽略大小写和空格匹配
    if (!option) {
      const normalizedValue = strValue.toLowerCase().replace(/\s+/g, '');
      option = Array.from(element.options).find(opt => {
        const normalizedText = opt.text.toLowerCase().replace(/\s+/g, '');
        const normalizedValue2 = opt.value.toLowerCase().replace(/\s+/g, '');
        return normalizedText === normalizedValue ||
               normalizedText.includes(normalizedValue) ||
               normalizedValue.includes(normalizedText) ||
               normalizedValue2 === normalizedValue;
      });
      if (option) {
        console.log(`✅ [下拉框] 忽略大小写匹配: "${strValue}" → "${option.text}"`);
      }
    }

    if (option) {
      element.value = option.value;

      // 验证设置是否成功
      const actualValue = element.value;
      const selectedIndex = element.selectedIndex;

      console.log(`✅ [下拉框] 最终选择:`);
      console.log(`   - 尝试设置: value="${option.value}", text="${option.text}"`);
      console.log(`   - 实际value: "${actualValue}"`);
      console.log(`   - selectedIndex: ${selectedIndex}`);
      console.log(`   - 选中的option: ${selectedIndex >= 0 ? { value: element.options[selectedIndex].value, text: element.options[selectedIndex].text } : 'none'}`);
      console.log(`   - 元素名称: ${element.name || element.id}`);

      // 如果设置失败，输出警告
      if (actualValue !== option.value) {
        console.error(`❌ [下拉框] 值设置失败！期望"${option.value}", 实际"${actualValue}"`);
      }
    } else {
      console.warn(`⚠️ [下拉框] 无法找到匹配: "${strValue}"`);
      console.warn('💡 [下拉框] 提示：可能是AI提取的数据与实际选项不匹配');
      console.log('📋 [下拉框] 所有选项:', Array.from(element.options).map(opt => ({ value: opt.value, text: opt.text })));
    }
  }

  toBoolean(value) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      return ['true', 'yes', '1', 'on', '是'].includes(value.toLowerCase());
    }
    if (typeof value === 'number') return value !== 0;
    return Boolean(value);
  }

  formatDate(value, inputType) {
    if (!value) return '';

    try {
      const date = new Date(value);
      if (isNaN(date.getTime())) return String(value);

      if (inputType === 'date') {
        return date.toISOString().split('T')[0];
      } else if (inputType === 'datetime-local') {
        const offset = date.getTimezoneOffset() * 60000;
        return new Date(date - offset).toISOString().slice(0, -1);
      }
      return String(value);
    } catch (error) {
      return String(value);
    }
  }

  triggerEvents(element) {
    ['focus', 'input', 'change', 'blur'].forEach(eventName => {
      const event = new Event(eventName, { bubbles: true, cancelable: true });
      element.dispatchEvent(event);
    });

    try {
      const inputEvent = new InputEvent('input', {
        bubbles: true,
        cancelable: true,
        data: element.value
      });
      element.dispatchEvent(inputEvent);
    } catch (e) {
      // Ignore
    }
  }

  highlightField(element) {
    this.injectHighlightStyle();

    const className = 'auto-fill-highlight';
    element.classList.add(className);
    element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });

    this.highlights.push({ element, className });

    setTimeout(() => {
      element.classList.remove(className);
    }, 5000);
  }

  injectHighlightStyle() {
    if (document.getElementById('auto-fill-highlight-style')) return;

    const style = document.createElement('style');
    style.id = 'auto-fill-highlight-style';
    style.textContent = `
      .auto-fill-highlight {
        outline: 2px solid #FFA500 !important;
        outline-offset: 2px;
        animation: pulse 2s ease-in-out 3;
      }

      @keyframes pulse {
        0%, 100% { box-shadow: 0 0 0 0 rgba(255, 165, 0, 0.4); }
        50% { box-shadow: 0 0 0 8px rgba(255, 165, 0, 0); }
      }
    `;
    document.head.appendChild(style);
  }

  clearHighlights() {
    this.highlights.forEach(({ element, className }) => {
      if (element && element.classList) {
        element.classList.remove(className);
      }
    });
    this.highlights = [];
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

/**
 * Content Script主类
 */
class ContentScript {
  constructor() {
    this.scanner = new FormScanner();
    this.filler = new FormFiller();
    this.setupMessageListener();
  }

  setupMessageListener() {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      this.handleMessage(request, sendResponse);
      return true;
    });
  }

  async handleMessage(request, sendResponse) {
    try {
      switch (request.action) {
        case 'scanForm':
          await this.handleScanForm(sendResponse);
          break;

        case 'fillFields':
          await this.handleFillFields(request.data, sendResponse);
          break;

        case 'autoFill':
          await this.handleAutoFill(request.data, sendResponse);
          break;

        default:
          sendResponse({ success: false, error: '未知操作' });
      }
    } catch (error) {
      sendResponse({ success: false, error: error.message });
    }
  }

  async handleScanForm(sendResponse) {
    const fields = this.scanner.scan();
    sendResponse({
      success: true,
      fields: fields,
      fieldCount: fields.length
    });
  }

  async handleFillFields(data, sendResponse) {
    const { matches } = data;
    const results = await this.filler.fillFields(matches);
    sendResponse({ success: true, results: results });
  }

  async handleAutoFill(data, sendResponse) {
    const fields = this.scanner.scan();

    if (fields.length === 0) {
      sendResponse({ success: false, error: '未找到可填写的表单字段' });
      return;
    }

    // 发送到background进行AI匹配
    const matchResponse = await chrome.runtime.sendMessage({
      action: 'matchFields',
      data: { fields: fields, userData: data }
    });

    if (!matchResponse.success) {
      sendResponse({ success: false, error: matchResponse.error || '字段匹配失败' });
      return;
    }

    const results = await this.filler.fillFields(matchResponse.matched);

    sendResponse({
      success: true,
      results: results,
      // 新增：详细的匹配信息
      scanDetails: {
        fields: fields,  // 扫描到的所有字段
        matchedFields: matchResponse.matched,  // 匹配成功的字段
        unmatchedFields: matchResponse.unmatched  // 未匹配的字段
      },
      // 新增：用户输入的原始数据
      inputData: data,
      summary: {
        total: fields.length,
        filled: results.filter(r => r.success).length,
        confirmed: matchResponse.summary.needsConfirmation || 0
      },
      url: window.location.href,
      pageTitle: document.title
    });
  }
}

// 初始化
new ContentScript();

/**
 * 表单填写器
 * 根据匹配结果自动填写表单字段
 */
class FormFiller {
  constructor() {
    this.highlights = [];
  }

  /**
   * 填写所有字段
   * @param {Array} matches - 匹配结果数组
   * @returns {Promise<Array>} 填写结果
   */
  async fillFields(matches) {
    // 清除之前的高亮
    this.clearHighlights();

    const results = [];

    for (const match of matches) {
      const result = await this.fillField(match);
      results.push(result);

      // 添加小延迟,避免浏览器卡顿
      await this.sleep(10);
    }

    return results;
  }

  /**
   * 填写单个字段
   * @param {Object} match - 匹配结果
   * @returns {Promise<Object>} 填写结果
   */
  async fillField(match) {
    try {
      const element = document.querySelector(match.fieldSelector);

      if (!element) {
        return {
          selector: match.fieldSelector,
          success: false,
          error: '字段不存在'
        };
      }

      // 检查字段是否仍然可填写
      if (element.readOnly || element.disabled) {
        return {
          selector: match.fieldSelector,
          success: false,
          error: '字段只读或禁用'
        };
      }

      // 填写值
      this.setFieldValue(element, match.value);

      // 触发事件
      this.triggerEvents(element);

      // 高亮处理
      if (match.needsConfirmation) {
        this.highlightField(element, 'warning');
      }

      return {
        selector: match.fieldSelector,
        success: true,
        value: match.value
      };

    } catch (error) {
      return {
        selector: match.fieldSelector,
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 设置字段值
   * @param {Element} element - DOM元素
   * @param {any} value - 要填写的值
   */
  setFieldValue(element, value) {
    const type = element.tagName.toLowerCase();
    const inputType = element.type;

    switch (type) {
      case 'input':
        if (inputType === 'checkbox' || inputType === 'radio') {
          element.checked = this.toBoolean(value);
        } else if (inputType === 'file') {
          console.warn('文件字段无法自动填写');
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
        this.setSelectValue(element, value);
        break;

      default:
        element.value = String(value);
    }

    // 强制触发React/Vue的变更检测
    try {
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value'
      ).set;
      nativeInputValueSetter.call(element, value);

      const nativeTextAreaValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value'
      ).set;
      nativeTextAreaValueSetter.call(element, value);
    } catch (error) {
      // 忽略错误
    }
  }

  /**
   * 设置select的值
   * @param {Element} element - select元素
   * @param {string} value - 值
   */
  setSelectValue(element, value) {
    const strValue = String(value);

    // 方法1: 通过value属性匹配
    let option = Array.from(element.options).find(
      opt => opt.value === strValue
    );

    // 方法2: 通过text内容匹配
    if (!option) {
      option = Array.from(element.options).find(
        opt => opt.text.trim() === strValue.trim()
      );
    }

    // 方法3: 部分匹配
    if (!option) {
      option = Array.from(element.options).find(
        opt => opt.text.includes(strValue) || strValue.includes(opt.text)
      );
    }

    if (option) {
      element.value = option.value;
    } else {
      // 直接设置值
      element.value = strValue;
    }
  }

  /**
   * 转换为布尔值
   * @param {any} value - 任意值
   * @returns {boolean} 布尔值
   */
  toBoolean(value) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      return ['true', 'yes', '1', 'on', '是', 'yes'].includes(value.toLowerCase());
    }
    if (typeof value === 'number') {
      return value !== 0;
    }
    return Boolean(value);
  }

  /**
   * 格式化日期
   * @param {string|Date} value - 日期值
   * @param {string} inputType - 输入类型
   * @returns {string} 格式化后的日期
   */
  formatDate(value, inputType) {
    if (!value) return '';

    try {
      const date = new Date(value);

      if (isNaN(date.getTime())) {
        return String(value);
      }

      if (inputType === 'date') {
        return date.toISOString().split('T')[0];
      } else if (inputType === 'datetime-local') {
        const offset = date.getTimezoneOffset() * 60000;
        const localISOTime = (new Date(date - offset)).toISOString().slice(0, -1);
        return localISOTime;
      }

      return String(value);
    } catch (error) {
      return String(value);
    }
  }

  /**
   * 触发DOM事件
   * @param {Element} element - DOM元素
   */
  triggerEvents(element) {
    const events = ['focus', 'input', 'change', 'blur'];

    events.forEach(eventName => {
      const event = new Event(eventName, { bubbles: true, cancelable: true });
      element.dispatchEvent(event);
    });

    // 触发React特定的InputEvent
    try {
      const inputEvent = new InputEvent('input', {
        bubbles: true,
        cancelable: true,
        data: element.value
      });
      element.dispatchEvent(inputEvent);
    } catch (error) {
      // 某些浏览器可能不支持InputEvent
    }
  }

  /**
   * 高亮字段
   * @param {Element} element - DOM元素
   * @param {string} type - 高亮类型
   */
  highlightField(element, type = 'warning') {
    this.injectHighlightStyle();

    const className = `auto-fill-${type}`;
    element.classList.add(className);

    // 滚动到字段位置
    element.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
      inline: 'nearest'
    });

    this.highlights.push({ element, className });

    // 5秒后自动移除高亮
    setTimeout(() => {
      element.classList.remove(className);
    }, 5000);
  }

  /**
   * 注入高亮样式
   */
  injectHighlightStyle() {
    if (document.getElementById('auto-fill-highlight-style')) {
      return;
    }

    const style = document.createElement('style');
    style.id = 'auto-fill-highlight-style';
    style.textContent = `
      .auto-fill-warning {
        outline: 2px solid #FFA500 !important;
        outline-offset: 2px;
        animation: pulse 2s ease-in-out 3;
      }

      @keyframes pulse {
        0%, 100% {
          box-shadow: 0 0 0 0 rgba(255, 165, 0, 0.4);
        }
        50% {
          box-shadow: 0 0 0 8px rgba(255, 165, 0, 0);
        }
      }

      .auto-fill-success {
        outline: 2px solid #4CAF50 !important;
        outline-offset: 2px;
      }

      .auto-fill-error {
        outline: 2px solid #F44336 !important;
        outline-offset: 2px;
      }
    `;

    document.head.appendChild(style);
  }

  /**
   * 清除所有高亮
   */
  clearHighlights() {
    this.highlights.forEach(({ element, className }) => {
      if (element && element.classList) {
        element.classList.remove(className);
      }
    });
    this.highlights = [];
  }

  /**
   * 延迟函数
   * @param {number} ms - 毫秒数
   * @returns {Promise<void>}
   */
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

export default FormFiller;

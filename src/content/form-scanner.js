/**
 * 表单字段扫描器
 * 自动扫描并识别页面中的所有表单字段
 */
class FormScanner {
  constructor() {
    this.fields = [];
  }

  /**
   * 扫描所有表单字段
   * @returns {Array} 字段列表
   */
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

  /**
   * 检查元素是否可见
   * @param {Element} element - DOM元素
   * @returns {boolean} 是否可见
   */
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

  /**
   * 提取字段信息
   * @param {Element} element - DOM元素
   * @returns {Object} 字段信息
   */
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

    // 提取select选项
    if (field.type === 'select') {
      field.options = this.extractOptions(element);
    }

    return field;
  }

  /**
   * 生成唯一CSS选择器
   * @param {Element} element - DOM元素
   * @returns {string} CSS选择器
   */
  generateSelector(element) {
    // 优先使用ID
    if (element.id) {
      return `#${CSS.escape(element.id)}`;
    }

    // 其次使用name属性
    if (element.name) {
      return `[name="${CSS.escape(element.name)}"]`;
    }

    // 生成基于DOM路径的选择器
    return this.generatePathSelector(element);
  }

  /**
   * 生成基于DOM路径的选择器
   * @param {Element} element - DOM元素
   * @returns {string} CSS选择器
   */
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
        // 计算同类型元素的位置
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

      // 防止无限循环
      if (path.length > 10) break;
    }

    return path.join(' > ');
  }

  /**
   * 查找字段标签
   * @param {Element} element - DOM元素
   * @returns {string} 标签文本
   */
  findLabel(element) {
    // 方法1: aria-label属性
    const ariaLabel = element.getAttribute('aria-label');
    if (ariaLabel) {
      return ariaLabel.trim();
    }

    // 方法2: label标签的for属性
    if (element.id) {
      const label = document.querySelector(`label[for="${CSS.escape(element.id)}"]`);
      if (label) {
        return label.textContent.trim();
      }
    }

    // 方法3: 父级label标签
    const parentLabel = element.closest('label');
    if (parentLabel) {
      // 排除按钮自身的文本
      return parentLabel.textContent.replace(element.value || element.textContent, '').trim();
    }

    // 方法4: 相邻的前一个label
    const prevElement = element.previousElementSibling;
    if (prevElement && prevElement.tagName === 'LABEL') {
      return prevElement.textContent.trim();
    }

    // 方法5: 父元素内的子label
    const parent = element.parentElement;
    if (parent) {
      const childLabel = parent.querySelector(':scope > label');
      if (childLabel && childLabel !== element) {
        return childLabel.textContent.trim();
      }
    }

    // 方法6: 查找包含字段名的placeholder
    if (element.placeholder) {
      return element.placeholder;
    }

    // 方法7: 使用name属性作为后备
    if (element.name) {
      return element.name.replace(/_/g, ' ').replace(/([A-Z])/g, ' $1').trim();
    }

    return '';
  }

  /**
   * 提取select选项
   * @param {Element} element - select元素
   * @returns {Array} 选项数组
   */
  extractOptions(element) {
    if (element.tagName.toLowerCase() !== 'select') {
      return [];
    }

    return Array.from(element.options).map(opt => ({
      value: opt.value,
      text: opt.text.trim(),
      disabled: opt.disabled
    }));
  }

  /**
   * 获取字段统计信息
   * @returns {Object} 统计信息
   */
  getStats() {
    const stats = {
      total: this.fields.length,
      byType: {},
      required: 0,
      withLabel: 0,
      withPlaceholder: 0
    };

    this.fields.forEach(field => {
      // 按类型统计
      const typeKey = field.inputType || field.type;
      stats.byType[typeKey] = (stats.byType[typeKey] || 0) + 1;

      // 必填字段
      if (field.required) {
        stats.required++;
      }

      // 有标签
      if (field.label) {
        stats.withLabel++;
      }

      // 有占位符
      if (field.placeholder) {
        stats.withPlaceholder++;
      }
    });

    return stats;
  }
}

export default FormScanner;

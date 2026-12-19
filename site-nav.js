/* =============================================================
   全站统一导航 + 语言开关
   -------------------------------------------------------------
   四个页面（首页 / 装修日志 / Gallery / 足迹）共用这一份脚本：
   1. 移除各页原有的导航节点，注入同一套导航（品牌 + 四个入口 + 汉堡抽屉）；
   2. 管理员登录入口从主导航移到页脚；
   3. 页面缺少语言开关时补一个，并让它与外层页面保持同步；
   4. 没有页脚的页面补一个统一页脚。
   ============================================================= */
(function () {
  'use strict';

  var LANG_KEY = 'sylnice-language';
  var BRAND = 'welcome to me';
  var LINKS = [
    { href: './index.html', label: '首页', page: 'index.html' },
    { href: './page.html', label: '装修日志', page: 'page.html' },
    { href: './gallery.html', label: 'Gallery', page: 'gallery.html' },
    { href: './footprint.html', label: '足迹', page: 'footprint.html' }
  ];

  function currentPage() {
    var path = location.pathname;
    var file = path.substring(path.lastIndexOf('/') + 1);
    return file || 'index.html';
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  /* ---------- 1. 清掉各页遗留的导航节点 ---------- */
  function removeLegacyNavs() {
    var legacy = document.querySelectorAll('nav.blokko-site-nav, nav.nav');
    for (var i = 0; i < legacy.length; i++) {
      if (legacy[i].parentNode) legacy[i].parentNode.removeChild(legacy[i]);
    }
  }

  /* ---------- 2. 注入统一导航 ---------- */
  function buildNav() {
    if (document.getElementById('sn-nav')) return;

    var active = currentPage();
    var nav = el('nav', 'sn-nav');
    nav.id = 'sn-nav';
    nav.setAttribute('aria-label', '站点导航');

    var inner = el('div', 'sn-nav-inner');

    var brand = el('a', 'sn-nav-brand');
    brand.href = './index.html';
    brand.appendChild(el('span', 'sn-nav-brand-text', BRAND));
    inner.appendChild(brand);

    var links = el('div', 'sn-nav-links');
    LINKS.forEach(function (item) {
      var link = el('a', 'sn-nav-link', item.label);
      link.href = item.href;
      if (item.page === active) {
        link.className += ' is-active';
        link.setAttribute('aria-current', 'page');
      }
      links.appendChild(link);
    });
    inner.appendChild(links);

    var burger = el('button', 'sn-nav-burger');
    burger.type = 'button';
    burger.setAttribute('aria-label', '打开菜单');
    burger.setAttribute('aria-expanded', 'false');
    burger.setAttribute('aria-controls', 'sn-nav-drawer');
    burger.appendChild(el('span'));
    burger.appendChild(el('span'));
    burger.appendChild(el('span'));
    inner.appendChild(burger);

    nav.appendChild(inner);

    /* 手机端抽屉 */
    var drawer = el('div', 'sn-nav-drawer');
    drawer.id = 'sn-nav-drawer';
    drawer.setAttribute('aria-hidden', 'true');
    drawer.appendChild(el('div', 'sn-nav-backdrop'));

    var panel = el('div', 'sn-nav-panel');
    var head = el('div', 'sn-nav-panel-head');
    head.appendChild(el('span', 'sn-nav-panel-title', BRAND));
    var close = el('button', 'sn-nav-close', '✕');
    close.type = 'button';
    close.setAttribute('aria-label', '关闭菜单');
    head.appendChild(close);
    panel.appendChild(head);

    var panelLinks = el('div', 'sn-nav-panel-links');
    LINKS.forEach(function (item) {
      var link = el('a', 'sn-nav-link', item.label);
      link.href = item.href;
      if (item.page === active) {
        link.className += ' is-active';
        link.setAttribute('aria-current', 'page');
      }
      panelLinks.appendChild(link);
    });
    panel.appendChild(panelLinks);
    drawer.appendChild(panel);
    nav.appendChild(drawer);

    document.body.insertBefore(nav, document.body.firstChild);
    return nav;
  }

  /* ---------- 3. 语言开关 ---------- */
  function readLanguage() {
    try {
      var saved = window.localStorage.getItem(LANG_KEY);
      return saved === 'tw' ? 'tw' : 'cn';
    } catch (e) {
      return 'cn';
    }
  }

  function syncToggleState() {
    var toggle = document.getElementById('site-language-toggle');
    if (!toggle) return null;
    var lang = readLanguage();
    toggle.dataset.lang = lang;
    toggle.setAttribute('aria-checked', lang === 'tw' ? 'true' : 'false');
    return toggle;
  }

  function ensureLanguageToggle() {
    var toggle = document.getElementById('site-language-toggle');
    if (!toggle) {
      toggle = el('button', 'site-language-toggle');
      toggle.id = 'site-language-toggle';
      toggle.type = 'button';
      toggle.setAttribute('role', 'switch');
      toggle.setAttribute('aria-label', '切换简体中文和繁體中文');
      var knob = el('span', 'lang-knob');
      knob.setAttribute('aria-hidden', 'true');
      toggle.appendChild(knob);
      toggle.appendChild(el('span', 'lang-label lang-cn', '简'));
      toggle.appendChild(el('span', 'lang-label lang-tw', '繁'));
      document.body.appendChild(toggle);
    }
    syncToggleState();
    return toggle;
  }

  /* ---------- 4. 页脚 ---------- */
  function ensureFooter() {
    var footer = document.querySelector('footer');
    if (!footer) {
      footer = el('footer', 'sn-footer');
      footer.setAttribute('role', 'contentinfo');
      footer.appendChild(el('div', 'sn-footer-copy', '© 2026 Sylnice'));
      document.body.appendChild(footer);
    }
    if (!footer.querySelector('.sn-footer-admin')) {
      var admin = el('a', 'sn-footer-admin', '管理员登录');
      admin.href = './admin.html';
      var host = footer.querySelector('.blokko-footer-inner') || footer;
      host.appendChild(admin);
    }
  }

  /* ---------- 抽屉交互 ---------- */
  function bindDrawer(nav) {
    var burger = nav.querySelector('.sn-nav-burger');
    var drawer = nav.querySelector('.sn-nav-drawer');
    var backdrop = nav.querySelector('.sn-nav-backdrop');
    var closeBtn = nav.querySelector('.sn-nav-close');
    var toggle = document.getElementById('site-language-toggle');

    function setOpen(open) {
      nav.classList.toggle('is-open', open);
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
      drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
      /* 抽屉打开时收起语言开关，避免浮在抽屉之上 */
      if (toggle) toggle.classList.toggle('is-hidden', open);
    }

    burger.addEventListener('click', function () {
      setOpen(!nav.classList.contains('is-open'));
    });
    backdrop.addEventListener('click', function () { setOpen(false); });
    closeBtn.addEventListener('click', function () { setOpen(false); });
    drawer.querySelectorAll('.sn-nav-link').forEach(function (link) {
      link.addEventListener('click', function () { setOpen(false); });
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && nav.classList.contains('is-open')) setOpen(false);
    });
  }

  function init() {
    removeLegacyNavs();
    var nav = buildNav();
    ensureLanguageToggle();
    ensureFooter();
    if (nav) bindDrawer(nav);

    /* 其他标签页或内嵌 iframe 改了语言时，同步按钮外观 */
    window.addEventListener('storage', function (event) {
      if (event.key && event.key !== LANG_KEY) return;
      syncToggleState();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();

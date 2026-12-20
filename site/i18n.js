/* Site language: Simplified Chinese / English.
   Priority: ?lang=en|zh in the URL → saved choice (localStorage) → browser language (zh* → Chinese, otherwise English). */
(() => {
  const KEY = 'representer-site-lang';
  const norm = (v) => {
    v = String(v || '').toLowerCase();
    if (v === 'en' || v.startsWith('en-')) return 'en';
    if (v === 'zh' || v.startsWith('zh-')) return 'zh';
    return null;
  };

  const zh = {
    htmlLang: 'zh-CN',
    title: 'Representer — 网页 AI 总结与继续对话',
    description: 'Representer 是开源、BYOK 的 Chrome 扩展：按一下 ⌘E / Ctrl+E，在网页右侧生成带高亮的概览和分节要点，还能接着追问。兼容 OpenAI、OpenRouter、DeepSeek、Ollama，数据只保存在本地浏览器。',
    ogLocale: 'zh_CN',
    ogImageAlt: 'Representer 在维基百科页面右侧显示概览面板',
    langSwitch: '切换语言',
    addToChrome: '添加到 Chrome',
    heroKicker: '为什么需要',
    heroTitle: '<span class="hl">长文读不完，</span><br /><span class="hl">重点抓不住。</span>',
    heroSubPre: '按一下',
    heroSubPost: '，右侧给你一份<span class="nw">概览。</span>',
    viewSource: '在 GitHub 查看源码 ↗',
    demoKicker: '它怎么工作',
    demoSteps: '演示步骤',
    demoStep0: '步骤 1：呼出面板',
    demoStep1: '步骤 2：查看概览',
    demoStep2: '步骤 3：继续追问',
    demo0Title: '<span class="hl">按一下，</span><br /><span class="hl">面板从右侧滑入。</span>',
    demo1Title: '<span class="hl">一份概览，</span><br /><span class="hl">一眼扫完。</span>',
    demo1Sub: '核心短语被标蓝，分节要点连成<span class="nw">一棵树。</span>',
    demo2Title: '<span class="hl">一份概览，</span><br /><span class="hl">接着还能问。</span>',
    demo2Sub: '同一侧栏里继续对话，PDF 也<span class="nw">能用。</span>',
    featuresKicker: '还能做什么',
    featuresTitle: '还能做什么',
    feat1Title: '点术语追问',
    feat1Desc: '点概览里的术语，对话里会预填<span class="nw">提问。</span>',
    feat2Title: '支线 /side',
    feat2Desc: '把当前对话分叉成独立支线，随时<span class="nw">切换。</span>',
    feat3Title: '自定义 Skills',
    feat3Desc: '常用提示词做成一键按钮。',
    byokKicker: '你的模型，你的数据',
    byokTitle: '连上你的模型',
    byokSub: '兼容 OpenAI、OpenRouter、DeepSeek、Ollama。',
    provider: '服务商',
    custom: '自定义',
    connected: '✓ 连接成功 · 30 ms',
    byokNote: 'API Key 只保存在本地<span class="nw">浏览器</span>，请求不会经过我们的<span class="nw">服务器</span>。',
    ctaKicker: '开始使用',
    ctaTitle: '打开任意网页，',
    ctaPress: '按',
    chromeWebStore: 'Chrome 应用商店',
  };

  const en = {
    htmlLang: 'en',
    title: 'Representer — AI page summary & follow-up chat',
    description: 'Representer is an open-source, bring-your-own-key (BYOK) Chrome extension: press ⌘E / Ctrl+E to get an overview with highlights and section-by-section key points on the right of any page, then keep asking. Works with OpenAI, OpenRouter, DeepSeek and Ollama. Your data stays in your browser.',
    ogLocale: 'en_US',
    ogImageAlt: 'Representer showing the overview panel on the right of a Wikipedia page',
    langSwitch: 'Switch language',
    addToChrome: 'Add to Chrome',
    heroKicker: 'Why you need it',
    heroTitle: 'Long pages.<br />Hard to find the point.',
    heroSubPre: 'Press',
    heroSubPost: ' — an overview slides in on the right.',
    viewSource: 'View source on GitHub ↗',
    demoKicker: 'How it works',
    demoSteps: 'Demo steps',
    demoStep0: 'Step 1: Open the panel',
    demoStep1: 'Step 2: Read the overview',
    demoStep2: 'Step 3: Keep asking',
    demo0Title: 'One press,<br />and the panel slides in.',
    demo1Title: 'An overview<br />you can scan at a glance.',
    demo1Sub: 'Key phrases are highlighted in blue, and section key points form a tree.',
    demo2Title: 'An overview,<br />then keep asking.',
    demo2Sub: 'Chat in the same side panel. PDFs work too.',
    featuresKicker: 'More to explore',
    featuresTitle: 'More to explore',
    feat1Title: 'Click a term to ask',
    feat1Desc: 'Click a term in the overview to prefill a question in the chat.',
    feat2Title: 'Side chats /side',
    feat2Desc: 'Fork the current conversation into a side chat, and switch any time.',
    feat3Title: 'Custom Skills',
    feat3Desc: 'Turn your favorite prompts into one-click buttons.',
    byokKicker: 'Your model, your data',
    byokTitle: 'Connect your model',
    byokSub: 'Works with OpenAI, OpenRouter, DeepSeek and Ollama.',
    provider: 'Provider',
    custom: 'Custom',
    connected: '✓ Connected · 30 ms',
    byokNote: 'Your API key stays in this browser only. Requests never go through our servers.',
    ctaKicker: 'Get started',
    ctaTitle: 'Open any page,',
    ctaPress: 'then press',
    chromeWebStore: 'Chrome Web Store',
  };

  /* Panel screenshots per language (real captures of the extension in that language). */
  const panels = {
    zh: {
      overview: 'assets/panel-overview-zh.png',
      chat: 'assets/panel-chat-zh.png',
      featOverview: 'assets/feat-overview.png',
      featSide: 'assets/feat-side.png',
      featSkills: 'assets/feat-skills.png',
    },
    en: {
      overview: 'assets/panel-overview-en.png',
      chat: 'assets/panel-chat-en.png',
      featOverview: 'assets/feat-overview-en.png',
      featSide: 'assets/feat-side-en.png',
      featSkills: 'assets/feat-skills-en.png',
    },
  };

  const T = { zh, en };
  let current = 'zh';

  function readStored() {
    try { return norm(localStorage.getItem(KEY)); } catch { return null; }
  }
  function store(lang) {
    try { localStorage.setItem(KEY, lang); } catch {}
  }
  function fromUrl() {
    try { return norm(new URLSearchParams(location.search).get('lang')); } catch { return null; }
  }
  function detect() {
    const url = fromUrl();
    if (url) return url;
    const saved = readStored();
    if (saved) return saved;
    const langs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]).filter(Boolean);
    return /^zh/i.test(langs[0] || '') ? 'zh' : 'en';
  }

  function setMeta(selector, value) {
    const el = document.querySelector(selector);
    if (el) el.setAttribute('content', value);
  }

  function apply(lang) {
    current = lang === 'en' ? 'en' : 'zh';
    const t = T[current];
    const root = document.documentElement;
    root.lang = t.htmlLang;
    root.dataset.lang = current;
    document.title = t.title;
    setMeta('meta[name="description"]', t.description);
    setMeta('meta[property="og:locale"]', t.ogLocale);
    setMeta('meta[property="og:title"]', t.title);
    setMeta('meta[property="og:description"]', t.description);
    setMeta('meta[property="og:image:alt"]', t.ogImageAlt);

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const v = t[el.dataset.i18n];
      if (v != null) el.textContent = v;
    });
    document.querySelectorAll('[data-i18n-html]').forEach((el) => {
      const v = t[el.dataset.i18nHtml];
      if (v != null) el.innerHTML = v;
    });
    document.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
      const v = t[el.dataset.i18nAriaLabel];
      if (v != null) el.setAttribute('aria-label', v);
    });
    document.querySelectorAll('[data-panel-img]').forEach((img) => {
      const src = panels[current][img.dataset.panelImg];
      if (src && img.getAttribute('src') !== src) img.setAttribute('src', src);
    });
    document.querySelectorAll('.lang-switch button[data-lang]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.lang === current));
    });
  }

  function updateUrl(lang) {
    try {
      const url = new URL(location.href);
      url.searchParams.set('lang', lang);
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    } catch {}
  }

  function choose(lang) {
    lang = lang === 'en' ? 'en' : 'zh';
    store(lang);
    apply(lang);
    updateUrl(lang);
  }

  function bind() {
    document.querySelectorAll('.lang-switch button[data-lang]').forEach((b) => {
      b.addEventListener('click', () => choose(b.dataset.lang));
    });
    // A shared ?lang= link counts as an explicit choice.
    const url = fromUrl();
    if (url) store(url);
    apply(detect());
  }

  window.__i18n = { detect, apply, choose, get lang() { return current; } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();

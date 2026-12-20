# Representer 官网（静态站）

线上地址：https://representer.yaphet.me

纯静态页面，无需构建：把 `site/` 目录作为站点根目录发布即可（计划托管在 EdgeOne Pages）。
所有资源都用相对路径，放在域名根路径或子目录下都能打开。

## 字体子集

`assets/*.subset.woff2` 是 Noto Sans SC / Noto Serif SC 按本页用到的字符做的子集（另含全部可打印 ASCII 和常用标点），许可为 SIL OFL 1.1，见 `assets/OFL.txt`。

改了页面文字、或以后加英文版后，用完整 OTF 重新生成子集：

```bash
pip install fonttools brotli
pyftsubset NotoSansSC-Regular.otf --text-file=chars.txt --flavor=woff2 --layout-features='*' \
  --output-file=site/assets/NotoSansSC-Regular.subset.woff2
```

其余四个字重同理（NotoSansSC-Medium、NotoSansSC-Bold、NotoSerifSC-Regular、NotoSerifSC-SemiBold）。
`chars.txt` 放页面实际出现的全部字符。如果漏字，缺失的字会掉回系统字体。

## 中英文切换

页面支持简体中文和英文。语言按以下顺序决定：

1. 网址参数 `?lang=en` 或 `?lang=zh`（也可以写 `zh-CN`、`en-US` 这类带地区的写法）
2. 访客上次选择的语言（存在浏览器的 `localStorage`，键名 `representer-site-lang`）
3. 浏览器语言：以 `zh` 开头用中文，其他语言用英文

顶栏 GitHub 左边的「中 / EN」可以切换语言。切换后会记住选择，并把网址改成对应的 `?lang=`，方便直接分享某一种语言的链接。
切换语言时会同步更新 `<html lang>`、标题、description 和 Open Graph 信息，并把面板截图换成对应语言的真实截图（`assets/*-en.png`）。

英文文案在 `i18n.js` 里；中文文案直接写在 `index.html` 里，所以即使脚本没有加载，页面也会显示中文。

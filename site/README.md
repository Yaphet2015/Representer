# Representer 官网（静态站）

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

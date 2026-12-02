# Workmoire

**中文** · [English](README.en.md)

自托管的学术笔记与论文阅读工具。用富文本文档记录思路、阅读 PDF，并通过标签和文档链接组织资料。

[快速开始](#快速开始) · [使用说明](docs/user-guide.md) · [更新日志](CHANGELOG.md) · [版本发布](https://github.com/ZAIQuQ/Workmoire/releases)

![Workmoire：文档目录、彩色标签与富文本编辑器](docs/images/workmoire.png)

## 能做什么

- **写文档**：富文本、公式、图片、待办、行内代码和可折叠代码块；支持 Tab 缩进、整篇字体、选区颜色、统一行间距与右侧目录。字体栏直接提供 Noto Sans SC、Noto Serif SC、Inter、Atkinson Hyperlegible Next、Source Serif 4、系统默认和 Maple Mono。选中文字后按 ⌘ + H（Mac）或 Ctrl + Shift + H（Windows / Linux）切换高亮。长文目录可搜索章节，专注模式默认宽栏，也可选择铺满。单行工具栏和紧凑标题区为正文留出空间，专注模式使用紧凑顶栏，工具栏按需展开，正文与目录保留。输入 `/` 插入内容，支持中文、拼音首字母和英文检索。
- **写 LaTeX**：输入 `/latex` 插入米色 LaTeX 块，在 Write / Preview 间切换，显示字符数并保留 TeX 支持提示；正文、阅读台和分享页均可只读预览。
- **排表格**：默认适应正文宽度，一键均分列宽；取消固定宽度后可横向滚动。
- **边读边写**：[论文阅读台](docs/reading-desk.md)将 PDF 与笔记并排，支持精确引用定位、图表/公式框选、阅读位置和快捷键；手机切换原文与笔记。
- **读论文**：手动上传 PDF，可附来源链接；服务不会自动下载论文。PDF 可直接嵌入文档阅读；上传显示实际进度，AI 按固定短模板整理研究动机、最多三条贡献、实验结果和一句话总结，保留有依据的首次公开及正式发表信息，并建议 1–2 个领域标签，独立复核事实、核心机制和内容重复后给出预览，并显示预估等待时间。启用 AI 分析需达到 90% 的端到端上线门槛。v1.16.4 的已验收配置通过了 50 篇中的 47 篇。详见[论文分析验收](docs/paper-acceptance.md)。
- **快速切换**：打开搜索即可查看置顶与最近编辑，方向键选择、Enter 打开；文档列表支持拖动调宽、独立收起和紧凑显示。见[产品设计调研](docs/product-research.md)。
- **组织资料**：文档目录展示彩色标签，置顶旁即可维护；文档链接连接相关思路。新建只有「空白文档」和「论文资料」。 已保存的文档可以通过独立地址打开。 目录按页读取预览和待办统计，编辑器按需加载。 搜索使用本地索引定位候选文档，并可继续加载结果。
- **分享文档**：生成随保存和版本恢复在后台更新的只读链接，密码保护默认开启，也可关闭后直接分享；新链接 hash 为 43 位大小写字母数字组合，密码为 16 位字母数字组合。有效期可选 1 天、7 天、30 天或永久，可在原链接上切换保护、改密或撤销。
- **保留修改**：[后台自动保存](docs/autosave.md)默认开启，异常时右上角持续提醒并建议暂停编辑，确认同步成功后收起；另有本机草稿、版本历史、回收站，以及 JSON / 完整归档导入导出。

Codex 整理与阅读笔记生成是**可选功能**，默认关闭；启用后，选中的材料会交给本机 CLI 及其配置的模型服务。生成结果需要确认、插入和保存。

发布前运行 `make preflight`。同一提交通过 GitHub CI 后部署和打标签。详见[发布流程](docs/releases.md)。

## 快速开始

需要 **Python 3.10–3.12**。运行服务只用 Python 标准库；编辑器、字体和 PDF 阅读器已随仓库打包，无需 Node.js 或 CDN。

```bash
git clone https://github.com/ZAIQuQ/Workmoire.git
cd Workmoire
cp .env.example .env
chmod 600 .env
```

编辑 `.env`：

- 本机使用时设置 `WORKSPACE_HOST=127.0.0.1`。
- 设置 `WORKSPACE_DATA_DIR`，将数据放在源码目录之外。
- 将 `WORKSPACE_SESSION_SECRET` 换成长随机值。对外开放首次注册时，还必须设置独立的 `WORKSPACE_SETUP_TOKEN`。

随机值可以用 `python3 -c 'import secrets; print(secrets.token_urlsafe(32))'` 生成。初始化令牌只用于创建首个账号，之后使用账号密码登录。

```bash
python3 workspace_server.py
```

打开 [localhost:5200](http://localhost:5200)，创建你的账号。

左上角项目名下方显示当前版本，点击可查看 GitHub 最新版本和更新日志；用户菜单中的「关于」也可打开同一面板。

使用中遇到问题，可从页面右下角「上报 Bug」提交截图和复现说明，再从用户菜单的「Bug 记录」只读查看。[了解上报流程](docs/bug-reports.md)。

## 部署与数据

| 服务 | 默认端口 | 用途 |
| --- | --- | --- |
| 主站 | `5200` | 登录、编辑、资料管理 |
| 分享服务（单独启用） | `5201` | 自动更新的只读文档，可选密码保护 |

分享服务使用独立系统账号和数据目录，不能读取整个私有文档库。配置见[文档分享部署指南](docs/document-sharing.md)；主站和备份定时任务提供 [systemd 示例](deploy/systemd/)。主站也可使用 `docker compose up -d --build`，数据保存在命名卷中；Docker 默认不启用分享和 Codex。

生产访问请配置 HTTPS，并备份数据库、附件和分享密钥。分享链接只公开已保存版本，后续保存会更新同一链接；已下载的内容无法收回。

```bash
WORKSPACE_DATA_DIR=/path/to/private-data ./backup.sh /path/to/private-backups
```

完整配置、数据恢复和编辑说明见[使用指南](docs/user-guide.md)、[论文导入](docs/paper-intake.md)和[安全说明](SECURITY.md)。

## 开发

推荐 Node.js 22.13+ 或更新的 LTS 版本进行构建和浏览器测试。

```bash
npm ci
npm run build
make compile
make test
npx playwright install --with-deps chromium
npm run test:browser
```

测试使用独立的临时数据。较大改动完成后，按[发布流程](docs/releases.md)更新版本与日志，验证部署，再同步 GitHub。

## 许可证

[MIT](LICENSE)。本地打包的依赖、图标和字体保留各自的[许可证与来源](workspace/static/THIRD_PARTY_ASSETS.md)。
